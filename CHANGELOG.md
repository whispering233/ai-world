# Changelog
格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]
### Highlights
- 世界开始有背景：世界基底与每个地点的描述会按你所在的地点进入人物与旁白的上下文；裁判仍然只看账本与规则。
- 世界不再等着你开口：你的一句话只是一条主张，之后在场人物会自己接着说下去，直到把话交回给你、场景折了，或者走满播放上限。
- 一次发言就是一拍，不再有“同一拍里来回好几轮”的隐藏链路；回放、审计、停止判据各自只有一个出口。
- 一个回合读一段：回合内不再逐拍吐正文，整段的正文在回合末一次写下，不会出现“读到一半被下一段接上”的碎片感。

### Added
- `POST /api/advance`：推进一拍不自带玩家主张；`ignoreSoftStop` 给「继续」用。响应仍是同一套 SSE。
- `POST /api/finalize`：回合收尾，不推进世界，只补写最后一个回合的正文；幂等。
- `POST /api/beat` / `POST /api/advance` 接受 `final`（该拍是不是回合最后一拍；缺省 `true`，老客户端行为不变）。
- `GET /api/session` 下发 `autoAdvance.maxBeats`（缺省 3，clamp `[1,12]`，配置在 `config/models.json`）。
- `core` 的 `autoStop()` / `shouldStop()`：软停（任一 claim 的 `to` 是玩家）可被关闭，硬停（无人开口 / 折场）不可关闭。
- `BeatResult.outcome` 三态：`settled` / `silent`（全成功但没人开口）/ `failed`（有人调用失败）；`BeatResult.called` 记录本拍被叫到的人。
- 人物的 claim 带收件人 `to`：NPC 之间可以互相点名，`to` 写进 journal，成为下一拍自走的依据。
- 自走注意力预算 k=2：只叫被指向者 + 最热的一人，玩家不占名额、不产生 claim；显式 `BeatInput.selfAdvance` 开关。
- 旁白按回合写：一个回合只在最后一拍调用一次，一条 passage 覆盖整回合；玩家投影按回合下发（`seq`=末拍、`player`=首拍）。
- 客户端自走循环与「继续」：打字即暂停（暂停不等于中止），继续只关软停、不产生 claim。
- 裁判新增 `driveHits` 规则（满足 −0.2 / 阻碍 +0.2）与 `driveHits/beat` 指标（体检表与作者壳）。
- `experiment-multi-round` 记录 `called`，可按拍核对自走是否真的只叫了 k=2。
- `background.premise`（世界基底）与逐地点描述：按当前地点注入人物、旁白与提示器；作者壳可编辑，超长在保存时被拒。

### Changed
- 一拍 = 一次发言 = 一次结算 = 一条 journal：玩家输入不再定义拍的边界，多轮改由多拍表达。
- `suggester` 只在交还控制权的那一拍跑（提示必须对应你能行动的那一刻）。
- `BeatResult` 的 `notes` 区分“没有人主张”与“被叫到的人都失败了”，不再互相覆盖。
- 内容格式：`background` 取代 `scene` 与 `world.ambient`；`canon` 收窄为静态判定规则（单条 ≤60 字、总长 ≤600 字），可被账本推翻的状态交回账本。
- 裁判的现场只剩地点行 + 账本切片；地点描述与世界基底只进“说话的角色”的 prompt。
- 模型配置收紧：四个角色只从 `config/models.json` 读，缺失或写坏就启动报错；不再跟随 pi 的 `settings.json`、`PI_MODEL`、`PI_PROVIDER`。
- 玩家投影改成**回合级**：`GET /api/session` 的 `beats` 一个回合一条（`seq` 取末拍、`player` 取首拍、同一回合的多条 passage 按序拼接），旧存档因此仍能原样读。

### Fixed
- `split()` 把空 outward 当成解析失败，导致 `silent` 永不成立。
- `addressee` 排除玩家，NPC 无法对玩家说话（软停因此几乎不可能触发）。
- k=2 只写了文档、从未接线；现在由 `selfAdvance` 显式驱动。
- 换地点后 prompt 仍挂着上一个地点的现场描述（全局 `scene` 单串）；现在按当前地点的卡整体替换，没写卡的地点不回退。

### Removed
- `content/starter-town.json` 与它在本机的存档：世界只剩「甜水镇」一个包，进程默认世界随之改成 `westworld`。
- `scene` 与 `world.ambient` 字段：类型、作者壳与两份内容包同步移除；现场描述改由地点卡承担，天气写进世界基底。
- 同拍多轮（`crossTalk`）：认知字段、提示分支与脚本三臂一并删除，实验脚本收敛成单臂基线。
- `docs/research/` 全部文档：调研结论并入 `docs/design/backlog.md`，产物只留 `data/experiment/`（不入库）。
- 监控指标与阈值的文档，以及按旧指标口径实现的散文度量工具（`prose-metrics` 与 `pnpm metrics:prose`）：指标口径将重新设计，旧产物一并删除。

