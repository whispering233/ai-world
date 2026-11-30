# 任务卡片（临时）

> 只放**未完成**的卡片；完成的卡片直接删除，历史在 `CHANGELOG.md` 与 git 记录里。
> 设计口径进 `docs/design/*`，下一步候选进 [backlog.md](backlog.md) §5。

### T01 背景字段与校验

- **目标**：内容包里的 `background` 越界时（`premise` >300 字、任一地点描述 >200 字、描述键不在 `world.places` 里、`background` 不是对象），保存与加载都被拒并指出具体字段；不带 `background` 的包照常通过。
- **改动范围**：`packages/core/src/content.ts`（`ContentPack.background` 类型、三个上限常量、`validatePack` 分支）、`packages/core/src/content.test.ts`；不改注入、不改 `World`、不改内容文件。
- **依赖**：无
- **验收**：
  1. `pnpm test packages/core/src/content.test.ts` 全绿；新增 4 条错误用例（premise 301 / 地点描述 201 / 键不在 places / background 非对象）与 1 条合法 background 通过用例
  2. `pnpm typecheck` 全绿（只加可选字段，现有调用方零改动）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/10-world-model.md §1.1`、`docs/db/schema.md §8`

### T02 背景注入链路

- **目标**：玩家换到另一地点后的那一拍，人物与旁白的 prompt 里出现新地点卡、不再出现旧地点卡；裁判的 prompt 里没有任何 `premise` 或地点卡文本；提示器只有地点卡、没有 `premise`。
- **改动范围**：`packages/core/src/content.ts`（抽出 `presentLine(placeName, names)`，`sceneText` = 地点卡 + `presentLine`）、`packages/core/src/cognition.ts`（system 加 `premise`，位置在输出指令之后、`canon` 之前）、`packages/core/src/narrate.ts`（`NarrationInput.premise?` 独立字段，不走 `sceneText`）、`packages/core/src/beat.ts`（`BeatInput.premise?`；裁判 context 改为 `presentLine` + `describeLedger` + `contextOf`，不再用 `sceneText`）、`packages/server/src/session.ts`（传 `premise`）；对应测试 `content/beat/cognition/narrate/session`；不改作者壳、不改内容文件。
- **依赖**：T01
- **验收**：
  1. `pnpm test` 全绿；`packages/server/src/session.test.ts` 里“在场只列人、不列陈设”的断言改到 cognition 采集的 `sceneText` 上（裁判已不含该行）
  2. 新增 `runBeat` 级用例（capture `Llm`）：把玩家挪到 `street` 后，`cognition` 与 `narration` 的 system/user 含街道卡、不含酒馆卡；`referee` 的 system 与 user 都不含两张卡与 `premise`
- **回滚**：`git revert <sha>`；回滚后 `sceneText` 回到只有作者 `scene` 的旧语义
- **参考**：`docs/design/10-world-model.md §1.1`、`docs/design/30-cognition.md §6`、`docs/design/50-llm.md §10.2`

### T03 旧字段收口与内容迁移

- **目标**：类型与内容里不再有 `scene` / `ambient`；`World` 只剩 `ledger` / `facts` / `places`；`content/` 下每个包都通过校验，且两包各有 `premise` 与逐地点描述、`canon` 不再包含可被账本推翻的状态句。
- **改动范围**：`packages/core/src/content.ts`（删 `scene` 字段/校验/`sceneText` 引用）、`packages/core/src/world.ts`（删 `ambient`）、`packages/shared/src/dto.ts`（删 `WorldView.ambient`）、`scripts/experiment-multi-round.ts`（只删 `pack.scene` 引用，保留其硬编码描述，**不改基线**）、`content/starter-town.json`、`content/westworld.json`、`packages/core/src/view.test.ts`、`packages/content/src/{content,load}.test.ts`（新增遍历 `content/*.json` 的校验用例）；不改注入逻辑（T02 已做）、不改作者壳。
- **依赖**：T02
- **验收**：
  1. `pnpm test` + `pnpm typecheck` 全绿；`content/*.json` 遍历用例对每个包 `validatePack → []`
  2. `rg '"scene"\s*:|"ambient"\s*:' content/ packages/core packages/shared packages/server` 无命中；`starter-town` 的 `canon` 逐条核对后状态句清零（核对结果写进 commit body：移出了哪几条、各落到哪个账本字段）
- **回滚**：`git revert <sha>`；类型与内容在同一 commit，回滚一致
- **参考**：`docs/design/10-world-model.md §1.1`、`docs/db/schema.md §7/§8`

### T04 作者壳背景表单

- **目标**：作者能在内容面板编辑 `premise` 与每个地点的描述并保存成功；超长被拒且错误指出字段；没写描述的地点有非阻断提示；改名后新文本里的旧称呼也会被提示。
- **改动范围**：`packages/web/src/author/ContentEditor.tsx`（`EditablePack.background`、`premise` 文本域、地点描述文本域、删 `scene` 输入、缺描述提示、保存时**展开旧 `background` 再合并**以免丢未知键）、`packages/web/src/author/stale-names.ts`（`bodyTexts` 加 `premise` 与地点描述）、`packages/web/src/author/{content-editor,stale-names}.test.ts`；不改服务端。
- **依赖**：T03（可与 T05 并行）
- **验收**：
  1. `pnpm test` 全绿；新增用例：提交后 `background` 里作者壳不认识的键仍在、地点描述不写进 `world.places`
  2. 浏览器实测 2 例（交 `ui-verifier`，限定 2 例）：改 `premise` + `saloon` 描述 → 保存成功并回显；写 201 字描述 → 保存被拒、错误含 `background.places.saloon`
- **回滚**：`git revert <sha>`；表单回滚不影响已保存的内容文件
- **参考**：`docs/ui/DESIGN.md` 内容面板、`docs/api/30-api-author.md §4`

### T05 端到端注入与变更记录

- **目标**：一条 HTTP 级用例证明“移动后的下一拍换成新地点卡、裁判不拿散文”；`CHANGELOG.md` 记录这次内容格式变更。
- **改动范围**：新建 `packages/server/src/routes/author.test.ts`（Hono 直挂，参考 `routes/beat.test.ts` 的 stub `Llm` 写法）、`CHANGELOG.md`；不改 core/web。
- **依赖**：T03（可与 T04 并行）
- **验收**：
  1. 用例：新开局 → 一拍把玩家 `move` 到 `street` → 再走一拍 → `GET /author/beat/<seq>`：`cognition` 与 `narration` 的 user 含街道卡、不含酒馆卡；`referee` 的 system+user 都不含两张卡与 `premise`
  2. `pnpm test` 全绿；`CHANGELOG.md` 的 `[Unreleased]` 含 `### Changed`，写明内容格式由 `background` 取代 `scene`/`ambient`
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/10-world-model.md §1.1`、`docs/api/30-api-author.md §2`
