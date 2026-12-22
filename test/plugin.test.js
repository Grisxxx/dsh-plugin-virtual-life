import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { apply, inject, name } from '../index.js';
import { defaultState } from '../lib/store.js';

async function waitFor(predicate, timeoutMs = 4000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('等待条件超时');
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** 搭一个足够以假乱真的 DSH 宿主环境 */
function makeFakeCtx() {
  let seq = 0;
  const sessions = new Map();
  const events = { created: [], flushed: [], renamed: [] };
  const workspaces = [
    { id: 'ws-A', title: '工作区 A', path: 'D:/a' },
    { id: 'ws-B', title: '工作区 B', path: 'D:/b' },
  ];
  let failNext = false;

  const sessionController = {
    async create(request) {
      if (failNext) {
        failNext = false;
        throw new Error('模拟创建会话失败');
      }
      if (!request || typeof request.workspaceId !== 'string') throw new Error('缺少 workspaceId');
      const sessionId = `sess-${++seq}`;
      const record = { sessionId, workspaceId: request.workspaceId, title: null, messages: [] };
      sessions.set(sessionId, record);
      events.created.push(request);
      return { sessionId };
    },
    async resolveAgent(sessionId) {
      const record = sessions.get(sessionId);
      if (!record) return { error: new Error(`session not found: ${sessionId}`) };
      return {
        agent: {
          session: { id: sessionId, title: record.title },
          followup(message) {
            record.messages.push(message);
          },
        },
      };
    },
  };

  let titleService;
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    workspaceRegistry: { list: () => workspaces.map((w) => ({ ...w })) },
    sessionController,
    webServer: {
      routes: [],
      register(options) {
        this.routes.push(options);
        return () => {
          this.routes = this.routes.filter((r) => r !== options);
        };
      },
    },
    get(serviceName) {
      if (serviceName === 'sessions') {
        return {
          async flush(session) {
            events.flushed.push(session && session.id);
          },
        };
      }
      if (serviceName === 'sessionTitle') {
        if (!titleService) {
          titleService = {
            rename(session, title) {
              const record = sessions.get(session.id);
              if (record) record.title = title;
              events.renamed.push({ sessionId: session.id, title });
            },
          };
        }
        return titleService;
      }
      return undefined;
    },
    effects: [],
    effect(fn, label) {
      const dispose = fn();
      this.effects.push({ label, dispose });
    },
  };

  return {
    ctx,
    sessions,
    events,
    workspaces,
    setFailNext(value) {
      failNext = value;
    },
  };
}