## [v0.0.3] - 2026-11-28
### Note
第三个切片：世界从一个变多个（雨夜酒馆 / 甜水镇，各自独立内容包与存档），阅读面换成 `antd` 6 + `@ant-design/x` 2 并把交互契约写死（目标单选组、实时深浅色、抽屉宽度分档、作者壳懒加载）；服务端与脚本侧做了一轮减法：storylet 探针与 A/B harness 841 行下线、未接线的调度骨架撤除、模型配置与世界路径各收敛到一个出口。

### Added
- 目标单选组（`自动` / `所有人` / 在场者）改成真正的 radio 语义：整组只占一个 Tab 停靠点，←/→/Home/End 移动并同时选中，Space/Enter 选中；选中态用 `primary-active`（浅色 6.16:1、深色 7.23:1）。
- 输入超过 500 字时提示“发送后会被截到 500 字”，按码点计数，与服务端截断口径一致。
- `tokens.css` 新增两个语义排版类 `meta-line`（次要元信息）与 `dump`（JSON / prompt 转储）；`.blink` / `.fade-in` 进 `@layer components`。
- `packages/web`：chrome 换成 `antd` 6 + `@ant-design/x` 2（`Alert` `Button` `Modal` `Drawer` `Collapse` `Table` `Descriptions` `Dropdown` `Divider` `Select` `Segmented` `Skeleton` `Tag` `Timeline` + `Sender`），图标走 `@ant-design/icons`；`@ant-design/cssinjs` 钉在 `2.2.0`（与 antd 内部读同一实例，否则 `<StyleProvider layer>` 静默失效）。
- `packages/web/src/theme/AntdProvider.tsx`：色板唯一事实源（浅 `defaultAlgorithm` / 深 `darkAlgorithm`、antd 默认色板、`cssVar.key` = `<html class="ai-world-theme">`），`<StyleProvider layer>` 把 antd 运行时样式放进 `@layer antd`。
- `packages/web/src/theme/layers.test.ts`：层序必须含 `antdx` 且在 `@import "tailwindcss"` 之前；红线是 `Sender` 的工具类漏了会被静默压掉。
- `packages/web/src/shell/composer.test.ts`：`Sender` 的 Enter 发送 / Shift+Enter 换行 / 流式期间不可重复发送。
- 开发者依赖：`jsdom` + `@testing-library/react`（只需 stub `matchMedia` 与 `ResizeObserver`）。
- 作者视图也能发拍：两壳共用同一个 `Composer` 节点（`AuthorApp` 只多一个 `composer: ReactNode`），发送后作者投影跟着 `beats.length` 刷新。
- 作者壳可直接编辑地点、实体与物品显示名（`places` / `names` / `items` 的值，不改 id）；保存仍校验整份内容包。
- 实验脚本新增 `--focus` 定向探针（只接 baseline，每拍轮换一个在场人物；`metrics` 记生效目标与分布）。
- 起始世界把湿外套、抹布写进 `items`/`holds`，门边钉子作为承载点，铁盒补 `open:false`；12 拍 smoke 里外套挂/取、抹布挪柜台都真实落账。
- 作者壳改显示名后，扫描本次编辑的 `core`/`voice`/`beliefs`/`drives`/`canon`/`opening`/`scene`/`title`，仍用旧称呼时给非阻断 warning；不自动改正文，单字名会误报。
- 玩家没给 `to` 时，服务端按本场人物的显示名/别名在正文里唯一匹配自动聚焦；显式 `to` 优先，无效显式不回退；单字名可能误命中。
- 目标区增加“自动 / 所有人”两态：显式“所有人”发 `all:true`，不再被自动聚焦覆盖；API 拒绝 `all:true` 与非空 `to` 同时出现。
- 多世界：`content/` 下每个 `.json` 都是一个可开的世界；`GET /api/session.worlds` 下发列表（可选字段），`POST /api/reset {world}` 切包并换到 `data/<world>/`，未知 world 返回 `E_UNKNOWN_WORLD`；“新的一局”弹窗里选包。
- `content/westworld.json`（甜水镇）：3 地点 / 6 人物 / 4 陈设 / 5 物品，以《西部世界》为参照；20 拍实跑的结论并入 `docs/design/backlog.md` 的指标表。
- 试玩器 `--auto` 按世界分表（`starter-town` / `westworld`），未知世界直接报错。

