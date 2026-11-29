# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

依赖顺序：**卡 1 → 卡 3 → 卡 4 → 卡 5**；卡 2 / 6 / 7 / 8 / 9 可并行；卡 10 最后。
卡 1 是唯一硬前置：没有 `to`，停止判据与唤醒都无从谈起。

---

## 卡 1：人物的 claim 带收件人（`to`）

- **目标**：人物说话时能声明"说给谁"，进 journal，并且裁判看得到。
- **范围**：`packages/core/src/cognition.ts`（输出字段 + 解析）、`referee.ts`（`Claim.to` 注释、`refereePrompt` 带上 `to`）、`beat.ts`（把 `to` 放进 claim）、测试。
- **验收**：`to` 是显示名，反解成实体 id；不在场 / 指向自己 / 重名 → **丢掉 `to` 但保留 claim**；`inner` 永远不带 `to`；journal 的 `claims` 里能看到 `to`；裁判 prompt 里出现 `to`。
- **依据**：40 §4、20 §2、30 §3、db/schema §3。
- **回滚**：删字段与解析，claim 形状回到只有 `{id, actor, text, kind}`。

## 卡 2：`BeatResult.outcome` 三分与 silent 语义

- **目标**：把"这一拍没发生"拆成"世界安静了"与"调用挂了"。
- **范围**：`packages/core/src/beat.ts`（返回值）、`packages/server/src/session.ts`（映射）、测试。
- **验收**：`claims` 为空且**没有任何**认知失败 → `silent`；`claims` 为空且有人物调用失败 → `failed`；其余 `settled`。`silent` 不落 journal、不推 `clock`、不出 passage。
- **依据**：40 §3.1 的"claims 为空时"表、60 §9。
- **回滚**：删字段，调用方退回看 `journalSeq === 0`。

## 卡 3：`autoStop()` 纯函数

- **目标**：一拍结束后，用结构化输入算出"要不要交还控制权"。
- **范围**：`packages/core/src/clock.ts`（或新文件）、测试。
- **验收**：输入 `claims / clock / place / scene / 本回合自走拍数`，返回 `{ soft?: 'addressed', hard?: 'silence' \| 'fold' }`；软停看**任一** claim 的 `to === player`（含被拒的 claim——话照说）；`silent` 优先于 `fold`；不读旁白文本、不读 passage。
- **依据**：40 §3.1、40 §8、决策 #55。
- **回滚**：删函数，`done.stop` 恒缺省。

## 卡 4：`POST /api/advance` + `autoAdvance.maxBeats`

- **目标**：让客户端能请求"没有玩家主张的一拍"，并拿到够用的停止信息。
- **范围**：`packages/server/src/routes/beat.ts`（新路由或同文件）、`session.ts`、`packages/core/src/config.ts`、`packages/shared/src/dto.ts`、api 测试。
- **验收**：`{}` 推进一拍；`ignoreSoftStop:true` 时软停不作为 `done.stop`；silent 时 `done = {seq:0, outcome:'silent', stop:'silence'}` 且无 `passage`/`state` 帧；failed 走 `error` 帧；单飞仍按拍返 409；`GET /api/session` 带 `autoAdvance.maxBeats`（缺省 3、clamp `[1,12]`、写坏抛错）。
- **依据**：api/20 §5、api/10 §2、config §1、60 §3.1。
- **回滚**：删路由与配置字段。

## 卡 5：客户端自走循环

- **目标**：提交一句话之后，世界按拍自己往前走，直到该交还控制权。
- **范围**：`packages/web/src`（`App` / `Composer` / `ReadingStream` / `api.ts`）、组件测试。
- **验收**：提交后连发 `advance`，遇到硬停或 `maxBeats` 就停；「继续」发 `ignoreSoftStop:true` 且不产生 claim；打字即暂停（下一边界生效）；silent 只在状态行说一句"没有人再开口"；选项区留位不塌陷；连续到达的多拍各自一个 `article` 与分隔条。
- **依据**：ui/DESIGN §3/§4、api/20 §5。
- **回滚**：删循环与按钮，退回"一次输入一拍"。

## 卡 6：旁白是连续段落（`sincePlayer`）

- **目标**：自走序列里，旁白不重描现场、不每段都收尾。
- **范围**：`packages/core/src/narrate.ts`（`NarrationInput`）、`beat.ts`（传值）、`session.ts`（从 journal 推出"距上一条玩家 claim 的拍数"）、测试。
- **验收**：玩家那一拍 `sincePlayer: 0`，之后每拍 +1；`NARRATOR_SYSTEM` 含"只写这一拍的增量、不重新描写现场、不收尾"；不传 `last`。
- **依据**：20 §6、决策 #57。
- **回滚**：删字段与规则句。

## 卡 7：提示只在交还控制权的那一拍跑

- **目标**：别在中间拍生成一份对应已过去现场的过期建议。
- **范围**：`packages/core/src/beat.ts`。
- **验收**：中间自走拍不调 `suggester`；stop 且非 silent 的拍调；silent 拍不调；用桩计数断言调用次数。
- **依据**：50 §2、决策 #57。
- **回滚**：恢复每拍都跑。

## 卡 8：裁判 `driveHits` 规则与指标

- **目标**：让"越沉默越烫"真的会发生。
- **范围**：`packages/core/src/referee.ts`（`REFEREE_SYSTEM` 加规则）、`packages/core/src/health.ts`（`driveHits/beat`）、测试。
- **验收**：提示里写明"被满足 −0.2 / 被阻碍 +0.2，可一次给多条"；fixture 能产出 `driveHits`；体检表出现 `driveHits/beat`；20 拍内不再恒为 0。
- **依据**：30 §4、backlog §2。
- **回滚**：删规则与指标。

## 卡 9：删掉同拍多轮（`crossTalk`）

- **目标**：删掉一个"对谁都没发生过"的发言轮。新模型不允许它存在。
- **范围**：`packages/core/src/cognition.ts`（字段 + `buildPrompt` 分支 + 测试）、`scripts/experiment-multi-round.ts`（臂与报告行）。
- **验收**：`rg crossTalk` 无命中；类型检查绿；脚本单臂能跑出 `data/experiment/<tag>/baseline/`。
- **依据**：40 §9、docs-map 与 research 的状态注。
- **回滚**：`git revert`。

## 卡 10：20 拍回归基线

- **目标**：给这套模型第一次可对照的数字。
- **范围**：无代码；产物写进 `docs/research/auto-advance.md`。
- **验收**：同条件跑 3 次 20 拍，报 `自走长度分布 / driveHits·beat / no_rate（分桶）/ 墙钟·拍 / 段落·拍 / 空结果`；并人工读 3 个样本拍判断"接话是否有前因"。
- **依据**：backlog §2 的指标表。
- **回滚**：研究文档只增不改。
