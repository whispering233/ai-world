import { describe, expect, it } from 'vitest'
import { sceneText, validatePack, type CharacterSeed, type ContentPack } from '@ai-world/core'
import { loadContentPack, DEFAULT_PATH } from './load.ts'

const { pack } = loadContentPack(DEFAULT_PATH)

function seed(id: string): CharacterSeed {
  const found = pack.characters.find((c) => c.id === id)
  if (!found) throw new Error(`内容包缺少 ${id}`)
  return found
}

function head(text = ''): string {
  return [...text].slice(0, 12).join('')
}

describe('validatePack', () => {
  it('WESTWORLD 通过校验', () => {
    expect(validatePack(pack)).toEqual([])
  })

  it('缺人物名或物品名时各报一条', () => {
    const broken: ContentPack = {
      ...pack,
      names: { ...pack.names, dolores: '' },
      items: { ...pack.items, whiskey: '' },
    }
    const errors = validatePack(broken)
    expect(errors).toContain('实体 dolores 缺少显示名')
    expect(errors).toContain('物品 whiskey 缺少显示名')
  })

  it('空物品名被拒，且不限于被 holds 引用的物品', () => {
    const held: ContentPack = { ...pack, items: { ...pack.items, whiskey: '' } }
    expect(validatePack(held)).toEqual(['物品 whiskey 缺少显示名'])

    // `spare-coin` 不在任何 holds 里：只查被引用的物品会让它漏网
    const loose: ContentPack = { ...pack, items: { ...pack.items, 'spare-coin': '' } }
    expect(validatePack(loose)).toEqual(['物品 spare-coin 缺少显示名'])

    // 反过来：holds 引用了、items 里整键缺失的仍是错（旧行为不因上一条变宽而放掉）
    const missing: ContentPack = {
      ...pack,
      items: Object.fromEntries(Object.entries(pack.items).filter(([id]) => id !== 'whiskey')),
    }
    expect(validatePack(missing)).toEqual(['物品 whiskey 缺少显示名'])

    // cup 被柜台和桌子同时持有：缺键也只能报一次
    const noCup: ContentPack = {
      ...pack,
      items: Object.fromEntries(Object.entries(pack.items).filter(([id]) => id !== 'cup')),
    }
    expect(validatePack(noCup).filter((line) => line === '物品 cup 缺少显示名')).toHaveLength(1)

    // 形状不对时不按条目遍历，也不抛
    expect(validatePack({ ...pack, items: 'abc' as unknown as Record<string, string> })).toContain('items 必须是对象')
  })

  it('core 过长、heat 越界、实体不在 at 里：三处各报一条，互不遮蔽', () => {
    const broken: ContentPack = {
      ...pack,
      characters: [
        { ...seed('dolores'), core: '德'.repeat(401) },
        { ...seed('hector'), drives: [{ id: 'count-cattle', text: '数牛', heat: 1.5 }] },
      ],
      world: {
        ...pack.world,
        ledger: {
          ...pack.world.ledger,
          // 子对象一起清空：这条例子只验证“三处各报一条”，不要被引用完整性挡住
          at: { player: 'street', dolores: 'street', bar: 'mariposa' },
          holds: {},
          phys: {},
          rel: {},
          knows: {},
        },
      },
    }

    const errors = validatePack(broken)
    expect(errors).toHaveLength(3)
    const text = errors.join('\n')
    expect(text).toContain('dolores 的 core')
    expect(text).toContain('hector 的 drive count-cattle 的 heat')
    expect(text).toContain('hector 不在 ledger.at 里')
  })
})

