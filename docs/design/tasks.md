# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

### T01 旁白只写本拍有变化的东西

- **目标**：旁白不再重述没有变化的动作、陈设、姿势（“安的手还按在铁盒上”“雨还在下”“灯还亮着”），且不因此把正文写干；同日三臂 + 盲样证明「重述未变化状态」的比例下降
- **改动范围**：`packages/core/src/narrate.ts`（`NARRATOR_SYSTEM` 增加一条规则，并把规则 3 的“补细节”边界收窄到本拍已出现的人）、`packages/core/src/narrate.test.ts`、`docs/design/backlog.md` §2（只记新臂区间，不宣称改善）；**不改**展示层、`beat.ts`、账本、schema
- **依赖**：无（`p1-base-1..3` 是同日对照臂，代码与本卡改动前相同）
- **验收**：
  1. `pnpm test` 与 `pnpm typecheck` 全绿；单测断言新规则存在，且规则 5/6/7/8 的措辞**逐字未变**（防止顺手改别的）
  2. 三臂 `p2-sub-1..3` 串行跑完（`--data C:/projects/ai-world/data/experiment`，跑前确认 8787 无监听），三臂模型串一致并抄进报告
  3. 护栏（与 `p1-base-1..3` 比）：4-gram 回声率 ≤ base +1pp；段内人名覆盖率不降；`旁白漏写` / `旁白失败` 条数不增；**正文中位字数不低于 base 的 70%**（防止“只写变化”写成干瘪短句）
  4. 盲样：base 与 new 各抽 30 段、隐去来源混排，交两个独立 subAgent 按五条 rubric 打标（A 清单感 / B 姿势收束 / C 复述已发生 / D 写出具体变化 / **E 重述未变化的状态**）；要求 **E 下降**，A 与 B 不升，D 不降
- **回滚**：`git revert <sha>`（一行提示词）；无 schema 变更、无数据迁移
- **参考**：`docs/design/20-referee.md` §6、决策 #57、`docs/design/backlog.md` §1 的「旁白输入三分」负结果行