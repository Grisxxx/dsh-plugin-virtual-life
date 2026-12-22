// dsh-plugin-virtual-life —— 服务端插件入口
//
// 功能：
//   · 初次启动：立刻随机生成一件虚拟生活事件（衣食住行、吃喝拉撒睡等），投递到 DSH 会话里，
//     让角色在会话中主动分享、发起对话；
//   · 循环：下一次事件的触发时间 = 本次事件开始时间 + 本次事件完成所需时长；
//   · 设置：可在「设置 → 虚拟生活」中指定事件发生时会话归属的工作区（以及复用/新建会话方式）；
//   · 状态持久化到 $DSH_HOME/virtual-life/state.json（默认 ~/.dsh/virtual-life/state.json）。
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { VirtualLifeEngine } from './lib/engine.js';
import { createStore, resolveStateFile } from './lib/store.js';
import { createApiHandler } from './lib/api.js';
import { buildEventPrompt } from './lib/prompt.js';

export const name = 'virtual-life';
export const inject = ['webServer', 'sessionController', 'workspaceRegistry'];

const API_PREFIX = '/dsh-virtual-life/api';

function messageOf(err) {
  return err && err.message ? err.message : String(err);
}

export function apply(ctx) {
  const logger = ctx.logger || console;
  const log = (level, text) => {
    try {
      if (logger && typeof logger[level] === 'function') logger[level](text);
    } catch {
      /* 忽略日志失败 */
    }
  };

  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const stateFile = resolveStateFile(home);
  const store = createStore(stateFile, { logger });

  const listWorkspaces = () => {
    try {
      const list = ctx.workspaceRegistry.list();
      return Array.isArray(list) ? list : [];
    } catch (err) {
      log('warn', `[virtual-life] 读取工作区列表失败：${messageOf(err)}`);
      return [];
    }
  };

  const workspaceLabel = (w) => w.title || w.path || w.id;

  async function tryResolveAgent(controller, sessionId) {
    try {
      const resolved = await controller.resolveAgent(sessionId);
      if (resolved && resolved.agent) return resolved.agent;
      if (resolved && resolved.error) {
        log('warn', `[virtual-life] 原会话 ${sessionId} 不可用（${messageOf(resolved.error)}），将新建会话`);
      }
    } catch (err) {
      log('warn', `[virtual-life] 读取原会话 ${sessionId} 失败（${messageOf(err)}），将新建会话`);
    }
    return null;
  }

  const adapter = {
    async dispatchEvent({ event, state, trigger, startedAt, endsAt }) {
      const registry = ctx.workspaceRegistry;
      const controller = ctx.sessionController;
      const workspaces = listWorkspaces();
      if (workspaces.length === 0) throw new Error('还没有任何工作区，无法创建虚拟生活会话');

      // 1) 决定这次会话归属哪个工作区
      const wantedId = state.settings.workspaceId;
      let workspace = wantedId ? workspaces.find((w) => String(w.id) === wantedId) : null;
      let warning = null;
      if (!workspace) {
        if (wantedId) {
          warning = `设置的工作区已不存在，本次改用「${workspaceLabel(workspaces[0])}」`;
          log('warn', `[virtual-life] ${warning}`);
        }
        workspace = workspaces[0];
      }

      // 2) 找/建会话：复用模式沿用同一个「虚拟生活」会话；换工作区或新建模式则开启新会话
      const settings = state.settings;
      const prev = state.conversation;
      let sessionId = null;
      let agent = null;
      let created = false;

      if (settings.sessionMode !== 'new' && prev && prev.sessionId && prev.workspaceId === String(workspace.id)) {
        agent = await tryResolveAgent(controller, prev.sessionId);
        if (agent) sessionId = prev.sessionId;
      }

      if (!agent) {
        const createdResult = await controller.create({ workspaceId: workspace.id });
        sessionId = createdResult && createdResult.sessionId;
        if (typeof sessionId !== 'string' || !sessionId) throw new Error('创建虚拟生活会话失败：未返回 sessionId');
        created = true;
        agent = await tryResolveAgent(controller, sessionId);
        if (!agent) {
          const resolved = await controller.resolveAgent(sessionId);
          throw resolved && resolved.error ? resolved.error : new Error('无法解析新建的虚拟生活会话');
        }
        // 给新会话起个名字，方便在工作区里一眼认出
        try {
          const titleService = ctx.get('sessionTitle');
          if (titleService && typeof titleService.rename === 'function' && agent.session) {
            titleService.rename(agent.session, settings.sessionMode === 'new' ? `虚拟生活 · ${event.title}` : '虚拟生活');
          }
        } catch (err) {
          log('warn', `[virtual-life] 会话命名失败（不影响使用）：${messageOf(err)}`);
        }
      }

      // 3) 投递事件消息
      const text = buildEventPrompt({ event, startedAt, endsAt });
      const message = {
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'virtual-life', eventId: event.id, trigger },
      };
      let maybe;
      try {
        maybe = agent.followup(message);
      } catch (err) {
        throw new Error(`投递虚拟生活事件失败：${messageOf(err)}`);
      }
      if (maybe && typeof maybe.catch === 'function') {
        maybe.catch((err) => log('warn', `[virtual-life] 会话接收消息时出错：${messageOf(err)}`));
      }
      const sessions = ctx.get('sessions');
      if (sessions && typeof sessions.flush === 'function') {
        try {
          await sessions.flush(agent.session);
        } catch (err) {
          log('warn', `[virtual-life] 会话落盘失败（不影响消息入队）：${messageOf(err)}`);
        }
      }

      return { sessionId, workspaceId: String(workspace.id), created, warning };
    },
  };

  const engine = new VirtualLifeEngine({ store, adapter, logger });

  // 4) 注册 HTTP API
  const handler = createApiHandler({
    engine,
    getWorkspaces: listWorkspaces,
    apiPrefix: API_PREFIX,
  });
  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler });
    return () => {
      try {
        if (typeof disposeRoute === 'function') disposeRoute();
      } catch (err) {
        log('warn', `[virtual-life] 移除 API 路由失败：${messageOf(err)}`);
      }
    };
  }, 'virtual-life: api route');

  // 5) 启动循环（首次启动会立即触发第一件事件）
  ctx.effect(() => {
    engine.start().catch((err) => log('error', `[virtual-life] 启动失败：${err && err.stack ? err.stack : err}`));
    return () => engine.dispose();
  }, 'virtual-life: engine');
}

export default { name, inject, apply };
