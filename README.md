# dsh-plugin-virtual-life · 虚拟生活

给 DSH 加一条「自己的小日子」：插件启用后，会在会话里以用户消息的形式，自动生成一件随机的生活小事（衣、食、住、行、喝、洗漱如厕、睡眠、休闲，共 63 个事件模板），让角色以第一人称分享正在做的事。

- **初次启动即触发**：插件首次启动（或计划时间已过时启动）会立刻生成并投递第一件事件。
- **按事件时长自动循环**：每件事件都有自己的预计完成时长（例如 5～10 分钟、1～2 小时）；下一件事件的触发时间 = 本次开始时间 + 本次事件时长，到点自动触发，如此循环。
- **设置里指定工作区**：在「设置 → 虚拟生活」（插件配置页同样可用）选择事件发生时会话归属的工作区；支持复用同一个「虚拟生活」会话（有上下文地接着聊）或每件事新建一个会话。
- **睡觉 / 起床作息（与现实本地时间同步）**：默认 23:00 睡觉、07:00 起床；睡觉后到起床前不会触发自动事件，落在睡眠时段内的下一件事件会自动顺延到起床时刻，起床后自动恢复循环（用户手动暂停仍然优先）。可在设置里改时间或关闭该开关。
- **状态持久化**：循环状态保存在 `$DSH_HOME/virtual-life/state.json`，重启后按计划继续（未到点就等，已过点就补一件）；面板显示倒计时、当前事件与最近 30 条历史。
- **可暂停 / 随时手动触发**。

## 安装与启用

在 DSH 里让插件管理器安装本目录（或把本目录放进 profile 的依赖里）：

```
plugin_manager action=install_bundle target=D:\deepseekharness\Explore\dsh-plugin-virtual-life
```

安装后插件为 bundle `dsh-plugin-virtual-life`，patch 插入的 host 入口 id 为 `virtual-life`。
插件 `inject` 的宿主服务：`webServer`、`sessionController`、`workspaceRegistry`。

## 设置项

| 设置 | 说明 |
| --- | --- |
| 事件发生时的会话工作区 | `默认工作区`（工作区列表第一个）或任意一个现有工作区。切换后，下一件事件起在所选工作区里投递；若复用的会话属于别的工作区，会在新工作区里新开一个会话。所选工作区若被删除，会自动回退默认工作区并给出提示。 |
| 会话方式 | `reuse`（默认）：复用同一个「虚拟生活」会话，事件间保留上下文；`new`：每件事新建一个会话，标题为「虚拟生活 · 事件名」。 |
| 睡眠时段 | 启用开关（默认开启）、睡觉时间（默认 `23:00`）、起床时间（默认 `07:00`，24 小时制 `HH:mm`）。按运行 DSH 的本机现实时间判断；属于左闭右开区间 `[睡觉, 起床)`，支持跨午夜（23:00–07:00）和当天内时段（13:00–14:00）。睡觉与起床时间不能相同。 |

设置通过 `POST /dsh-virtual-life/api/settings` 保存，立即持久化。

## 循环规则细节

1. 事件从当前时段允许的模板中随机挑选，替换细节占位符（如「给自己泡一杯 {drink}」），并在时长区间内随机取一个完成时长；尽量不连续重复同一个模板。
2. 事件消息以 `user` 消息写入目标会话，`source.kind = "virtual-life"`，正文以「【虚拟生活 · 分类】图标 标题」开头，说明现在几点、这件事大概要多久、预计几点做完，并要求角色第一人称分享、不调用工具。
3. 下一次触发时间 `nextDueAt = startedAt + durationMs`。投递本身若超过事件时长，成功时至少再等 1 秒、失败时至少再等 5 秒，避免空转。
4. 投递失败会记录错误、失败次数并保留当前事件，仍按节奏安排下一次；下一次成功即恢复。
5. 暂停期间不会自动触发（手动「立即触发一次」仍可用且不解除暂停）；继续后若计划时间已过，会立刻补触发一件。
6. 到点检查是单次的 `setTimeout`（`unref`），并与 DSH 插件的 dispose 生命周期绑定；多个触发请求会串行排队。
7. **作息**：`plannedDueAt = startedAt + durationMs` 是原始计划；生效时间 `nextDueAt` 由作息推导——清醒时若原始计划落在睡眠时段，顺延到该次起床时刻；睡眠中启动插件（原始计划为空）则把生效时间挂到起床时刻，到点自动触发第一件。修改作息立即生效并重排定时器；关闭开关后生效时间回到原始计划（不会丢失原本的间隔）。睡眠中手动「立即触发一次」仍可执行，但下一次自动触发同样不会落在睡眠时段。

## 事件库分类

`衣`（洗衣、叠衣、熨烫、换床单…）、`食`（做饭、吃饭、洗水果、烤点心…）、`喝`（泡茶、煮咖啡、倒水…）、`住`（扫地、拖地、擦桌、整理书桌、浇花、开窗通风…）、`行`（出门散步、取快递、买菜…）、`漱`（刷牙、洗脸、洗澡、如厕、洗手…）、`睡`（午睡、小憩、赖床、睡前放松…）、`闲`（看书、听歌、拉伸、写日记、发呆…）。事件全部是普通、健康、日常向的生活片段。

## HTTP API

前缀：`/dsh-virtual-life/api`（沿用宿主 webServer 默认登录鉴权）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/state` | 返回 `{ok, state, workspaces, defaultWorkspaceId}`，`state.serverNow` 用于对齐倒计时 |
| POST | `/settings` | 保存设置，body：`{workspaceId?, sessionMode?, sleepEnabled?, sleepTime?, wakeTime?}`；`sleepEnabled` 为布尔值，时间为 `HH:mm` 且两者不能相同，非法返回 400 |
| POST | `/trigger` | 立即触发一件事件，返回 `{...snapshot, result:{ok, event, ...}}` |
| POST | `/pause` | 暂停自动循环 |
| POST | `/resume` | 继续自动循环 |

未知路径返回 404，已知路径用错方法返回 405，校验失败返回 400。

## 状态文件

`$DSH_HOME/virtual-life/state.json`（默认 `~/.dsh/virtual-life/state.json`），原子写入；文件损坏时会先备份为 `state.json.corrupt-<时间戳>.bak` 再重置。

## 开发与测试

无需安装依赖，Node 22+：

```
cd D:\deepseekharness\Explore\dsh-plugin-virtual-life
node --test
```

测试覆盖：事件模板完整性与随机性（`test/events.test.js`）、作息计算（`test/sleep.test.js`）、引擎循环/暂停/失败恢复/串行/持久化/睡眠顺延与起床恢复（`test/engine.test.js`）、HTTP API 与作息校验（`test/api.test.js`）、以及用伪造 DSH 宿主跑通 apply 后的完整链路（`test/plugin.test.js`）。

## 目录结构

```
index.js            服务端入口（apply / inject / 会话适配器 / HTTP 路由注册 / 启动引擎）
client.js           浏览器端设置面板（slots: settings.section、plugins.bundle.config）
cordis.patch.yml    bundle patch：插入 host 入口 virtual-life
lib/events.js       63 个生活事件模板与生成器
lib/prompt.js       把事件排成一条中文“生活播报”
lib/engine.js       定时循环引擎（单定时器、串行队列、暂停/续跑、历史）
lib/store.js        状态文件读写与规范化
lib/sleep.js        作息时段计算（跨午夜/当天、下一次起床时刻、睡前顺延）
lib/api.js          HTTP API 处理器
test/               node:test 测试
```

## 开源协议

[MIT](./LICENSE)
