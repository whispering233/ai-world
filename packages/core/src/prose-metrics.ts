/**
 * 散文质量四指标（离线，决策 #60；口径见 docs/design/20-referee.md §7.2）。
 *
 * 只读已落盘的 passage / journal，不改任何状态，不调模型：同一条正文反复算出的结果一致。
 * 判定只用“人名”，不内置环境词表（雨/灯/柜台一律不认识），否则换一个内容包就要改代码，
 * 历史数字也就不再可复算。人名从内容包取（`names` 显示名 + `aliases` 别名）。
 */

import type { EntId } from './world.ts'
import type { JournalEntry, PassageEntry } from './store.ts'

/**
 * 第二人称代词：不属于任何内容包，所以内建。
 * 玩家在 `names` 里可能是别的写法（“你”/“客人”），代词仍然指人。
 */
const SECOND_PERSON = ['你', '您']

/** 句末标点：归前一句（`20 §7.2`）。 */
const SENTENCE_END = new Set(['。', '！', '？'])

/** 只读这几个字段：指标不需要 PassageEntry 的其余部分。 */
export interface ProsePassage {
  text: string
  source: PassageEntry['source']
  /** 连 journal 的 seq；旧日志没有这个字段，该段不进覆盖率统计 */
  beatSeq?: number
}

/** 只读这几个字段：指标不需要 JournalEntry 的其余部分。 */
export interface ProseJournalBeat {
  seq: number
  type: JournalEntry['type']
  claims: readonly { id: string; actor: EntId }[]
  /** 本拍真正落账的 claim id；缺省表示旧日志 */
  committed?: readonly string[]
  /** 本拍是不是回合的第一拍（有玩家 claim）；缺省按“不是”处理 */
  startsRound?: boolean
}

export interface ProseNames {
  /** 显示名：id → 人读的名字 */
  names: Record<EntId, string>
  /** 别名：id → 检索词 */
  aliases?: Record<EntId, string[]>
  /** 参与统计的“人”（内容包 `characters[].id` + `player`）；陈设与物品不算 */
  people: readonly EntId[]
}

export interface ProseMetricsInput extends ProseNames {
  passages: readonly ProsePassage[]
  journal: readonly ProseJournalBeat[]
  /** 玩家 id：用来从 journal 推出回合边界（有玩家 claim 的拍开新回合） */
  player?: EntId
}

/**
 * 指标的加和形式：比率由 `proseRates()` 算，跨目录合计时逐项相加即可（口径不变）。
 */
export interface ProseMetrics {
  /** 参与统计的段数：`source === 'narrator'` 且正文非空 */
  passages: number
  /** 首句无人：命中段数 */
  firstNoPerson: number
  /** 末句含 ≥2 个人名：命中段数 */
  lastTwoNames: number
  /** 段内人名覆盖率（人名数 / 已落账人数）的逐段加和 */
  coverageSum: number
  coveragePassages: number
  /** `beatSeq` 连不上 journal、或本拍无人落账：不进覆盖率统计 */
  coverageSkipped: number
  /** 段内出现的人名数加和（`backlog §2` 记的是它的均值） */
  namesSum: number
  /** 覆盖率分母（已落账人数）加和 */
  committedSum: number
  /** 4-gram 回声（containment）的逐段加和 */
  echoSum: number
  echoPassages: number
}

export interface ProseRates {
  firstNoPersonRate: number
  lastTwoNamesRate: number
  /** 人名数 / 已落账人数，逐段平均 */
  nameCoverage: number
  /** 段内人名数，逐段平均 */
  namesPerPassage: number
  echoRate: number
}

/**
 * 按 `。！？` 切句，句末标点归前一句。
 * 收尾的引号/括号跟着前一句走：`安说：“拿去。”` 是一句，不是“一句 + 一个引号”。
 */
export function splitSentences(text: string): string[] {
  const sentences: string[] = []
  let current = ''
  for (const ch of text) {
    current += ch
    if (SENTENCE_END.has(ch)) {
      sentences.push(current)
      current = ''
    }
  }
  if (current !== '') {
    // 只有标点（引号、破折号）的尾巴不另起一句；还有字才算新的一句。
    const last = sentences.at(-1)
    if (last !== undefined && !/[\p{L}\p{N}]/u.test(current)) sentences[sentences.length - 1] = last + current
    else sentences.push(current)
  }
  return sentences
}

