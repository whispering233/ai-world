import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadModelConfig } from './config.ts'

const dirs: string[] = []

function file(content: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), 'ai-world-cfg-'))
  dirs.push(dir)
  const path = join(dir, 'models.json')
  if (content !== null) writeFileSync(path, content)
  return path
}

const ALL = { cognition: 'p/m', referee: 'p/m', narration: 'p/m', suggest: 'p/m' }

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
})

describe('loadModelConfig：模型只从 config/models.json 读', () => {
  it('四个角色都写明时原样采用', () => {
    const cfg = loadModelConfig(file(JSON.stringify({ models: ALL })))
    expect(cfg.models).toEqual(ALL)
  })

  it('文件不存在就抛错：不跟随 pi、不猜默认值', () => {
    expect(() => loadModelConfig(file(null))).toThrow(/读不到/)
  })

  it('空模板抛错（读不到任何角色）', () => {
    expect(() => loadModelConfig(file(JSON.stringify({ models: {} })))).toThrow(/缺少 models.cognition/)
  })

  it('只写了一个角色也抛错：其余角色不跟 cognition、不跟 pi', () => {
    const path = file(JSON.stringify({ models: { cognition: 'c/m' } }))
    expect(() => loadModelConfig(path)).toThrow(/缺少 models.referee/)
  })

  it('没写 models.suggest 时跟随 cognition（50 §2，不是外部回退）', () => {
    const cfg = loadModelConfig(file(JSON.stringify({ models: { cognition: 'c/m', referee: 'r/m', narration: 'n/m' } })))
    expect(cfg.models.suggest).toBe('c/m')
  })

  it('显式写了 models.suggest 就用自己的', () => {
    const cfg = loadModelConfig(file(JSON.stringify({ models: { ...ALL, suggest: 's/m' } })))
    expect(cfg.models.suggest).toBe('s/m')
  })

  it('角色写成空字符串时抛错，不静默降级', () => {
    expect(() => loadModelConfig(file(JSON.stringify({ models: { ...ALL, cognition: '  ' } })))).toThrow(/models.cognition/)
  })

  it('retry 与 sessionIdPrefix 解析后总有值（DEFAULT_RETRY / DEFAULT_SESSION_PREFIX）', () => {
    const cfg = loadModelConfig(file(JSON.stringify({ models: ALL })))
    expect(cfg.retry).toEqual({ enabled: true, maxRetries: 2, baseDelayMs: 800 })
    expect(cfg.sessionIdPrefix).toBe('play')
  })

  it('文件里只写要改的 retry 字段，其余落回 DEFAULT_RETRY', () => {
    const cfg = loadModelConfig(file(JSON.stringify({ models: ALL, retry: { maxRetries: 5 } })))
    expect(cfg.retry).toEqual({ enabled: true, maxRetries: 5, baseDelayMs: 800 })
  })
})
describe('autoAdvance.maxBeats', () => {
  const cfg = (autoAdvance: unknown): string =>
    file(
      JSON.stringify({
        models: { cognition: 'p/m', referee: 'p/m', narration: 'p/m' },
        ...(autoAdvance === undefined ? {} : { autoAdvance }),
      }),
    )

  it('缺省 3', () => {
    expect(loadModelConfig(cfg(undefined)).autoAdvance).toEqual({ maxBeats: 3 })
  })

  it('显式值原样采用', () => {
    expect(loadModelConfig(cfg({ maxBeats: 5 })).autoAdvance).toEqual({ maxBeats: 5 })
  })

  it('越界 clamp 到 [1,12]', () => {
    expect(loadModelConfig(cfg({ maxBeats: 0 })).autoAdvance.maxBeats).toBe(1)
    expect(loadModelConfig(cfg({ maxBeats: 99 })).autoAdvance.maxBeats).toBe(12)
  })

  it('非整数抛错，不静默降级', () => {
    expect(() => loadModelConfig(cfg({ maxBeats: 2.5 }))).toThrow(/autoAdvance/)
    expect(() => loadModelConfig(cfg({ maxBeats: '3' }))).toThrow(/autoAdvance/)
  })
})