describe('validatePack：账本子对象', () => {
  it('最外层形状就不对时返回错误而不是抛异常', () => {
    expect(validatePack({} as ContentPack)).toEqual(['world.ledger.at 缺失'])
    expect(validatePack({ world: { ledger: { at: [] } } } as unknown as ContentPack)).toEqual(['world.ledger.at 缺失'])
  })

  it('地点显示名为空时拒绝保存', () => {
    const broken: ContentPack = {
      ...pack,
      world: { ...pack.world, places: { ...pack.world.places, mariposa: '' } },
    }
    expect(validatePack(broken)).toContain('地点 mariposa 缺少显示名')
  })

  it('坏掉的 clock / holds / phys / rel / knows 各报一条', () => {
    const broken: ContentPack = {
      ...pack,
      world: {
        ...pack.world,
        ledger: {
          ...pack.world.ledger,
          clock: Number.NaN,
          holds: { ...pack.world.ledger.holds, dolores: { whiskey: -1 } },
          phys: { ...pack.world.ledger.phys, door: { closed: 'yes' as unknown as boolean } },
          rel: { ...pack.world.ledger.rel, dolores: { peter: Number.NaN } },
          knows: { ...pack.world.ledger.knows, dolores: 'f0' as unknown as string[] },
        },
      },
    }

    const text = validatePack(broken).join('\n')
    expect(text).toContain('ledger.clock')
    expect(text).toContain('要求非负整数')
    expect(text).toContain('phys.closed')
    expect(text).toContain('关系 dolores → peter 的值不是有限数')
    expect(text).toContain('knows 必须是字符串数组')
  })
})

describe('validatePack：opening', () => {
  it('WESTWORLD 有 opening，且在字数上限内', () => {
    expect([...(pack.opening ?? '')].length).toBeGreaterThan(0)
    expect(validatePack(pack)).toEqual([])
  })

  it('旧内容包没有这个字段照样通过', () => {
    const old: ContentPack = { ...pack }
    delete old.opening
    expect(validatePack(old)).toEqual([])
  })

  it('空串视为缺失，不报错', () => {
    expect(validatePack({ ...pack, opening: '   ' })).toEqual([])
  })

  it('类型不对时报一条', () => {
    expect(validatePack({ ...pack, opening: 42 as unknown as string })).toEqual(['opening 必须是字符串'])
  })

  it('opening 超过 600 字时报出实际字数', () => {
    expect(validatePack({ ...pack, opening: '雨'.repeat(601) })).toEqual(['opening 是 601 字，要求 ≤ 600'])
  })
})

describe('WESTWORLD：物品位置（陈设）', () => {
  it('吧台 / 牌桌 / 钢琴 / 门都在 mariposa，谷仓在 ranch，承载与状态正确', () => {
    const { ledger } = pack.world
    expect([ledger.at['bar'], ledger.at['table'], ledger.at['piano'], ledger.at['door']]).toEqual([
      'mariposa',
      'mariposa',
      'mariposa',
      'mariposa',
    ])
    expect(ledger.at['barn']).toBe('ranch')
    expect(ledger.holds['bar']).toEqual({ whiskey: 4, cup: 6 })
    expect(ledger.holds['table']).toEqual({ cards: 1 })
    expect(ledger.holds['player']).toEqual({ revolver: 1 })
    expect(ledger.holds['dolores']).toEqual({ milk: 1 })
    expect(ledger.phys['piano']).toEqual({ playing: true })
    expect(ledger.phys['door']).toEqual({ closed: true })
    expect(pack.items['cup']).toBe('杯子')
    expect(pack.items['cards']).toBe('纸牌')
    expect(pack.items['milk']).toBe('炼乳罐头')
    expect(pack.names['bar']).toBe('吧台')
    expect(pack.names['table']).toBe('牌桌')
    expect(pack.names['piano']).toBe('自动钢琴')
    expect(pack.names['barn']).toBe('谷仓')
  })

  it('陈设不是人物：吧台/牌桌/钢琴/门/谷仓都不在 characters 里', () => {
    const people = new Set(pack.characters.map((c) => c.id))
    for (const fixture of ['bar', 'table', 'piano', 'door', 'barn']) expect(people.has(fixture)).toBe(false)
    expect(validatePack(pack)).toEqual([])
  })
})
describe('两人的可区分性', () => {
  it('core 开头 12 字与 voice 都不相同', () => {
    const dolores = seed('dolores')
    const peter = seed('peter')
    expect(head(dolores.core)).not.toBe(head(peter.core))
    expect(dolores.voice).not.toBe(peter.voice)
  })
})

