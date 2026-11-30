# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

### T01 回合级旁白（core）

- **目标**：一个回合只在最后一拍写一条正文，内容覆盖整回合；`final` 不传时行为与今天完全一致（向后兼容）
- **改动范围**：`packages/core/src/beat.ts`（`BeatInput.final`、回合回溯、旁白调用与降级）、`packages/core/src/narrate.ts`（`sincePlayer` 退役、段落上限文案按 passage 计）、`packages/core/src/narrate.test.ts`、`packages/core/src/beat.test.ts`；**不改** server / web / scripts / view.ts
- **依赖**：无
- **验收**：
  1. `pnpm test` 与 `pnpm typecheck` 全绿
  2. 单测：`final` 缺省或 `true` → 一条 passage；`final:false` → `passage:''` 且**不调用**旁白；三拍夹具下 `events` 覆盖整回合（含前面几拍）；旁白失败时兜底摘要覆盖整回合；`NarrationInput` 里不再有 `sincePlayer`
  3. `pnpm play` 用桩跑 3 拍不崩（不需真实模型）
- **回滚**：`git revert <sha>`；无 schema、无数据迁移
- **参考**：`docs/design/20-referee.md` §6、`docs/design/40-time-and-loop.md` §3.1、决策 #61

### T02 回合级投影与收尾端点（server + view）

- **目标**：`final` 从 HTTP 透传到 core；`POST /api/finalize` 幂等收尾；玩家投影与 `passage` 帧都是**回合级**（`seq`=末拍、`player`=首拍）
- **改动范围**：`packages/server/src/session.ts`、`packages/server/src/routes/`（beat 路由）、`packages/core/src/view.ts`（`beatViews` 按回合分组并拼接 passage）、`packages/core/src/view.test.ts`、`packages/shared/src/dto.ts`（只改注释）；**不改** web
- **依赖**：T01
- **验收**：
  1. `pnpm test` 与 `pnpm typecheck` 全绿
  2. `beatViews` 单测：有玩家 claim 的拍开新回合；同回合三条 passage 按 `seq` 拼成一段；**旧档**（每拍一条 passage）拼出来的字符串与逐条文本逐字相同；`player` 取首拍
  3. 手工三步：`POST /api/advance {final:false}` 的响应里**没有** passage；随后 `POST /api/finalize` 返回 passage 且 `done.seq ≠ 0`；再次 finalize 返回**同一个 seq**，且 `passage.jsonl` 行数不变
- **回滚**：`git revert <sha>`；无 schema 变更
- **参考**：`docs/api/20-api-beat.md` §1/§2/§6、`docs/api/10-api-session.md` §2.2、决策 #61

### T03 回合级阅读面（web）

- **目标**：读者一个回合只看到一段正文；回合内只有等待态；**任何原因停下都会自动补齐**这一回合的正文
- **改动范围**：`packages/web/src/App.tsx`（自走循环带 `final:false`、数满 `maxBeats` 时 `final:true`、回合结束没收到 passage 就调 `/api/finalize`）、`packages/web/src/shell/ReadingStream.tsx`（回合级 view 渲染、不再给中间拍显示「缺正文」）、`packages/web/src/api.ts`；**不改** core / server
- **依赖**：T02
- **验收**：
  1. `pnpm typecheck` 与 `pnpm build` 全绿
  2. **真浏览器实测**（先 `pnpm build`，否则 8787 读的是旧 dist）：一次回合（≥2 个自走拍）**只出现一段**正文；回合内只有骨架与状态行；在自走中途打字后，**10 秒内**该回合正文出现；刷新页面后段落与刷新前**一致**（不重复、不丢失）
  3. 控制台无 error（含 antd 6 改名类）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §3/§4、决策 #61

### T04 脚本与指标按回合 + D3 判定

- **目标**：试玩器与实验脚本能驱动回合级旁白；散文指标按回合算；同日三臂 + 盲标给出 D3 是否值得留下的判定
- **改动范围**：`scripts/play.ts`、`scripts/experiment-multi-round.ts`、`packages/core/src/prose-metrics.ts`（覆盖率按回合）、`packages/core/src/prose-metrics.test.ts`、`scripts/prose-metrics.ts`、`docs/design/backlog.md` §2；不改 server / web
- **依赖**：T03
- **验收**：
  1. `pnpm test` 与 `pnpm typecheck` 全绿
  2. `pnpm metrics:prose` 在**旧档**（`p2-sub-1..3`，拍级）与**新档**（`p3-round-1..3`，回合级）上都能算且不报错；同一个旧档在改动前后算出的四个数与 `backlog §2` 记的一致
  3. 三臂 `p3-round-1..3`（`--data C:/projects/ai-world/data/experiment`，串行，模型串一致）跑完，盲标（S、A 清单感、B 姿势收束、D 具体变化、E 重述未变化状态）与护栏（4-gram 回声 ≤ `p2-sub` +1pp、落账者被提到率 ≥ `p2-sub` −2pp、正文中位字数 ≥ `p2-sub` 的 70%）一起报；判定标准：**S 明显上升（≥ +0.4）** 才算 D3 成立
- **回滚**：`git revert <sha>`；实验产物在 `data/`（不入库）
- **参考**：`docs/design/20-referee.md` §7.2、`backlog` §2、决策 #60/#61