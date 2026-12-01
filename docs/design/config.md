# 配置说明

## 1. 模型配置（`config/models.json`）

**模型只有一个来源：`config/models.json`。** 缺了这个文件、或缺任何一个角色，启动直接报错退出——
不读 pi 的 `~/.pi/agent/settings.json`，也不看 `PI_MODEL` / `PI_PROVIDER`。
别的会话在用 pi 的那份配置；本项目是一个独立项目，有自己的模型配置。

```json
{
  "models": {
    "cognition": "opencode-go/deepseek-v4.1-flash",
    "referee": "opencode-go/deepseek-v4.1-flash",
    "narration": "opencode-go/deepseek-v4.1-flash",
    "suggest": "opencode-go/deepseek-v4.1-flash"
  },
  "sessionIdPrefix": "play"
}
```

键名就是调用点：`cognition` = 人物认知，`referee` = 裁判，`narration` = 渲染，`suggest` = 动作提示。
每个值都是 `provider/modelId` 的完整串。

| 字段 | 必选 | 说明 |
| :--- | :--- | :--- |
| `models.cognition` | **是** | 人物认知角色 |
| `models.referee` | **是** | 裁判角色 |
| `models.narration` | **是** | 渲染角色 |
| `models.suggest` | 否 | 动作提示角色；缺省跟随 `cognition`，不另立一档（`50 §2`） |
| `sessionIdPrefix` | 否 | opencode 的路由头前缀，缺省 `play`；每次运行追加随机后缀 |
| `retry` | 否 | 临时错误重试：`{ enabled, maxRetries, baseDelayMs }`。缺省取 `packages/core/src/llm.ts` 的 `DEFAULT_RETRY`（唯一来源）；不写就等于缺省，不必把默认值抄进文件 |
| `autoAdvance.maxBeats` | 否 | 一次自走回合最多推进几拍（整数，clamp `[1,12]`，缺省 3）。**由客户端计数并消费**，服务端只经 `GET /api/session` 下发；它不是世界状态，不进 journal |

这份文件实际是**运行配置**，不只装模型：`retry` 与 `autoAdvance` 都不是模型串。名字沿用 `models.json` 是因为路径被 `AI_WORLD_CONFIG` 钉住了。

### 1.1 不做任何隐式回退

- 文件读不到 → 报错（不猜默认值）。
- 角色没写 → 报错，错误信息点名缺的是哪个角色。
- 角色写成空串 / 非字符串 → 报错。
- 环境变量 `PI_MODEL` / `PI_PROVIDER` 与 pi 的 `settings.json` **一律不参与**模型解析；它们属于 pi 自己，不属于这个项目。

**凭据仍从 pi 拿**：只读 `~/.pi/agent/auth.json` 里的 key（见 [build.md](build.md)），不另存一份密钥、不改写 pi 的登录状态。这是唯一与 pi 共享的东西：**它给钥匙，不给模型**。

启动第一行打印实际使用的四个模型串，调错当场可见。
## 2. 模型串格式

`provider/modelId`，provider 必须在 pi-ai 的供应商目录里（`@earendil-works/pi-ai/providers/all`）。常用：

| 串 | 输入 $/M | 输出 $/M |
| :--- | :--- | :--- |
| `opencode-go/deepseek-v4.1-flash` | 0.15 | 0.60 |
| `opencode-go/deepseek-v4-pro` | 0.66 | 1.98 |
| `deepseek/deepseek-flash`（直连） | 0.30 | 1.20 |
| `deepseek/deepseek-v4-pro`（直连） | 1.32 | 3.96 |

## 3. 凭据

- **订阅式供应商**（`opencode-go`）：复用 pi CLI 的 `~/.pi/agent/auth.json`，只读，不另存 key。
- **环境变量**：直连供应商从环境读（如 `DEEPSEEK_API_KEY`）。
- 显式 `apiKey` 优先级最高（本程序暂不使用）。

### 重试为什么由库负责

`pi-ai` 自带 `retryAssistantCall(produce, policy, signal)`：只重试它判定为**可重试**的错误（连接重置、超时、5xx），配额与鉴权错误立刻返回。`llm.chat` 走的正是这条路径，重试次数会计入体检表。

实测边界（别再猜）：`Connection error.: AggregateError (ETIMEDOUT)` 判为可重试；`Unable to connect. Is the computer able to access the url?` 判为不可重试。

注意：安装的 pi CLI 构建里找不到消费 `settings.retry` 的代码，"pi CLI 的默认重试就是这一套"这句话**没有证据**，不要据此推断 CLI 与本项目的重试行为一致。

## 4. 其他运行时参数

配置文件只有一份（`config/models.json`，含模型、`retry`、`autoAdvance`）；其余仍是写在代码里的常量：

| 项 | 值 | 位置 |
| :--- | :--- | :--- |
| 单拍上下文上限 | 16k tokens | `docs/design/30-cognition.md` |
| 折场阈值 | 12 拍 / 16k / 地点变化 / 时间跳跃 240 分钟 | `packages/core/src/scene.ts` |
| 检索半衰期 | 48 分钟 | `packages/core/src/character.ts` |
| 世界选择 | `AI_WORLD` 环境变量，缺省 `starter-town` | `packages/content/src/load.ts` 的 `DEFAULT_WORLD`（唯一来源） |
| 试玩存档目录 | `data/<world>/` | `packages/core/src/store.ts` 的 `dataDir()`（唯一来源） |
| 模型配置文件路径 | `config/models.json`，`AI_WORLD_CONFIG` 可覆盖 | `packages/core/src/config.ts` 的 `DEFAULT_CONFIG_PATH` |
| pi 状态目录 | `~/.pi/agent` | `packages/core/src/config.ts` 的 `piAgentDir()` |
| 重试策略缺省 | `true / 2 次 / 800ms` | `packages/core/src/llm.ts` 的 `DEFAULT_RETRY` |
