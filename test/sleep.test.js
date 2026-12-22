import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SLEEP_SETTINGS,
  isValidClock,
  parseClockToMinutes,
  normalizeSleepSettings,
  validateSleepSettings,
  isSleeping,
  nextWakeAt,
  evaluateSleep,
  deferOutOfSleep,
} from '../lib/sleep.js';

const at = (y, mo, d, h, mi, s = 0) => new Date(y, mo - 1, d, h, mi, s, 0).getTime();
const cfg = (sleepTime, wakeTime, sleepEnabled = true) => ({ sleepEnabled, sleepTime, wakeTime });

test('时钟格式校验与分钟换算', () => {
  assert.equal(isValidClock('00:00'), true);
  assert.equal(isValidClock('23:59'), true);
  assert.equal(isValidClock('7:00'), false);
  assert.equal(isValidClock('24:00'), false);
  assert.equal(isValidClock('12:60'), false);
  assert.equal(isValidClock(''), false);
  assert.equal(isValidClock(null), false);
  assert.equal(parseClockToMinutes('23:00'), 23 * 60);
  assert.equal(parseClockToMinutes('07:05'), 7 * 60 + 5);
  assert.equal(parseClockToMinutes('bad'), null);
});

test('normalizeSleepSettings：缺失字段默认启用 23:00–07:00；损坏字段回退；相同时间回退默认', () => {
  assert.deepEqual(normalizeSleepSettings({}), { ...DEFAULT_SLEEP_SETTINGS });
  assert.deepEqual(normalizeSleepSettings(undefined), { ...DEFAULT_SLEEP_SETTINGS });
  assert.equal(DEFAULT_SLEEP_SETTINGS.sleepEnabled, true);
  assert.deepEqual(normalizeSleepSettings({ sleepEnabled: false, sleepTime: '22:30', wakeTime: '06:15' }), {
    sleepEnabled: false,
    sleepTime: '22:30',
    wakeTime: '06:15',
  });
  assert.deepEqual(normalizeSleepSettings({ sleepTime: '25:00', wakeTime: 'oops' }), { ...DEFAULT_SLEEP_SETTINGS });
  assert.deepEqual(normalizeSleepSettings({ sleepTime: '08:00', wakeTime: '08:00' }), { ...DEFAULT_SLEEP_SETTINGS });
});

test('validateSleepSettings：拒绝非法时间、相同时间与非布尔开关', () => {
  assert.doesNotThrow(() => validateSleepSettings({ sleepEnabled: true, sleepTime: '23:00', wakeTime: '07:00' }));
  assert.doesNotThrow(() => validateSleepSettings({ sleepEnabled: false, sleepTime: '13:00', wakeTime: '14:00' }));
  assert.throws(() => validateSleepSettings({ sleepEnabled: true, sleepTime: '7:00', wakeTime: '07:00' }), /睡觉时间格式/);
  assert.throws(() => validateSleepSettings({ sleepEnabled: true, sleepTime: '23:00', wakeTime: '24:00' }), /起床时间格式/);
  assert.throws(() => validateSleepSettings({ sleepEnabled: true, sleepTime: '07:00', wakeTime: '07:00' }), /不能相同/);
  assert.throws(() => validateSleepSettings({ sleepEnabled: 'yes', sleepTime: '23:00', wakeTime: '07:00' }), /布尔值/);
});

test('isSleeping：跨午夜时段 23:00–07:00 的左闭右开边界', () => {
  const c = cfg('23:00', '07:00');
  assert.equal(isSleeping(at(2026, 6, 1, 22, 59, 59), c), false);
  assert.equal(isSleeping(at(2026, 6, 1, 23, 0, 0), c), true);
  assert.equal(isSleeping(at(2026, 6, 1, 23, 30, 0), c), true);
  assert.equal(isSleeping(at(2026, 6, 2, 0, 0, 0), c), true);
  assert.equal(isSleeping(at(2026, 6, 2, 2, 30, 0), c), true);
  assert.equal(isSleeping(at(2026, 6, 2, 6, 59, 59), c), true);
  assert.equal(isSleeping(at(2026, 6, 2, 7, 0, 0), c), false);
  assert.equal(isSleeping(at(2026, 6, 2, 12, 0, 0), c), false);
});

