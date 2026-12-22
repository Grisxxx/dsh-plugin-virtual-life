import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEMPLATES,
  generateEvent,
  formatDuration,
  periodOf,
  templatesForPeriod,
} from '../lib/events.js';

const MORNING = new Date(2026, 5, 1, 9, 0, 0);
const AFTERNOON = new Date(2026, 5, 1, 14, 0, 0);
const EVENING = new Date(2026, 5, 1, 19, 0, 0);
const NIGHT = new Date(2026, 5, 1, 23, 30, 0);

test('模板库：id 唯一、字段完整、时长范围合法、占位符都有对应的随机细节池', () => {
  const ids = new Set();
  for (const t of TEMPLATES) {
    assert.ok(t.id && !ids.has(t.id), `模板 id 重复或缺失：${t.id}`);
    ids.add(t.id);
    assert.ok(t.title && t.summary, `${t.id} 缺少标题或经过`);
    assert.ok(Array.isArray(t.minutes) && t.minutes.length === 2, `${t.id} minutes 非法`);
    assert.ok(t.minutes[0] > 0 && t.minutes[0] <= t.minutes[1], `${t.id} minutes 范围非法`);
    if (t.periods) {
      for (const p of t.periods) assert.ok(['morning', 'afternoon', 'evening', 'night'].includes(p), `${t.id} 时段非法：${p}`);
    }
    const placeholders = `${t.title} ${t.summary}`.match(/\{(\w+)\}/g) || [];
    for (const ph of placeholders) {
      const key = ph.slice(1, -1);
      assert.ok(t.options && Array.isArray(t.options[key]) && t.options[key].length > 0, `${t.id} 的占位符 {${key}} 没有选项`);
    }
  }
  assert.ok(TEMPLATES.length >= 50, '事件库应足够丰富');
});

test('事件库覆盖衣、食、喝、住、行、漱、睡、闲八类', () => {
  const labels = new Set(TEMPLATES.map((t) => t.categoryLabel));
  for (const label of ['衣', '食', '喝', '住', '行', '漱', '睡', '闲']) assert.ok(labels.has(label), `缺少分类 ${label}`);
});

test('formatDuration 输出可读的约数时长', () => {
  assert.equal(formatDuration(60 * 1000), '约 1 分钟');
  assert.equal(formatDuration(15 * 60 * 1000), '约 15 分钟');
  assert.equal(formatDuration(60 * 60 * 1000), '约 1 小时');
  assert.equal(formatDuration(90 * 60 * 1000), '约 1 小时 30 分钟');
  assert.equal(formatDuration(8 * 60 * 60 * 1000 + 30 * 1000), '约 8 小时');
});

test('periodOf 划分四个时段', () => {
  assert.equal(periodOf(MORNING), 'morning');
  assert.equal(periodOf(AFTERNOON), 'afternoon');
  assert.equal(periodOf(EVENING), 'evening');
  assert.equal(periodOf(NIGHT), 'night');
  assert.equal(periodOf(new Date(2026, 5, 1, 3, 0, 0)), 'night');
  assert.equal(periodOf(new Date(2026, 5, 1, 5, 0, 0)), 'morning');
});

test('generateEvent：随机数取 0 / 接近 1 时对应模板池的首尾，时长落在范围内', () => {
  const pool = templatesForPeriod('morning');
  const first = generateEvent({ random: () => 0, date: MORNING, uuid: () => 'evt-1' });
  assert.equal(first.templateId, pool[0].id);
  assert.equal(first.minutes, pool[0].minutes[0]);
  assert.equal(first.durationMs, pool[0].minutes[0] * 60 * 1000);
  assert.equal(first.id, 'evt-1');
  assert.equal(first.durationLabel, formatDuration(first.durationMs));

  const last = generateEvent({ random: () => 0.999999, date: MORNING });
  assert.equal(last.templateId, pool[pool.length - 1].id);
  assert.equal(last.minutes, pool[pool.length - 1].minutes[1]);
  assert.ok(!/[{}]/.test(last.title) && !/[{}]/.test(last.summary), '占位符应全部替换');
});

test('generateEvent：避开上一次的模板；只剩一个模板时才允许重复', () => {
  const pool = templatesForPeriod('morning');
  const avoid = pool[0].id;
  for (const r of [0, 0.25, 0.5, 0.75, 0.999999]) {
    const ev = generateEvent({ random: () => r, date: MORNING, avoidTemplateId: avoid });
    assert.notEqual(ev.templateId, avoid);
    assert.ok(pool.some((t) => t.id === ev.templateId));
  }
  const custom = generateEvent({ random: () => 0, date: MORNING, avoidTemplateId: 'not-exist-id' });
  assert.equal(custom.templateId, pool[0].id);
});

test('generateEvent：只挑当前时段允许发生的事件', () => {
  const morningOnly = TEMPLATES.filter((t) => t.periods && t.periods.every((p) => p === 'morning')).map((t) => t.id);
  assert.ok(morningOnly.length > 0);
  for (let i = 0; i < 40; i++) {
    const ev = generateEvent({ random: () => (i % 10) / 10, date: NIGHT });
    assert.ok(!morningOnly.includes(ev.templateId), `深夜不应发生只在早上做的事：${ev.title}`);
  }
});

test('generateEvent：不同随机值会得到不同的生活事件', () => {
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const ev = generateEvent({ random: () => i / 30, date: AFTERNOON });
    seen.add(ev.title);
  }
  assert.ok(seen.size >= 8, `随机性不足，只生成了 ${seen.size} 种事件`);
});
