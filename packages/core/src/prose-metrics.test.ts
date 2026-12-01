/**
 * 散文指标口径（docs/design/20-referee.md §7.2）：
 * 判定只用人名，不认环境词；句末标点归前一句；覆盖率分母来自 journal 的 committed。
 */

import { describe, expect, it } from 'vitest'
import {
  mergeProseMetrics,
  proseMetrics,
  proseRates,
  splitSentences,
  type ProseJournalBeat,
  type ProseNames,
  type ProsePassage,
} from './prose-metrics.ts'

const pack: ProseNames = {
  names: { ann: '安', doc: '道森医生', cody: '科迪', player: '你' },
  aliases: { player: ['玩家'] },
  people: ['ann', 'doc', 'cody', 'player'],
}

function passage(text: string, beatSeq?: number): ProsePassage {
  return beatSeq === undefined ? { text, source: 'narrator' } : { text, source: 'narrator', beatSeq }
}

function beat(seq: number, actors: readonly string[]): ProseJournalBeat {
  const claims = actors.map((actor, i) => ({ id: `c${seq}-${i}`, actor }))
  return { seq, type: 'beat', claims, committed: claims.map((c) => c.id) }
}

function run(passages: readonly ProsePassage[], journal: readonly ProseJournalBeat[] = []) {
  return proseRates(proseMetrics({ passages, journal, ...pack }))
}

describe('splitSentences', () => {
  it('句末标点归前一句，收尾的引号不另起一句', () => {
    expect(splitSentences('雨没停。安说：“拿去。”')).toEqual(['雨没停。', '安说：“拿去。”'])
    expect(splitSentences('雨没停！门闩着？灯还亮着')).toEqual(['雨没停！', '门闩着？', '灯还亮着'])
    expect(splitSentences('')).toEqual([])
  })
})

describe('proseMetrics', () => {
  it('首句就是对白：有人说话就不算首句无人', () => {
    const rates = run([passage('“你再说一遍。”安把杯子放下。')])
    expect(rates.firstNoPersonRate).toBe(0)
  })

  it('别名与第二人称都算“人”', () => {
    expect(run([passage('玩家推门进来，把外套搭在椅背上。')]).firstNoPersonRate).toBe(0)
    expect(run([passage('你说外头的雨小了些。')]).firstNoPersonRate).toBe(0)
  })

  it('末句以引号收尾：末句仍是引号前那句，两个名字都算到', () => {
    const metrics = proseMetrics({ passages: [passage('雨没停。安把杯子推给科迪，说：“拿去。”')], journal: [], ...pack })
    expect(metrics.lastTwoNames).toBe(1)
    expect(proseRates(metrics).lastTwoNamesRate).toBe(1)
  })

  it('正文无人名：首句无人率 100%、末句扫场率为 0、覆盖率分子为 0', () => {
    const rates = run([passage('雨声闷在门外，灯昏昏地照着柜台。', 1)], [beat(1, ['ann', 'doc'])])
    expect(rates.firstNoPersonRate).toBe(1)
    expect(rates.lastTwoNamesRate).toBe(0)
    expect(rates.nameCoverage).toBe(0)
    expect(rates.namesPerPassage).toBe(0)
  })

  it('空文本不算段，也不把比率算成 NaN', () => {
    const metrics = proseMetrics({ passages: [passage(''), passage('  \n ')], journal: [], ...pack })
    expect(metrics.passages).toBe(0)
    expect(proseRates(metrics)).toEqual({
      firstNoPersonRate: 0,
      lastTwoNamesRate: 0,
      nameCoverage: 0,
      namesPerPassage: 0,
      echoRate: 0,
    })
  })

  it('beatSeq 连不上 journal：该段不计入覆盖率，但首句与末句照常算', () => {
    const metrics = proseMetrics({
      passages: [passage('雨没停，灯还亮着。', 9), passage('安看了科迪一眼。', 1)],
      journal: [beat(1, ['ann', 'doc'])],
      ...pack,
    })
    expect(metrics.passages).toBe(2)
    expect(metrics.coverageSkipped).toBe(1)
    expect(metrics.coveragePassages).toBe(1)
    // 第二段出现 2 个人名，本拍落账 2 人 → 1；第一段不参与
    expect(proseRates(metrics).nameCoverage).toBe(1)
    expect(proseRates(metrics).namesPerPassage).toBe(2)
    expect(proseRates(metrics).firstNoPersonRate).toBe(0.5)
  })

  it('覆盖率按人计：显示名与别名同时出现仍是一个人', () => {
    const rates = run([passage('你站在门边，玩家这两个字没人提。', 1)], [beat(1, ['player'])])
    expect(rates.namesPerPassage).toBe(1)
    expect(rates.nameCoverage).toBe(1)
  })

  it('新档：一条 passage 覆盖整个回合，分母是回合内全部已落账的人', () => {
    // 回合：拍 1（玩家开口）+ 拍 2 + 拍 3；旁白只落一条，挂在末拍 seq=3 上
    const journal: ProseJournalBeat[] = [
      beat(1, ['player']),
      beat(2, ['ann', 'doc']),
      beat(3, ['cody']),
    ]
    const metrics = proseMetrics({
      passages: [passage('你开口，安、道森医生和科迪都看了过来。', 3)],
      journal,
      player: 'player',
      ...pack,
    })
    // 4 个人名 / 回合内 4 个已落账的人
    expect(proseRates(metrics).namesPerPassage).toBe(4)
    expect(proseRates(metrics).nameCoverage).toBe(1)
    expect(metrics.committedSum).toBe(4)
  })

  it('旧档：一个回合里每条拍各有一条 passage，分母退回单拍（旧数字不变）', () => {
    const journal: ProseJournalBeat[] = [
      beat(1, ['player']),
      beat(2, ['ann', 'doc']),
      beat(3, ['cody']),
    ]
    const metrics = proseMetrics({
      passages: [passage('你推门进去。', 1), passage('安和道森医生都抬了头。', 2), passage('科迪清了清嗓子。', 3)],
      journal,
      player: 'player',
      ...pack,
    })
    // 每段只对照自己那一拍：0/1、2/2、1/1 → 均值 1
    expect(metrics.coveragePassages).toBe(3)
    expect(proseRates(metrics).nameCoverage).toBe(1)
    expect(metrics.committedSum).toBe(4)
  })

  it('4-gram 回声：与前 3 段重复的段占满，第一段没有前段所以不计', () => {
    const metrics = proseMetrics({
      passages: [passage('安把杯子推到柜台中间。'), passage('安把杯子推到柜台中间。')],
      journal: [],
      ...pack,
    })
    expect(metrics.echoPassages).toBe(1)
    expect(proseRates(metrics).echoRate).toBe(1)
  })
})

describe('mergeProseMetrics', () => {
  it('跨目录合计：逐项相加，比率仍按段数算', () => {
    const a = proseMetrics({ passages: [passage('雨没停。')], journal: [], ...pack })
    const b = proseMetrics({ passages: [passage('安看了你一眼。')], journal: [], ...pack })
    const merged = proseRates(mergeProseMetrics([a, b]))
    expect(merged.firstNoPersonRate).toBe(0.5)
  })
})