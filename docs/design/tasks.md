# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

### T05 端到端注入与变更记录

- **目标**：一条 HTTP 级用例证明“移动后的下一拍换成新地点卡、裁判不拿散文”；`CHANGELOG.md` 记录这次内容格式变更。
- **改动范围**：新建 `packages/server/src/routes/author.test.ts`（Hono 直挂，参考 `routes/beat.test.ts` 的 stub `Llm` 写法）、`CHANGELOG.md`；不改 core/web。
- **依赖**：T03（可与 T04 并行）
- **验收**：
  1. 用例：新开局 → 一拍把玩家 `move` 到 `street` → 再走一拍 → `GET /author/beat/<seq>`：`cognition` 与 `narration` 的 user 含街道卡、不含酒馆卡；`referee` 的 system+user 都不含两张卡与 `premise`
  2. `pnpm test` 全绿；`CHANGELOG.md` 的 `[Unreleased]` 含 `### Changed`，写明内容格式由 `background` 取代 `scene`/`ambient`
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/10-world-model.md §1.1`、`docs/api/30-api-author.md §2`
