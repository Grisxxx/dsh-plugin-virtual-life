import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualLifeEngine } from '../lib/engine.js';
import { defaultState } from '../lib/store.js';

const T0 = new Date(2026, 5, 1, 9, 0, 0).getTime(); // 早上 9 点
const MIN = 60 * 1000;
const at = (y, mo, d, h, mi, s = 0) => new Date(y, mo - 1, d, h, mi, s, 0).getTime();

class FakeClock {
  constructor(t) {
    this.t = t;
    this.timers = new Map();
    this.seq = 1;
  }
  now = () => this.t;
  setTimeoutFn = (fn, ms) => {
    const id = this.seq++;
    this.timers.set(id, { at: this.t + ms, fn });
    return id;
  };
  clearTimeoutFn = (id) => {
    this.timers.delete(id);
  };
  async flush() {
    for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
  }
  /** 把时钟往前推 ms，并依次触发期间到点的定时器 */
  async advance(ms) {
    const end = this.t + ms;
    for (;;) {
      let next = null;
      for (const [id, timer] of this.timers) {
        if (timer.at <= end && (!next || timer.at < next.at)) next = { id, ...timer };
      }
      if (!next) break;
      this.timers.delete(next.id);
      this.t = Math.max(this.t, next.at);
      next.fn();
      await this.flush();
    }
    this.t = end;
    await this.flush();
  }
}

function memoryStore(initial = null) {
  let saved = initial ? structuredClone(initial) : null;
  return {
    load() {
      return saved ? structuredClone(saved) : defaultState(0);
    },
    save(state) {
      saved = structuredClone(state);
    },
    peek() {
      return saved ? structuredClone(saved) : null;
    },
  };
}

function makeEngine(overrides = {}) {
  const clock = overrides.clock || new FakeClock(T0);
  const store = overrides.store || memoryStore(overrides.initialState || null);
  const calls = [];
  const sessions = [];
  let seq = 0;
  const adapter = overrides.adapter || {
    async dispatchEvent(ctx) {
      calls.push(ctx);
      const sessionId = `session-${++seq}`;
      return { sessionId, workspaceId: ctx.state.settings.workspaceId || 'ws-default' };
    },
  };
  const engine = new VirtualLifeEngine({
    store,
    adapter,
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    random: overrides.random || (() => 0),
    uuid: (() => {
      let n = 0;
      return () => `evt-${++n}`;
    })(),
    logger: { warn() {}, error() {} },
    minGapMs: overrides.minGapMs,
  });
  return { engine, clock, store, calls, sessions, adapter };
}

test('作息：启动时正处于睡眠时段 → 不立即触发，计划顺延到起床时刻；起床后自动开启', async () => {
  const clock = new FakeClock(at(2026, 6, 1, 23, 30)); // 默认作息 23:00–07:00
  const { engine, calls, store } = makeEngine({ clock });
  await engine.start();
  await clock.flush();

  assert.equal(calls.length, 0, '睡觉后起床前不能触发自动事件');
  const snap = engine.getSnapshot();
  assert.equal(snap.sleeping, true);
  assert.equal(snap.wakeAt, at(2026, 6, 2, 7, 0));
  assert.equal(snap.nextDueAt, at(2026, 6, 2, 7, 0));
  assert.equal(snap.plannedDueAt, null);
  assert.equal(store.peek().nextDueAt, at(2026, 6, 2, 7, 0));
  assert.equal(clock.timers.size, 1);

  // 睡前与半夜都不触发
  await clock.advance(at(2026, 6, 2, 6, 59, 59) - clock.now());
  assert.equal(calls.length, 0);
  assert.equal(engine.getSnapshot().sleeping, true);

  // 到起床时刻自动开启
  await clock.advance(1000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].trigger, 'scheduled');
  assert.equal(calls[0].startedAt, at(2026, 6, 2, 7, 0));
  assert.equal(engine.getSnapshot().sleeping, false);
  assert.equal(engine.getSnapshot().nextDueAt, calls[0].endsAt);
  engine.dispose();
});