/** 一个人可以被写成的样子：显示名 + 别名。 */
function tokensOf(person: EntId, input: ProseNames): string[] {
  const tokens: string[] = []
  const name = input.names[person]
  if (name !== undefined && name !== '') tokens.push(name)
  for (const alias of input.aliases?.[person] ?? []) if (alias !== '') tokens.push(alias)
  return tokens
}

/** 正文里出现过的人：按人计，不按词计（显示名与别名同时出现仍是一个人）。 */
function peopleIn(text: string, input: ProseNames): EntId[] {
  return input.people.filter((person) => tokensOf(person, input).some((token) => text.includes(token)))
}

/** 首句是否提到人：显示名 / 别名 / 第二人称。 */
function firstSentenceHasPerson(text: string, input: ProseNames): boolean {
  const first = splitSentences(text)[0] ?? ''
  if (SECOND_PERSON.some((token) => first.includes(token))) return true
  return peopleIn(first, input).length > 0
}

/**
 * 4-gram 集合：去掉空白（换行与缩进是排版，不是文句），保留标点——
 * 标点是作者写下的字，删掉会让句尾与句首在 n-gram 里连成不存在的短语。
 */
function gramSet(text: string): Set<string> {
  const chars = [...text.replace(/\s+/gu, '')]
  const grams = new Set<string>()
  for (let i = 0; i + 4 <= chars.length; i += 1) grams.add(chars.slice(i, i + 4).join(''))
  return grams
}

/** 本拍已落账的人数（去重）：名单来自 `JournalEntry.committed`，不从内存集合推。 */
function committedPeople(entry: ProseJournalBeat): Set<EntId> {
  const committed = entry.committed
  const actors = new Set<EntId>()
  for (const claim of entry.claims) {
    if (committed === undefined || committed.includes(claim.id)) actors.add(claim.actor)
  }
  return actors
}

/**
 * 回合切分（决策 #61，与 `view.ts` 同口径）：玩家开口的那一拍开新回合；
 * 它之前没有玩家的拍自成一段。
 */
function roundsOf(
  journal: readonly ProseJournalBeat[],
  player: EntId | undefined,
): {
  roundOfBeat: Map<number, number>
  beatsOfRound: Map<number, number[]>
} {
  const beats = [...journal].filter((entry) => entry.type === 'beat').sort((a, b) => a.seq - b.seq)
  const roundOfBeat = new Map<number, number>()
  const beatsOfRound = new Map<number, number[]>()
  let current: number[] = []
  const flush = (): void => {
    if (current.length === 0) return
    const key = current.at(-1) as number
    beatsOfRound.set(key, current)
    for (const seq of current) roundOfBeat.set(seq, key)
    current = []
  }
  for (const entry of beats) {
    const starts = entry.startsRound ?? (player !== undefined && entry.claims.some((c) => c.actor === player))
    if (starts && current.length > 0) flush()
    current.push(entry.seq)
  }
  flush()
  return { roundOfBeat, beatsOfRound }
}

/** 一条正文在四指标里能被算出来的部分；`prevGrams` 是前 3 段 4-gram 的并集。 */
function emptyMetrics(): ProseMetrics {
  return {
    passages: 0,
    firstNoPerson: 0,
    lastTwoNames: 0,
    coverageSum: 0,
    coveragePassages: 0,
    coverageSkipped: 0,
    namesSum: 0,
    committedSum: 0,
    echoSum: 0,
    echoPassages: 0,
  }
}