### Changed
- 版本号抬到 `0.0.3`：tag、根 `package.json`、本文件的 `## [v0.0.3] - 2026-11-28` 三处一致由 Release 工作流校验，子包 `version` 不参与发布。
- 「此刻」抽屉宽度按视口分档：≥1312px 360px、1200–1311px 320px、更窄全屏；任何宽度都不再覆盖正文文字。
- 「等一会儿」改成次要按钮，并将要发送的那句话放进 `title` 与 `aria-label`。
- 系统深浅色改成实时跟随（原来只在启动判一次）；首帧不闪。
- 作者视图顶栏「累计 cost」改成「本次进程 cost」。
- 时间模型收窄为**一拍一个跨度**：`clock + 本拍 max(已提交 claim 的 duration)`。决策 #12 原文的「+ `busyUntil`」从未接线（`busyUntil` 全仓无读取方，唯一写入点是 `seedCharacters()` 的 `busyUntil: 0`），现按 `40 §1` 的既有口径改写，并在行内留下修订记号。
- `AuthorCharacterView` 去掉 `busyUntil`（对外作者 API 的响应形状变更，同步改 `docs/api/30-api-author.md`）。
- `30-cognition.md` §4 的稀缺闸只保留「每 10 拍最多 1 条」：`heat` 极值触发从未实现，现从规则表撤下并登记进 `backlog.md` §1；原「超了就收紧 heat 阈值」的触发器结构上不可能触发，改为观察项。
- 模型配置只剩一个出口：`resolveModelConfig()` 自己读 `AI_WORLD_CONFIG` 与 pi 的默认模型，7 个启动入口不再各拼一遍 `~/.pi/agent` 与配置路径。`config/models.json` 改为空模板（仓库不再钉任何模型串），`readPiDefaultModel` 的 provider 侧补上 `PI_PROVIDER`（原来只读 `settings.json`，缺文件时连已拿到的 `PI_MODEL` 一起丢掉）。
- 两条链都取不到模型时**启动报错退出**，不再回退内置的 `FALLBACK_MODEL`（`docs/design/config.md` §1.1 的“代码里不出现具体模型串”从文档变成事实）。
- `DEFAULT_RETRY` 与 `DEFAULT_SESSION_PREFIX` 各归一处；`ModelConfig.retry` / `sessionIdPrefix` 解析后总有值，6 处 `...(cfg.retry ? … : {})` 与 2 处 `?? 'play'` 收掉。
- `journal.jsonl` / `passage.jsonl` / `data/<world>` 收敛到 `core/store.ts`（`JOURNAL_FILE` / `PASSAGE_FILE` / `dataDir()`）：改名时 `reset()` 与 `--fresh` 不会再静默删不到旧局。
- 世界 id 白名单与缺省世界收敛到 `packages/content`（`isWorldId()` / `DEFAULT_WORLD`）。
- 新增 `routes/http.ts`：`codeOf` / `errorsOf` / `readJsonObject` / `fail` / `success` 各只一份。**不抽共用状态码表**——各路由的 `STATUS` 是策略，表外 code 仍 rethrow 交给 Hono 默认 500。
- 新增 `tryParseModelJson()`：认知、提示、裁判只共用 try/catch，三处兜底语义（整段当 outward / 返回 `[]` / 无事发生 + notes）原样保留。
- 新增 `zeroUsageByRole()`（`core/usage.ts`）：四角色空计数器原本在 `server/llm.ts` 与 `scripts/play.ts` 各手抄一遍。
- `sceneText` 收敛到 `core/content.ts`：服务端与 `scripts/play.ts` 喂同一个 `BeatInput.sceneText`，此前两份已漂移（服务端含玩家、试玩器不含），而 `play.ts` 是产出 `docs/research/` 全部基线的工具。统一到服务端现状，生产行为零变化。
- `scripts/experiment-multi-round.ts` 删掉与 `core/beat.ts` 逐字相同的 `describeLedger` 复制体，改为 import。
- `docs/design/60-server.md` §6 登记“谁在场”的四处口径（玩家抽屉 / 动作提示器 / 聚焦候选集 / 场景描述）及为何不同；顺带修正若干与代码矛盾的注释（指已清空的任务卡、`旧调用点`、`预留给单拍详情`、`不报时缺省`、悬空 JSDoc）。
- 试玩器按 `AI_WORLD` 取内容包（缺省 `starter-town`），现场描述与名字泄漏正则都由内容包生成，不再硬编码酒馆/灯/雨的 id；服务端 `AI_WORLD` 只决定进程首启默认，之后由玩家在「新的一局」里选。
- 首屏示例改成世界无关的三句（原来的“银元 / 安 / 账本”属于 starter-town，换包后会指向不存在的东西）。
- 收口文档：README / AGENTS / backlog / docs-map 同步到 baseline-23、focus-20、自动聚焦与显式“所有人”的现状；临时任务清单清空。
- 等待中的形态：玩家那句话下面出现三条安静的骨架屏（`aria-hidden`，只表示“这一拍在生成”，不出现阶段名）；`prefers-reduced-motion` 下连同光标闪烁一起停掉动画。
- 作者壳改成**按需加载**（`lazy` + `Suspense`）：玩家壳的首屏脚本从 1.12 MB / gzip 354 kB 降到 **1.03 MB / gzip 326 kB**，作者壳那 94.8 kB（gzip 31 kB）只在切过去时才下载。玩家壳隔离守卫也跟着认动态 `import()`。
- 阅读面：上滚看旧文时新拍到达会浮出「有新的 N 拍」，点了回底并恢复跟随；首屏不再直接扔到末尾（最后一拍短于一屏时从它开头读起）。
- 「此刻」抽屉：窄于 1024px 改成全屏 sheet（原来 390px 视口里只占 360px）；「你知道什么」改用 `Timeline`。
- 作者壳拍列表改用 `@ant-design/x` 的 `Conversations`：编号按**拍序**（不再是 journal `seq`，不会再出现“20 拍编到 #22”）、按 `clockText` 分组；右栏的体检默认展开。
- 成长闸的稀缺窗口改成**按拍号**（`BeatInput.beatIndex` 新增必填，`self` 条目的 `ref` 存拍号）：最近 10 拍至多 1 条，折场不再重置。真机 20 拍实测旧口径（本场景 ≤1）长出 12 条（每人每场景 1 条，安的三条几乎是同一决定的重述），新口径 13 拍只长 2 条。
- 成长闸接线：人物的 `selfChange` 不再无条件写进普通记忆，而是先暂存、等本拍结算后过「落账签名 + 最近 10 拍至多一条」两道闸，过了才落 `kind:'self'`（检索权重 3）；未开闸的修订直接丢弃。
- 正文档位 17px / 1.85 / 段间 24px，列宽 40rem（1024–1280 降 36rem）；`passage` 按空行拆成多个 `<p>` 渲染，段落间距才大于行距。暖纸色板与衬线正文退役。
- `tokens.css` 从「唯一改色入口」改成映射层：`--ant-*` → 既有 class 名 + 排版 token（`paper` `paper-2` `ink` `ink-soft` `rule` `accent`）。
- `docs/design/backlog.md` §6：组件迁移之后的两条 UI 待办（对话与场景分层、等待反馈），各自卡在一条没定的语义契约上。

