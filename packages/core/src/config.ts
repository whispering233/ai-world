/**
 * 模型配置：从 JSON 文件读，缺文件就用 pi 自己的默认值。
 *
 * 为什么要文件：换通道（订阅 / 直连 / 别家）不该改代码。改代码意味着重新跑测试，
 * 而换通道这种事往往发生在"正在跑验收、对方抖动"的时候。
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { RetryPolicy } from '@earendil-works/pi-ai'
import { DEFAULT_RETRY, type ModelRole } from './llm.ts'

export interface ModelConfig {
  /** 四个角色只是调用点标签；允许都指向同一个模型 */
  models: Record<ModelRole, string>
  /** opencode 用会话头做路由；前缀 + 随机后缀。解析后总有值 */
  sessionIdPrefix: string
  /** 临时错误的重试策略。解析后总有值，缺省来自 DEFAULT_RETRY */
  retry: RetryPolicy
  /** 客户端自走回合的播放上限（40 §8、决策 #55）；不是世界状态，不进 journal */
  autoAdvance: AutoAdvanceConfig
}

export interface AutoAdvanceConfig {
  /** 一次自走回合最多推进几拍（不含玩家手打的那一拍），clamp `[1, 12]` */
  maxBeats: number
}

/** 会话前缀的缺省值；每次运行在它后面追加随机后缀。 */
export const DEFAULT_SESSION_PREFIX = 'play'

/** 模型配置文件的缺省路径，`AI_WORLD_CONFIG` 可覆盖。 */
export const DEFAULT_CONFIG_PATH = 'config/models.json'

/** 自走回合的缺省上限（40 §8）：3 拍；上界与折场上限 12 对齐，再大就是死值 */
export const DEFAULT_MAX_BEATS = 3
export const MAX_BEATS_LIMIT = 12

const MISSING_MODEL =
  '未找到模型：本项目的模型只从 config/models.json 读，四个角色都必须写明 `provider/modelId`；不回退到 pi 的 settings.json 或环境变量'

/** pi CLI 的状态目录：`auth.json` 在这里（只取凭据，不取模型）。 */
export function piAgentDir(): string {
  return join(homedir(), '.pi', 'agent')
}

/**
 * 一个角色最终用哪个模型串。
 *
 * 只有一处来源：`config/models.json`。写坏了（空串、非字符串）或没写**都抛错**，
 * 不跟随 pi 的默认值、不看 `PI_MODEL` / `PI_PROVIDER`——其他会话在用 pi 的配置，
 * 本项目是一个独立项目，必须有自己的模型配置。
 */
function resolveRole(role: ModelRole, value: unknown): string {
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  if (value === undefined) throw new Error(`配置错误：缺少 models.${role}。${MISSING_MODEL}`)
  throw new Error(`配置错误：models.${role} 必须是非空字符串（当前 ${JSON.stringify(value)}）。${MISSING_MODEL}`)
}

function build(
  models: Record<string, unknown>,
  prefix: unknown,
  retry: unknown,
  autoAdvance: unknown,
): ModelConfig {
  // 动作提示是旁白之后的一句短输出：没写就跟着 cognition 走，不另立一档（50 §2）
  const suggest = models['suggest'] === undefined ? models['cognition'] : models['suggest']
  return {
    models: {
      cognition: resolveRole('cognition', models['cognition']),
      referee: resolveRole('referee', models['referee']),
      narration: resolveRole('narration', models['narration']),
      suggest: resolveRole('suggest', suggest),
    },
    sessionIdPrefix:
      typeof prefix === 'string' && prefix.trim() !== '' ? prefix.trim() : DEFAULT_SESSION_PREFIX,
    retry: readRetry(retry),
    autoAdvance: readAutoAdvance(autoAdvance),
  }
}

/** 读配置。文件不存在、或四个角色没写全，一律抛错，不静默降级。 */
export function loadModelConfig(path: string): ModelConfig {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    throw new Error(`配置错误：读不到 ${path}。${MISSING_MODEL}`)
  }

  const parsed: unknown = JSON.parse(text)
  const raw = asRecord(parsed) ?? {}
  return build(asRecord(raw['models']) ?? {}, raw['sessionIdPrefix'], raw['retry'], raw['autoAdvance'])
}

/** 唯一取配置入口：自己读 `AI_WORLD_CONFIG`，缺配置就报错退出（不猜默认值）。 */
export function resolveModelConfig(): ModelConfig {
  const path = process.env['AI_WORLD_CONFIG'] ?? DEFAULT_CONFIG_PATH
  return loadModelConfig(path)
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** 文件里只写要改的字段；没写的字段落回 DEFAULT_RETRY。 */function readRetry(raw: unknown): RetryPolicy {
  const record = asRecord(raw) ?? {}
  const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
  const enabled = record['enabled']
  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_RETRY.enabled,
    maxRetries: num(record['maxRetries'], DEFAULT_RETRY.maxRetries),
    baseDelayMs: num(record['baseDelayMs'], DEFAULT_RETRY.baseDelayMs),
  }
}

/**
 * `autoAdvance.maxBeats`：整数，clamp `[1,12]`，缺省 3。
 * 写坏了（非整数、越界以外的类型）**抛错**，与 `models.*` 同一口径——不静默降级。
 */
function readAutoAdvance(raw: unknown): AutoAdvanceConfig {
  const record = asRecord(raw) ?? {}
  const value = record['maxBeats']
  if (value === undefined) return { maxBeats: DEFAULT_MAX_BEATS }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`配置错误：autoAdvance.maxBeats 必须是整数（当前 ${JSON.stringify(value)}）`)
  }
  return { maxBeats: Math.max(1, Math.min(MAX_BEATS_LIMIT, value)) }
}
