import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseSseFrames, postAdvance, postBeat, readSseFrames, resetSession, toBeatFrame } from './api.ts'
import type { SseFrame } from './api.ts'

const PROGRESS = 'event: progress\ndata: {"elapsedMs":1000,"clockText":"第 2 天 · 夜"}'
const PASSAGE =
  'event: passage\ndata: {"seq":7,"clock":1452,"clockText":"第 2 天 · 夜","player":"我要一杯","passage":"杯子推过来。","fallback":false}'
const DONE = 'event: done\ndata: {"seq":7}'

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

async function collect(chunks: string[]): Promise<SseFrame[]> {
  const frames: SseFrame[] = []
  await readSseFrames(streamOf(chunks), (frame) => frames.push(frame))
  return frames
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('postBeat 请求体', () => {
  async function bodyOf(options: { to?: string; all?: boolean } = {}): Promise<unknown> {
    const bodies: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)))
        return new Response(new ReadableStream({ start(controller) { controller.close() } }), { status: 200 })
      }) as unknown as typeof fetch,
    )
    await postBeat('我推门进去。', { onFrame: () => {}, ...options })
    return bodies[0]
  }

  it('没有目标时 body 只有 text，不带 to 键', async () => {
    expect(await bodyOf()).toEqual({ text: '我推门进去。' })
  })

  it('有目标时 body 带显示名', async () => {
    expect(await bodyOf({ to: '安' })).toEqual({ text: '我推门进去。', to: '安' })
  })

  it('显式所有人时 body 带 all:true，不带 to 键', async () => {
    expect(await bodyOf({ all: true })).toEqual({ text: '我推门进去。', all: true })
  })

  // `all:false` 就是「自动」，与不传完全一样：不在 body 里留一个无意义的键
  it('all:false 与空 to 都不上车', async () => {
    expect(await bodyOf({ all: false, to: '' })).toEqual({ text: '我推门进去。' })
  })
})

describe('postAdvance 请求体', () => {
  async function call(ignoreSoftStop?: boolean): Promise<{ url: string; body: unknown }> {
    const calls: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init.body)) })
        return new Response(new ReadableStream({ start(controller) { controller.close() } }), { status: 200 })
      }) as unknown as typeof fetch,
    )
    await postAdvance({ onFrame: () => {}, ...(ignoreSoftStop === undefined ? {} : { ignoreSoftStop }) })
    return calls[0] ?? { url: '', body: null }
  }

  it('打的是 /api/advance，缺省空体', async () => {
    const { url, body } = await call()
    expect(url).toBe('/api/advance')
    expect(body).toEqual({})
  })

  it('“继续”带 ignoreSoftStop:true', async () => {
    expect((await call(true)).body).toEqual({ ignoreSoftStop: true })
  })
})

describe('resetSession 请求体', () => {
  async function initOf(world?: string): Promise<RequestInit> {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        return Response.json({ code: '0', msg: 'success', data: { title: '测试酒馆' } })
      }) as unknown as typeof fetch,
    )
    await resetSession(world)
    return calls[0]?.init ?? {}
  }

  it('带 world 时发 JSON body 并带 content-type', async () => {
    const init = await initOf('westworld')
    expect(init.headers).toEqual({ 'content-type': 'application/json' })
    expect(JSON.parse(String(init.body))).toEqual({ world: 'westworld' })
  })

  // 没选包就是“重开当前世界”：不带 body，也不带 content-type
  it('缺省时不发 body、不带 content-type', async () => {
    const init = await initOf()
    expect(init.body).toBeUndefined()
    expect(init.headers).toBeUndefined()
  })
})

describe('parseSseFrames', () => {
  it('切出单帧，尾部不留残渣', () => {
    const cut = parseSseFrames(`${PROGRESS}\n\n`)
    expect(cut.frames).toHaveLength(1)
    expect(cut.frames[0]?.event).toBe('progress')
    expect(cut.rest).toBe('')
  })

  it('半帧留在 rest 里，补上后半截才成帧', () => {
    const first = parseSseFrames(`${PROGRESS}\n\nevent: do`)
    expect(first.frames).toHaveLength(1)
    expect(first.rest).toBe('event: do')

    const second = parseSseFrames(`${first.rest}ne\ndata: {"seq":7}\n\n`)
    expect(second.frames).toHaveLength(1)
    expect(second.frames[0]?.data).toBe('{"seq":7}')
    expect(second.rest).toBe('')
  })

  it('三帧粘在一个 chunk 里也全切出来', () => {
    const cut = parseSseFrames(`${PROGRESS}\n\n${PASSAGE}\n\n${DONE}\n\n`)
    expect(cut.frames.map((frame) => frame.event)).toEqual(['progress', 'passage', 'done'])
  })

  it('认 \\r\\n\\r\\n 分隔', () => {
    const cut = parseSseFrames('event: done\r\ndata: {"seq":1}\r\n\r\n')
    expect(cut.frames).toHaveLength(1)
    expect(cut.frames[0]?.data).toBe('{"seq":1}')
    expect(cut.rest).toBe('')
  })
})

describe('toBeatFrame', () => {
  it('未知事件名忽略，不抛', () => {
    expect(toBeatFrame({ event: 'ping', data: '{}' })).toBeNull()
  })

  it('坏 JSON 忽略，不抛', () => {
    expect(toBeatFrame({ event: 'done', data: '{oops' })).toBeNull()
  })

  it('error 帧带上 code 与 msg', () => {
    const frame = toBeatFrame({ event: 'error', data: '{"code":"E_MODEL_CALL","msg":"裁判调用失败"}' })
    expect(frame).toEqual({ event: 'error', data: { code: 'E_MODEL_CALL', msg: '裁判调用失败' } })
  })
})

describe('readSseFrames', () => {
  it('半帧分两次喂，仍能拼成完整帧', async () => {
    const text = `${PROGRESS}\n\n${PASSAGE}\n\n${DONE}\n\n`
    const frames = await collect([text.slice(0, 12), text.slice(12, 90), text.slice(90)])
    expect(frames.map((frame) => frame.event)).toEqual(['progress', 'passage', 'done'])
  })

  it('流提前结束（没有 done）时，已解析的帧照样交出去', async () => {
    const frames = await collect([`${PROGRESS}\n\n${PASSAGE}\n\n`])
    expect(frames.map((frame) => frame.event)).toEqual(['progress', 'passage'])
  })

  it('末尾没有分隔符的最后一帧也不吞', async () => {
    const frames = await collect([`${PROGRESS}\n\n`, 'event: done\ndata: {"seq":7}'])
    expect(frames.map((frame) => frame.event)).toEqual(['progress', 'done'])
  })
})