describe('validatePack：background', () => {
  it('合法 background 通过；空串与缺失同义', () => {
    const ok: ContentPack = {
      ...pack,
      background: { premise: '甜水镇在沙漠边上。', places: { mariposa: '吧台在右手边，台面后面立着酒架。' } },
    }
    expect(validatePack(ok)).toEqual([])
    expect(validatePack({ ...pack, background: { premise: '   ', places: { mariposa: '' } } })).toEqual([])
  })

  it('premise 超长报出实际字数', () => {
    expect(validatePack({ ...pack, background: { premise: '雨'.repeat(301) } })).toEqual([
      'background.premise 是 301 字，要求 ≤ 300',
    ])
  })

  it('地点描述超长报出实际字数', () => {
    expect(validatePack({ ...pack, background: { places: { mariposa: '雨'.repeat(201) } } })).toEqual([
      'background.places.mariposa 是 201 字，要求 ≤ 200',
    ])
  })

  it('描述键不在 world.places 里被拒：孤儿描述永远渲染不出来', () => {
    expect(validatePack({ ...pack, background: { places: { 'back-alley': '一条没有登记的小巷。' } } })).toEqual([
      '背景里的地点 back-alley 不在 places 里',
    ])
  })

  it('background / places 不是对象、描述不是字符串时各报一条', () => {
    expect(validatePack({ ...pack, background: 42 as unknown as ContentPack['background'] })).toEqual([
      'background 必须是对象',
    ])
    expect(validatePack({ ...pack, background: { places: [] as unknown as Record<string, string> } })).toEqual([
      'background.places 必须是对象',
    ])
    expect(validatePack({ ...pack, background: { places: { mariposa: 42 as unknown as string } } })).toEqual([
      'background.places.mariposa 必须是字符串',
    ])
  })

  it('canon 总长超过 600 字被拒（每条仍在 60 字内）', () => {
    const width = (text: string): number => [...text.trim()].length
    const canon = [...pack.canon]
    while (canon.reduce((sum, line) => sum + width(line), 0) <= 600) canon.push('雨'.repeat(60))
    const total = canon.reduce((sum, line) => sum + width(line), 0)
    expect(validatePack({ ...pack, canon })).toEqual([`canon 总长是 ${total} 字，要求 ≤ 600`])
  })
})

describe('sceneText：地点卡按当前地点整体替换', () => {
  const withCards: ContentPack = {
    ...pack,
    background: {
      places: {
        street: '主街是一条被晒白的木板路，风里有铁和马的味道。',
        mariposa: '吧台在右手边，台面后面立着酒架。',
      },
    },
  }

  it('玩家在主街时只有主街卡，在场行只列人', () => {
    const text = sceneText(withCards, structuredClone(pack.world))
    expect(text).toContain('主街是一条被晒白的木板路')
    expect(text).not.toContain('吧台在右手边')
    expect(text).toContain('甜水镇主街：你、德洛丽丝、泰迪、黑衣人在场。')
  })

  it('玩家走进酒馆后换成酒馆卡，旧卡一个字都不留', () => {
    const world = structuredClone(pack.world)
    world.ledger.at[pack.player] = 'mariposa'
    const text = sceneText(withCards, world)
    expect(text.startsWith('吧台在右手边')).toBe(true)
    expect(text).not.toContain('主街是一条被晒白的木板路')
    expect(text).toContain('Mariposa 酒馆：你、梅芙、赫克托在场。')
  })

  it('没写卡的地点不回退到别处文字', () => {
    const onlyMariposa: ContentPack = { ...pack, background: { places: { mariposa: '吧台在右手边。' } } }
    const world = structuredClone(pack.world)
    world.ledger.at[pack.player] = 'street'
    expect(sceneText(onlyMariposa, world)).toBe('甜水镇主街：你、德洛丽丝、泰迪、黑衣人在场。')
  })
})