test('作息：事件完成时间落在睡眠时段内 → nextDueAt 顺延到该次起床时刻（plannedDueAt 保留原始计划）', async () => {
  const { engine, clock, calls } = makeEngine();
  engine.updateSettings({ sleepTime: '09:01', wakeTime: '11:00' }); // 09:00 还醒着
  await engine.start();
  assert.equal(calls.length, 1);
  const endsAt = calls[0].endsAt; // T0 + 8 分钟 = 09:08，落在 09:01–11:00 睡眠段
  assert.ok(endsAt > at(2026, 6, 1, 9, 1) && endsAt < at(2026, 6, 1, 11, 0));
  assert.equal(engine.getSnapshot().plannedDueAt, endsAt);
  assert.equal(engine.getSnapshot().nextDueAt, at(2026, 6, 1, 11, 0));
  assert.equal(engine.getSnapshot().sleeping, false, '当前 09:00 实际仍清醒，只是下一计划被顺延');

  await clock.advance(at(2026, 6, 1, 11, 0) - clock.now() - 1);
  assert.equal(calls.length, 1, '起床前不触发');
  await clock.advance(1);
  assert.equal(calls.length, 2, '起床时刻自动触发');
  assert.equal(calls[1].trigger, 'scheduled');
  assert.equal(calls[1].startedAt, at(2026, 6, 1, 11, 0));
  engine.dispose();
});

test('作息：睡眠中关闭开关 → 立即恢复循环；重新启用后按新作息顺延', async () => {
  const clock = new FakeClock(at(2026, 6, 1, 23, 30));
  const { engine, calls } = makeEngine({ clock });
  await engine.start();
  assert.equal(calls.length, 0);

  engine.updateSettings({ sleepEnabled: false });
  await clock.flush();
  assert.equal(calls.length, 1, '关闭作息后应立即恢复触发');
  assert.equal(calls[0].trigger, 'resume');
  assert.equal(calls[0].startedAt, at(2026, 6, 1, 23, 30));
  assert.equal(engine.getSnapshot().sleeping, false);
  assert.equal(engine.getSnapshot().nextDueAt, calls[0].endsAt);

  // 重新启用：下一计划（23:38）落在 23:00–07:00 内 → 顺延到明早 07:00
  engine.updateSettings({ sleepEnabled: true, sleepTime: '23:00', wakeTime: '07:00' });
  assert.equal(engine.getSnapshot().nextDueAt, at(2026, 6, 2, 7, 0));
  engine.dispose();
});

test('作息：计划原本落在未来睡眠段 → 改为关闭开关后恢复原始计划，不丢失间隔', async () => {
  const { engine, clock, calls } = makeEngine();
  await engine.start();
  const endsAt = calls[0].endsAt; // 09:08
  assert.equal(engine.getSnapshot().nextDueAt, endsAt);

  engine.updateSettings({ sleepTime: '09:05', wakeTime: '10:00' });
  assert.equal(engine.getSnapshot().nextDueAt, at(2026, 6, 1, 10, 0), '落在睡眠段 → 顺延');
  assert.equal(engine.getSnapshot().plannedDueAt, endsAt);

  engine.updateSettings({ sleepEnabled: false });
  assert.equal(engine.getSnapshot().nextDueAt, endsAt, '关闭后回到原始计划 09:08');
  await clock.advance(endsAt - clock.now() - 1);
  assert.equal(calls.length, 1);
  await clock.advance(1);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].startedAt, endsAt);
  engine.dispose();
});

test('作息：手动触发在睡眠中仍可执行，但其完成时间落在睡眠段时顺延下一次自动触发', async () => {
  const clock = new FakeClock(at(2026, 6, 1, 23, 30));
  const { engine, calls } = makeEngine({ clock });
  await engine.start();
  assert.equal(calls.length, 0);

  const result = await engine.triggerEvent('manual');
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].trigger, 'manual');
  assert.equal(engine.getSnapshot().plannedDueAt, calls[0].endsAt);
  assert.equal(engine.getSnapshot().nextDueAt, at(2026, 6, 2, 7, 0));
  await clock.advance(calls[0].event.durationMs + 1000);
  assert.equal(calls.length, 1, '手动事件完成后仍处于睡眠段，不自动触发');
  engine.dispose();
});

test('初次启动：立刻随机触发第一件事件，并把下一次触发时间设为“开始时间 + 事件时长”', async () => {
  const { engine, store, calls, clock } = makeEngine();
  await engine.start();

  assert.equal(calls.length, 1, '初次启动应立即投递一件事件');
  const call = calls[0];
  assert.equal(call.trigger, 'initial');
  assert.equal(call.startedAt, T0);
  assert.equal(call.endsAt, T0 + call.event.durationMs);

  const snap = engine.getSnapshot();
  assert.equal(snap.current.status, 'delivered');
  assert.equal(snap.current.sessionId, 'session-1');
  assert.equal(snap.stats.totalEvents, 1);
  assert.equal(snap.stats.delivered, 1);
  assert.equal(snap.nextDueAt, T0 + call.event.durationMs);
  assert.match(snap.current.durationLabel, /^约 /);
  assert.equal(snap.history.length, 1);
  assert.equal(store.peek().nextDueAt, snap.nextDueAt);
  assert.equal(clock.timers.size, 1, '应已挂上一个到点触发的定时器');

  engine.dispose();
});

