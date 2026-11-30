# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

### T02 旁白看得到结果世界与上一段

- **目标**：旁白每拍拿到「本拍判定 + 结束状态投影 + 上一段末段 + 正向目标」，叙述要求收为「每位已落账者至少出现一次、允许合写」；同日盲样判定显示「姿势收束」与「复述上一拍」的比例下降，且三个护栏指标不劣化
- **改动范围**：`packages/core/src/narrate.ts`、`packages/core/src/narrate.test.ts`、`packages/core/src/beat.ts`（仅旁白输入组装、第三条检查与尾巴取用）、`packages/core/src/beat.test.ts`、`packages/core/src/content.ts`（仅 `describeLedger` 加两个默认保持原行为的开关）、`packages/core/src/index.ts`（新导出一行，字母序）、`packages/server/src/session.ts`、`scripts/play.ts`、`scripts/experiment-multi-round.ts`、`docs/design/backlog.md` §2（只记新臂区间，不宣称改善）；**不改**裁判、认知、提示器、投影、schema
- **依赖**：无（基线 `p1-base-1..3` 已落在 `data/experiment/`）
- **验收**：
  1. `pnpm test` 与 `pnpm typecheck` 全绿；`narrate.test.ts` 里针对规则 5/6/7/8 的旧断言随提示改写一起更新
  2. 单测断言：状态投影**不含**「最近发生过的事」与「已知地点」；正向目标只含可观察变化（`move`/`transfer`/`consume`/`phys`/`rel`），`fact`/`know` 不进去，且整条回滚的 claim 被排除；无可观察变化时输出固定的那一行；上一段为 `fallback` 或不存在时不注入尾巴；尾巴超过 300 字时截到末 3 句且不从引号中间切断；`describeLedger` 不传开关时输出与改动前逐字相同
  3. `env -u PI_MODEL -u PI_PROVIDER pnpm experiment:multi-round -- --beats 20 --tag p1-new-N --force --data C:/projects/ai-world/data/experiment`（N=1,2,3，串行，跑前确认 8787 无监听）跑完，三臂模型串必须相同并抄进报告
  4. **盲样判定**：从 `p1-base-1..3` 与 `p1-new-1..3` 各随机抽 30 段，隐去来源混排成一份清单，交两个独立 subAgent 按四条 rubric（A 清单感 / B 姿势收束 / C 复述上一拍 / D 写出具体变化）逐段打标；要求 new 组 B 与 C 的比例低于 base，且 D 不低于 base
  5. 护栏（三臂各算一遍）：段内人名覆盖率不降；4-gram 回声率 ≤ base +1pp；`旁白漏写` / `旁白失败` 条数不增
- **回滚**：`git revert <sha>`；无 schema 变更、无数据迁移。若护栏破或盲样不达标，先只剥掉尾巴复跑三臂定位，再决定整体回滚
- **参考**：`docs/design/20-referee.md` §6.1–§6.4、§7.2、决策 #59、`docs/db/schema.md` §4