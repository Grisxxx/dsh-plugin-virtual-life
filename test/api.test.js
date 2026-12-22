import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { VirtualLifeEngine } from '../lib/engine.js';
import { createApiHandler } from '../lib/api.js';
import { defaultState } from '../lib/store.js';

const T0 = new Date(2026, 5, 1, 9, 0, 0).getTime();

function memoryStore(initial) {
  let saved = initial ? structuredClone(initial) : null;
  return {
    load() {
      return saved ? structuredClone(saved) : defaultState(0);
    },
    save(state) {
      saved = structuredClone(state);
    },
  };
}

async function makeServer() {
  const calls = [];
  const workspaces = [
    { id: 'ws-A', title: '工作区 A', path: 'D:/a' },
    { id: 'ws-B', title: '工作区 B', path: 'D:/b' },
  ];
  let n = 0;
  const engine = new VirtualLifeEngine({
    store: memoryStore(),
    adapter: {
      async dispatchEvent(ctx) {
        calls.push(ctx);
        return { sessionId: `s-${++n}`, workspaceId: ctx.state.settings.workspaceId || 'ws-A' };
      },
    },
    now: () => T0,
    setTimeoutFn: () => 0,
    clearTimeoutFn: () => {},
    random: () => 0,
    uuid: (() => {
      let k = 0;
      return () => `evt-${++k}`;
    })(),
    logger: { warn() {}, error() {} },
  });
  await engine.start();

  const handler = createApiHandler({ engine, getWorkspaces: () => workspaces });
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/dsh-virtual-life/api`;
  return { engine, calls, server, base };
}

test('API：GET /state 返回状态、工作区列表与默认工作区', async () => {
  const { engine, server, base } = await makeServer();
  try {
    const res = await fetch(`${base}/state`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.state.current.status, 'delivered');
    assert.equal(data.state.stats.totalEvents, 1);
    assert.equal(data.workspaces.length, 2);
    assert.equal(data.workspaces[1].title, '工作区 B');
    assert.equal(data.defaultWorkspaceId, 'ws-A');
    assert.equal(typeof data.state.serverNow, 'number');
  } finally {
    server.close();
    engine.dispose();
  }
});

test('API：POST /settings 校验工作区并保存；非法 sessionMode 返回 400', async () => {
  const { engine, calls, server, base } = await makeServer();
  try {
    let res = await fetch(`${base}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws-B' }),
    });
    assert.equal(res.status, 200);
    let data = await res.json();
    assert.equal(data.state.settings.workspaceId, 'ws-B');

    res = await fetch(`${base}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'nope' }),
    });
    assert.equal(res.status, 400);
    data = await res.json();
    assert.equal(data.ok, false);
    assert.match(data.error, /工作区不存在/);

    res = await fetch(`${base}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionMode: 'bad' }),
    });
    assert.equal(res.status, 400);

    // 清空工作区 → 回到默认
    res = await fetch(`${base}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: '', sessionMode: 'new' }),
    });
    assert.equal(res.status, 200);
    data = await res.json();
    assert.equal(data.state.settings.workspaceId, '');
    assert.equal(data.state.settings.sessionMode, 'new');
    assert.equal(engine.getSnapshot().settings.sessionMode, 'new');

    // 再触发一次，适配器能看到新设置
    res = await fetch(`${base}/trigger`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 200);
    data = await res.json();
    assert.equal(data.result.ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].state.settings.sessionMode, 'new');
  } finally {
    server.close();
    engine.dispose();
  }
});

test('API：POST /trigger、/pause、/resume 行为正确，未知路由 404，错误方法 405', async () => {
  const { engine, calls, server, base } = await makeServer();
  try {
    let res = await fetch(`${base}/trigger`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    let data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.result.ok, true);
    assert.equal(data.result.event.status, 'delivered');
    assert.equal(calls.length, 2);
    assert.equal(data.state.stats.totalEvents, 2);

    res = await fetch(`${base}/pause`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    data = await res.json();
    assert.equal(data.state.paused, true);
    assert.equal(engine.getSnapshot().paused, true);

    res = await fetch(`${base}/resume`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.state.paused, false);

    res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    data = await res.json();
    assert.equal(data.ok, false);

    res = await fetch(`${base}/state`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 405);

    res = await fetch(`${base}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not-json' });
    assert.equal(res.status, 500);
    data = await res.json();
    assert.match(data.error, /合法 JSON/);
  } finally {
    server.close();
    engine.dispose();
  }
});

test('API：根路径（前缀本身）等同于 /state', async () => {
  const { engine, server, base } = await makeServer();
  try {
    const res = await fetch(base);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.state.stats.totalEvents, 1);
  } finally {
    server.close();
    engine.dispose();
  }
});

test('API：POST /settings 保存并校验睡眠作息；非法值返回 400 且不污染已保存设置', async () => {
  const { engine, server, base } = await makeServer();
  const post = (body) => fetch(`${base}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  try {
    // 默认作息
    let data = await (await fetch(`${base}/state`)).json();
    assert.deepEqual(
      { sleepEnabled: data.state.settings.sleepEnabled, sleepTime: data.state.settings.sleepTime, wakeTime: data.state.settings.wakeTime },
      { sleepEnabled: true, sleepTime: '23:00', wakeTime: '07:00' },
    );
    assert.equal(data.state.sleeping, false);
    assert.equal(data.state.wakeAt, null);

    // 正常保存
    let res = await post({ sleepEnabled: true, sleepTime: '22:30', wakeTime: '06:45' });
    assert.equal(res.status, 200);
    data = await res.json();
    assert.deepEqual(
      { sleepEnabled: data.state.settings.sleepEnabled, sleepTime: data.state.settings.sleepTime, wakeTime: data.state.settings.wakeTime },
      { sleepEnabled: true, sleepTime: '22:30', wakeTime: '06:45' },
    );
    // 只改一个字段也可以
    res = await post({ wakeTime: '07:15' });
    assert.equal(res.status, 200);
    data = await res.json();
    assert.equal(data.state.settings.sleepTime, '22:30');
    assert.equal(data.state.settings.wakeTime, '07:15');
    // 关闭开关
    res = await post({ sleepEnabled: false });
    assert.equal(res.status, 200);
    data = await res.json();
    assert.equal(data.state.settings.sleepEnabled, false);
    assert.equal(data.state.sleeping, false);

    // 非法值
    for (const [body, pattern] of [
      [{ sleepTime: '25:00' }, /睡觉时间格式/],
      [{ wakeTime: '7:15' }, /起床时间格式/],
      [{ sleepTime: '07:15' }, /不能相同/],
      [{ sleepEnabled: 'yes' }, /布尔值/],
    ]) {
      res = await post(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      data = await res.json();
      assert.equal(data.ok, false);
      assert.match(data.error, pattern);
    }

    // 被拒绝后已保存设置保持不变
    const snap = engine.getSnapshot();
    assert.equal(snap.settings.sleepEnabled, false);
    assert.equal(snap.settings.sleepTime, '22:30');
    assert.equal(snap.settings.wakeTime, '07:15');
  } finally {
    server.close();
    engine.dispose();
  }
});