test('循环：到点后自动触发下一件；每件的间隔等于该件事件的完成时长', async () => {
  const { engine, clock, calls } = makeEngine();
  await engine.start();
  assert.equal(calls.length, 1);

  const first = calls[0];
  // 未到点不触发
  await clock.advance(first.endsAt - T0 - 1);
  assert.equal(calls.length, 1, '未到时间不应触发');
  // 到点触发第二件
  await clock.advance(1);
  assert.equal(calls.length, 2, '到点后应自动触发下一件');
  const second = calls[1];
  assert.equal(second.trigger, 'scheduled');
  assert.equal(second.startedAt, first.endsAt);
  assert.notEqual(second.event.templateId, first.event.templateId, '相邻两件应尽量避免重复');

  // 再等第二件的时长，触发第三件
  await clock.advance(second.event.durationMs);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].startedAt, second.startedAt + second.event.durationMs);
  assert.ok(calls[2].event.durationMs >= 1 * MIN);

  engine.dispose();
});

test('下一次触发间隔随机地由事件本身决定（睡午觉这类长事件会等更久）', async () => {
  // random 接近 1：早上时段会选到最后一个模板（记单词：15~25 分钟）
  const { engine, clock, calls } = makeEngine({ random: () => 0.999999 });
  await engine.start();
  const first = calls[0];
  assert.ok(first.event.durationMs >= 15 * MIN, '第一件应是 15 分钟以上的事件');
  assert.equal(engine.getSnapshot().nextDueAt - first.startedAt, first.event.durationMs);
  await clock.advance(first.event.durationMs - 1000);
  assert.equal(calls.length, 1);
  await clock.advance(1000);
  assert.equal(calls.length, 2);
  engine.dispose();
});

test('未到计划时间就重启：不立刻触发，等到点再触发', async () => {
  const persisted = defaultState(T0 - 1000);
  persisted.nextDueAt = T0 + 5 * MIN;
  persisted.plannedDueAt = T0 + 5 * MIN;
  persisted.stats.totalEvents = 3;
  const { engine, clock, calls } = makeEngine({ initialState: persisted });
  await engine.start();
  assert.equal(calls.length, 0, '计划时间未到，不应在启动时触发');
  await clock.advance(5 * MIN - 1);
  assert.equal(calls.length, 0);
  await clock.advance(1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].trigger, 'scheduled');
  engine.dispose();
});

test('计划时间已过（例如电脑休眠后重启）：启动时立即补触发一次并继续循环', async () => {
  const persisted = defaultState(T0 - 60 * MIN);
  persisted.nextDueAt = T0 - 30 * MIN; // 早已过期
  persisted.plannedDueAt = T0 - 30 * MIN;
  const { engine, calls } = makeEngine({ initialState: persisted });
  await engine.start();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].trigger, 'initial');
  assert.equal(calls[0].startedAt, T0);
  const snap = engine.getSnapshot();
  assert.equal(snap.nextDueAt, T0 + calls[0].event.durationMs);
  engine.dispose();
});

test('暂停：到点也不触发；手动“立即触发一次”仍可触发且不解除暂停；继续后恢复定时', async () => {
  const { engine, clock, calls } = makeEngine();
  await engine.start();
  const first = calls[0];

  engine.pause();
  assert.equal(engine.getSnapshot().paused, true);
  assert.equal(clock.timers.size, 0, '暂停应清掉定时器');
  await clock.advance(first.event.durationMs + 30 * MIN);
  assert.equal(calls.length, 1, '暂停期间不应自动触发');

  // 暂停中手动触发
  const r = await engine.triggerEvent('manual', { force: true });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].trigger, 'manual');
  assert.equal(engine.getSnapshot().paused, true, '手动触发不应解除暂停');
  assert.equal(clock.timers.size, 0, '暂停中不挂定时器');

  // 继续：若下一件还没到点，则等待
  const second = calls[1];
  const beforeResume = clock.now();
  assert.ok(second.endsAt > beforeResume);
  await engine.resume();
  assert.equal(calls.length, 2);
  assert.equal(engine.getSnapshot().paused, false);
  await clock.advance(second.endsAt - beforeResume);
  assert.equal(calls.length, 3, '继续后到点应恢复自动触发');
  assert.equal(calls[2].trigger, 'scheduled');
  engine.dispose();
});

test('暂停后继续时若计划时间已过：立即补触发一件', async () => {
  const persisted = defaultState(T0 - 10 * MIN);
  persisted.paused = true;
  persisted.nextDueAt = T0 - 5 * MIN;
  persisted.plannedDueAt = T0 - 5 * MIN;
  const { engine, calls } = makeEngine({ initialState: persisted });
  await engine.start();
  assert.equal(calls.length, 0, '启动时处于暂停态，不触发');
  await engine.resume();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].trigger, 'resume');
  assert.equal(engine.getSnapshot().paused, false);
  engine.dispose();
});

