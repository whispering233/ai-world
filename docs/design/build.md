# 构建、运行与部署

服务端与阅读面落地后有两个运行入口：浏览器（`pnpm dev:server` + `pnpm dev:web`，或生产态 `pnpm serve`）与 CLI 试玩器（`pnpm play`，只跑世界层、打体检表）。世界内核仍是 `.ts` 源码直跑，没有编译步骤；只有前端有 `vite build`。

## 1. 环境

| 项 | 要求 |
| :--- | :--- |
| Node | ≥ 22.6（类型剥离） |
| 模型凭据 | `~/.pi/agent/auth.json`（**只读复用** pi CLI 的登录，不另存 key） |
| 网络 | 首切片直连供应商；离线不可用 |

```sh
pnpm install       # 工作区一次装完（服务端 + 前端）
pnpm typecheck     # 根与各包 tsc --noEmit，必须 0 错误
pnpm test          # vitest，全绿才能提交
```

## 2. 服务端与阅读面

```sh
pnpm dev:server   # http://127.0.0.1:8787，持有世界内存态；启动日志打印四个角色的模型串
pnpm dev:web      # http://127.0.0.1:5173，/api 反代到 8787
pnpm build        # vite build → packages/web/dist
pnpm serve        # 单进程：API + 静态资源
```

- 开发态两个终端：服务端常驻持有世界，前端改代码热更新，互不重启。
- 世界数据在 `data/<world>/`（`journal.jsonl` + `passage.jsonl`）；内容在 `content/<world>.json`（git 跟踪）。
- `POST /api/reset {world?}` = 开新局：切到该世界的存档目录、清两条日志、按磁盘上的内容包重建；不带 `world` 就是重开当前世界。前端必须二次确认。
- 换世界：进程启动读 `AI_WORLD`（缺省 `starter-town`），之后玩家在「新的一局」里选包（列表来自 `GET /api/session`）。
- 作者壳：顶栏 `⋯` 菜单「作者视图」或 `Ctrl/Cmd+Shift+D`；切换不重置任何状态。
- 内容编辑只在新局生效；保存后顶栏常驻“内容已变更，未生效”。
- `--network-family-autoselection-attempt-timeout=2000` 对服务端**同样不是可选项**（Node 默认 250ms 选路上限会提前掉断握手，报 `ETIMEDOUT`）；`dev:server` / `serve` / `play` 已带好，手敲命令容易漏。
- `pnpm-workspace.yaml` 里的 `minimumReleaseAgeExclude` 不是装饰：pnpm 12 默认的发布冷却会让 `--frozen-lockfile` 直接拒掉刚发布的依赖版本（实测 `hono`）。

## 3. CLI 试玩

```sh
rm -rf data                              # 从干净世界开始；不复用上一轮账本
node --network-family-autoselection-attempt-timeout=2000 --experimental-strip-types scripts/play.ts --beats 30
AI_WORLD=westworld pnpm play --beats 20  # 换世界：读 content/westworld.json，写 data/westworld/
```

- 出现 `你> ` 后，**一行输入 = 一拍**：写你说的或做的事都算
- 每拍约 50 秒（多人格并发认知 + 裁判结算 + 渲染），30 拍约 25 分钟
- 输入 **`/quit`** 结束并打印体检表；`Ctrl+C` 会跳过体检表
- `--beats N` 只是上限，`/quit` 可随时提前收尾
- 有 `data/` 时自动**续跑**：世界由 journal 重放复原，人物记忆由 `experience` 复原；续跑从新场景开始（场景上下文不落盘）
- `--fresh` 显式重开一局（清掉 journal/passage，替代手动 `rm -rf data`）
- 加 `--auto` 则不需要人输入，按内置脚本跑（用于回归跑分）
- `--network-family-autoselection-attempt-timeout=2000` **不是可选项**：到供应商的 TCP 握手常在 250ms 以上，Node 默认的 250ms 选路尝试上限会把每次连接提前掐断（报 `AggregateError (ETIMEDOUT)`）。手敲命令容易漏，漏了就连不上；`pnpm play` 已带好

试玩重点看三件事：它有没有记住你上一句、有没有人做你没要求的事、拒绝写得对不对。

### 3.1 体检表必须回答

