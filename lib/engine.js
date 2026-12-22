// 虚拟生活循环引擎：与 DSH 宿主解耦，只依赖注入的 store / adapter / 计时函数，便于单测。
//
// 循环规则：
//  1. 首次启动（或到了计划时间）立刻随机生成一件生活事件，并交给 adapter 投递到会话；
//  2. 下一次触发时间 = 本次事件开始时间 + 本次事件完成所需时长；
//  3. 定时器到点后重复第 1 步，如此循环；
//  4. 暂停 / 重启 / 睡眠错过时点：启动时若计划时间已过，立即补触发一次，然后继续循环。
//  5. 作息（与现实本地时间同步）：睡觉时间到起床时间之间不触发自动事件；落在睡眠时段内的
//     计划时间顺延到起床时刻，起床后定时器自动恢复循环（用户手动暂停仍然优先）。
import { randomUUID } from 'node:crypto';
import { generateEvent } from './events.js';
import { deferOutOfSleep, evaluateSleep, validateSleepSettings } from './sleep.js';

const MAX_TIMER_DELAY = 2_147_000_000; // Node 定时器上限约 24.8 天
const HISTORY_LIMIT = 30;

function safeLog(logger, level, message) {
  try {
    if (logger && typeof logger[level] === 'function') logger[level](message);
  } catch {
    /* 忽略日志失败 */
  }
}

export class VirtualLifeEngine {
  /**
   * @param {object} options
   * @param {{load: () => object, save: (state: object) => void}} options.store
   * @param {{dispatchEvent: (ctx: {event: object, state: object, trigger: string, startedAt: number, endsAt: number}) => Promise<{sessionId: string, workspaceId: string, warning?: string}>}} options.adapter
   * @param {() => number} [options.now]
   * @param {(fn: () => void, ms: number) => any} [options.setTimeoutFn]
   * @param {(id: any) => void} [options.clearTimeoutFn]
   * @param {() => number} [options.random]
   * @param {() => string} [options.uuid]
   * @param {object} [options.logger]
   * @param {number} [options.minGapMs] 投递耗时超过事件时长时，至少再等这么久
   */
  constructor(options = {}) {
    if (!options.store) throw new Error('VirtualLifeEngine 需要 store');
    if (!options.adapter) throw new Error('VirtualLifeEngine 需要 adapter');
    this.store = options.store;
    this.adapter = options.adapter;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this._setTimeout = typeof options.setTimeoutFn === 'function' ? options.setTimeoutFn : (fn, ms) => setTimeout(fn, ms);
    this._clearTimeout = typeof options.clearTimeoutFn === 'function' ? options.clearTimeoutFn : (id) => clearTimeout(id);
    this.random = typeof options.random === 'function' ? options.random : Math.random;
    this.uuid = typeof options.uuid === 'function' ? options.uuid : () => randomUUID();
    this.logger = options.logger;
    this.minGapMs = Number.isFinite(options.minGapMs) ? options.minGapMs : 1000;

    this.state = null;
    this.started = false;
    this.disposed = false;
    this.timer = null;
    this.chain = Promise.resolve();
  }

  // ───────────────────────── 生命周期 ─────────────────────────

  /** 启动循环。首次调用立即触发第一件事件；重复调用无效。 */
  async start() {
    if (this.started || this.disposed) return;
    this.started = true;
    this.state = this.store.load();
    if (this.state.paused) return;
    // 若正处于睡眠时段（或计划时间落在接下来的睡眠时段），先顺延到起床时刻
    this._applySleepConstraint();
    if (this.state.nextDueAt === null || this.state.nextDueAt <= this.now()) {
      await this.triggerEvent('initial');
    } else {
      this.armTimer();
    }
  }

  /** 插件卸载时调用：清掉定时器，不再安排新事件（不改变持久化的暂停状态） */
  dispose() {
    this.disposed = true;
    this.clearTimer();
  }

  // ───────────────────────── 对外操作 ─────────────────────────

  /**
   * 触发一件新事件。同一时刻只会有一个触发流程在执行（自动 / 手动 / 补触发都排队）。
   * @param {string} [trigger] 触发来源：initial / scheduled / manual / resume
   * @param {{force?: boolean}} [opts] force=true 时即使处于暂停也触发（手动“立即触发一次”）
   */
  triggerEvent(trigger = 'manual', opts = {}) {
    return this.enqueue(() => this._runEvent(trigger, opts.force === true));
  }

