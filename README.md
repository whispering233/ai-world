# ai-world

单机单人、中文、阅读式的文字模拟世界。

**世界有一本可被验证的账本，人物只有一次判断，二者之间由唯一的裁判连接。**

你输入一句话，只是往世界里投一条主张：在场人物各自决定说什么、做什么，裁判结算成账本，叙述按回合生长。之后世界会自己再走几拍——一次发言就是一拍，直到有人把话交回给你、场景折了，或者走满 `maxBeats`。浏览器里读，作者视图里看它是怎么结算的。

当前版本 `v0.0.3`，变更与已知限制见 [CHANGELOG.md](CHANGELOG.md)。

## 现在能做什么

| 能力 | 现状 |
| :--- | :--- |
| 推进对白 | ✅ 一拍一次结算（并发认知 + 裁判 + 渲染），**一个回合读一段正文**；每拍耗时随模型而定（数秒到数十秒） |
| 世界自走 | ✅ 玩家拍之后自动续拍，打字即暂停；「继续」关掉软停再走一轮 |
| 可验证账本 | ✅ 所在 / 持有 / 物质键 / 关系 / 知识 / 结构化事实，全部可重放 |
| 世界背景 | ✅ 世界基底 + 逐地点描述，按你所在的地点进入人物与旁白的上下文；裁判只看账本与规则 |
| 叙事只增不改 | ✅ 已发出的正文不回改 |
| 时间流动 | ✅ 以最长的动作推进；8 回合 28 拍推进约 41 分钟，长动作探针 240/480 分钟 |
| 浏览器阅读面 | ✅ 单栏散文 + 按需抽屉，正文档位 17px / 1.85；上滚不抢位置，新拍到达可一键回底 |
| 作者视图 | ✅ 三栏：拍列表 / 同一份正文 / claims·verdicts·账本·体检·内容编辑；**也能直接发拍** |
| 物质流 / 知识通胀 | ⚠️ 物质流已能成交（酒/杯子/纸牌/左轮）；知识通胀未复现，见 [backlog.md](docs/design/backlog.md) §2 |
| 世界是数据 | ✅ `content/` 下每个 JSON 是一个世界（当前只有 `westworld`）；加一个文件就是新世界，各自独立存档，开新局生效 |

## 开始玩

```sh
pnpm install
pnpm build     # 只有前端需要构建
pnpm serve     # 打开 http://127.0.0.1:8787
```

需要 Node ≥ 22.6。**模型配置在 `config/models.json`**（四个角色都必填，缺了启动即报错）；凭据只读复用 pi 的 `~/.pi/agent/auth.json`，模型不走 pi 的配置。

- `Enter` 发送，`Shift+Enter` 换行；顶栏「此刻」看你在哪、身上有什么、知道什么。
- 输入区上方可指定「对谁说」：`自动`（按正文里的唯一人名推断）/ `所有人` / 某位在场者；键盘 ←/→ 切换，Space 或 Enter 选中。
- `⋯` → 新的一局里可以换内容包：选另一个包就是另一个世界，也是一份独立存档（`data/<world>/`）。
- `Ctrl/Cmd+Shift+D` 或 `⋯` 菜单切作者视图；切换不重置正文与输入框，滚动位置靠 localStorage 恢复。
- 想改前端代码：两个终端跑 `pnpm dev:server` + `pnpm dev:web`，打开 `http://127.0.0.1:5173`（Vite 热更新，`/api` 反代到 8787）。

世界数据在 `data/<world>/`（`journal.jsonl` + `passage.jsonl`，不入库），内容在 `content/<world>.json`（git 跟踪）。开新局时选的包决定读哪个文件、写哪个目录；进程默认包由 `AI_WORLD` 决定（缺省 `westworld`）。删掉 `data/<world>/` 就是那个世界的干净存档；服务端重启会自动从 journal 重放续跑。

也可以只用 CLI 跑世界层、出体检表：

```sh
pnpm play -- --beats 20 --auto
pnpm play -- --beats 5 --auto                        # 短跑一次；读 content/westworld.json，写 data/westworld/
```

完整跑法、模型配置与故障处理见 [docs/design/build.md](docs/design/build.md)。

## 开发

```sh
pnpm test          # vitest（确定性用例，不连模型、不需要凭据）
pnpm typecheck     # 根 + 各包 tsc --noEmit，必须 0 错误
pnpm play -- --beats 20 --fresh --auto   # 20 拍，出体检表
pnpm experiment:multi-round -- --beats 8 --tag smoke --force   # 8 回合自走基线
```

包结构：`packages/{shared,core,content,server,web}`，依赖方向 `shared ← core ← content ← server ← web`，包入口是 `.ts` 源码（无构建步骤）。发布、tag 与版本号约定见 [docs/design/build.md](docs/design/build.md) §10。

前端 chrome 是 `antd` 6 + `@ant-design/x` 2（不自绘基础件）；层叠、色板与排版口径见 [docs/ui/DESIGN.md](docs/ui/DESIGN.md) §0。

实验脚本（一次性，证据落 `data/`，不入库）：`scripts/experiment-multi-round.ts`（`--beats` / `--focus` / `--long` / `--unlock`）。结论只写进 `docs/design/backlog.md`；storylet 已冻结，重测需重建 harness。

约束见 [AGENTS.md](AGENTS.md)：只有裁判能写账本、人物没有技能表、时间只有一个出口、玩家视图不出现引擎语义。

## 文档

| 文件 | 内容 |
| :--- | :--- |
| [docs/docs-map.md](docs/docs-map.md) | 设计文档索引 |
| [docs/design/00-master-design.md](docs/design/00-master-design.md) | 总体设计与已定决策 |
| [docs/design/60-server.md](docs/design/60-server.md) | 服务端、一拍生命周期、两种壳、组件方案 |
| [docs/api/00-api-index.md](docs/api/00-api-index.md) | 接口索引与两种投影 |
| [docs/ui/DESIGN.md](docs/ui/DESIGN.md) | 阅读面与作者视图的布局、视觉、交互契约 |
| [docs/db/schema.md](docs/db/schema.md) | 数据结构 |
| [docs/reference/westworld-canon.md](docs/reference/westworld-canon.md) | 《西部世界》设定底本（写内容包时的事实依据） |
| [docs/design/backlog.md](docs/design/backlog.md) | 延后项、监控阈值、已知失败模式、下一步候选 |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更 |

## License

[MIT](LICENSE) © 2026 whispering233