- `no_rate`（按有风险的 claim 分桶）
- 写操作分布：`move/transfer/consume/phys/rel/fact/know`
- `facts/beat`：事实数 / 拍数；配合 `FACT_BUDGET = 12` 看裁判能看多远（≤1.0 = 12 条覆盖一整场 12 拍）
- `fact` 结构化覆盖率：带 `actor` / `kind` 的 fact 比例；低就说明裁判没按要求填
- `cacheRead` / `cacheWrite`：provider 报回的缓存命中量；不报时只显示 0，不能推断“没命中”
- `know_rate`：`know` 占全部写操作的比例
- `know/claim` 与平均听众数：判断是否又变回逐句广播
- `duration` 分桶：0–3 / 4–30 / 31–239 / ≥240 分钟
- 名字泄漏：正文里出现 `player/ann/doc/cody/granny` 等 id 的次数
- 物质 op 按 actor 拆分（player / NPC）与结束时的净持有变化
- `item`/持有错误与回滚 notes（例如把显示名当 item id）
- 空结果、长动作（`duration≥240`，不再要求空 deltas）、每拍墙钟耗时

### 3.2 `--auto` 探针

回归跑分不能只喂短对话，否则“物质不流动 / 时间钉死”可能只是探针 artifact。探针至少混合四类：

| 类型 | 例子 | 看什么 |
| :--- | :--- | :--- |
| 短对话 | “我问老板娘还有没有酒。” | no_rate、人物接话 |
| 等待 / 谈话 | “我在靠墙的桌边坐了一会儿，等雨小一点。” | duration 是否落在 4–30 分钟 |
| 物理动作 | “我把两枚银元放在柜台上。” | `transfer/consume/move/phys` 是否出现 |
| 长动作 | “我趴桌上睡到天亮。” | duration 是否 ≥240，clock 是否推进 |
| 知识交换 | 耳语“账本在柜台下面” | `know` 是否只给自己听见的人 |
| 事实守卫 | 交易 / 承诺 / 威胁 / 谎言 / 公开宣告各一条 | 这 5 类事件必须仍落 `fact`，减量不能减掉信号 |

长动作只跑**一次**，避免自动循环把“睡一整夜”重复成假长动作。移动探针放在**最后一拍**：出门后可能被门闩锁在外面，不能污染前面的基线。长动作若被拒，先看场景是否成立（时间是否已到、玩家是否在场），不要为了凑 ≥240 分钟而加强制时长表。

`scripts/experiment-multi-round.ts --long` 在第 5 拍插入“等雨四个钟头”；实测 duration 240、clock 9→249、`fmt` 从子夜变拂晓。默认不加，避免改写短对话基线。

`scripts/experiment-multi-round.ts --focus --mode baseline` 每拍轮换一个在场人物作为 `playerTo`；只接 baseline，与 `--long`/`--unlock` 互斥。默认不加。

## 4. 产物位置

| 路径 | 内容 |
| :--- | :--- |
| `data/<world>/journal.jsonl` | 每拍的 claim / verdict / 观测（**账本的唯一凭据**，可重放） |
| `data/<world>/passage.jsonl` | 已发出的叙述文本（只增不改） |

`data/` 是追加写的：同一目录连跑两次会把两轮拍混进同一张体检表，重开一局前先删。

## 5. 模型配置

默认模型**跟着 pi CLI 自己走**，不在代码里写死：

```text
model 侧：config/models.json 显式值 > PI_MODEL > ~/.pi/agent/settings.json 的 defaultModel
provider 侧：PI_PROVIDER > ~/.pi/agent/settings.json 的 defaultProvider
两侧都取到，才能拼出 provider/modelId；都取不到就启动报错，不回退内置常量
```

`config/models.json` 只写要覆盖的角色（`cognition` 人物认知 / `referee` 裁判 / `narration` 渲染 / `suggest` 动作提示）；四个角色缺省指向同一模型。仓库自带的这份是**空模板**，一个模型串都不钉。启动第一行会打印实际使用的模型串，调错立刻可见。

换供应商只改配置，不改代码。凭据从 `~/.pi/agent/auth.json` 只读解析，本程序不改写 pi 的登录状态。

## 6. 测速（可选）

```sh
node --network-family-autoselection-attempt-timeout=2000 --experimental-strip-types scripts/probe-latency.ts
```

