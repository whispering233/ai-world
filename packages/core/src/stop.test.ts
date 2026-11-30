import { describe, expect, it } from 'vitest'
import { autoStop, shouldStop, type StopInput } from './stop.ts'
import type { Claim } from './referee.ts'

const claim = (over: Partial<Claim> = {}): Claim => ({
  id: 'c1',
  actor: 'ann',
  text: '你听见了？',
  kind: 'say',
  ...over,
})

function input(over: Partial<StopInput> = {}): StopInput {
  return { claims: [claim()], player: 'player', folded: false, spoke: true, ...over }
}

describe('autoStop：软停', () => {
  it('有人对你说：软停', () => {
    expect(autoStop(input({ claims: [claim({ to: 'player' })] }))).toEqual({ soft: 'addressed' })
  })

  it('话被拒了也算——话照说，账不动', () => {
    // verdict 不在这里，claims 才是判据：被拒的 claim 仍然是对你说的那句话
    expect(autoStop(input({ claims: [claim({ to: 'player' })] }))).toEqual({ soft: 'addressed' })
  })

  it('对别人说 / 广播：不软停', () => {
    expect(autoStop(input({ claims: [claim({ to: 'doc' })] }))).toEqual({})
    expect(autoStop(input({ claims: [claim()] }))).toEqual({})
  })

  it('自己对自己说：不算', () => {
    expect(autoStop(input({ claims: [claim({ actor: 'player', to: 'player' })] }))).toEqual({})
  })

  it('任一条对你说就够', () => {
    const claims = [claim({ id: 'a', to: 'doc' }), claim({ id: 'b', to: 'player' })]
    expect(autoStop(input({ claims }))).toEqual({ soft: 'addressed' })
  })
})

describe('autoStop：硬停优先', () => {
  it('没人开口：silence，即使有人对你说过', () => {
    expect(autoStop(input({ spoke: false }))).toEqual({ hard: 'silence' })
  })

  it('折场：fold，即使有人对你说', () => {
    expect(autoStop(input({ folded: true, claims: [claim({ to: 'player' })] }))).toEqual({ hard: 'fold' })
  })

  it('沉默压过折场：没落账的拍不可能折场，先报 silence', () => {
    // 沉默的拍不落 journal、不动 clock，折场根本走不到；两个都真时以 silence 为准，
    // 免得调用方误以为已经开了新场景。
    expect(autoStop(input({ folded: true, spoke: false }))).toEqual({ hard: 'silence' })
  })
})

describe('shouldStop', () => {
  it('没有停止信号：继续', () => {
    expect(shouldStop({}, false)).toBe(false)
  })

  it('软停：默认停，“继续”不停', () => {
    expect(shouldStop({ soft: 'addressed' }, false)).toBe(true)
    expect(shouldStop({ soft: 'addressed' }, true)).toBe(false)
  })

  it('硬停：“继续”也停', () => {
    expect(shouldStop({ hard: 'silence' }, true)).toBe(true)
    expect(shouldStop({ hard: 'fold' }, true)).toBe(true)
  })
})