### Fixed
- 失败后成功重取会话时，错误条不再残留。
- 实验脚本的冲突检测改为按 `commit` 的真实结算顺序核对：同一拍先收后付不再算双花，回滚 verdict 的 move/phys 不再计入；`metrics.jsonl` 增 `conflictDetails` 便于复核。
- journal 的 `seq` 改由**已有最大 seq + 1** 推出：中间行坏掉不再回退序号（旧口径会用“可解析行数”重发已存在的 `seq`，让 `/author/beat/:seq` 串拍）。
- 内容包校验覆盖账本子对象（`clock` / `holds` 数量 / `phys` 值类型 / `rel` 指向与值 / `knows` 形态），且在最外层形状不对时**返回错误而不是 500**；`apply` 对缺失的 `ledger` 子对象就地补空，不再抛 TypeError。
- CI 改为 `ubuntu-latest` + `windows-latest` 双平台（`fail-fast: false`）：路径分隔符、CRLF 这类差异本来就只在 Windows 上暴露。
- 世界签名改按**落账**算：`ok` 但整条回滚的 claim 不再算「这一拍真的发生过什么」（原来按裁判原话算）。
- 折场在服务端是空操作：`runBeat` 现在在同一次结算内装配下一场景并返回，12 拍之后不再每拍重复写 `scene/fold`，场景上下文不再无限增长。
- `scene.tokens` 口径修正为「最长参与者上下文」：原来的本拍增量让 16k 折场永不触发（现在它是保险丝，正常内容仍由 12 拍先折）。
- 一拍总时限 180s：provider 挂死时不再永久占锁，超时按 `E_MODEL_CALL` 降级，世界不动。
- 停止后前端重取 `GET /api/session`（等锁释放再套用），补回已落账但界面未显示的那一拍；迟到的 `passage` 帧不再重复落进正文。
- 玩家壳源码扫描在 Windows 上路径分隔符不归一化，四条隔离守卫一条也没扫到；`composer` 用例补了并行负载下的时间预算。
- antd 6 的三处改名（`Alert.title` / `Drawer.size` / `Divider.orientation`）：写错时界面正常、只有 `console.error`。