test('投递失败：记录错误与失败次数，但仍按节奏安排下一次；下一次成功即恢复', async () => {
  let shouldFail = true;
  const calls = [];
  const { engine, clock } = makeEngine({
    adapter: {
      async dispatchEvent(ctx) {
        calls.push(ctx);
        if (shouldFail) {
          shouldFail = false;
          throw new Error('模拟：工作区暂时不可用');
        }
        return { sessionId: 'session-ok', workspaceId: 'ws-default' };
      },
    },
  });
  await engine.start();
  let snap = engine.getSnapshot();
  assert.equal(snap.current.status, 'failed');
  assert.match(snap.current.error, /工作区暂时不可用/);
  assert.equal(snap.stats.failed, 1);
  assert.equal(snap.stats.delivered, 0);
  assert.ok(snap.lastError && /工作区暂时不可用/.test(snap.lastError.message));
  assert.equal(snap.nextDueAt, calls[0].endsAt, '失败时仍按事件时长安排下一次');
  assert.equal(clock.timers.size, 1);

  await clock.advance(calls[0].event.durationMs);
  assert.equal(calls.length, 2);
  snap = engine.getSnapshot();
  assert.equal(snap.current.status, 'delivered');
  assert.equal(snap.stats.failed, 1);
  assert.equal(snap.stats.delivered, 1);
  assert.equal(snap.lastError, null);
  engine.dispose();
});

test('投递耗时超过事件时长时不会空转：下一次至少间隔 minGapMs', async () => {
  const clock = new FakeClock(T0);
  const calls = [];
  const engine = new VirtualLifeEngine({
    store: memoryStore(),
    adapter: {
      async dispatchEvent(ctx) {
        calls.push(ctx);
        clock.t += 30 * MIN; // 模拟投递特别慢
        return { sessionId: 's', workspaceId: 'w' };
      },
    },
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    random: () => 0,
    uuid: () => 'e',
    logger: { warn() {}, error() {} },
    minGapMs: 5000,
  });
  await engine.start();
  const snap = engine.getSnapshot();
  assert.equal(snap.nextDueAt, clock.now() + 5000);
  assert.equal(snap.nextDueAt > snap.current.endsAt, true);
  engine.dispose();
});

test('并发触发会排队：连续两次手动触发最终产生两件事件，状态保持一致', async () => {
  const { engine, calls } = makeEngine();
  await engine.start();
  const [a, b] = await Promise.all([engine.triggerEvent('manual', { force: true }), engine.triggerEvent('manual', { force: true })]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(calls.length, 3);
  const snap = engine.getSnapshot();
  assert.equal(snap.stats.totalEvents, 3);
  assert.equal(snap.stats.delivered, 3);
  assert.equal(snap.history.length, 3);
  engine.dispose();
});

test('设置：更新工作区与会话方式并持久化，之后的事件能看到新设置；非法 sessionMode 抛错', async () => {
  const { engine, store, calls } = makeEngine();
  await engine.start();
  assert.equal(calls[0].state.settings.workspaceId, '');
  assert.equal(calls[0].state.settings.sessionMode, 'reuse');

  engine.updateSettings({ workspaceId: 'ws-B', sessionMode: 'new' });
  const snap = engine.getSnapshot();
  assert.equal(snap.settings.workspaceId, 'ws-B');
  assert.equal(snap.settings.sessionMode, 'new');
  assert.equal(store.peek().settings.workspaceId, 'ws-B');
  assert.throws(() => engine.updateSettings({ sessionMode: 'whatever' }), /sessionMode/);

  await engine.triggerEvent('manual', { force: true });
  assert.equal(calls[1].state.settings.workspaceId, 'ws-B');
  assert.equal(calls[1].state.settings.sessionMode, 'new');
  engine.dispose();
});

test('dispose：清掉定时器，之后不再自动触发', async () => {
  const { engine, clock, calls } = makeEngine();
  await engine.start();
  engine.dispose();
  assert.equal(clock.timers.size, 0);
  await clock.advance(2 * 60 * MIN);
  assert.equal(calls.length, 1);
});

test('历史记录只保留最近 30 条，重复触发不会无限增长', async () => {
  const { engine } = makeEngine();
  await engine.start();
  for (let i = 0; i < 33; i++) await engine.triggerEvent('manual', { force: true });
  const snap = engine.getSnapshot();
  assert.equal(snap.history.length, 30);
  assert.equal(snap.stats.totalEvents, 34);
  engine.dispose();
});
