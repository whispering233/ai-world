/**
 * 世界背景的端到端注入（docs/design/10-world-model.md §1.1）。
 *
 * 只在路由层能验证的事：`pack.background` 经过 `createSession` 的透传后，
 * 是不是真的按当前地点进了人物/旁白的 prompt，又是不是真的没进裁判的 prompt。
 * 断言看的是 `/author/beat/:seq` 里的原始 prompt，不是代码路径。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatRequest, ChatResult, Llm } from '@ai-world/core'
import { loadContentPack, STARTER_TOWN_PATH } from '@ai-world/content'
import { createSession, type Session } from '../session.ts'
import { authorRoutes } from './author.ts'
import { beatRoutes } from './beat.ts'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
})

function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ai-world-author-'))
  dirs.push(dir)
  return dir
}

/** 真实内容包：要断言的两张地点卡与 premise 都来自 `content/starter-town.json`。 */
function session(llm: Llm): Session {
  const dir = tmpDir()
  const { pack } = loadContentPack(STARTER_TOWN_PATH)
  return createSession({
    worlds: [{ id: 'starter-town', title: pack.title, dir, contentPath: STARTER_TOWN_PATH }],
    world: 'starter-town',
    pack,
    llm,
  })
}

/**
 * 玩家那一拍把玩家与安一起挪到街上：下一拍才有“在场人物”，
 * 否则 cognition 一次都不会被调用，断言会把“没调用”当成“没注入”。
 */
const MOVE_BEAT = JSON.stringify({
  order: ['player'],
  verdicts: [
    {
      claimId: 'p0',
      actor: 'player',
      ok: true,
      duration: 3,
      deltas: [
        { op: 'move', who: 'player', to: 'street' },
        { op: 'move', who: 'ann', to: 'street' },
      ],
    },
  ],
  observations: {},
})

function stubLlm(): Llm {
  return {
    async chat(req: ChatRequest): Promise<ChatResult> {
      const text =
        req.role === 'referee'
          ? MOVE_BEAT
          : req.role === 'narration'
            ? '她跟着你走到街上。'
            : req.role === 'suggest'
              ? JSON.stringify({ hints: [] })
              : JSON.stringify({ inner: '', outward: '安跟着你走出去。' })
      return { text, toolCalls: [], inputTokens: 0, outputTokens: 0, model: `stub/${req.role}` }
    },
  }
}

function app(target: Session): Hono {
  return new Hono().route('/', beatRoutes(target)).route('/', authorRoutes(target))
}

interface PromptCall {
  role: string
  system?: string
  messages: { role: string; content: string }[]
}

function callText(call: PromptCall | undefined): string {
  if (call === undefined) return ''
  return `${call.system ?? ''}\n${call.messages.map((m) => m.content).join('\n')}`
}

describe('世界背景：按当前地点注入，裁判不拿散文', () => {
  it('移动后的下一拍：人物/旁白换成街道卡，裁判两张卡与 premise 都没有', async () => {
    const target = session(stubLlm())
    const first = await target.beat({ text: '我推门出去。' }, new AbortController().signal, () => {})
    expect(first.seq).toBeGreaterThan(0)

    const second = await target.beat({ text: '街上有人吗？' }, new AbortController().signal, () => {})
    const res = await app(target).request(`/author/beat/${second.seq}`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { data: { prompts: PromptCall[] } }
    const calls = body.data.prompts
    const role = (name: string) => calls.find((call) => call.role === name)

    const cognition = callText(role('cognition'))
    expect(cognition).toContain('车辙里积着水') // street 卡
    expect(cognition).toContain('禁酒令时期') // premise
    expect(cognition).not.toContain('吧台在左手边') // saloon 卡

    const narration = callText(role('narration'))
    expect(narration).toContain('车辙里积着水')
    expect(narration).toContain('禁酒令时期')
    expect(narration).not.toContain('吧台在左手边')

    const referee = callText(role('referee'))
    expect(referee).toContain('街道：你、安在场。') // 结构还在
    expect(referee).not.toContain('车辙里积着水')
    expect(referee).not.toContain('吧台在左手边')
    expect(referee).not.toContain('禁酒令时期')
  })
})