### Removed
- `tokens.css` 里与 UA 默认同值的 `:root { color-scheme: light }`；根节点的 `bg-paper text-ink`（`body` 已设同值）。
- storylet 探针与 A/B harness：`scripts/experiment-storylet.ts`、`scripts/probe-storylet.ts`、`scripts/probe-storylet-fill.ts`、`scripts/storylet-pool.ts` 与 `tests/storylet-pool.test.ts`（共 841 行）。冻结结论与设计知识保留在 `docs/research/storylet-probe.md`，重测需重建 harness；注入点 `BeatInput.claimSource` 保留。
- 未接线的调度骨架：`Activity` / `nextWake` / `dueActors` / `Character.busyUntil`，以及 `clock.test.ts` 里 7 条对应用例（含一条 `if (acts.length > 0)` 恒真、测的是用例自身的假覆盖）。
- 没人读的出口：`AuthorViewInput.passages`、`Session.contentPath()`、`FoldMaterial.perEnt`、`beat.ts` 里与 `clock.ts` 重复的 `export { fmt }`。
- `packages/core/src/smoke.test.ts`（全文 `expect(1 + 1).toBe(2)`，不覆盖任何生产代码）。
- `packages/web/src/ui/` 下 10 个手写基础件：`Banner` `Button` `Collapsible` `DataTable` `Dialog` `EditableList` `Field` `KeyValueList` `NumberField` `TextField`（`ModeSwitch` 留作 `Segmented` 的薄壳）。
- `tokens.css` 的 `--color-danger`：换成 antd 按钮之后没有使用点。

