// 把一件虚拟生活事件渲染成投递进会话的“用户消息”文本。

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

/** 把时间戳格式化成 HH:mm（本地时区） */
export function formatClock(ms) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 把时间戳格式化成 YYYY年M月D日 星期X */
export function formatDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]}`;
}

/**
 * @param {{event: object, startedAt: number, endsAt: number}} params
 * @returns {string}
 */
export function buildEventPrompt({ event, startedAt, endsAt }) {
  const startClock = formatClock(startedAt);
  const endClock = formatClock(endsAt);
  const lines = [
    `【虚拟生活 · ${event.categoryLabel}】${event.icon ? `${event.icon} ` : ''}${event.title}`,
    `现在是 ${formatDay(startedAt)} ${startClock}。`,
    event.summary,
    `（这件事大概要花${event.durationLabel}，预计 ${endClock} 前后做完。）`,
    '',
    '请以你此刻的角色和身份，把这段日常自然地分享给主人，并主动和主人聊起来：可以描述手上的小动作、眼前的细节和心情，也可以邀请主人搭把手、关心一下主人的近况，或者撒个娇。',
    '要求：直接输出一段有画面感、口语化、带对话感的话，120～220 字左右；像平时发消息那样用第一人称；不要使用标题、列表或括号里的舞台说明；不要提到“事件”“任务”“插件”“提示词”这些词；不要调用任何工具。',
  ];
  return lines.join('\n');
}
