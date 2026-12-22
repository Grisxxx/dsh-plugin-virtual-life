// 虚拟生活状态持久化：单个 JSON 文件，原子写入（先写临时文件再改名）。
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SLEEP_SETTINGS, normalizeSleepSettings } from './sleep.js';

export const STATE_VERSION = 3;

function safeWarn(logger, message) {
  try {
    if (logger && typeof logger.warn === 'function') logger.warn(message);
  } catch {
    /* 忽略日志失败 */
  }
}

/** 全新状态：尚未触发过任何事件，nextDueAt 为空 */
export function defaultState(now = Date.now()) {
  return {
    version: STATE_VERSION,
    createdAt: now,
    updatedAt: now,
    settings: { workspaceId: '', sessionMode: 'reuse', ...DEFAULT_SLEEP_SETTINGS },
    paused: false,
    nextDueAt: null,
    /** 未按作息顺延前的原始计划时间；null 表示当前没有原始计划（如启动时按作息顺延到起床） */
    plannedDueAt: null,
    /** 原始计划为空、纯粹因为入睡而把生效时间挂到起床时刻：起床到点时应直接触发一次 */
    wakePending: false,
    lastTemplateId: null,
    conversation: null,
    current: null,
    history: [],
    stats: { totalEvents: 0, delivered: 0, failed: 0 },
    lastError: null,
    lastWarning: null,
  };
}

/** 把读取到的（可能是旧版本 / 残缺的）对象规整成完整状态 */
export function normalizeState(raw, now = Date.now()) {
  const base = defaultState(now);
  if (!raw || typeof raw !== 'object') return base;
  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const sleepSettings = normalizeSleepSettings(settings);
  const stats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  const state = {
    ...base,
    ...raw,
    version: STATE_VERSION,
    settings: {
      workspaceId: typeof settings.workspaceId === 'string' ? settings.workspaceId : '',
      sessionMode: settings.sessionMode === 'new' ? 'new' : 'reuse',
      sleepEnabled: sleepSettings.sleepEnabled,
      sleepTime: sleepSettings.sleepTime,
      wakeTime: sleepSettings.wakeTime,
    },
    paused: raw.paused === true,
    nextDueAt: Number.isFinite(raw.nextDueAt) ? raw.nextDueAt : null,
    // 旧版本（无 plannedDueAt）的 nextDueAt 就是原始计划；新版本显式区分“原始计划”与“顺延后的生效时间”
    plannedDueAt: Object.prototype.hasOwnProperty.call(raw, 'plannedDueAt')
      ? (Number.isFinite(raw.plannedDueAt) ? raw.plannedDueAt : null)
      : (Number.isFinite(raw.nextDueAt) ? raw.nextDueAt : null),
    wakePending: raw.wakePending === true && !Number.isFinite(raw.plannedDueAt),
    lastTemplateId: typeof raw.lastTemplateId === 'string' ? raw.lastTemplateId : null,
    conversation: raw.conversation && typeof raw.conversation === 'object' && typeof raw.conversation.sessionId === 'string' && typeof raw.conversation.workspaceId === 'string'
      ? { sessionId: raw.conversation.sessionId, workspaceId: raw.conversation.workspaceId }
      : null,
    current: raw.current && typeof raw.current === 'object' ? raw.current : null,
    history: Array.isArray(raw.history) ? raw.history.filter((item) => item && typeof item === 'object').slice(0, 30) : [],
    stats: {
      totalEvents: Number.isFinite(stats.totalEvents) ? stats.totalEvents : 0,
      delivered: Number.isFinite(stats.delivered) ? stats.delivered : 0,
      failed: Number.isFinite(stats.failed) ? stats.failed : 0,
    },
    lastError: raw.lastError && typeof raw.lastError === 'object' ? raw.lastError : null,
    lastWarning: typeof raw.lastWarning === 'string' ? raw.lastWarning : null,
  };
  return state;
}

/**
 * @param {string} file 状态文件绝对路径
 * @param {{logger?: object, now?: () => number}} options
 */
export function createStore(file, options = {}) {
  const logger = options.logger;
  const now = typeof options.now === 'function' ? options.now : Date.now;

  return {
    file,

    load() {
      let text;
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch (err) {
        if (err && err.code === 'ENOENT') return defaultState(now());
        safeWarn(logger, `[virtual-life] 读取状态文件失败，将使用全新状态：${err && err.message ? err.message : err}`);
        return defaultState(now());
      }
      try {
        return normalizeState(JSON.parse(text), now());
      } catch (err) {
        // 状态文件损坏：先备份再重置，避免用户数据被无声覆盖
        try {
          const backup = `${file}.corrupt-${now()}`;
          fs.renameSync(file, backup);
          safeWarn(logger, `[virtual-life] 状态文件不是合法 JSON，已备份到 ${backup} 并重置：${err && err.message ? err.message : err}`);
        } catch {
          safeWarn(logger, `[virtual-life] 状态文件损坏且备份失败：${err && err.message ? err.message : err}`);
        }
        return defaultState(now());
      }
    },

    save(state) {
      const dir = path.dirname(file);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(tmp, file);
    },
  };
}

/** 根据 DSH_HOME 计算默认状态文件位置 */
export function resolveStateFile(homeDir) {
  return path.join(homeDir, 'virtual-life', 'state.json');
}