## [v0.0.2] - 2026-11-22
### Added
- `JournalEntry.committed`（可选）：本拍真正落账的 claim id。`verdicts` 是裁判原话，可能含 `ok` 但整条回滚的条目；这个字段才是“账本真的变了”的名单。
- `packages/web`：玩家阅读面（Vite + React 19 + Tailwind 4，**零组件库/图标库/状态库/路由库**）——`tokens.css` 单一改色入口（七色 + 四档字号 + 两个系统字体栈，暗色靠 `data-theme` 覆盖同名变量）、11 个手写基础件、8 个玩家组件、`api.ts`（SSE 分帧解析 + `fetch` + `AbortSignal`，不用 `EventSource`）。
- `packages/web/src/discipline.test.ts`：源码扫描四条规则（不 import 作者壳 / 只依赖 shared / 不出现引擎标识符 / 颜色只在 tokens.css）**加规则自检**（违规样例必命中、合法样例必不误报）。
- `packages/server`：单进程 Hono 服务端——`GET /api/session`、`POST /api/beat`（SSE：`progress`/`passage`/`state`/`done`/`error`）、`POST /api/reset`、`GET /api/author/{session,beat/:seq}`，静态托管与 SPA fallback；一拍单飞（并发 409），断连三路都接 `AbortController`。
- `packages/server/src/session.ts`：`createSession` 把 boot / 单拍互斥 / abort / usage 累计 / prompt 环形缓冲收在一个不依赖 HTTP 的内核里，路由只是薄适配。
- `JournalEntry.telemetry`（可选）：每拍的模型串与用量，由服务端注入；`replay` 不读它。
- `PassageEntry.beatSeq`（可选）：连接玩家原话与旁白的稳定键；旧日志按 `clock` 回退。
- `ChatResult.cost` / `ChatResult.retries`：把 pi-ai 报回的金额与重试次数透出来，作者模式要显示。
- `content/starter-town.json`：世界内容从 TS 代码变成 git 跟踪的 JSON 数据包（含新增 `title`）；`packages/content` 提供 `loadContentPack` / `contentHash` / `STARTER_TOWN_PATH`，运行时字段由 `seedCharacters()` 补空。
- `packages/core/src/view.ts`：`playerView` / `authorView` / `beatViews` 三个只读投影，玩家侧输出显示名与可验证状态，作者侧保留原值与全量 journal。
- `packages/core/src/health.ts`：`healthView` 把体检口径抽成纯函数，作者投影与 CLI 试玩器共用。
- `packages/shared/src/dto.ts`：玩家/作者投影与 SSE 帧的线上类型（零 import，浏览器安全）。
- `World.ambient`（可选）：世界常态声明，只读根常量、与 `places` 同性质，不属于事实流；环境类故事事件的前因读它，缺键即不满足。
- `docs/research/storylet-probe.md` §12 §13：v3 10 拍 A/B（两级前因）——世界事件落账 3/3、首条发生在第 1 拍，**净效果 1 个死拍**；同拍与玩家“推门”竞争时裁判判“风胜”，玩家动作被顶掉。
- `tests/storylet-pool.test.ts`：锁住“ambient 与 facts 不许互借”与冷却规则。
- `docs/research/storylet-probe.md` §18 §19：R1 后 3+3 重跑——`no_rate` 21.1%→14.3%、世界事件落账 17%→26%，但空转拍仍在噪声带；逐条核对后修正诊断：多数拒绝有账本依据，瓶颈是骨架与账本状态不相容（“风把闩好的门吹开”），不是裁判拿未落账 claim 当证据。
- `docs/research/storylet-probe.md` §16 §17：两臂各 3 次、每次 10 拍的重复实验——空转拍 base 中位 1 / storylet 中位 2（抽卡无收益），世界事件落账 3/18；否决理由多在引用本拍**未落账**的人物主张（“格蕾妮的拇指正抵在闩销上”），暴露“裁判拿未落账 claim 当证据”；`COOLDOWN_BEATS` 实际与分钟比较，冷却只有 2–3 拍。
- `scripts/storylet-pool.ts`：骨架池（冷却 6 拍、前因只认 `facts`、模板文本）、`pickSkeleton` / `causesFor` 与填肉入口。
- `docs/research/storylet-probe.md` §10 §11：v2 10 拍 A/B（冷却 + 紧前因 + 模板文本）——世界事件落账 2/2、抽卡边际成本 0，但空转拍 2/10 → 3/10：“无因不抽”让抽卡只能事后跟风，填不到最早的静。
- `BeatInput.claimSource`：世界事件作为 claim 第三来源的注入点，只读账本、产出仍由裁判裁决；缺省时一拍只有玩家与人物，抽卡失败只丢世界事件并注 `notes`。
- `docs/research/storylet-probe.md` 增 §7 §8：填肉 3 条（硬检查全过，软规则被破），10 拍 A/B（空转拍 3/10 → 1/9，但 +21% 墙钟、一张牌连抽 6 次、7 条世界事件只落账 1 条）；同一份文档记录“第一版净收益为负”与四个实现级修正点（后经 3 次重复判定为噪声，见 §16）。
- `docs/research/storylet-probe.md`：6 次真实裁决的 storylet 探针（非人 actor 可行，缺前因会被拒，竞争臂世界事件 0/3 落账，裁判自造前提）；`scripts/probe-storylet.ts` 可重跑，`--replay` 不重复调用。
- storylet 定为 claim 第三来源：作者骨架 + 只读条件，抽卡产出世界事件，模型只填文本；不写账本、不做多拍进度。
- `docs/research/fact-structure.md`：6 拍 fact 结构化 smoke（actor/kind 10/10，`facts/beat` 1.67，单样本不作密度结论）。
- `docs/research/cache-prefix.md`：6 拍缓存计量（cognition cacheRead 6144 / referee 4608 / narration 0，cacheWrite 全 0）与“不能归因”的说明。
- `fact` 可选 `actor` / `kind`：`actor` 是动作发出者，`kind` 为 `speech / promise / threat / lie / transaction / identity / state / other`；旧 fact 无字段仍可 replay。
- `journal` 记录每拍新增的 `experience` 与 `driveHits`，`replayCharacters` 能只用 journal 重建人物记忆与热度（不再依赖进程内存）。
- `docs/research/world-baseline.md`：20 拍基线（`fact` 24 条、`facts/beat` 1.20、`fact/claim` 0.27、`know` 2 条、`transfer` 3 / `consume` 0 / `move` 0、无变化拍 5/20、2 次折场），并记录“事实密度未达 ≤1.0”的三类残留。
- `docs/research/multi-agent-architectures.md`：Claude Code Agent Teams / Orca·Herdr / DeepSeek Super-agent / pi 生态的编排架构调研，以及 ai-world 保留裁判作为唯一提交层的理由。
- `scripts/experiment-multi-round.ts`：baseline / self-retry / cross-talk 三臂的一拍内多轮对话实验，输出 journal/passage/metrics/report。
- `docs/research/multi-round-experiment.md`：pilot 6 拍三臂结果（回声率、no_rate、成本、硬冲突）与结论。

