# 设计文档地图

## design/

| 文件 | 内容 |
| :--- | :--- |
| [00-master-design.md](design/00-master-design.md) | 总体设计、已定决策、待定项 |
| [10-world-model.md](design/10-world-model.md) | 三表、账本 5 字段 / 7 op、五条不变式、记忆不对称 |
| [20-referee.md](design/20-referee.md) | 裁判契约、批量结算、三种 verdict、体检指标 |
| [30-cognition.md](design/30-cognition.md) | 人物四层、单次调用、成长三道闸、检索与预算 |
| [40-time-and-loop.md](design/40-time-and-loop.md) | clock 与一拍、时长归属、时间唯一出口 |
| [50-llm.md](design/50-llm.md) | pi-ai 接入、四个模型角色、Context 入档、测试策略 |
| [60-server.md](design/60-server.md) | 服务端进程、一拍生命周期、中止语义、内容生命周期、两种壳、包结构与组件方案 |
| [backlog.md](design/backlog.md) | 延后项与触发条件、监控指标、已知失败模式、下一步候选、UI 待办（说话人分层、思考过程反馈） |
| [build.md](design/build.md) | 环境、游玩、模型配置、产物位置、故障处理 |
| [config.md](design/config.md) | 模型配置、模型串格式、凭据来源 |
| [tasks.md](design/tasks.md) | 【临时】未完成的任务卡片（约定进设计文档，候选进 backlog §5） |

## db/

| 文件 | 内容 |
| :--- | :--- |
| [schema.md](db/schema.md) | ledger / fact / journal / passage / character / experience |

## ui/

| 文件 | 内容 |
| :--- | :--- |
| [DESIGN.md](ui/DESIGN.md) | 玩家阅读面布局、视觉方向与交互契约 |

## 调研与基线

调研与基线证据不入库：跑出来的东西留在 `data/`（不入库）与 git 历史里，结论写进 `docs/design/backlog.md`。

## reference/

| 文件 | 内容 |
| :--- | :--- |
| [westworld-canon.md](reference/westworld-canon.md) | 《西部世界》设定底本：12 人物 / 8 地点 / 7 概念 / 可复用台词 / 文字模拟的可行性边界 |

## 其他

| 文件 | 内容 |
| :--- | :--- |
| [../CHANGELOG.md](../CHANGELOG.md) | 版本变更记录 |
| [../LICENSE](../LICENSE) | MIT 许可证 |
| [../AGENTS.md](../AGENTS.md) | 项目规则（做错会返工的约束） |

## api/

| 文件 | 内容 |
| :--- | :--- |
| [00-api-index.md](api/00-api-index.md) | 端点索引、两种投影的允许/禁止字段 |
| [api-public.md](api/api-public.md) | 基址、响应体结构、SSE 帧格式、时间与并发约定 |
| [error-code.md](api/error-code.md) | 错误码表与 HTTP 状态码映射 |
| [10-api-session.md](api/10-api-session.md) | `GET /api/session`、静态托管与 SPA fallback |
| [20-api-beat.md](api/20-api-beat.md) | `POST /api/beat`（SSE）、`POST /api/reset` |
| [30-api-author.md](api/30-api-author.md) | 作者投影三个端点、内容保存、prompt 缓冲 |

## 尚未创建

- `design/test.md`：测试环境与流程说明，暂由 `build.md` 承担
