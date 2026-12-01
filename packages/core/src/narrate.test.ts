import { describe, expect, it } from 'vitest'
import type { ChatRequest, Llm } from './llm.ts'
import { createNarrator, createStubNarrator, fallbackPassage, type NarrationInput } from './narrate.ts'

/** 记下发出去的 system 与 user：要检查的是提示词本身，不是模型输出。 */
function capture(): { narrator: ReturnType<typeof createNarrator>; seen: ChatRequest[] } {
  const seen: ChatRequest[] = []
  const llm: Llm = {
    async chat(req) {
      seen.push(req)
      return { text: '雨还没停。', toolCalls: [], inputTokens: 0, outputTokens: 0, model: 'test' }
    },
  }
  return { narrator: createNarrator(llm), seen }
}

function input(): NarrationInput {
  return {
    clockBefore: 1000,
    clockAfter: 1005,
    sceneText: '雨夜的酒馆，灯快没了。',
    events: [
      { actor: 'ann', text: '我一脚踹开铁门', outcome: '门被踹开了' },
      { actor: 'bob', text: '我抓住那把枪', outcome: '被拒绝了：枪压在对方身下' },
    ],
  }
}

describe('渲染：只出文本，不写回', () => {
  it('旁白失败 fallback 只列已结算结果，不新增事实', () => {
    const text = fallbackPassage(input().events)
    expect(text).toContain('叙述没有生成')
    expect(text).toContain('ann：我一脚踹开铁门 → 门被踹开了')
    expect(text).toContain('bob：我抓住那把枪 → 被拒绝了：枪压在对方身下')
    // 不写绝对时间，也不写额外的世界变化
    expect(text).not.toContain('第 ')
  })

  it('fallback 优先用显示名', () => {
    const text = fallbackPassage([{ actor: 'ann', name: '安', text: '我把杯子推过去', outcome: '杯子到了柜台边' }])
    expect(text).toContain('安：我把杯子推过去')
    expect(text).not.toContain('ann：')
  })
  it('正常文本原样返回，absoluteTime 为空', async () => {
    const prose = '雨还没停。\n门上留下一个新鲜的脚印。'
    const out = await createStubNarrator([prose]).narrate(input())
    expect(out.text).toBe(prose)
    expect(out.absoluteTime).toEqual([])
  })

  it('三种绝对时间形态各自命中，顺序与出现顺序一致', async () => {
    const prose = '第3天清晨你醒在镇上，上午10点才出门，14:30 到了车站，14：31 车开走了。'
    const out = await createStubNarrator([prose]).narrate(input())
    expect(out.absoluteTime).toEqual(['第3天', '上午10点', '14:30', '14：31'])
    // 只报告，不删改：原文一字未动
    expect(out.text).toBe(prose)
  })

  it('相对说法不误判，也不误伤“过了三天”', async () => {
    const prose = '过了一会儿，天已经黑了。过了三天，他才想起那扇门。'
    const out = await createStubNarrator([prose]).narrate(input())
    expect(out.absoluteTime).toEqual([])
    expect(out.text).toBe(prose)
  })

  it('中文数字与日期形态也能盖住', async () => {
    const prose = '第三天一早，三月五日那天的事又被提起。'
    const out = await createStubNarrator([prose]).narrate(input())
    expect(out.absoluteTime).toEqual(['第三天', '三月五日'])
  })
})

describe('渲染提示词：已落账 / 未成立', () => {
  it('每个事件都标出是否已落账', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate({
      ...input(),
      events: [
        { actor: 'ann', name: '安', text: '我一脚踹开铁门', outcome: '门被踹开了', committed: true },
        { actor: 'bob', name: '鲍勃', text: '我抓住那把枪', outcome: '被拒绝了：枪压在对方身下', committed: false },
      ],
    })
    const user = seen[0]?.messages[0]?.content ?? ''
    expect(user).toContain('[已落账] 安：我一脚踹开铁门')
    expect(user).toContain('[未成立] 鲍勃：我抓住那把枪')
  })

  it('system 含三条编排规则', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const system = seen[0]?.system ?? ''
    expect(system).toContain('独立人物段落最多两段')
    expect(system).toContain('至少出现一次')
    expect(system).toContain('不要一个动作一段')
  })
})

describe('渲染提示词：只写本拍有变化的东西', () => {
  it('规则 9 只管本拍结果里出现过的人、物、陈设', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const system = seen[0]?.system ?? ''
    expect(system).toContain(
      '9. 只写这一回合有变化的东西：结果里没有出现的人、物、陈设一律不写——不补“谁的手还按在哪”“雨还在下”“灯还亮着”这类没有变化的状态，也不把全场再清点一遍。',
    )
  })

  it('规则 3 把补细节收窄到本拍已出现的人与物', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const system = seen[0]?.system ?? ''
    expect(system).toContain('3. 补动作的细节、语气、光照可以，但只能是本拍已经出现的人与物；这些细节只是传闻，不是事实。')
    // 旧的宽口径不得残留：补细节不再是无条件的
    expect(system).not.toContain('3. 补光照、动作、语气可以；')
  })

  it('规则 5/6/7 的措辞逐字未变', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const system = seen[0]?.system ?? ''
    expect(system).toContain('5. 一拍的独立人物段落最多两段；其余已落账的动作并进背景，不要一人一段。')
    expect(system).toContain('6. 每个 [已落账] 的动作都必须在正文里至少出现一次，哪怕只是一句背景。')
    expect(system).toContain('7. 按给出的顺序写，不要逐条复述：不要一个动作一段。')
    expect(system).toContain(
      '8. 这一回合你只写一次：写到这一回合结束就停，不要写“这一夜就这样过去了”这类收束句，也不要替下一回合开头。',
    )
  })
})

describe('渲染提示词：一条 passage 写一个回合（决策 #61）', () => {
  it('不再出现“第 N 段”的连续性提示', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const user = seen[0]?.messages[0]?.content ?? ''
    expect(user).not.toContain('第 1 段')
    expect(user).not.toContain('不重新描写现场')
  })

  it('输入写的是“这一回合过去的时间 / 这一回合的结果”', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const user = seen[0]?.messages[0]?.content ?? ''
    expect(user).toContain('这一回合过去的时间')
    expect(user).toContain('这一回合的结果')
    expect(user).not.toContain('这一拍')
  })

  it('system 里写着“一回合只写一次、不收尾”', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate(input())
    const system = seen[0]?.system ?? ''
    expect(system).toContain('这一回合你只写一次')
    expect(system).toContain('不要写“这一夜就这样过去了”')
  })
})

describe('渲染：世界基底', () => {
  it('premise 进 user 段，排在现场之前；缺省不注入', async () => {
    const { narrator, seen } = capture()
    await narrator.narrate({ ...input(), premise: '禁酒令时期的西部小镇。' })
    const user = seen[0]?.messages[0]?.content ?? ''
    expect(user.startsWith('世界背景：\n禁酒令时期的西部小镇。')).toBe(true)
    expect(user.indexOf('世界背景')).toBeLessThan(user.indexOf('现场：'))

    const plain = capture()
    await plain.narrator.narrate(input())
    expect(plain.seen[0]?.messages[0]?.content ?? '').not.toContain('世界背景')
  })
})