### Changed
- 版本号抬到 `0.0.2`：tag、根 `package.json`、本文件的版本段三处一致由 Release 工作流校验，子包 `version` 不参与发布。
- 玩家壳与作者壳同在一个 SPA，纯前端开关切换；两套只读投影（玩家 / 作者）分成两个端点，隔离靠投影纯函数 + 源码扫描，不靠服务端开关。
- 世界内容改为根 `content/<world>.json`（git 跟踪）；作者视图可编辑 `core` / `voice` / `drives` / `beliefs` / `canon`，保存只写盘，新局才生效。
- 生产态改为单进程：`pnpm serve` 同时给 API 与 `packages/web/dist`；开发态拆成 `dev:server` + `dev:web`（Vite 热更新，`/api` 反代）。
- `docs/design/tasks.md` 只保留未完成任务卡：设计口径按主题进设计文档，下一步候选进 `backlog.md` §5。
- 仓库改为 pnpm workspace：`packages/{shared,core,content}`，包入口是 `.ts` 源码（`exports` 指向 `src/index.ts`，无构建步骤）；`npm install` / `npm test` 等命令换成 `pnpm`，锁文件由 `package-lock.json` 换成 `pnpm-lock.yaml`。
- `AGENTS.md` 结构一节改为按包描述依赖方向（`shared ← core ← content ← server ← web`），并写明包入口策略。
- `docs/design/build.md`：CI 改为 `pnpm install --frozen-lockfile`；抬版本改为只改根 `package.json`。
- `AGENTS.md`：第 4 条补“空 `deltas` 不是状态”，新增第 9 条“`phys` 键要能写出解除者”；结构一节注明 `claimSource` 是唯一世界事件注入点。
- `README.md`：用例数与每拍/20 拍时间口径按实测更新，补实验脚本入口。
- `docs/design/backlog.md` §4：标注 20 拍基线在 R1 之后已过期，重跑前不作判据。
- `docs/db/schema.md` §9：`phys` 键登记表（键 / 语义 / 值域 / 挂载 / **解除方式**）与命名原则；`phys` 键保持开放、不冻结，但每个键必须能写出解除方式。
- 裁判规则 9b：`ok` + 空 `deltas` 只表示“发生了”，不得作为否决依据；需要持续的事必须落 `phys` 键。
- `scripts/experiment-storylet.ts` 支持 `--run N` 与 `--report`：按同条件重复出分布（各 run 值 + 中位 + 范围），不再看单点；避让已回退（`avoidKeys` 删除）。
- `describeLedger` 导出，供探针拼出与 `runBeat` 同构的裁判上下文；行为不变。
- 世界事件的前因只从 `facts` 读：没有已确认的前因就不抽；关键词命中不算前因（A/B 里“账本”把“地窖”抽了出来，六次全被拒）。
- 裁判的 `fact` 输出增加 `actor`/`kind` 填法；`describeFacts` 先按 `fact.actor` 是否在场加权，再回退文本匹配；试玩体检表增加 fact 结构化覆盖率。
- `cognition` 的 system 前缀按稳定度重排（core/voice → 输出指令 → canon → drives/beliefs/记忆），并把 provider 的 `cacheRead`/`cacheWrite` 接入 `ChatResult`、`UsageSample` 与试玩体检表。
- 试玩器默认续跑：有 journal 就重放世界与人物记忆，`--fresh` 显式重开一局。
- `fact` 语义收窄：只记会改变后续判断的事件（承诺、威胁、谎言、公开宣告、交易完成、身份揭示、状态改变），账本已记过的状态不再复述；`facts/beat` 从 4.45 降到 1.10–1.20（目标 ≤1.0，未达标）。体检表增加 `facts/beat` 与「无变化拍」。
- `ContentPack.aliases`：额外检索词，只用于事实切片匹配（裁判把玩家写成“玩家”，而显示名是“你”）。
- 知识写入收窄：普通对话不再逐句 `know`；`know` 只用于听众原本不知道且以后会用的信息（秘密、计划、债务、身份、跨场景承诺），在场者的即时记忆交给 `observations`。体检表增加 `know/claim` 与平均听众数。
- 秘密探针改为耳语，并要求 `know.who` 只列确实听见的人。
- 写操作语义清理：`give` → `transfer`（任何持有变化，含抢夺/没收），`take` → `consume`（物品离开世界）；旧 journal 的 `give`/`take` 只作 replay 别名。
- 试玩体检表增加写操作分布、`know_rate`、duration 分桶、名字泄漏、每拍墙钟、物质 op 按 actor 拆分、净持有变化与回滚原因；`--auto` 探针混入短对话/物理/长动作/知识交换/消耗，长动作只跑一次，移动探针放末拍。
- 裁判增加 `duration` 与当前 `clock` 的语义澄清：长动作按实际耗时推进时间，不因当前 clock 尚早被拒。
- 人物/物品显示名进入 `ContentPack.names/items`；认知 prompt、旁白、试玩场景与体检表统一用名字，不再把 `player/ann/doc` 等 id 写进正文。
- `typecheck` 现在覆盖 `scripts/`（实验脚本不再绕过类型检查）。
- 玩家 UI 布局定稿：单栏阅读面 + 顶部细栏 + 底部输入 + 按需右抽屉；三栏仅作者/调试模式，记入 backlog。
- 架构决策：裁判仍是唯一写入口；per-character agent 与 Super-agent 式中央代理不直接写世界状态，最多作为 claim 来源/导演层。