test('isSleeping：当天内时段 13:00–14:00；关闭开关后任何时间都不算睡眠', () => {
  const c = cfg('13:00', '14:00');
  assert.equal(isSleeping(at(2026, 6, 1, 12, 59, 59), c), false);
  assert.equal(isSleeping(at(2026, 6, 1, 13, 0, 0), c), true);
  assert.equal(isSleeping(at(2026, 6, 1, 13, 59, 59), c), true);
  assert.equal(isSleeping(at(2026, 6, 1, 14, 0, 0), c), false);
  assert.equal(isSleeping(at(2026, 6, 1, 23, 30, 0), c), false);

  const off = cfg('23:00', '07:00', false);
  assert.equal(isSleeping(at(2026, 6, 2, 2, 0, 0), off), false);
  assert.equal(evaluateSleep(at(2026, 6, 2, 2, 0, 0), off).sleeping, false);
  assert.equal(evaluateSleep(at(2026, 6, 2, 2, 0, 0), off).wakeAt, null);
});

test('nextWakeAt：严格晚于当前时刻的下一个本地起床时刻', () => {
  assert.equal(nextWakeAt(at(2026, 6, 1, 23, 30), '07:00'), at(2026, 6, 2, 7, 0));
  assert.equal(nextWakeAt(at(2026, 6, 2, 1, 0), '07:00'), at(2026, 6, 2, 7, 0));
  assert.equal(nextWakeAt(at(2026, 6, 2, 6, 59, 59), '07:00'), at(2026, 6, 2, 7, 0));
  assert.equal(nextWakeAt(at(2026, 6, 2, 7, 0, 0), '07:00'), at(2026, 6, 3, 7, 0), '恰好起床时刻已算清醒，下一次是明天');
  assert.equal(nextWakeAt(at(2026, 6, 2, 12, 0), '13:30'), at(2026, 6, 2, 13, 30));
  assert.equal(nextWakeAt(at(2026, 6, 2, 15, 0), '13:30'), at(2026, 6, 3, 13, 30));
});

test('evaluateSleep：睡眠中返回本次起床时刻；清醒返回 null', () => {
  const c = cfg('23:00', '07:00');
  assert.deepEqual(evaluateSleep(at(2026, 6, 1, 22, 0), c), { enabled: true, sleeping: false, wakeAt: null });
  assert.deepEqual(evaluateSleep(at(2026, 6, 2, 2, 0), c), { enabled: true, sleeping: true, wakeAt: at(2026, 6, 2, 7, 0) });
  assert.deepEqual(evaluateSleep(at(2026, 6, 1, 23, 30), c), { enabled: true, sleeping: true, wakeAt: at(2026, 6, 2, 7, 0) });
});

test('deferOutOfSleep：落在睡眠时段内的计划顺延到该次起床时刻，其余原样返回', () => {
  const c = cfg('23:00', '07:00');
  assert.equal(deferOutOfSleep(at(2026, 6, 1, 23, 20), c), at(2026, 6, 2, 7, 0));
  assert.equal(deferOutOfSleep(at(2026, 6, 2, 6, 30), c), at(2026, 6, 2, 7, 0));
  assert.equal(deferOutOfSleep(at(2026, 6, 2, 7, 0), c), at(2026, 6, 2, 7, 0), '起床时刻本身不清醒顺延');
  assert.equal(deferOutOfSleep(at(2026, 6, 1, 22, 59), c), at(2026, 6, 1, 22, 59));
  assert.equal(deferOutOfSleep(at(2026, 6, 2, 7, 1), c), at(2026, 6, 2, 7, 1));
  assert.equal(deferOutOfSleep(null, c), null);
  const off = cfg('23:00', '07:00', false);
  assert.equal(deferOutOfSleep(at(2026, 6, 1, 23, 20), off), at(2026, 6, 1, 23, 20));
});
