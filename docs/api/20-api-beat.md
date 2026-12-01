# `POST /api/beat` / `POST /api/advance` — 推进一拍（SSE）

## 1. 请求

| 字段 | 是否必选 | 数据类型 | 取值范围 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| text | 是 | string | 1–500 字 | 玩家本拍说的或做的；空串返回 `E_EMPTY_INPUT`，超长由服务端截断并在 `notes` 记一条。“等一会儿”也是普通 text，没有单独字段 |
| all | 否 | boolean | true / false | 显式“所有人”：`true` 时跳过 `to` 解析与正文推断；`all:true` 与非空 `to` 同时给 → 400 `E_INVALID_BODY`；空白 `to` 视为未给；缺省 / `false` = 自动推断 |
| final | 否 | boolean | true / false | 本拍是不是**回合最后一拍**（决策 #61）。`true` 时本拍结算后就地写整回合正文。**缺省 `true`**：不传的老客户端仍是每拍都写（向后兼容）；新客户端在回合中间拍显式传 `false`，只在数满 `maxBeats` 时传 `true` |
| to | 否 | string | 在场者的**显示名** | “对谁说”；显式给出时按玩家所在地的在场者唯一匹配，匹配不到/重名则忽略并记 `notes`，不回退自动推断。缺省/空白 = 服务端在 `text` 里按本场人物的显示名/别名唯一匹配；0 人或多人命中 = 所有人，不记 `notes`。单字显示名（安）可能误命中同字词。客户端不持有实体 id |

```json
{ "text": "我把两枚银元塞进安手里，要一杯威士忌。" }
```

## 2. 响应

`text/event-stream`。帧顺序：

```text
progress*  →  (passage? → state)? → done  |  error
```

| 帧名 | data 结构 | 何时发 |
| :--- | :--- | :--- |
| `progress` | `{elapsedMs, clockText, phase?}` | 每 1000ms 一次，兼作心跳；`clockText` 是本拍**开始前**的时刻；`phase:'settled'` 只在裁判返回、账本在内存落定后发一次 |
| `passage` | `BeatView`（见 [10-api-session.md](10-api-session.md) §2.2） | **只在回合最后一拍发**：本拍已落 journal，且整回合的旁白已成型（含 fallback）。帧里的 view 是**回合级**的——`seq` = 本拍、`player` 取回合首拍。同一回合的中间拍不发正文 |
| `state` | `{clock, clockText, state}`，`state` 见 §2.1 | 紧接 `passage` |
| `done` | `{seq, outcome, stop?}` | 帧流结束。`outcome: 'settled'`（本拍落账，前面有 `passage`）或 `'silent'`（无人开口，§5）。`seq` 为本拍 journal 序号（silent 时为 0）。`stop` 表示本拍之后该不该交还控制权：`'addressed'`（软停）/ `'fold'`（折场）/ `'silence'`（无人开口），缺省表示可以继续；`maxBeats` 由客户端数，不在服务端 |
| `error` | `{code, msg}` | 失败；之后不再发帧 |

**`passage` 只在回合最后一拍出现**：回合内的中间拍只有 `state` 与 `done`，不是“没发生”。回合末那一拍如果没有 `passage`，才是真出问题（裁判失败走 `error`；`/api/advance` 上无人开口时没有正文，见 §5）。旁白失败**不**属于这类——它会带着整回合事实摘要兜底的正文发出，`fallback: true`。

## 3. 并发与中止

- 已有拍在结算时，本端点返回 HTTP 409 + `E_BEAT_IN_FLIGHT`，**不排队**。
- 客户端断开（`stream.onAbort` / `req.signal` / `close` 任一）：服务端中止在途的模型调用，**不落 journal、不落 passage**，世界不变。
- 中止只发生在提交之前。提交之后（`passage` 帧已发出）断开，服务端仍把 passage 写完落盘，重连后由 `GET /api/session` 补齐。
- 客户端不需要发取消请求；断开连接即为取消。
- **暂停 ≠ 中止**：自走期间打字只表示“下一拍用我的话”，客户端收到当前的 `done` 后不再请求下一拍；要中止当前拍才断开连接。

## 4. `POST /api/reset` — 开新局

