import { describe, expect, it } from 'vitest'
import { calledActors, selfAdvanceActors } from './clock.ts'

describe('calledActors：玩家总在、heat、touched', () => {
  it('无人有张力时只有玩家', () => {
    expect(
      calledActors({
        present: ['ann', 'bob'],
        heat: { ann: [0.1], bob: [] },
        touched: [],
        player: 'ann',
      }),
    ).toEqual(['ann'])
  })

  it('heat 门槛：≥0.5 叫到，<0.5 不叫到；player 第一，其余按 present 顺序', () => {
    expect(
      calledActors({
        present: ['bob', 'cid', 'dan'],
        heat: { bob: [0.1], cid: [0.2, 0.7], dan: [0.49] },
        touched: [],
        player: 'bob',
      }),
    ).toEqual(['bob', 'cid'])
  })

  it('被直接作用者被叫到，即使不热', () => {
    expect(
      calledActors({
        present: ['bob', 'cid'],
        heat: {},
        touched: ['cid'],
        player: 'ann',
      }),
    ).toEqual(['ann', 'cid'])
  })

  it('不在 present 的人即使 heat 很高也不叫到', () => {
    expect(
      calledActors({
        present: ['bob'],
        heat: { cid: [1], bob: [0.2] },
        touched: ['dan'],
        player: 'ann',
      }),
    ).toEqual(['ann'])
  })

  it('玩家总在，不在 present 也不重复出现', () => {
    expect(
      calledActors({
        present: ['ann', 'bob'],
        heat: { bob: [0.5] },
        touched: [],
        player: 'ann',
      }),
    ).toEqual(['ann', 'bob'])
  })
})

describe('calledActors：heat 边界', () => {
  it('heat 正好 0.5 被叫到', () => {
    expect(
      calledActors({
        present: ['bob'],
        heat: { bob: [0.5] },
        touched: [],
        player: 'ann',
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('任一 drive 达到 0.5 即算热', () => {
    expect(
      calledActors({
        present: ['bob'],
        heat: { bob: [0, 0, 0.5] },
        touched: [],
        player: 'ann',
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('只差一点点也不叫到', () => {
    expect(
      calledActors({
        present: ['bob'],
        heat: { bob: [0.4999] },
        touched: [],
        player: 'ann',
      }),
    ).toEqual(['ann'])
  })
})

describe('calledActors：聚焦（对谁说）', () => {  it('目标在场时只叫玩家 + 目标，其他热人物和 touched 都不参与', () => {
    expect(
      calledActors({
        present: ['ann', 'bob', 'cid'],
        heat: { ann: [0.1], bob: [0.9], cid: [0.9] },
        touched: ['cid'],
        player: 'ann',
        focus: 'bob',
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('聚焦不看 heat：目标冷到 0 也被叫到', () => {
    expect(
      calledActors({
        present: ['bob', 'cid'],
        heat: { bob: [], cid: [1] },
        touched: [],
        player: 'ann',
        focus: 'bob',
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('focus 是玩家自己时只有玩家', () => {
    expect(
      calledActors({
        present: ['ann', 'bob'],
        heat: { bob: [1] },
        touched: [],
        player: 'ann',
        focus: 'ann',
      }),
    ).toEqual(['ann'])
  })

  it('目标不在场时退回 heat / touched 逻辑', () => {
    expect(
      calledActors({
        present: ['bob', 'cid'],
        heat: { bob: [0.9], cid: [0.1] },
        touched: [],
        player: 'ann',
        focus: 'dan',
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('不传 focus 时与原来一致', () => {
    const withoutFocus = calledActors({
      present: ['ann', 'bob', 'cid'],
      heat: { ann: [0.2], bob: [0.9], cid: [0.6] },
      touched: ['cid'],
      player: 'ann',
    })
    expect(withoutFocus).toEqual(['ann', 'bob', 'cid'])
  })
})

describe('selfAdvanceActors：自走拍的名额（决策 #54）', () => {
  const people = new Set(['player', 'ann', 'bob', 'cid'])

  it('被指向者优先，不足 2 个时补最热者', () => {
    expect(
      selfAdvanceActors({
        present: ['player', 'ann', 'bob', 'cid'],
        heat: { ann: [0.1], bob: [0.9], cid: [0.5] },
        addressed: ['ann'],
        player: 'player',
        people,
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('被指向者已满 2 个：不再补最热者', () => {
    expect(
      selfAdvanceActors({
        present: ['player', 'ann', 'bob', 'cid'],
        heat: { ann: [0.1], bob: [0.1], cid: [0.9] },
        addressed: ['ann', 'bob'],
        player: 'player',
        people,
      }),
    ).toEqual(['ann', 'bob'])
  })

  it('上一拍没有 to：只醒最热者（k=1）', () => {
    expect(
      selfAdvanceActors({
        present: ['player', 'ann', 'bob'],
        heat: { ann: [0.2], bob: [0.7] },
        addressed: [],
        player: 'player',
        people,
      }),
    ).toEqual(['bob'])
  })

  it('heat 全低于 0.5：仍然醒最热者，不自走空转', () => {
    expect(
      selfAdvanceActors({
        present: ['player', 'ann', 'bob'],
        heat: { ann: [0.2], bob: [0.3] },
        addressed: [],
        player: 'player',
        people,
      }),
    ).toEqual(['bob'])
  })

  it('过滤：玩家、不在场、非人物、重复', () => {
    expect(
      selfAdvanceActors({
        present: ['player', 'ann'],
        heat: { ann: [0.1] },
        addressed: ['player', 'counter', 'bob', 'ann', 'ann'],
        player: 'player',
        people,
      }),
    ).toEqual(['ann'])
  })

  it('heat 相同时按实体 id 升序，顺序确定', () => {
    expect(
      selfAdvanceActors({
        present: ['player', 'cid', 'bob'],
        heat: { bob: [0.5], cid: [0.5] },
        addressed: [],
        player: 'player',
        people,
      }),
    ).toEqual(['bob'])
  })
})