export function proseMetrics(input: ProseMetricsInput): ProseMetrics {
  const out = emptyMetrics()
  const beats = new Map<number, ProseJournalBeat>()
  for (const entry of input.journal) if (entry.type === 'beat') beats.set(entry.seq, entry)

  // 回合口径（决策 #61）：新档一条 passage 覆盖整个回合，分母用回合内全部已落账的人；
  // 旧档是拍级（一个回合里每一拍各有一条 passage），分母退回单拍——旧数字因此不变。
  const rounds = roundsOf(input.journal, input.player)
  const passagesPerRound = new Map<number, number>()
  for (const passage of input.passages) {
    if (passage.source !== 'narrator' || passage.beatSeq === undefined) continue
    const round = rounds.roundOfBeat.get(passage.beatSeq)
    if (round === undefined) continue
    passagesPerRound.set(round, (passagesPerRound.get(round) ?? 0) + 1)
  }
  /** 这条正文的分母：覆盖整回合的正文用整回合，拍级正文只用本拍。 */
  const committedCountOf = (passage: ProsePassage): number => {
    if (passage.beatSeq === undefined) return 0
    const round = rounds.roundOfBeat.get(passage.beatSeq)
    if (round === undefined) return 0
    const seqs = rounds.beatsOfRound.get(round) ?? []
    // 拍级旧档：一个回合里有多条正文，且这条就是其中一条（不是全回合正文）
    const perBeat = seqs.length > 1 && (passagesPerRound.get(round) ?? 0) > 1
    const isRoundEnd = seqs.at(-1) === passage.beatSeq
    const targets = isRoundEnd && !perBeat ? seqs : [passage.beatSeq]
    const actors = new Set<EntId>()
    for (const seq of targets) {
      const beat = beats.get(seq)
      if (beat === undefined) continue
      for (const actor of committedPeople(beat)) actors.add(actor)
    }
    return actors.size
  }

  /** 前 3 段的 4-gram 并集：回声只看同一次运行内的相邻段落，不跨目录 */
  const recent: Set<string>[] = []
  for (const passage of input.passages) {
    if (passage.source !== 'narrator' || passage.text.trim() === '') continue
    out.passages += 1

    if (!firstSentenceHasPerson(passage.text, input)) out.firstNoPerson += 1
    const sentences = splitSentences(passage.text)
    const last = sentences.at(-1) ?? ''
    if (peopleIn(last, input).length >= 2) out.lastTwoNames += 1

    const names = peopleIn(passage.text, input).length
    const committed = committedCountOf(passage)
    if (committed === 0) out.coverageSkipped += 1
    else {
      out.coverageSum += names / committed
      out.coveragePassages += 1
      out.namesSum += names
      out.committedSum += committed
    }

    const grams = gramSet(passage.text)
    const previous = new Set<string>()
    for (const set of recent) for (const gram of set) previous.add(gram)
    if (previous.size > 0 && grams.size > 0) {
      let hit = 0
      for (const gram of grams) if (previous.has(gram)) hit += 1
      out.echoSum += hit / grams.size
      out.echoPassages += 1
    }
    recent.push(grams)
    if (recent.length > 3) recent.shift()
  }
  return out
}

export function proseRates(metrics: ProseMetrics): ProseRates {
  const passages = metrics.passages
  return {
    firstNoPersonRate: passages === 0 ? 0 : metrics.firstNoPerson / passages,
    lastTwoNamesRate: passages === 0 ? 0 : metrics.lastTwoNames / passages,
    nameCoverage: metrics.coveragePassages === 0 ? 0 : metrics.coverageSum / metrics.coveragePassages,
    namesPerPassage: metrics.coveragePassages === 0 ? 0 : metrics.namesSum / metrics.coveragePassages,
    echoRate: metrics.echoPassages === 0 ? 0 : metrics.echoSum / metrics.echoPassages,
  }
}

/** 跨目录合计：逐项相加，比率仍由 `proseRates()` 算，所以合计口径与单目录一致。 */
export function mergeProseMetrics(parts: readonly ProseMetrics[]): ProseMetrics {
  const out = emptyMetrics()
  for (const part of parts) {
    out.passages += part.passages
    out.firstNoPerson += part.firstNoPerson
    out.lastTwoNames += part.lastTwoNames
    out.coverageSum += part.coverageSum
    out.coveragePassages += part.coveragePassages
    out.coverageSkipped += part.coverageSkipped
    out.namesSum += part.namesSum
    out.committedSum += part.committedSum
    out.echoSum += part.echoSum
    out.echoPassages += part.echoPassages
  }
  return out
}