test('插件导出：inject 声明宿主服务，apply 启动后立即触发第一件事件并投递到默认工作区', async () => {
  assert.equal(name, 'virtual-life');
  assert.deepEqual(inject, ['webServer', 'sessionController', 'workspaceRegistry']);

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-home-'));
  const stateFile = path.join(home, 'virtual-life', 'state.json');
  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const fake = makeFakeCtx();
  let server;
  try {
    // 本测试验证的是工作区/会话方式/投递链路，不依赖当前真实时间：先关闭睡眠时段
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const seeded = defaultState(Date.now());
    seeded.settings.sleepEnabled = false;
    fs.writeFileSync(stateFile, JSON.stringify(seeded));

    apply(fake.ctx);
    assert.equal(fake.ctx.webServer.routes.length, 1, '应注册一个 API 路由');
    assert.equal(fake.ctx.webServer.routes[0].kind, 'prefix');
    assert.equal(fake.ctx.webServer.routes[0].path, '/dsh-virtual-life/api');

    // 等待初次启动的第一件事件投递完成
    await waitFor(() => fake.sessions.size === 1 && fake.sessions.get('sess-1').messages.length === 1);

    const first = fake.sessions.get('sess-1');
    assert.equal(first.workspaceId, 'ws-A', '未设置工作区时应使用默认（列表第一个）工作区');
    assert.equal(first.title, '虚拟生活');
    assert.equal(first.messages.length, 1);
    const msg = first.messages[0];
    assert.equal(msg.role, 'user');
    assert.equal(msg.source.kind, 'virtual-life');
    assert.equal(msg.content[0].type, 'text');
    assert.match(msg.content[0].text, /【虚拟生活 · /);
    assert.match(msg.content[0].text, /请以你此刻的角色和身份/);
    assert.ok(fake.events.flushed.includes('sess-1'));

    // 状态文件已落盘，nextDueAt = startedAt + durationMs
    await waitFor(() => fs.existsSync(stateFile));
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(state.stats.totalEvents, 1);
    assert.equal(state.stats.delivered, 1);
    assert.equal(state.conversation.sessionId, 'sess-1');
    assert.equal(state.conversation.workspaceId, 'ws-A');
    assert.equal(state.nextDueAt - state.current.startedAt, state.current.durationMs);
    assert.equal(state.current.sessionId, 'sess-1');
    assert.equal(state.current.workspaceId, 'ws-A');

    // 起一个临时 HTTP 服务来调 API
    const route = fake.ctx.webServer.routes[0];
    server = http.createServer((req, res) => route.handler(req, res));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/dsh-virtual-life/api`;
    const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json());

    // 切换工作区到 ws-B，下一件应在 ws-B 新建会话
    let data = await post('/settings', { workspaceId: 'ws-B' });
    assert.equal(data.ok, true);
    assert.equal(data.state.settings.workspaceId, 'ws-B');

    data = await post('/trigger', {});
    assert.equal(data.ok, true);
    assert.equal(data.result.ok, true);
    await waitFor(() => fake.sessions.size === 2);
    const second = fake.sessions.get('sess-2');
    assert.equal(second.workspaceId, 'ws-B');
    assert.equal(second.title, '虚拟生活');
    assert.equal(data.result.event.workspaceId, 'ws-B');
    assert.equal(data.result.event.sessionId, 'sess-2');

    // 再触发一次：复用 ws-B 的会话
    data = await post('/trigger', {});
    assert.equal(data.result.ok, true);
    assert.equal(fake.sessions.size, 2, '同一工作区复用会话时不应新建');
    assert.equal(second.messages.length, 2);
    assert.equal(data.result.event.sessionId, 'sess-2');
    assert.equal(data.state.conversation.sessionId, 'sess-2');

    // 切换会话方式为“每件事都新建”：下一次触发产生第三个会话，标题带事件名
    data = await post('/settings', { sessionMode: 'new' });
    assert.equal(data.ok, true);
    data = await post('/trigger', {});
    assert.equal(data.result.ok, true);
    await waitFor(() => fake.sessions.size === 3);
    const third = fake.sessions.get('sess-3');
    assert.equal(third.workspaceId, 'ws-B');
    assert.match(third.title, /^虚拟生活 · /);
    assert.equal(data.result.event.sessionId, 'sess-3');

    // 模拟一次投递失败
    fake.setFailNext(true);
    data = await post('/trigger', {});
    assert.equal(data.ok, true, 'HTTP 层仍返回 200，失败体现在 result 与 state 中');
    assert.equal(data.result.ok, false);
    assert.match(data.result.event.error, /模拟创建会话失败/);
    assert.equal(data.state.current.status, 'failed');
    assert.equal(data.state.stats.failed, 1);
    assert.ok(data.state.lastError && /模拟创建会话失败/.test(data.state.lastError.message));
    assert.equal(typeof data.state.nextDueAt, 'number');
    assert.equal(fake.sessions.size, 3, '失败的投递不应产生新会话');

    // 失败后下一次投递恢复
    data = await post('/trigger', {});
    assert.equal(data.result.ok, true);
    await waitFor(() => fake.sessions.size === 4);
    assert.equal(data.state.current.status, 'delivered');
    assert.equal(data.state.lastError, null);

    // 暂停 / 继续
    data = await post('/pause', {});
    assert.equal(data.state.paused, true);
    data = await post('/resume', {});
    assert.equal(data.state.paused, false);

    // 状态文件反映最新设置
    const latest = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(latest.settings.workspaceId, 'ws-B');
    assert.equal(latest.settings.sessionMode, 'new');
    assert.equal(latest.stats.delivered, 5, '初次启动 + 手动 5 次成功投递（含失败后恢复的那次）');
    assert.equal(latest.stats.failed, 1);
    assert.ok(latest.history.length >= 5);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const eff of fake.ctx.effects) {
      try {
        if (typeof eff.dispose === 'function') eff.dispose();
      } catch {
        /* 忽略 */
      }
    }
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
    try {
      fs.rmSync(home, { recursive: true, force: true });
    } catch {
      /* 忽略 */
    }
  }
});

test('设置的工作区已不存在时：回退到默认工作区并给出提示，不中断循环', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-home-'));
  const stateFile = path.join(home, 'virtual-life', 'state.json');
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({
    version: 1,
    settings: { workspaceId: 'ws-deleted', sessionMode: 'reuse', sleepEnabled: false },
    paused: false,
    nextDueAt: null,
    conversation: null,
    history: [],
    stats: { totalEvents: 0, delivered: 0, failed: 0 },
  }));

  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const fake = makeFakeCtx();
  try {
    apply(fake.ctx);
    await waitFor(() => fake.sessions.size === 1 && fake.sessions.get('sess-1').messages.length === 1);
    const first = fake.sessions.get('sess-1');
    assert.equal(first.workspaceId, 'ws-A', '原工作区不存在时应回退默认工作区');
    await waitFor(() => JSON.parse(fs.readFileSync(stateFile, 'utf8')).current && JSON.parse(fs.readFileSync(stateFile, 'utf8')).current.status === 'delivered');
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(state.current.workspaceId, 'ws-A');
    assert.match(state.lastWarning, /工作区已不存在/);
    assert.equal(state.settings.workspaceId, 'ws-deleted', '不擅自改写用户设置，只提示本次回退');
  } finally {
    for (const eff of fake.ctx.effects) {
      try {
        if (typeof eff.dispose === 'function') eff.dispose();
      } catch {
        /* 忽略 */
      }
    }
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
    try {
      fs.rmSync(home, { recursive: true, force: true });
    } catch {
      /* 忽略 */
    }
  }
});

function localClock(ms) {
  const d = new Date(ms);
  const pad = (n) => (n < 10 ? `0${n}` : String(n));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localAt(baseMs, hour, minute) {
  const d = new Date(baseMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, 0, 0).getTime();
}

test('插件：启动时正处于睡眠时段 → 不立刻投递，计划顺延到起床时刻；起床后自动开启', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-home-'));
  const stateFile = path.join(home, 'virtual-life', 'state.json');
  const now = Date.now();
  const sleepStart = now - 60 * 60 * 1000;
  const wakeAt = now + 60 * 60 * 1000;
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  const seeded = defaultState(now);
  seeded.settings.sleepEnabled = true;
  seeded.settings.sleepTime = localClock(sleepStart);
  seeded.settings.wakeTime = localClock(wakeAt);
  fs.writeFileSync(stateFile, JSON.stringify(seeded));

  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const fake = makeFakeCtx();
  try {
    apply(fake.ctx);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(fake.sessions.size, 0, '睡眠时段内初次启动也不应投递');
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(state.stats.totalEvents, 0);
    assert.equal(state.nextDueAt, localAt(wakeAt, new Date(wakeAt).getHours(), new Date(wakeAt).getMinutes()),
      'nextDueAt 应被顺延到下一个起床时刻');
    assert.ok(state.nextDueAt > now);
  } finally {
    for (const eff of fake.ctx.effects) {
      try {
        if (typeof eff.dispose === 'function') eff.dispose();
      } catch {
        /* 忽略 */
      }
    }
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
    try {
      fs.rmSync(home, { recursive: true, force: true });
    } catch {
      /* 忽略 */
    }
  }
});
