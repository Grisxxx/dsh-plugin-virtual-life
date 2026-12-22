// 虚拟生活的 HTTP API（挂在 DSH webServer 上，沿用宿主默认的登录鉴权）。
// 路由前缀：/dsh-virtual-life/api
//   GET  /state     读取循环状态 + 工作区列表
//   POST /settings  保存设置 { workspaceId?, sessionMode?, sleepEnabled?, sleepTime?, wakeTime? }
//   POST /trigger   立即触发一件事件（即使处于暂停也触发一次）
//   POST /pause     暂停自动循环
//   POST /resume    继续自动循环
import { isValidClock } from './sleep.js';

const MAX_BODY_BYTES = 64 * 1024;

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new Error('请求体过大');
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('请求体不是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('请求体必须是 JSON 对象');
  return parsed;
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * @param {object} deps
 * @param {import('./engine.js').VirtualLifeEngine} deps.engine
 * @param {() => Array<{id: string, title?: string, path?: string}>} deps.getWorkspaces
 * @param {string} [deps.apiPrefix]
 */
export function createApiHandler({ engine, getWorkspaces, apiPrefix = '/dsh-virtual-life/api' }) {
  function fullSnapshot() {
    const workspaces = (getWorkspaces() || []).map((w) => ({
      id: String(w.id),
      title: typeof w.title === 'string' ? w.title : '',
      path: typeof w.path === 'string' ? w.path : '',
    }));
    return {
      ok: true,
      state: engine.getSnapshot(),
      workspaces,
      defaultWorkspaceId: workspaces.length > 0 ? workspaces[0].id : '',
    };
  }

  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      let sub = url.pathname.startsWith(apiPrefix) ? url.pathname.slice(apiPrefix.length) : url.pathname;
      if (sub === '' || sub === '/') sub = '/state';
      const method = String(req.method || 'GET').toUpperCase();

      if (method === 'GET' && sub === '/state') {
        sendJson(res, 200, fullSnapshot());
        return;
      }

      // 先判路由是否存在，再判方法是否允许：未知路径一律 404，已知路径方法不对才是 405。
      const POST_ROUTES = new Set(['/settings', '/trigger', '/pause', '/resume']);
      const isKnownRoute = sub === '/state' || POST_ROUTES.has(sub);
      if (!isKnownRoute) {
        sendJson(res, 404, { ok: false, error: '未知接口' });
        return;
      }
      if (sub === '/state') {
        // /state 只读；GET 在上面已经处理，走到这里说明用了别的方法
        sendJson(res, 405, { ok: false, error: '/state 只支持 GET' });
        return;
      }
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '不支持的请求方法' });
        return;
      }

      if (sub === '/settings') {
        const body = await readJsonBody(req);
        const patch = {};
        if (Object.prototype.hasOwnProperty.call(body, 'workspaceId')) {
          const wid = body.workspaceId == null ? '' : String(body.workspaceId);
          if (wid !== '') {
            const exists = (getWorkspaces() || []).some((w) => String(w.id) === wid);
            if (!exists) {
              sendJson(res, 400, { ok: false, error: '所选工作区不存在，请刷新后重试' });
              return;
            }
          }
          patch.workspaceId = wid;
        }
        if (Object.prototype.hasOwnProperty.call(body, 'sessionMode')) {
          if (body.sessionMode !== 'reuse' && body.sessionMode !== 'new') {
            sendJson(res, 400, { ok: false, error: 'sessionMode 只能是 reuse 或 new' });
            return;
          }
          patch.sessionMode = body.sessionMode;
        }
        // 作息（睡眠时段）设置
        let sleepTouched = false;
        if (Object.prototype.hasOwnProperty.call(body, 'sleepEnabled')) {
          if (typeof body.sleepEnabled !== 'boolean') {
            sendJson(res, 400, { ok: false, error: 'sleepEnabled 必须是布尔值' });
            return;
          }
          patch.sleepEnabled = body.sleepEnabled;
          sleepTouched = true;
        }
        if (Object.prototype.hasOwnProperty.call(body, 'sleepTime')) {
          const v = typeof body.sleepTime === 'string' ? body.sleepTime.trim() : body.sleepTime;
          if (!isValidClock(v)) {
            sendJson(res, 400, { ok: false, error: '睡觉时间格式应为 HH:mm（例如 23:00）' });
            return;
          }
          patch.sleepTime = v;
          sleepTouched = true;
        }
        if (Object.prototype.hasOwnProperty.call(body, 'wakeTime')) {
          const v = typeof body.wakeTime === 'string' ? body.wakeTime.trim() : body.wakeTime;
          if (!isValidClock(v)) {
            sendJson(res, 400, { ok: false, error: '起床时间格式应为 HH:mm（例如 07:00）' });
            return;
          }
          patch.wakeTime = v;
          sleepTouched = true;
        }
        if (sleepTouched) {
          const merged = { ...engine.getSnapshot().settings, ...patch };
          if (merged.sleepTime === merged.wakeTime) {
            sendJson(res, 400, { ok: false, error: '睡觉时间和起床时间不能相同' });
            return;
          }
        }
        engine.updateSettings(patch);
        sendJson(res, 200, fullSnapshot());
        return;
      }

      if (sub === '/trigger') {
        await readJsonBody(req);
        const result = await engine.triggerEvent('manual', { force: true });
        sendJson(res, 200, { ...fullSnapshot(), result });
        return;
      }

      if (sub === '/pause') {
        await readJsonBody(req);
        engine.pause();
        sendJson(res, 200, fullSnapshot());
        return;
      }

      if (sub === '/resume') {
        await readJsonBody(req);
        await engine.resume();
        sendJson(res, 200, fullSnapshot());
        return;
      }

      sendJson(res, 404, { ok: false, error: '未知接口' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
    }
  };
}
