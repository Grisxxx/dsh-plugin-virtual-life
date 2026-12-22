// 作息（睡眠时段）工具：全部按运行机器的本地时钟计算，与现实时间同步。
//
// 规则：
//  · 睡觉时间 sleepTime 到起床时间 wakeTime（左闭右开）之间是睡眠时段，不触发自动事件；
//  · 支持跨午夜（如 23:00 → 次日 07:00）与当天内（如 13:00 → 14:00）两种区间；
//  · 睡觉时间与起床时间相同视为无效（保存时拒绝；读取到损坏数据时回退默认值）；
//  · 落在睡眠时段内的计划时间统一顺延到该次睡眠结束的起床时刻。

/** 默认作息：23:00 睡觉，次日 07:00 起床，默认启用 */
export const DEFAULT_SLEEP_SETTINGS = Object.freeze({
  sleepEnabled: true,
  sleepTime: '23:00',
  wakeTime: '07:00',
});

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 是否是合法的 HH:mm（24 小时制，两位小时与分钟） */
export function isValidClock(value) {
  return typeof value === 'string' && CLOCK_RE.test(value);
}

/** 把 HH:mm 转成当天的分钟数（0～1439），非法返回 null */
export function parseClockToMinutes(value) {
  if (!isValidClock(value)) return null;
  const m = CLOCK_RE.exec(value);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 把（可能缺失 / 损坏的）作息字段规整为完整设置；缺失时启用默认作息 */
export function normalizeSleepSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  let sleepTime = isValidClock(s.sleepTime) ? s.sleepTime : DEFAULT_SLEEP_SETTINGS.sleepTime;
  let wakeTime = isValidClock(s.wakeTime) ? s.wakeTime : DEFAULT_SLEEP_SETTINGS.wakeTime;
  if (sleepTime === wakeTime) {
    sleepTime = DEFAULT_SLEEP_SETTINGS.sleepTime;
    wakeTime = DEFAULT_SLEEP_SETTINGS.wakeTime;
  }
  return {
    sleepEnabled: s.sleepEnabled !== false,
    sleepTime,
    wakeTime,
  };
}

/**
 * 校验即将生效的作息设置（保存用）。非法时抛出带中文说明的 Error。
 * @param {{sleepEnabled?: boolean, sleepTime?: string, wakeTime?: string}} next
 */
export function validateSleepSettings(next) {
  const s = next && typeof next === 'object' ? next : {};
  if (typeof s.sleepEnabled !== 'boolean') throw new Error('sleepEnabled 必须是布尔值');
  if (!isValidClock(s.sleepTime)) throw new Error('睡觉时间格式应为 HH:mm（例如 23:00）');
  if (!isValidClock(s.wakeTime)) throw new Error('起床时间格式应为 HH:mm（例如 07:00）');
  if (s.sleepTime === s.wakeTime) throw new Error('睡觉时间和起床时间不能相同');
}

/** 当前时刻是否处于睡眠时段 */
export function isSleeping(nowMs, settings) {
  const cfg = settings && typeof settings === 'object' ? settings : {};
  if (cfg.sleepEnabled === false) return false;
  const s = parseClockToMinutes(cfg.sleepTime);
  const w = parseClockToMinutes(cfg.wakeTime);
  if (s === null || w === null || s === w) return false;
  const d = new Date(nowMs);
  const m = d.getHours() * 60 + d.getMinutes();
  if (s < w) return m >= s && m < w; // 当天内：例如 13:00 → 14:00
  return m >= s || m < w; // 跨午夜：例如 23:00 → 次日 07:00
}

/**
 * 严格晚于 nowMs 的下一个起床时刻（本地时间）。
 * 按本地日历日推进（setDate），跨夏令时也不会偏移。
 */
export function nextWakeAt(nowMs, wakeTime) {
  const w = parseClockToMinutes(wakeTime);
  if (w === null) return nowMs;
  const d = new Date(nowMs);
  const candidate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(w / 60), w % 60, 0, 0);
  if (candidate.getTime() <= nowMs) candidate.setDate(candidate.getDate() + 1);
  return candidate.getTime();
}

/**
 * 评估 nowMs 时刻的睡眠状态。
 * @returns {{enabled: boolean, sleeping: boolean, wakeAt: number|null}}
 */
export function evaluateSleep(nowMs, settings) {
  const cfg = settings && typeof settings === 'object' ? settings : {};
  if (cfg.sleepEnabled === false) return { enabled: false, sleeping: false, wakeAt: null };
  if (!isSleeping(nowMs, cfg)) return { enabled: true, sleeping: false, wakeAt: null };
  return { enabled: true, sleeping: true, wakeAt: nextWakeAt(nowMs, cfg.wakeTime) };
}

/**
 * 把计划时间 candidateMs 挪出睡眠时段：若它恰好落在某个睡眠时段内，返回该次睡眠结束的起床时刻；否则原样返回。
 * （此刻是清醒还是睡眠不影响判断，只看 candidateMs 本身落在哪里。）
 */
export function deferOutOfSleep(candidateMs, settings) {
  if (candidateMs == null) return candidateMs;
  if (!isSleeping(candidateMs, settings)) return candidateMs;
  return nextWakeAt(candidateMs, settings.wakeTime);
}