对照两种输出通道（带工具 / 纯文本）的总耗时、输入输出 token、首字耗时，用来判断变慢是出在供应商、输出量还是工具调用上。

### 6.1 20 拍回归基线

```sh
pnpm experiment:multi-round -- --beats 20 --tag baseline-2x --force
```

单臂（baseline）：只跑当前生产路径，产物在 `data/experiment/<tag>/baseline/`，`report.md` 是汇总与样本；`backlog.md` §4 那张基线表就是它跑出来的。设计与指标见 [../research/multi-agent-architectures.md](../research/multi-agent-architectures.md) §6。

## 7. 常见故障

| 现象 | 含义 | 处理 |
| :--- | :--- | :--- |
| `裁决失败（本拍无进展）` | 裁判三次尝试全失败 | 该拍空转、账本不动，继续输入即可 |
| `/api/advance` 返回 `outcome:'silent'` | 这一拍没人开口，世界没有前进 | 正常停，不是错误；客户端交还控制权即可 |
| `认知失败（本拍沉默）：<人>` | 某个人物调用失败 | 它这拍没开口，其余人照常结算 |
| `Provider is not configured` | 模型串的 provider 与凭据不匹配 | 检查 `settings.json` 的 `defaultProvider` 与 `auth.json` |
| 所有调用立刻报 `AggregateError (ETIMEDOUT)` | 启动命令漏了 `--network-family-autoselection-attempt-timeout=2000`，Node 250ms 选路上限掐断了慢链路连接 | 用 `pnpm play`，或手敲命令时补上该 flag |
| 重试次数持续上涨 | 供应商抖动 | 属预期，重试只覆盖可重试错误；配额类错误立即失败 |

## 8. 分发

不分发。运行依赖本机的 pi 凭据与 `packages/`、`content/`、`config/` 三处源码目录，拷走即可运行（前端需先 `pnpm build`）。

## 9. CI

`.github/workflows/ci.yml` 在 push 到 `main`、PR 和手动触发时跑：

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

**不跑 `pnpm play`**：它需要模型凭据与网络，结果不可重复。模型调用的回归靠 `scripts/play.ts --auto` 在本机跑，不进 CI。

CI 用 Node 22 与 pnpm 缓存（`pnpm/action-setup` 的版本取自根 `package.json` 的 `packageManager` 字段）；本地等价命令就是上面三条。`pnpm-lock.yaml` 必须提交，CI 用 `--frozen-lockfile` 而不是 `pnpm install`。

**两个平台都跑**：`ubuntu-latest` 与 `windows-latest` 各一份，命令完全相同。只跑 Linux 是不够的：路径分隔符、大小写不敏感的文件系统、CRLF、`renameSync` 的原子性都只在 Windows 上暴露，而这套代码的开发者就在 Windows 上。两个平台互不快速失败（`fail-fast: false`），一次能看全。

## 10. Release

`.github/workflows/release.yml` 在 push `vX.Y.Z` tag 时运行：先校验 tag 与 `package.json` 的 `version` 一致，再由 `hermannm/release-from-changelog` 从根 `CHANGELOG.md` 的 `## [vX.Y.Z] - 日期` 段创建 GitHub Release。

发布步骤：

```sh
# 1. 把 Unreleased 段改成 ## [vX.Y.Z] - 日期，并在顶部补新的 ## [Unreleased]
# 2. 抬版本（手工改根 package.json 的 version；子包 version 不参与发布）
# 3. 提交、打 tag（annotated，与 v0.0.2 一致）、推送
git commit -am "release: v0.0.3"
git tag -a v0.0.3 -m "v0.0.3"
git push origin main        # 先推 main，等 CI 绿
git push origin v0.0.3      # 再推 tag，触发 Release
```

推送前跑一次 `gh auth status`：多账号机器上必须确认生效的是本人（必要时 `gh auth switch`），`gh` 与 `git push` 走同一套 https 凭据；`--tags` 会把本地所有 tag 一并推上去，单独推一个更安全。

**不做 npm publish**：本项目是 `private: true` 的应用，不是库。**不做桌面打包**：没有 Electron 壳。tag 只从已通过 CI 的 `main` 打。

License：MIT，见根目录 `LICENSE`。
