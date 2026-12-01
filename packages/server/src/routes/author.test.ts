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
import { loadContentPack, DEFAULT_PATH } from '@ai-world/content'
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

/** 真实内容包：要断言的两张地点卡与 premise 都来自 `content/westworld.json`。 */
function session(llm: Llm): Session {
  const dir = tmpDir()
  const { pack } = loadContentPack(DEFAULT_PATH)
  return createSession({
    worlds: [{ id: 'westworld', title: pack.title, dir, contentPath: DEFAULT_PATH }],
    world: 'westworld',
    pack,
    llm,
  })
}

/**
 * 玩家那一拍把玩家与德洛丽丝一起挪进酒馆：下一拍才有“在场人物”，
 * 否则 cognition 一次都不会被调用，断言会把“没调用”当成“没注入”。
 */
const moveBeat = (claimId: string): string =>
  JSON.stringify({
    order: ['player'],
    verdicts: [
      {
        claimId,
      actor: 'player',
      ok: true,
      duration: 3,
      deltas: [
          { op: 'move', who: 'player', to: 'mariposa' },
          { op: 'move', who: 'dolores', to: 'mariposa' },
        ],
      },
    ],
    observations: {},
  })

function stubLlm(claimId: string): Llm {
  return {
    async chat(req: ChatRequest): Promise<ChatResult> {
      const text =
        req.role === 'referee'
          ? moveBeat(claimId)
          : req.role === 'narration'
            ? '她跟着你走进酒馆。'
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
  it('移动后的下一拍：人物/旁白换成酒馆卡，裁判两张卡与 premise 都没有', async () => {
    // 玩家 claim 的 id 是 `p<clock>`，而 westworld 的初始 clock 不是 0
    const clock = loadContentPack(DEFAULT_PATH).pack.world.ledger.clock
    const target = session(stubLlm(`p${clock}`))
    const first = await target.beat({ text: '我推门进去。' }, new AbortController().signal, () => {})
    expect(first.seq).toBeGreaterThan(0)

    const second = await target.beat({ text: '酒馆里有人吗？' }, new AbortController().signal, () => {})
    const res = await app(target).request(`/author/beat/${second.seq}`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { data: { prompts: PromptCall[] } }
    const calls = body.data.prompts
    const role = (name: string) => calls.find((call) => call.role === name)

    const cognition = callText(role('cognition'))
    expect(cognition).toContain('吧台在右手边') // mariposa 卡
    expect(cognition).toContain('甜水镇在沙漠边上') // premise
    expect(cognition).not.toContain('主街是一条被晒白的木板路') // street 卡

    const narration = callText(role('narration'))
    expect(narration).toContain('吧台在右手边')
    expect(narration).toContain('甜水镇在沙漠边上')
    expect(narration).not.toContain('主街是一条被晒白的木板路')

    const referee = callText(role('referee'))
    // 结构还在：地点行是“地点名：在场者”；在场者随内容包而定，只断言结构与关键人物
    expect(referee).toContain('Mariposa 酒馆：')
    expect(referee).toContain('德洛丽丝')
    expect(referee).not.toContain('吧台在右手边')
    expect(referee).not.toContain('主街是一条被晒白的木板路')
    expect(referee).not.toContain('甜水镇在沙漠边上')
  })
})
