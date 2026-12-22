// dsh-plugin-virtual-life —— 客户端入口（设置页「虚拟生活」面板 + 插件配置页）
window.__ModuleLoader__.load({
  id: "dsh-plugin-virtual-life",
  factory: (() => {
    const __VL_BOOT__ = {
      scriptSrc: (document.currentScript && document.currentScript.src) || "",
      baseURI: document.baseURI || "",
      href: location.href || "",
      scripts: Array.prototype.map.call(document.scripts || [], function (s) { return s.src || ""; }),
    };
    return (require) => {
      var module = { exports: {} };
      var exports = module.exports;

      var React = require("react");
      var h = React.createElement;
      var useState = React.useState;
      var useEffect = React.useEffect;
      var useRef = React.useRef;
      var useCallback = React.useCallback;

      // ───────────────────────── 路径与请求 ─────────────────────────

      function detectAppBase() {
        var boot = __VL_BOOT__;
        function fromSrc(src) {
          if (!src) return null;
          try {
            var p = new URL(src, boot.href || undefined).pathname;
            var m = /^(.*?)\/plugins\//.exec(p);
            return m ? m[1].replace(/\/+$/, "") : null;
          } catch (e) { return null; }
        }
        var b = fromSrc(boot.scriptSrc);
        if (b !== null) return b;
        for (var i = 0; i < boot.scripts.length; i++) {
          var r = fromSrc(boot.scripts[i]);
          if (r !== null) return r;
        }
        try {
          var p = new URL(boot.baseURI).pathname;
          if (p.endsWith("/")) p = p.slice(0, -1);
          return p;
        } catch (e) { return ""; }
      }

      var APP_BASE = detectAppBase();

      function absAppPath(u) {
        if (typeof u !== "string" || u.charAt(0) !== "/" || u.charAt(1) === "/" || u.charAt(1) === "\\") return u;
        if (APP_BASE && u !== APP_BASE && u.indexOf(APP_BASE + "/") !== 0) return APP_BASE + u;
        return u;
      }

      var API = "/dsh-virtual-life/api";

      async function requestJson(path, options) {
        var init = Object.assign({ headers: { Accept: "application/json" } }, options || {});
        var res = await fetch(absAppPath(API + path), init);
        var data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        if (!res.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ("请求失败（HTTP " + res.status + "）"));
        }
        return data;
      }

      function getState() { return requestJson("/state", { cache: "no-store" }); }

      function postJson(path, body) {
        return requestJson(path, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(body || {}),
        });
      }

      // ───────────────────────── 格式化 ─────────────────────────

      function pad2(n) { return n < 10 ? "0" + n : "" + n; }
      function fmtClock(ms) { var d = new Date(ms); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
      function fmtDateTime(ms) { var d = new Date(ms); return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + fmtClock(ms); }
      function fmtCountdown(ms) {
        ms = Math.max(0, ms);
        var totalSec = Math.ceil(ms / 1000);
        if (totalSec < 60) return totalSec + " 秒";
        var m = Math.floor(totalSec / 60);
        var s = totalSec % 60;
        if (m < 60) return s ? (m + " 分 " + s + " 秒") : (m + " 分钟");
        var hr = Math.floor(m / 60);
        var mm = m % 60;
        return mm ? (hr + " 小时 " + mm + " 分钟") : (hr + " 小时");
      }
      var DEFAULT_SLEEP = { sleepEnabled: true, sleepTime: "23:00", wakeTime: "07:00" };
      function sleepFromSettings(s) {
        var st = s || {};
        return {
          sleepEnabled: st.sleepEnabled !== false,
          sleepTime: st.sleepTime || DEFAULT_SLEEP.sleepTime,
          wakeTime: st.wakeTime || DEFAULT_SLEEP.wakeTime,
        };
      }

      // ───────────────────────── 样式 ─────────────────────────

      var BORDER = "1px solid rgba(128,128,128,0.28)";
      var S = {
        wrap: { display: "flex", flexDirection: "column", gap: 14, color: "inherit", fontSize: 14, lineHeight: 1.65, maxWidth: 780, paddingBottom: 8 },
        card: { border: BORDER, borderRadius: 14, padding: "16px 18px", background: "rgba(128,128,128,0.06)" },
        cardTitle: { fontWeight: 600, fontSize: 15, marginBottom: 10 },
        select: { width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: 9, border: BORDER, background: "rgba(128,128,128,0.10)", color: "inherit", fontSize: 14, colorScheme: "light dark" },
        hint: { marginTop: 8, fontSize: 12.5, opacity: 0.68, lineHeight: 1.6 },
        errBox: { border: "1px solid rgba(229,83,75,0.5)", background: "rgba(229,83,75,0.10)", color: "#e5534b", borderRadius: 10, padding: "10px 12px", fontSize: 13 },
        err: { marginTop: 8, color: "#e5534b", fontSize: 13 },
        warn: { marginTop: 8, color: "#d29922", fontSize: 13 },
        ok: { marginTop: 8, color: "#3fb950", fontSize: 13 },
        row: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
        dot: { width: 8, height: 8, borderRadius: "50%", display: "inline-block", flex: "0 0 auto" },
        statusText: { fontWeight: 600, fontSize: 14.5 },
        event: { marginTop: 12, padding: "12px 14px", borderRadius: 10, background: "rgba(128,128,128,0.09)", border: BORDER },
        eventHead: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
        eventTitle: { fontWeight: 600, fontSize: 14.5, flex: "1 1 auto" },
        eventTime: { fontSize: 12.5, opacity: 0.65, fontVariantNumeric: "tabular-nums" },
        eventSummary: { marginTop: 6, fontSize: 13.5, opacity: 0.88 },
        eventMeta: { marginTop: 8, fontSize: 12.5, opacity: 0.72 },
        pill: { display: "inline-block", padding: "1px 9px", borderRadius: 999, background: "rgba(128,128,128,0.20)", fontSize: 12, lineHeight: 1.7, flex: "0 0 auto" },
        statsRow: { marginTop: 10, fontSize: 12.5, opacity: 0.65 },
        btnRow: { display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14, alignItems: "center" },
        btnPrimary: { padding: "8px 16px", borderRadius: 9, border: "1px solid transparent", background: "#4d6bfe", color: "#fff", fontSize: 13.5, fontWeight: 600, cursor: "pointer" },
        btn: { padding: "8px 14px", borderRadius: 9, border: BORDER, background: "rgba(128,128,128,0.10)", color: "inherit", fontSize: 13.5, cursor: "pointer" },
        linkBtn: { border: "none", background: "transparent", color: "inherit", textDecoration: "underline", cursor: "pointer", padding: 0, font: "inherit" },
        historyList: { display: "flex", flexDirection: "column", gap: 8 },
        historyItem: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13 },
        historyTitle: { flex: "1 1 auto", minWidth: 160 },
        historyMeta: { fontSize: 12, opacity: 0.62, fontVariantNumeric: "tabular-nums" },
        loading: { padding: "18px 4px", fontSize: 13.5, opacity: 0.7 },
      };

      // ───────────────────────── 面板组件 ─────────────────────────

      function VirtualLifePanel() {
        var dataPair = useState(null);
        var data = dataPair[0];
        var setData = dataPair[1];
        var loadErrorPair = useState("");
        var loadError = loadErrorPair[0];
        var setLoadError = loadErrorPair[1];
        var actionErrorPair = useState("");
        var actionError = actionErrorPair[0];
        var setActionError = actionErrorPair[1];
        var noticePair = useState("");
        var notice = noticePair[0];
        var setNotice = noticePair[1];
        var busyPair = useState("");
        var busy = busyPair[0];
        var setBusy = busyPair[1];
        var offsetPair = useState(0);
        var clockOffset = offsetPair[0];
        var setClockOffset = offsetPair[1];
        var tickPair = useState(0);
        var setTick = tickPair[1];
        var sleepPair = useState(null);
        var sleepDraft = sleepPair[0];
        var setSleepDraft = sleepPair[1];
        var sleepDirtyRef = useRef(false);
        var aliveRef = useRef(true);

        var refresh = useCallback(function () {
          return getState().then(function (d) {
            if (!aliveRef.current) return;
            setData(d);
            setLoadError("");
            setClockOffset(d && d.state && typeof d.state.serverNow === "number" ? d.state.serverNow - Date.now() : 0);
            if (!sleepDirtyRef.current) {
              var nextSleep = sleepFromSettings(d && d.state && d.state.settings);
              setSleepDraft(function (prev) {
                if (prev && prev.sleepEnabled === nextSleep.sleepEnabled && prev.sleepTime === nextSleep.sleepTime && prev.wakeTime === nextSleep.wakeTime) return prev;
                return nextSleep;
              });
            }
          }).catch(function (e) {
            if (aliveRef.current) setLoadError(e && e.message ? e.message : String(e));
          });
        }, []);

        useEffect(function () {
          aliveRef.current = true;
          refresh();
          var poll = setInterval(function () { refresh(); }, 8000);
          var ticker = setInterval(function () { setTick(function (n) { return n + 1; }); }, 1000);
          return function () {
            aliveRef.current = false;
            clearInterval(poll);
            clearInterval(ticker);
          };
        }, [refresh]);

        if (!data) {
          if (!loadError) return h("div", { style: S.loading }, "正在读取虚拟生活状态…");
          return h("div", { style: S.wrap },
            h("div", { style: S.errBox },
              "读取状态失败：" + loadError + " ",
              h("button", { type: "button", style: S.linkBtn, onClick: function () { refresh(); } }, "重试")
            )
          );
        }

        var state = data.state || {};
        var workspaces = data.workspaces || [];
        var settings = state.settings || { workspaceId: "", sessionMode: "reuse", sleepEnabled: true, sleepTime: "23:00", wakeTime: "07:00" };
        var effectiveNow = Date.now() + clockOffset;
        var hasNext = typeof state.nextDueAt === "number";
        var remaining = hasNext ? state.nextDueAt - effectiveNow : null;
        var paused = !!state.paused;
        var sleeping = !!state.sleeping;
        var shownSleep = sleepDraft || sleepFromSettings(settings);
        var sleepDirty = !!sleepDirtyRef.current;
        var current = state.current || null;
        var stats = state.stats || { totalEvents: 0, delivered: 0, failed: 0 };
        var history = Array.isArray(state.history) ? state.history : [];
        var disabled = !!busy;

        function workspaceName(id) {
          if (!id) return "—";
          for (var i = 0; i < workspaces.length; i++) {
            if (workspaces[i].id === id) return workspaces[i].title || workspaces[i].path || workspaces[i].id;
          }
          return id;
        }

        var hasSelectedWorkspace = !settings.workspaceId || workspaces.some(function (w) { return w.id === settings.workspaceId; });

        // ── 操作 ──
        function saveSettings(body, doneText) {
          if (disabled) return;
          setBusy("settings");
          setNotice("");
          setActionError("");
          postJson("/settings", body).then(function (d) {
            if (!aliveRef.current) return;
            setData(d);
            setNotice(doneText);
            setClockOffset(d && d.state && typeof d.state.serverNow === "number" ? d.state.serverNow - Date.now() : 0);
          }).catch(function (e) {
            if (aliveRef.current) setActionError(e && e.message ? e.message : String(e));
          }).then(function () {
            if (aliveRef.current) setBusy("");
          });
        }

        function onWorkspaceChange(e) {
          saveSettings({ workspaceId: e.target.value }, "已保存。下一件虚拟生活事件会发生在所选工作区。");
        }

        function onModeChange(e) {
          saveSettings({ sessionMode: e.target.value }, "已保存会话方式。");
        }

        function updateSleepDraft(patch) {
          sleepDirtyRef.current = true;
          setSleepDraft(function (prev) {
            var base = prev || sleepFromSettings(settings);
            return Object.assign({}, base, patch);
          });
          setNotice("");
          setActionError("");
        }

        function undoSleepDraft() {
          sleepDirtyRef.current = false;
          setSleepDraft(sleepFromSettings(settings));
          setActionError("");
        }

        function onSaveSleep() {
          if (disabled) return;
          var draft = shownSleep;
          if (!draft.sleepTime || !draft.wakeTime) {
            setActionError("请填写完整的睡觉时间和起床时间。");
            return;
          }
          if (draft.sleepTime === draft.wakeTime) {
            setActionError("睡觉时间和起床时间不能相同。");
            return;
          }
          setBusy("sleep");
          setNotice("");
          setActionError("");
          postJson("/settings", { sleepEnabled: !!draft.sleepEnabled, sleepTime: draft.sleepTime, wakeTime: draft.wakeTime }).then(function (d) {
            if (!aliveRef.current) return;
            setData(d);
            setClockOffset(d && d.state && typeof d.state.serverNow === "number" ? d.state.serverNow - Date.now() : 0);
            sleepDirtyRef.current = false;
            var saved = sleepFromSettings(d && d.state && d.state.settings);
            setSleepDraft(saved);
            setNotice(saved.sleepEnabled
              ? ("已保存作息时间：每天 " + saved.sleepTime + " 睡觉，" + saved.wakeTime + " 起床；睡觉期间不会触发自动事件，起床后自动继续。")
              : "已保存：睡眠时段已关闭，全天都可以触发自动事件。");
          }).catch(function (e) {
            if (aliveRef.current) setActionError(e && e.message ? e.message : String(e));
          }).then(function () {
            if (aliveRef.current) setBusy("");
          });
        }

        function onTrigger() {
          if (disabled) return;
          setBusy("trigger");
          setNotice("");
          setActionError("");
          postJson("/trigger", {}).then(function (d) {
            if (!aliveRef.current) return;
            setData(d);
            setClockOffset(d && d.state && typeof d.state.serverNow === "number" ? d.state.serverNow - Date.now() : 0);
            if (d.result && d.result.ok === false) {
              setActionError("事件投递失败：" + ((d.result.event && d.result.event.error) || "未知错误"));
            } else if (d.result && d.result.skipped) {
              setActionError("这次没有触发：" + (d.result.reason || "已跳过"));
            } else {
              setNotice("已触发一件新的生活事件，正在会话里发生…");
            }
          }).catch(function (e) {
            if (aliveRef.current) setActionError(e && e.message ? e.message : String(e));
          }).then(function () {
            if (aliveRef.current) setBusy("");
          });
        }

        function onTogglePause() {
          if (disabled) return;
          var action = paused ? "resume" : "pause";
          setBusy(action);
          setNotice("");
          setActionError("");
          postJson("/" + action, {}).then(function (d) {
            if (!aliveRef.current) return;
            setData(d);
            setClockOffset(d && d.state && typeof d.state.serverNow === "number" ? d.state.serverNow - Date.now() : 0);
            setNotice(action === "pause" ? "已暂停自动循环。" : "已继续，按计划触发下一件事。");
          }).catch(function (e) {
            if (aliveRef.current) setActionError(e && e.message ? e.message : String(e));
          }).then(function () {
            if (aliveRef.current) setBusy("");
          });
        }

        // ── 状态文案 ──
        var dotColor = paused ? "#d29922" : sleeping ? "#7c8cff" : "#3fb950";
        var statusText;
        if (paused) {
          statusText = "已暂停" + (remaining !== null && remaining > 0 ? " · 距离下次事件还有 " + fmtCountdown(remaining) : "");
        } else if (sleeping) {
          statusText = "睡眠中（" + settings.sleepTime + " – " + settings.wakeTime + "）· 起床后自动开启"
            + (remaining !== null && remaining > 0 ? "（约 " + fmtCountdown(remaining) + " 后，" + fmtClock(state.nextDueAt) + "）" : "");
        } else if (remaining === null) {
          statusText = "正在准备下一件事…";
        } else if (remaining <= 0) {
          statusText = "即将触发下一件事…";
        } else {
          statusText = "下一次事件：约 " + fmtCountdown(remaining) + " 后（" + fmtClock(state.nextDueAt) + "）";
        }

        // ── 当前 / 上一件事件 ──
        var currentBlock = null;
        if (current) {
          var meta;
          if (current.status === "delivered") {
            meta = "✅ 已送达「" + workspaceName(current.workspaceId) + "」的会话 · " + current.durationLabel + "完成";
          } else if (current.status === "failed") {
            meta = "⚠️ 投递失败：" + (current.error || "未知错误");
          } else {
            meta = "⏳ 正在投递到会话…";
          }
          currentBlock = h("div", { style: S.event },
            h("div", { style: S.eventHead },
              h("span", { style: S.pill }, (current.icon ? current.icon + " " : "") + current.categoryLabel),
              h("span", { style: S.eventTitle }, current.title),
              h("span", { style: S.eventTime }, fmtClock(current.startedAt) + " – " + fmtClock(current.endsAt))
            ),
            h("div", { style: S.eventSummary }, current.summary),
            h("div", { style: S.eventMeta }, meta)
          );
        }

        // ── 工作区选项 ──
        var defaultLabel = workspaces.length
          ? "默认工作区（" + (workspaces[0].title || workspaces[0].path || workspaces[0].id) + "）"
          : "默认工作区（暂无可用工作区）";
        var workspaceOptions = [h("option", { key: "__default__", value: "" }, defaultLabel)];
        workspaces.forEach(function (w) {
          workspaceOptions.push(h("option", { key: w.id, value: w.id }, (w.title || "未命名工作区") + (w.path ? "  —  " + w.path : "")));
        });
        if (!hasSelectedWorkspace) {
          workspaceOptions.push(h("option", { key: settings.workspaceId, value: settings.workspaceId }, "（已不存在）" + settings.workspaceId));
        }

        // ── 历史 ──
        var historyBlock = history.length === 0
          ? h("div", { style: S.hint }, "还没有历史记录，第一件生活小事发生后会出现在这里。")
          : h("div", { style: S.historyList }, history.slice(0, 8).map(function (item, idx) {
              return h("div", { key: item.id || ("h" + idx), style: S.historyItem },
                h("span", { style: S.pill }, (item.icon ? item.icon + " " : "") + (item.categoryLabel || "事")),
                h("span", { style: S.historyTitle }, item.title || "（未命名事件）"),
                h("span", { style: S.historyMeta },
                  fmtDateTime(item.startedAt) + " · " + (item.durationLabel || "") + (item.status === "delivered" ? " · 已送达" : item.status === "failed" ? " · 失败" : "")
                )
              );
            }));

        return h("div", { style: S.wrap },

          // 卡片一：工作区归属
          h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "事件发生时的会话工作区"),
            h("select", {
              style: S.select,
              value: hasSelectedWorkspace ? (settings.workspaceId || "") : settings.workspaceId,
              disabled: disabled,
              onChange: onWorkspaceChange,
              "aria-label": "虚拟生活事件会话归属工作区",
            }, workspaceOptions),
            h("div", { style: S.hint },
              "虚拟生活事件发生时，会在所选工作区里复用或新建「虚拟生活」会话。修改后从下一件事开始生效：若当前会话属于别的工作区，下一件事会在新工作区里开启一个新会话。"
            ),
            workspaces.length === 0 ? h("div", { style: S.warn }, "还没有可用的工作区，请先在工作区页面创建一个，否则事件无法投递。") : null
          ),

          // 卡片二：会话方式
          h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "会话方式"),
            h("select", {
              style: S.select,
              value: settings.sessionMode || "reuse",
              disabled: disabled,
              onChange: onModeChange,
              "aria-label": "虚拟生活会话方式",
            },
              h("option", { value: "reuse" }, "复用同一个「虚拟生活」会话（连续聊天，有上下文）"),
              h("option", { value: "new" }, "每件事都新建一个会话（标题带上事件名）")
            ),
            h("div", { style: S.hint }, "默认复用同一个会话；这样事件之间能接着聊。选择「每件事都新建」则每次事件都另开一个新会话。")
          ),

          // 卡片三：睡眠时段（与现实时间同步）
          h("div", { style: S.card },
            h("div", { style: Object.assign({}, S.row, { justifyContent: "space-between" }) },
              h("div", { style: Object.assign({}, S.cardTitle, { marginBottom: 0 }) }, "睡眠时段（与现实时间同步）"),
              h("label", { style: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, cursor: disabled ? "default" : "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!shownSleep.sleepEnabled,
                  disabled: disabled,
                  onChange: function (e) { updateSleepDraft({ sleepEnabled: !!e.target.checked }); },
                  "aria-label": "启用睡眠时段",
                }),
                "启用睡眠时段"
              )
            ),
            h("div", { style: Object.assign({}, S.row, { marginTop: 12, alignItems: "flex-end", flexWrap: "wrap", opacity: shownSleep.sleepEnabled ? 1 : 0.55 }) },
              h("label", { style: { display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, flex: "1 1 150px", minWidth: 130 } },
                "睡觉时间",
                h("input", {
                  type: "time",
                  value: shownSleep.sleepTime,
                  disabled: disabled || !shownSleep.sleepEnabled,
                  onChange: function (e) { updateSleepDraft({ sleepTime: e.target.value }); },
                  style: Object.assign({}, S.select, { padding: "8px 10px" }),
                  "aria-label": "睡觉时间",
                })
              ),
              h("label", { style: { display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, flex: "1 1 150px", minWidth: 130 } },
                "起床时间",
                h("input", {
                  type: "time",
                  value: shownSleep.wakeTime,
                  disabled: disabled || !shownSleep.sleepEnabled,
                  onChange: function (e) { updateSleepDraft({ wakeTime: e.target.value }); },
                  style: Object.assign({}, S.select, { padding: "8px 10px" }),
                  "aria-label": "起床时间",
                })
              )
            ),
            h("div", { style: S.hint },
              "按这台电脑的本地时间计算（支持跨午夜，例如 23:00 睡觉、次日 07:00 起床）。从睡觉时间起、到起床时间之前，不会触发自动事件；到起床时间自动恢复循环。如果算出来的下一次触发时间落在睡眠时段里，会顺延到起床时发生。手动「立即触发一次」不受睡眠时段限制。"
            ),
            sleepDirty ? h("div", { style: S.warn }, "作息时间有未保存的修改。") : null,
            h("div", { style: Object.assign({}, S.btnRow, { marginTop: 10 }) },
              h("button", {
                type: "button",
                style: Object.assign({}, S.btnPrimary, { opacity: (disabled || !sleepDirty) ? 0.55 : 1, cursor: (disabled || !sleepDirty) ? "default" : "pointer" }),
                disabled: disabled || !sleepDirty,
                onClick: onSaveSleep,
              }, busy === "sleep" ? "保存中…" : "保存作息时间"),
              sleepDirty ? h("button", {
                type: "button",
                style: Object.assign({}, S.btn, { opacity: disabled ? 0.6 : 1 }),
                disabled: disabled,
                onClick: undoSleepDraft,
              }, "撤销修改") : null
            )
          ),

          // 卡片四：循环状态
          h("div", { style: S.card },
            h("div", { style: S.row },
              h("span", { style: Object.assign({}, S.dot, { background: dotColor }) }),
              h("span", { style: S.statusText }, statusText)
            ),
            currentBlock,
            h("div", { style: S.statsRow },
              "已发生 " + (stats.totalEvents || 0) + " 件 · 已送达 " + (stats.delivered || 0) + " 件" + ((stats.failed || 0) > 0 ? " · 失败 " + stats.failed + " 件" : "")
            ),
            state.lastError ? h("div", { style: S.err }, "最近一次错误：" + (state.lastError.message || "未知错误") + (state.lastError.at ? "（" + fmtDateTime(state.lastError.at) + "）" : "")) : null,
            state.lastWarning ? h("div", { style: S.warn }, "提示：" + state.lastWarning) : null,
            actionError ? h("div", { style: S.err }, actionError) : null,
            notice ? h("div", { style: S.ok }, notice) : null,
            h("div", { style: S.btnRow },
              h("button", {
                type: "button",
                style: Object.assign({}, S.btnPrimary, { opacity: disabled ? 0.6 : 1, cursor: disabled ? "default" : "pointer" }),
                disabled: disabled,
                onClick: onTrigger,
              }, busy === "trigger" ? "触发中…" : "立即触发一次"),
              h("button", {
                type: "button",
                style: Object.assign({}, S.btn, { opacity: disabled ? 0.6 : 1, cursor: disabled ? "default" : "pointer" }),
                disabled: disabled,
                onClick: onTogglePause,
              }, busy === "pause" ? "暂停中…" : busy === "resume" ? "继续中…" : (paused ? "继续循环" : "暂停循环")),
              h("button", {
                type: "button",
                style: Object.assign({}, S.btn, { opacity: disabled ? 0.6 : 1, cursor: disabled ? "default" : "pointer" }),
                disabled: disabled,
                onClick: function () { setActionError(""); refresh(); },
              }, "刷新状态")
            ),
            h("div", { style: S.hint }, "规则：初次启动会立刻发生第一件小事（若正处于睡眠时段则顺延到起床后）；之后每一件事的完成时长，就是下一次事件触发前的间隔。睡觉时间到起床时间之间不会自动触发，起床后自动继续；暂停期间也不会自动触发，重新继续后若已到点会马上补一件（睡眠时段内则等到起床）。")
          ),

          // 卡片五：最近的生活片段
          h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "最近的生活片段"),
            historyBlock
          )
        );
      }

      // ───────────────────────── 注册进宿主 ─────────────────────────

      var inject = ["slots", "workspaces"];

      function apply(ctx) {
        var slots = ctx.get("slots");
        if (!slots) return;
        slots.inject("settings.section", function () {
          return slots.register(
            { name: "settings.section", id: "virtual-life", order: 40, label: "虚拟生活" },
            function () { return h(VirtualLifePanel, null); }
          );
        });
        slots.inject("plugins.bundle.config", function () {
          return slots.register(
            { name: "plugins.bundle.config", key: "dsh-plugin-virtual-life" },
            function () { return h(VirtualLifePanel, null); }
          );
        });
      }

      exports.apply = apply;
      exports.inject = inject;
      return module.exports;
    };
  })(),
});
