# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

### T01 散文指标尺与同日基线臂

- **目标**：能对任意一组 `passage.jsonl` 确定性算出四个散文指标（首句无人率 / 末句扫场率 / 段内人名覆盖率 / 4-gram 回声率），并在改动落地前留下同日基线
- **改动范围**：`packages/core/src/prose-metrics.ts`（新）、`packages/core/src/prose-metrics.test.ts`（新）、`packages/core/src/index.ts`（按字母序加导出行）、`scripts/prose-metrics.ts`（新）、根 `package.json`（新增 `metrics:prose` 跑法）、`docs/design/backlog.md` §2（填实测区间）；**不改** `narrate.ts` / `beat.ts` / `health.ts`
- **依赖**：无
- **验收**：
  1. `pnpm test prose-metrics` 全绿，至少含「首句就是对白」「末句以引号收尾」两个用例
  2. `pnpm metrics:prose data/experiment/baseline-20/baseline` 输出首句 85% / 末句 25% / 覆盖率 ≈4.60 / 回声 11.5%，与 `20 §7.2` 的口径一致
  3. `env -u PI_MODEL -u PI_PROVIDER pnpm experiment:multi-round -- --beats 20 --tag p1-base-N --force`（N=1,2,3，需串行，且服务端没在跑）三次跑完，四个指标的区间写进 `backlog.md` §2
- **回滚**：`git revert <sha>`；实验产物落在 `data/`（不入库），无数据迁移
- **参考**：`docs/design/20-referee.md` §7.2、`docs/design/00-master-design.md` #60、`docs/design/backlog.md` §2

### T02 旁白看得到结果世界与上一段

- **目标**：旁白每拍拿到「本拍判定 + 结束状态投影 + 上一段末段 + 正向目标」，叙述要求收为「每位已落账者至少出现一次、允许合写」；同日配对臂显示首句无人率与末句扫场率下降，且人名覆盖率不降
- **改动范围**：`packages/core/src/narrate.ts`、`packages/core/src/narrate.test.ts`、`packages/core/src/beat.ts`（仅旁白输入组装、第三条检查与尾巴取用）、`packages/core/src/beat.test.ts`、`packages/core/src/content.ts`（仅 `describeLedger` 加两个默认保持原行为的开关）、`packages/core/src/index.ts`（新导出一行，字母序）、`packages/server/src/session.ts`、`scripts/play.ts`、`scripts/experiment-multi-round.ts`、`docs/design/backlog.md` §2；**不改**裁判、认知、提示器、投影、schema
- **依赖**：T01（基线臂必须先在旧代码上跑完）
- **验收**：
  1. `pnpm test` 与 `pnpm typecheck` 全绿；`narrate.test.ts` 里针对规则 5/6/7 的旧断言随提示改写一起更新
  2. 单测断言：状态投影**不含**「最近发生过的事」与「已知地点」；正向目标只含 `committed` 的 deltas（含一条「整条回滚」用例被排除）；上一段为 `fallback` 时不注入尾巴、无上一段时不注入；尾巴超过 300 字时截到末 3 句且不从引号中间切断；`describeLedger` 不传开关时输出与改动前逐字相同
  3. `env -u PI_MODEL -u PI_PROVIDER pnpm experiment:multi-round -- --beats 20 --tag p1-new-N --force`（N=1,2,3）跑完，用 `pnpm metrics:prose` 对比 `p1-base-1..3`：首句无人率与末句扫场率的中位数都下降且 3 次里 ≥2 次同向；段内人名覆盖率不降；4-gram 回声率 ≤ 基线 +1pp；`旁白漏写` / `旁白失败` 条数不增
- **回滚**：`git revert <sha>`；无 schema 变更、无数据迁移。若指标不达标，先只剥掉尾巴再跑一次 3 臂定位，再决定是否整体回滚
- **参考**：`docs/design/20-referee.md` §6.1–§6.4、§7.2、决策 #59、`docs/db/schema.md` §4