| 项 | 约定 |
| :--- | :--- |
| 请求体 | `{ world?: string }`；缺省 = 当前世界 |
| world 校验 | 必须在启动扫描到的世界列表里（`content/<world>.json` 存在且文件名匹配 `^[a-z0-9-]+$`）；`world` 不是字符串 → `E_INVALID_BODY`，是字符串但不在列表里 → `E_UNKNOWN_WORLD`（均 400） |
| 行为 | 与 `/api/beat` 互斥；切到 `data/<world>/`，清空该目录下 `journal.jsonl` 与 `passage.jsonl`，按 `content/<world>.json` 重建世界与人物 |
| 失败 | 内容校验失败返回 `E_INVALID_CONTENT` + `data.errors`；当前世界与两份日志均未改变 |
| 响应 | `{code:"0", data:{title, clock, clockText}}`（切包后 title 是新包的） |
| 语义 | 内容编辑与**换世界**的唯一生效路径：保存内容 / 选另一个包后必须开新局 |
| 不可撤销 | 是。前端必须二次确认 |

## 5. `POST /api/advance` — 无玩家主张的一拍

自走用的就是这条路由：一拍里没有玩家 claim，其余与 `/api/beat` 完全相同（同样的裁判、账本、journal、折场）。

| 字段 | 是否必选 | 数据类型 | 备注 |
| :--- | :--- | :--- | :--- |
| ignoreSoftStop | 否 | boolean | `true` 表示“继续”：忽略软停（有人对你说话）继续跑，直到硬停或客户端自己数满 `maxBeats`。缺省 `false` |
| final | 否 | boolean | 同 §1：本拍是不是回合最后一拍。服务端在这里不数拍 |

- 请求体可以完全为空：`{}` 即“让世界走一拍”。
- **`seq: 0` 只可能出现在这条路由**：本拍无人开口（`done.outcome: 'silent'`），不落 journal、不推 `clock`、不发 `passage` / `state` 帧。`/api/beat` 上不会出现 0——裁判失败走 `error` 帧，不是 `done`。
- 单飞仍按拍：已有拍在结算时同样 409。循环在客户端，服务端不持有自走回合。

## 6. `POST /api/finalize` — 暂停时补齐本回合正文

“打字即暂停”发生在回合中间，客户端在发那一拍时并不知道自己会停（决策 #61）。停下之后补这一条：不推进世界，只把**最后一个回合**的正文写出来。

| 字段 | 是否必选 | 数据类型 | 备注 |
| :--- | :--- | :--- | :--- |
| — | — | — | 无字段；回合范围由服务端从 `journal` 回溯（到上一个有玩家 claim 的拍） |

```text
progress*  →  (passage → state)?  →  done  |  error
```

- **幂等**：该回合已经有 passage 时**直接返回已有的那条**（`done.seq` = 该 passage 的 `beatSeq`），不重复写、不重调模型。
- `journal` 为空（还没有任何拍）→ HTTP 409 `E_NOTHING_TO_FINALIZE`；其余情况一律正常收尾。
- 单飞与中止语义同 §3：已有拍在结算时 409；断开即取消，不落 passage。
- 旁白失败 → 兜底摘要（`fallback: true`），与正常回合一致。

## 7. 示例帧

一个回合的最后一拍（`final:true`）：只有这一帧带 `passage`，而且是整回合的正文。

```text
event: progress
data: {"elapsedMs":1000,"clockText":"第 2 天 · 夜"}

event: progress
data: {"elapsedMs":41000,"clockText":"第 2 天 · 夜"}

event: progress
data: {"elapsedMs":42000,"clockText":"第 2 天 · 夜","phase":"settled"}

event: passage
data: {"seq":7,"clock":1452,"clockText":"第 2 天 · 夜","player":"我把左轮手枪放在吧台上。","passage":"德洛丽丝把杯子往你手边推了推，没去碰那把枪。","fallback":false}

event: state
data: {"clock":1452,"clockText":"第 2 天 · 夜","state":{"place":"Mariposa 酒馆","here":["德洛丽丝"],"holds":[],"knows":[]}}

event: done
data: {"seq":7,"outcome":"settled","stop":"addressed"}
```