  /** 设置（工作区 / 会话方式 / 作息）；只影响之后发生的事件，并立即按新作息重排下一次触发 */
  updateSettings(patch = {}) {
    this.ensureLoaded();
    const next = { ...this.state.settings };
    if (Object.prototype.hasOwnProperty.call(patch, 'workspaceId')) {
      const value = patch.workspaceId == null ? '' : String(patch.workspaceId);
      next.workspaceId = value;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sessionMode')) {
      if (patch.sessionMode !== 'reuse' && patch.sessionMode !== 'new') {
        throw new Error('sessionMode 只能是 "reuse" 或 "new"');
      }
      next.sessionMode = patch.sessionMode;
    }
    let sleepTouched = false;
    if (Object.prototype.hasOwnProperty.call(patch, 'sleepEnabled')) {
      if (typeof patch.sleepEnabled !== 'boolean') throw new Error('sleepEnabled 必须是布尔值');
      next.sleepEnabled = patch.sleepEnabled;
      sleepTouched = true;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sleepTime')) {
      next.sleepTime = typeof patch.sleepTime === 'string' ? patch.sleepTime.trim() : patch.sleepTime;
      sleepTouched = true;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'wakeTime')) {
      next.wakeTime = typeof patch.wakeTime === 'string' ? patch.wakeTime.trim() : patch.wakeTime;
      sleepTouched = true;
    }
    if (sleepTouched) validateSleepSettings(next);
    this.state.settings = next;
    this.persist();
    this._applySleepConstraint();
    if (!this.state.paused && !this.disposed) {
      if (this.state.nextDueAt !== null) {
        this.armTimer();
      } else {
        this.clearTimer();
        // 例如“启动时正处于睡眠、原始计划为空，随后又关闭了作息开关”：应立即恢复循环
        const inFlight = !!(this.state.current && this.state.current.status === 'running');
        if (this.started && !inFlight) {
          this.triggerEvent('resume').catch((err) => {
            safeLog(this.logger, 'error', `[virtual-life] 关闭作息后补触发失败：${err && err.stack ? err.stack : err}`);
          });
        }
      }
    }
    return this.getSnapshot();
  }

  /** 暂停自动循环：清掉定时器，已在进行中的那一件仍会完成投递 */
  pause() {
    this.ensureLoaded();
    this.state.paused = true;
    this.clearTimer();
    this.persist();
    return this.getSnapshot();
  }

  /** 继续自动循环：已过期则立即补触发一件，否则按原计划等待 */
  async resume() {
    this.ensureLoaded();
    if (!this.state.paused) {
      if (this.state.nextDueAt !== null && !this.timer && !this.disposed) this.armTimer();
      return { ok: true, resumed: false, nextDueAt: this.state.nextDueAt };
    }
    this.state.paused = false;
    this.persist();
    // 起床前即使已到点也不自动触发：顺延到起床时刻并挂上定时器
    this._applySleepConstraint();
    if (this.state.nextDueAt === null || this.state.nextDueAt <= this.now()) {
      return this.triggerEvent('resume');
    }
    this.armTimer();
    return { ok: true, resumed: true, nextDueAt: this.state.nextDueAt };
  }

  /** 给 UI 的状态快照（含 serverNow，方便前端算倒计时） */
  getSnapshot() {
    this.ensureLoaded();
    const now = this.now();
    const sleep = evaluateSleep(now, this.state.settings);
    const copy = structuredClone(this.state);
    return { ...copy, serverNow: now, sleeping: sleep.sleeping, wakeAt: sleep.wakeAt };
  }

  // ───────────────────────── 内部实现 ─────────────────────────

  ensureLoaded() {
    if (!this.state) this.state = this.store.load();
  }

  enqueue(task) {
    const run = this.chain.then(task, task);
    this.chain = run.then(() => undefined, () => undefined);
    return run;
  }

  persist() {
    this.state.updatedAt = this.now();
    try {
      this.store.save(this.state);
    } catch (err) {
      safeLog(this.logger, 'warn', `[virtual-life] 保存状态失败：${err && err.message ? err.message : err}`);
    }
  }

  clearTimer() {
    if (this.timer !== null) {
      try {
        this._clearTimeout(this.timer);
      } catch {
        /* 忽略清理失败 */
      }
      this.timer = null;
    }
  }

  /**
   * 按当前作息，由“原始计划时间 plannedDueAt”重新计算“生效时间 nextDueAt”：
   *  · 睡眠中：原始计划为空 / 不晚于本次起床时刻 → 生效时间 = 本次起床时刻；
   *  · 清醒时：原始计划落在未来的某个睡眠时段 → 顺延到该次睡眠结束的起床时刻；
   *  · 关闭作息开关：生效时间直接回到原始计划（不丢失事件原本的间隔）。
   * 有变化时立即持久化，返回是否发生了变化。
   */
  _applySleepConstraint() {
    const now = this.now();
    const settings = this.state.settings;
    const before = this.state.nextDueAt;
    const beforeWakePending = this.state.wakePending === true;
    const raw = this.state.plannedDueAt;
    let effective = raw;
    let wakePending = beforeWakePending;
    if (raw !== null) {
      wakePending = false;
      if (!settings.sleepEnabled) {
        effective = raw;
      } else {
        const sleep = evaluateSleep(now, settings);
        if (sleep.sleeping) {
          effective = raw <= sleep.wakeAt ? sleep.wakeAt : raw;
        } else {
          effective = deferOutOfSleep(raw, settings);
        }
      }
    } else if (settings.sleepEnabled) {
      const sleep = evaluateSleep(now, settings);
      if (sleep.sleeping) {
        // 没有原始计划又正处于睡眠：把生效时间挂到起床时刻，并记为“起床待触发”
        effective = sleep.wakeAt;
        wakePending = true;
      } else if (wakePending) {
        // 起床时刻已到：保留原定时间（<= now），交给 _onTimer 触发
        effective = before;
      } else {
        effective = null;
      }
    } else {
      effective = null;
      wakePending = false;
    }
    this.state.wakePending = wakePending;
    this.state.nextDueAt = effective;
    const changed = this.state.nextDueAt !== before || wakePending !== beforeWakePending;
    if (changed) this.persist();
    return changed;
  }

  armTimer() {
    this.clearTimer();
    if (this.disposed || this.state.paused || this.state.nextDueAt === null) return;
    const delay = Math.max(0, Math.min(this.state.nextDueAt - this.now(), MAX_TIMER_DELAY));
    const timer = this._setTimeout(() => {
      if (this.timer === timer) this.timer = null;
      this._onTimer();
    }, delay);
    this.timer = timer;
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  _onTimer() {
    if (this.disposed || !this.state || this.state.paused) return;
    // 时钟被调整 / 跨入睡时段等情况：若此刻不该触发，则按作息重排定时器
    this._applySleepConstraint();
    const due = this.state.nextDueAt;
    if (due === null) return;
    if (due > this.now()) {
      this.armTimer();
      return;
    }
    this.triggerEvent('scheduled').catch((err) => {
      safeLog(this.logger, 'error', `[virtual-life] 自动触发失败：${err && err.stack ? err.stack : err}`);
    });
  }

  async _runEvent(trigger, force) {
    this.ensureLoaded();
    if (this.disposed) throw new Error('虚拟生活插件已停止');
    if (this.state.paused && !force) return { ok: false, skipped: true, reason: 'paused' };

    this.clearTimer();

    const startedAt = this.now();
    const event = generateEvent({
      random: this.random,
      date: new Date(startedAt),
      avoidTemplateId: this.state.lastTemplateId,
      uuid: this.uuid,
    });
    const endsAt = startedAt + event.durationMs;

    const entry = {
      id: event.id,
      templateId: event.templateId,
      category: event.category,
      categoryLabel: event.categoryLabel,
      icon: event.icon,
      title: event.title,
      summary: event.summary,
      minutes: event.minutes,
      durationMs: event.durationMs,
      durationLabel: event.durationLabel,
      trigger,
      startedAt,
      endsAt,
      status: 'running',
      sessionId: null,
      workspaceId: null,
      error: null,
    };

    this.state.current = entry;
    this.state.nextDueAt = null;
    this.state.plannedDueAt = null;
    this.state.wakePending = false;
    this.state.lastTemplateId = event.templateId;
    this.state.stats.totalEvents += 1;
    this.persist();

    let dispatchError = null;
    try {
      const result = await this.adapter.dispatchEvent({
        event: { ...event, durationLabel: event.durationLabel },
        state: this.state,
        trigger,
        startedAt,
        endsAt,
      });
      if (!result || typeof result.sessionId !== 'string' || !result.sessionId) {
        throw new Error('会话投递结果缺少 sessionId');
      }
      entry.sessionId = result.sessionId;
      entry.workspaceId = typeof result.workspaceId === 'string' ? result.workspaceId : null;
      entry.status = 'delivered';
      entry.error = null;
      entry.finishedAt = this.now();
      this.state.conversation = { sessionId: result.sessionId, workspaceId: entry.workspaceId };
      this.state.lastWarning = typeof result.warning === 'string' && result.warning ? result.warning : null;
      this.state.lastError = null;
      this.state.stats.delivered += 1;
    } catch (err) {
      dispatchError = err && err.message ? err.message : String(err);
      entry.status = 'failed';
      entry.error = dispatchError;
      entry.finishedAt = this.now();
      this.state.lastError = { message: dispatchError, at: this.now(), trigger, eventId: entry.id };
      this.state.lastWarning = null;
      this.state.stats.failed += 1;
      safeLog(this.logger, 'warn', `[virtual-life] 事件投递失败：${dispatchError}`);
    }

    // 下一次触发时间 = 事件开始时间 + 事件所需时长。
    // 若投递本身已经耗掉了全部时长（例如模型忙、网络慢），至少再留 minGapMs，失败时至少再等 5 秒，避免空转。
    // 若算出来的时间落在睡眠时段内，则顺延到起床时刻（睡觉后起床前不触发自动事件）。
    const nowAfter = this.now();
    let plannedDueAt = endsAt;
    if (plannedDueAt <= nowAfter) {
      plannedDueAt = nowAfter + (dispatchError ? Math.max(5000, this.minGapMs) : this.minGapMs);
    }
    this.state.plannedDueAt = plannedDueAt;
    this.state.wakePending = false;
    const nextDueAt = deferOutOfSleep(plannedDueAt, this.state.settings);
    this.state.nextDueAt = nextDueAt;

    this.state.history = [structuredClone(entry), ...this.state.history].slice(0, HISTORY_LIMIT);
    this.persist();

    if (!this.state.paused && !this.disposed) this.armTimer();

    if (dispatchError) {
      return { ok: false, event: structuredClone(entry), nextDueAt };
    }
    return { ok: true, event: structuredClone(entry), nextDueAt };
  }
}