### Fixed
- 文档校正：`60-server.md` 说 `play.ts` 与 `session.ts` 共用 boot 逻辑（实际是各自持有同一套纯函数）；研究文档里的运行命令统一到 `pnpm`；`docs-map` 与 backlog 的 storylet 结论补到 §18 §19（R1 后重测仍无收益）。
- `/` 与 SPA fallback 返回 `application/octet-stream`，浏览器直接下载而不是渲染：content-type 改为按**实际发出的文件**判定。
- 「此刻」抽屉首屏就常开、`Esc` 关不掉、遮住「停止」与「此刻」按钮：`<dialog>` 不再直接写 `display`，改用 `hidden` + `open:flex`。
- 玩家视图的「谁在这里」把灯、门、地窖门列成人：投影改用人物白名单。
- 重启后作者视图的体检表报 0 次写操作：落账名单改由 `journal.committed` 提供，不再依赖内存集合。
- 作者视图改标题后开新局，顶栏仍显示旧标题：标题改从内容包取。
- `dev:server` / `serve` 漏了 `--network-family-autoselection-attempt-timeout=2000`：Node 默认 250ms 选路上限会掐断到供应商的握手。
- 文档与注释清理：移除过期的计划编号与 `state.json` 存储描述，修正“裁判优先走 tool calling”的注释，并更新 `fact` 结构化后的遗留项说明。
- 未落 journal 的拍（裁判失败 / 无主张）不再推进人物记忆，重启后记忆与 journal 保持一致。
- 事件流排序恢复：`describeFacts` 之前只匹配实体 id，而事实文本是显示名（“安说…”），`提到在场者 +2` 的权重从未命中，切片退化为纯时间倒序。现在按 id / 显示名 / 别名匹配。
- 时钟只按已提交 claim 的 duration 推进；被拒绝或整条回滚的 claim 不再推进世界时间。
- `readPiDefaultModel` 的用例先清掉 `PI_MODEL`：在 pi 会话里跑测试时该环境变量优先级更高，会把用例跑红。
- 折场的“时间跳跃 ≥240 分钟”改用上一拍结束时刻判断，长时间跳跃能真正触发。
- 人物认知现在能看到玩家本拍的输入（此前只有裁判看得到）。
- 旁白抛错或返回空文本时不再丢拍：journal 先落，passage 用事实摘要兜底并标记 `fallback`。
- 裁判上下文的持有物补上 `item(id)` 映射；体检表只统计已提交 claim 的写操作，不再把回滚的 op 算成世界变化。

### Removed
- `packages/content/src/starter-town.ts`：世界内容不再以 TS 代码形式存在，改为根 `content/starter-town.json`；运行时字段（`experience` / `busyUntil`）由 `seedCharacters()` 补空。

## [v0.0.1] - 2026-11-21
### Added
- GitHub Actions CI：push / PR 跑 `npm ci`、`npm run typecheck`、`npm test`。
- GitHub Actions Release：push `vX.Y.Z` tag 时从本文件的对应版本段创建 GitHub Release。
- MIT License。
- 世界账本：5 类状态（所在 / 持有 / 物质键 / 关系 / 知识），7 个写操作，全部纯函数、可重放。
- 事件流：事实只增不改，被推翻的旧事实以 `supersededBy` 保留。
- 唯一写入口：裁判一词一批结算，`verdict:'no'` 为一等公民；同一裁决内的改动事务化，失败整条回滚。
- 单次自由认知：人物无技能表、无工具、无动作词表，一次调用进出，产出 `inner` 与 `outward`。
- 时间模型：单一 `clock` 分钟数，时长归属本拍最长动作；无等距 tick。
- 场景：进入装配、场景内只追加、按地点变化 / 时间跳跃 / 拍数 / 体积折场。
- 内容包：酒馆与街道两个地点，安 / 道森医生 / 科迪 / 格蕾妮四个人物，威士忌、吗啡、私酒、钥匙等地窖与门灯规则。
- 试玩器 `scripts/play.ts`：交互逐拍推进，退出时输出体检表（拍数、折场、no_rate、空结果、长动作、分角色耗时与重试）。
- 测速脚本 `scripts/probe-latency.ts`：对照工具调用与纯文本两种输出通道的耗时与 token。

### Changed
- 模型配置键改为按调用点命名：`cognition` / `referee` / `narration`，替换不可读的 `fast` / `strong` / `mid`。
- 默认模型改为从 pi CLI 自身设置推导，代码内不再写死模型串；换供应商只改配置。
- 事件流喂给裁判的条数由"最后 8 条"改为按在场者与新鲜度择优取 12 条，被推翻的事实不再喂。

### Fixed
- 同一拍内多个人物的认知改为并发发起，一拍总时长下降约 15%。
- 单个人物调用失败降级为"本拍沉默"，不再中断整拍；裁判失败降级为"本拍无进展"，账本不动。
- 同一裁决内的多个写操作改为事务化，避免"钱付了货没到"。
- 裁判输出改为工具调用提交，参数经 schema 校验；模型未调用工具时退回文本 JSON。

### Removed
- 无
