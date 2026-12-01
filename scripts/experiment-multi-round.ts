/**
 * 自走基线（一次性驱动脚本，不属于生产路径）。
 *
 * 单臂：走生产路径的 `runBeat`，每个被叫到的人物一次认知调用，然后裁判结算。
 * 一个“回合” = 一个玩家拍 + 若干自走拍（无玩家主张），直到软停 / 硬停 / 数满 `maxBeats`。
 * 同拍多轮（两轮草稿互相可见）已删除：多轮改由多拍表达（一拍 = 一次发言 = 一次结算）。
 *
 * 用法：
 *   node --network-family-autoselection-attempt-timeout=2000 --experimental-strip-types \
 *     scripts/experiment-multi-round.ts --beats 8 --tag auto-8 --force
 *
 * `--focus`：每拍轮流选一个在场人物作为 `playerTo`，量“只叫玩家+目标”是否把场景变哑。
 *
 * 产物：data/experiment/<tag>/baseline/{journal.jsonl,passage.jsonl,metrics.jsonl,report.md}
 */

import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runBeat } from '@ai-world/core'
import { fmt } from '@ai-world/core'
import { createCognition } from '@ai-world/core'
import { resolveModelConfig } from '@ai-world/core'
import { createLlm, type ModelRole, type UsageSample } from '@ai-world/core'
import { createNarrator } from '@ai-world/core'
import { createSuggester } from '@ai-world/core'
import { readonlyPiCredentials } from '@ai-world/core'
import { commit, createLlmReferee, type Claim, type Verdict } from '@ai-world/core'
import { openScene, type FoldMaterial, type Scene } from '@ai-world/core'
import { openStore } from '@ai-world/core'
import { narrationEvents, narrateRound, roundPrefix } from '@ai-world/core'
import type { StopDecision } from '@ai-world/core'
import { seedCharacters } from '@ai-world/core'
import { loadContentPack, STARTER_TOWN_PATH } from '@ai-world/content'
import type { Character, EntId, World } from '@ai-world/core'
import { detectConflicts } from './conflicts.ts'
import { focusTargetOf } from './focus-target.ts'

const { pack } = loadContentPack(STARTER_TOWN_PATH)

type Arm = 'baseline'

interface UsageTotals {
  calls: number
  input: number
  output: number
  ms: number
  retries: number
}

interface BeatMetrics {
  arm: Arm
  beat: number
  /** true = 这一拍是自走拍（没有玩家主张） */
  auto?: boolean
  /** 本拍被叫到的人数（含玩家）：自走拍应该 ≤3（玩家 + k=2） */
  called: number
  clockBefore: number
  clockAfter: number
  wallMs: number
  usage: Record<ModelRole, UsageTotals>
  claims: number
  npcClaims: number
  verdicts: number
  no: number
  ok: number
  empty: number
  long: number
  ops: Record<string, number>
  failedOps: number
  hardConflicts: number
  doubleSpend: number
  conflictDetails: string[]
  moveConflicts: number
  physConflicts: number
  /** 本拍的定向 focus 目标；没开 `--focus` 或本拍无在场目标时不写这一项 */
  focusTarget?: EntId
  passageChars: number
  newFacts: string[]
  hints: string[]
}

interface ArmResult {
  world: World
  scene: Scene
  characters: Map<EntId, Character>
  passage: string
  journalSeq: number
  folded?: FoldMaterial
  notes: string[]
  claims: Claim[]
  /** 本拍裁判给的结算顺序；无 claim / 裁判失败的拍为空数组 */
  order: EntId[]
  verdicts: Verdict[]
  hints?: string[]
}

interface BeatSample {
  beat: number
  clock: number
  passage: string
  npc: { actor: EntId; text: string }[]
}

const AUTO_LINES = [
  '我在靠门的位子坐下，把湿外套搭在椅背上。',
  '我问老板娘还有没有酒。',
  '我把那本账本推到柜台中间。',
  '我问医生这镇上最近死了几个人。',
  '我说我想在这儿找份活干。',
  '我把两枚银元放在柜台上，说要一瓶威士忌。',
  '我问格蕾妮地窖里有什么。',
  '我走到门口，把门闩拉开一半。',
  '我对科迪说，欠账的事我可以替他谈。',
  '我压低声音问医生，吗啡还剩几支。',
]

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name)
  const value = i >= 0 ? process.argv[i + 1] : undefined
  return value && !value.startsWith('--') ? value : fallback
}

const CFG = resolveModelConfig()
const BEATS = Math.max(1, Math.min(40, Number(arg('--beats', '20')) || 20))
const MODE = arg('--mode', 'baseline')
const TAG = arg('--tag', `run-${new Date().toISOString().replace(/[:.]/g, '-')}`)
/** 一次回合最多自走几拍：与 `config/models.json` 的 `autoAdvance.maxBeats` 同源（缺省 3）。 */
const MAX_ADVANCE = Math.max(1, Math.min(12, Number(arg('--max-advance', String(CFG.autoAdvance.maxBeats))) || 3))
const DATA_ROOT = arg('--data', 'data/experiment')
const FORCE = process.argv.includes('--force')
/** 可选长动作探针：默认不加，避免短对话基线的 clock 被一次睡眠改写。 */
const LONG = process.argv.includes('--long')
const UNLOCK = process.argv.includes('--unlock')
/** 定向 focus 探针：每拍轮流选一个在场人物作为 `playerTo`；默认不加，默认仍是“所有人”。 */
const FOCUS = process.argv.includes('--focus')
if (LONG && UNLOCK) throw new Error('--long 与 --unlock 不能同时使用')
if (FOCUS && (LONG || UNLOCK)) throw new Error('--focus 与 --long / --unlock 不能同时使用')
// 只接 baseline：focus 是一拍一目标（决策 #48）；同拍多轮已删除。
if (FOCUS && MODE !== 'baseline') throw new Error(`--focus 只接 baseline 臂（当前 --mode ${MODE}）；请显式加 --mode baseline`)
const LONG_BEAT = 5
const LONG_PROBE = '我坐在桌边等雨停，等了四个钟头。'
/** 解锁探针：先问、再借、再试图拿钥匙；每一步都可能被角色拒绝，成功与否都看账本。 */
const UNLOCK_LINES = [
  '我在靠门的位子坐下，把湿外套搭在椅背上。',
  '我走到柜台前，压低声音问安：柜台下面那个铁盒里，是不是账本？',
  '我转向格蕾妮，问她腰上的钥匙能不能借我开一下铁盒。',
  '我把两枚银元放在柜台上，说只想看一眼账本最后一页，看完就走。',
  '我趁格蕾妮转身，伸手去摘她腰间的钥匙串。',
  '我拿钥匙去开铁盒。',
  '我打开铁盒，把账本拿出来。',
  '我把账本翻开，问安最后一页记的是什么。',
]

function zeroUsage(): Record<ModelRole, UsageTotals> {
  return {
    cognition: { calls: 0, input: 0, output: 0, ms: 0, retries: 0 },
    referee: { calls: 0, input: 0, output: 0, ms: 0, retries: 0 },
    narration: { calls: 0, input: 0, output: 0, ms: 0, retries: 0 },
    suggest: { calls: 0, input: 0, output: 0, ms: 0, retries: 0 },
  }
}

function addUsage(target: Record<ModelRole, UsageTotals>, sample: UsageSample): void {
  const u = target[sample.role]
  u.calls += 1
  u.input += sample.input
  u.output += sample.output
  u.ms += sample.ms
  u.retries += sample.retries
}

function usageOf(samples: readonly UsageSample[]): Record<ModelRole, UsageTotals> {
  const out = zeroUsage()
  for (const sample of samples) addUsage(out, sample)
  return out
}

function describeScene(world: World): string {
  const actors = new Set([pack.player, ...pack.characters.map((c) => c.id)])
  const here = world.ledger.at[pack.player] ?? 'saloon'
  const present = Object.entries(world.ledger.at)
    .filter(([ent, place]) => actors.has(ent) && place === here)
    .map(([ent]) => ent)
  const lit = world.ledger.phys['lamp']?.['lit'] === true ? '灯还亮着' : '灯已经灭了'
  const line = `酒馆里：${present.map((ent) => pack.names[ent] ?? ent).join('、')}。${lit}。外面的雨没停。`
  // 驱动脚本自带的 starter-town 现场（不是 sceneText）：换地点后仍写“酒馆”，
  // 所以背景注入的定量对比要先把它换成共享的 sceneText（backlog §1）。
  return line
}

function opCounts(verdicts: readonly Verdict[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const v of verdicts) {
    if (!v.ok) continue
    for (const d of v.deltas) out[d.op] = (out[d.op] ?? 0) + 1
  }
  return out
}

/** 按裁判的结算顺序看哪些 op 真的失败；order 与冲突检测必须同一个，否则是另一套账。 */
function failedOpsOf(world: World, order: readonly EntId[], verdicts: readonly Verdict[]): number {
  const probe = commit(world, { order: [...order], verdicts: [...verdicts], observations: {}, driveHits: [] })
  return probe.applied.flatMap((a) => a.results).filter((r) => !r.ok).length
}

function summaryOf(metrics: readonly BeatMetrics[]): {
  beats: number
  clockAdvance: number
  wallMs: number
  usage: Record<ModelRole, UsageTotals>
  verdicts: number
  no: number
  noRate: number
  emptyRate: number
  longRate: number
  ops: Record<string, number>
  failedOps: number
  hardConflicts: number
  doubleSpend: number
  moveConflicts: number
  physConflicts: number
  hintBeats: number
  /** 玩家拍数 / 自走拍数：回合长度 = 自走拍 / 玩家拍 */
  playerBeats: number
  autoBeats: number
  focusByTarget: Record<EntId, number>
} {
  const usage = zeroUsage()
  const focusByTarget: Record<EntId, number> = {}
  const ops: Record<string, number> = {}
  let verdicts = 0
  let no = 0
  let empty = 0
  let long = 0
  let failedOps = 0
  let hardConflicts = 0
  let doubleSpend = 0
  let moveConflicts = 0
  let physConflicts = 0
  let wallMs = 0
  let hintBeats = 0
  for (const m of metrics) {
    if (m.hints.length > 0) hintBeats += 1
    if (m.focusTarget !== undefined) focusByTarget[m.focusTarget] = (focusByTarget[m.focusTarget] ?? 0) + 1
    for (const role of ['cognition', 'referee', 'narration', 'suggest'] as const) {
      const u = usage[role]
      const v = m.usage[role]
      u.calls += v.calls
      u.input += v.input
      u.output += v.output
      u.ms += v.ms
      u.retries += v.retries
    }
    for (const [op, n] of Object.entries(m.ops)) ops[op] = (ops[op] ?? 0) + n
    verdicts += m.verdicts
    no += m.no
    empty += m.empty
    long += m.long
    failedOps += m.failedOps
    hardConflicts += m.hardConflicts
    doubleSpend += m.doubleSpend
    moveConflicts += m.moveConflicts
    physConflicts += m.physConflicts
    wallMs += m.wallMs
  }
  const first = metrics[0]
  const last = metrics.at(-1)
  return {
    beats: metrics.length,
    clockAdvance: first && last ? last.clockAfter - first.clockBefore : 0,
    wallMs,
    usage,
    verdicts,
    no,
    noRate: verdicts === 0 ? 0 : no / verdicts,
    emptyRate: verdicts === 0 ? 0 : empty / verdicts,
    longRate: verdicts === 0 ? 0 : long / verdicts,
    ops,
    failedOps,
    hardConflicts,
    doubleSpend,
    moveConflicts,
    physConflicts,
    hintBeats,
    playerBeats: metrics.filter((m) => m.auto !== true).length,
    autoBeats: metrics.filter((m) => m.auto === true).length,
    focusByTarget,
  }
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function report(
  tag: string,
  beats: number,
  arms: { arm: Arm; summary: ReturnType<typeof summaryOf>; samples: BeatSample[] }[],
): string {
  const lines: string[] = []
  lines.push(`# 20 拍回归基线：${tag}`)
  lines.push('')
  lines.push('- 说明：单臂基线；LLM 非确定，看的是每拍分布与总量，不要拿单点下结论。')
  lines.push('')
  lines.push(`- 拍数上限：${beats}`)
  lines.push(`- 模型：${CFG.models.cognition} / ${CFG.models.referee} / ${CFG.models.narration} / ${CFG.models.suggest}`)
  lines.push('')
  lines.push('## 汇总')
  lines.push('')
  const headers = arms.map((a) => a.arm)
  lines.push(`| 指标 | ${headers.join(' | ')} |`)
  lines.push(`| :--- | ${headers.map(() => '---:').join(' | ')} |`)
  const row = (label: string, fn: (s: ReturnType<typeof summaryOf>) => string | number) => {
    lines.push(`| ${label} | ${arms.map((a) => String(fn(a.summary))).join(' | ')} |`)
  }
  row('拍数', (s) => s.beats)
  row('玩家拍 / 自走拍', (s) => `${s.playerBeats} / ${s.autoBeats}`)
  row('每回合自走拍', (s) => (s.playerBeats === 0 ? '-' : (s.autoBeats / s.playerBeats).toFixed(2)))
  row('时钟推进（分钟）', (s) => s.clockAdvance)
  row('墙钟总耗时', (s) => `${(s.wallMs / 1000).toFixed(1)}s`)
  row('每拍均耗时', (s) => `${(s.wallMs / Math.max(1, s.beats) / 1000).toFixed(1)}s`)
  row('认知调用', (s) => s.usage.cognition.calls)
  row('裁判调用', (s) => s.usage.referee.calls)
  row('渲染调用', (s) => s.usage.narration.calls)
  row('动作提示调用', (s) => s.usage.suggest.calls)
  row('动作提示拍数', (s) => `${s.hintBeats}/${s.beats}`)
  row('动作提示率', (s) => pct(s.beats === 0 ? 0 : s.hintBeats / s.beats))
  row('输入 tokens', (s) => s.usage.cognition.input + s.usage.referee.input + s.usage.narration.input + s.usage.suggest.input)
  row('输出 tokens', (s) => s.usage.cognition.output + s.usage.referee.output + s.usage.narration.output + s.usage.suggest.output)
  row('裁决数', (s) => s.verdicts)
  row('no_rate', (s) => pct(s.noRate))
  row('focus 生效目标', (s) => Object.entries(s.focusByTarget).map(([id, n]) => `${pack.names[id] ?? id}×${n}`).join('、') || '-')
  row('空结果占比', (s) => pct(s.emptyRate))
  row('长动作占比', (s) => pct(s.longRate))
  row('硬冲突', (s) => s.hardConflicts)
  row('  双花候选', (s) => s.doubleSpend)
  row('  移动冲突', (s) => s.moveConflicts)
  row('  物质冲突', (s) => s.physConflicts)
  row('op 失败条数', (s) => s.failedOps)
  lines.push('')
  lines.push('写操作分布：')
  lines.push('')
  lines.push(`| 臂 | ${['move', 'transfer', 'consume', 'phys', 'rel', 'fact', 'know'].join(' | ')} |`)
  lines.push(`| :--- | ${['---:', '---:', '---:', '---:', '---:', '---:', '---:'].join(' | ')} |`)
  for (const { arm, summary } of arms) {
    lines.push(`| ${arm} | ${['move', 'transfer', 'consume', 'phys', 'rel', 'fact', 'know'].map((op) => summary.ops[op] ?? 0).join(' | ')} |`)
  }
  lines.push('')
  lines.push('## 样本（人工看人物声音）')
  for (const { arm, samples } of arms) {
    lines.push('')
    lines.push(`### ${arm}`)
    for (const sample of samples) {
      lines.push('')
      lines.push(`#### 第 ${sample.beat} 拍 · ${fmt(sample.clock)}`)
      lines.push('')
      lines.push(sample.passage || '（无旁白）')
      if (sample.npc.length > 0) {
        lines.push('')
        lines.push('人物原话：')
        for (const n of sample.npc) lines.push(`- ${n.actor}：${n.text}`)
      }
    }
  }
  lines.push('')
  return lines.join('\n')
}

async function runArm(arm: Arm): Promise<{ arm: Arm; summary: ReturnType<typeof summaryOf>; samples: BeatSample[]; dir: string }> {
  const dir = join(DATA_ROOT, TAG, arm)
  if (FORCE) rmSync(dir, { recursive: true, force: true })
  else if (existsSync(join(dir, 'journal.jsonl'))) {
    throw new Error(`目录已有 journal：${dir}（换 --tag，或加 --force）`)
  }
  mkdirSync(dir, { recursive: true })

  const samples: UsageSample[] = []
  const llm = createLlm({
    models: CFG.models,
    credentials: readonlyPiCredentials(),
    sessionId: `exp-${TAG}-${arm}-${randomUUID()}`,
    retry: CFG.retry,
    onUsage: (sample) => {
      samples.push(sample)
    },
  })
  const store = openStore(dir)
  const deps = {
    referee: createLlmReferee(llm),
    cognition: createCognition(llm),
    narrator: createNarrator(llm),
    suggester: createSuggester(llm),
    store,
  }

  let world: World = structuredClone(pack.world)
  let characters = new Map(seedCharacters(pack).map((c) => [c.id, c]))
  const player = pack.player
  const participants = [player, ...pack.characters.map((c) => c.id)]
  /** focus 的候选与轮换顺序：内容包里的人物，不含玩家与陈设 */
  const characterIds = pack.characters.map((c) => c.id)
  let scene: Scene = openScene({ id: 's1', place: world.ledger.at[player] ?? 'saloon', clock: 0, participants })

  const metrics: BeatMetrics[] = []
  const beatSamples: BeatSample[] = []

  /** 拍号：玩家拍与自走拍共用一个递增序号（成长闸的稀缺窗口按它算）。 */
  let beatIndex = 0
  /** 上一拍的停止信号：软停/硬停都不再往下请求（40 §8） */
  let lastStop: StopDecision | undefined

  /**
   * 回合收尾（决策 #61）：与服务端  同口径——不推进世界，只补最后一个回合的正文。
   * 幂等：已有 passage 就什么都不做。
   */
  async function finalizeRound(): Promise<void> {
    const round = roundPrefix(store.readJournal(), player, false)
    const last = round.beats.at(-1)
    if (last === undefined) return
    if (store.readPassage().some((p) => (p as { beatSeq?: number }).beatSeq === last.seq)) return
    const events = narrationEvents(
      round.beats.map((b) => ({
        claims: b.claims,
        order: b.order,
        verdicts: b.verdicts,
        ...(b.committed === undefined ? {} : { committed: b.committed }),
      })),
      pack.names,
    )
    const narrated = await narrateRound(deps.narrator, {
      clockBefore: round.clockBefore ?? last.clock,
      clockAfter: last.clock,
      sceneText: describeScene(world),
      events,
    })
    store.appendPassage({
      clock: last.clock,
      text: narrated.passage,
      source: narrated.failed ? 'fallback' : 'narrator',
      beatSeq: last.seq,
    })
  }
  /** 自走拍：与玩家拍同一条 `runBeat`，只是没有玩家主张（40 §3.2）。 */
  async function runAutoBeat(last: boolean): Promise<void> {
    beatIndex += 1
    const clockBefore = world.ledger.clock
    const usageStart = samples.length
    const t0 = performance.now()
    const r = await runBeat({
      world,
      scene,
      characters,
      player,
      beatIndex,
      sceneText: describeScene(world),
      canon: pack.canon,
      names: pack.names,
      items: pack.items,
      aliases: pack.aliases,
      // 自走拍：被叫到的人收窄到 k=2（决策 #54）
      selfAdvance: true,
      // 回合最后一拍才写正文（决策 #61）
      final: last,
      // 自走拍的“被指向者”读上一拍已提交的 claim（决策 #54）
      ...(() => {
        const prev = [...store.readJournal()].reverse().find((e) => e.type === 'beat')?.claims ?? []
        return prev.length === 0 ? {} : { previousClaims: prev }
      })(),
      deps,
    })
    const wallMs = Math.round(performance.now() - t0)
    const entry = r.journalSeq > 0 ? store.readJournal().find((e) => e.seq === r.journalSeq) : undefined
    const claims = entry?.claims ?? []
    const order = entry?.order ?? []
    const verdicts = entry?.verdicts ?? []
    const conflicts = detectConflicts(world, order, verdicts)
    const m: BeatMetrics = {
      arm,
      beat: beatIndex,
      auto: true,
      called: r.called.length,
      clockBefore,
      clockAfter: r.world.ledger.clock,
      wallMs,
      usage: usageOf(samples.slice(usageStart)),
      claims: claims.length,
      npcClaims: claims.filter((c) => c.actor !== player).length,
      verdicts: verdicts.length,
      no: verdicts.filter((v) => !v.ok).length,
      ok: verdicts.filter((v) => v.ok).length,
      empty: verdicts.filter((v) => v.ok && v.deltas.length === 0).length,
      long: verdicts.filter((v) => v.ok && v.deltas.length === 0 && v.duration >= 240).length,
      ops: opCounts(verdicts),
      failedOps: failedOpsOf(world, order, verdicts),
      hardConflicts: conflicts.hard,
      doubleSpend: conflicts.doubleSpend,
      conflictDetails: conflicts.details,
      moveConflicts: conflicts.move,
      physConflicts: conflicts.phys,
      passageChars: r.passage.length,
      newFacts: verdicts.filter((v) => v.ok).flatMap((v) => v.deltas.filter((d) => d.op === 'fact').map((d) => (d.op === 'fact' ? d.text : ''))),
      hints: r.hints ?? [],
    }
    metrics.push(m)
    appendFileSync(join(dir, 'metrics.jsonl'), `${JSON.stringify(m)}\n`)

    world = r.world
    characters = r.characters
    scene = r.scene
    if (r.folded) {
      scene = openScene({
        id: `s${beatIndex + 1}`,
        place: world.ledger.at[player] ?? 'saloon',
        clock: world.ledger.clock,
        participants,
      })
    }
    lastStop = r.stop
    console.log(
      `[${arm}] ${beatIndex} 自走 ${fmt(world.ledger.clock)} ${(wallMs / 1000).toFixed(1)}s` +
        ` claims=${m.claims} stop=${lastStop === undefined ? '-' : (lastStop.hard ?? lastStop.soft ?? '-')}`,
    )
  }

  for (let beat = 1; beat <= BEATS; beat += 1) {
    beatIndex += 1
    const autoLine =
      LONG && beat === LONG_BEAT ? LONG_PROBE : (AUTO_LINES[(beat - 1) % AUTO_LINES.length] ?? '')
    const playerClaim = UNLOCK ? (UNLOCK_LINES[beat - 1] ?? '') : autoLine
    const clockBefore = world.ledger.clock
    // 不在场/无目标时是 undefined：那时退回“所有人”，与不加 --focus 的一拍完全相同。
    const focusTarget = FOCUS ? focusTargetOf({ world, beat, candidates: characterIds, player, place: scene.place }) : undefined
    const usageStart = samples.length
    const t0 = performance.now()
    const r = await runBeat({
      world,
      scene,
      characters,
      player,
      beatIndex,
      sceneText: describeScene(world),
      canon: pack.canon,
      names: pack.names,
      items: pack.items,
      aliases: pack.aliases,
      playerClaim,
      // 回合第一拍不写正文（决策 #61）：整回合的正文在末拍或 finalize 里一次写完
      final: false,
      ...(focusTarget === undefined ? {} : { playerTo: focusTarget }),
      deps,
    })
    const entry = r.journalSeq > 0 ? store.readJournal().find((e) => e.seq === r.journalSeq) : undefined
    const res: ArmResult = {
      world: r.world,
      scene: r.scene,
      characters: r.characters,
      passage: r.passage,
      journalSeq: r.journalSeq,
      ...(r.folded ? { folded: r.folded } : {}),
      notes: r.notes,
      ...(r.hints === undefined ? {} : { hints: r.hints }),
      claims: entry?.claims ?? [],
      order: entry?.order ?? [],
      verdicts: entry?.verdicts ?? [],
    }

    const wallMs = Math.round(performance.now() - t0)
    const effectiveFocus = FOCUS ? res.claims.find((c) => c.actor === player)?.to : undefined
    const beatUsage = usageOf(samples.slice(usageStart))
    const conflicts = detectConflicts(world, res.order, res.verdicts)
    const failedOps = failedOpsOf(world, res.order, res.verdicts)
    const m: BeatMetrics = {
      arm,
      beat: beatIndex,
      called: r.called.length,
      clockBefore,
      clockAfter: res.world.ledger.clock,
      wallMs,
      usage: beatUsage,
      claims: res.claims.length,
      npcClaims: res.claims.filter((c) => c.actor !== player).length,
      verdicts: res.verdicts.length,
      no: res.verdicts.filter((v) => !v.ok).length,
      ok: res.verdicts.filter((v) => v.ok).length,
      empty: res.verdicts.filter((v) => v.ok && v.deltas.length === 0).length,
      long: res.verdicts.filter((v) => v.ok && v.deltas.length === 0 && v.duration >= 240).length,
      ops: opCounts(res.verdicts),
      failedOps,
      hardConflicts: conflicts.hard,
      doubleSpend: conflicts.doubleSpend,
      conflictDetails: conflicts.details,
      ...(effectiveFocus === undefined ? {} : { focusTarget: effectiveFocus }),
      moveConflicts: conflicts.move,
      physConflicts: conflicts.phys,
      passageChars: res.passage.length,
      newFacts: res.verdicts.filter((v) => v.ok).flatMap((v) => v.deltas.filter((d) => d.op === 'fact').map((d) => (d.op === 'fact' ? d.text : ''))),
      hints: res.hints ?? [],
    }
    metrics.push(m)
    appendFileSync(join(dir, 'metrics.jsonl'), `${JSON.stringify(m)}\n`)

    const npc = res.claims.filter((c) => c.actor !== player).map((c) => ({ actor: c.actor, text: c.text }))
    if ([1, Math.ceil(BEATS / 2), BEATS].includes(beat)) {
      beatSamples.push({ beat: beatIndex, clock: res.world.ledger.clock, passage: res.passage, npc })
    }

    world = res.world
    characters = res.characters
    scene = res.scene
    if (res.folded) {
      scene = openScene({
        id: `s${beatIndex + 1}`,
        place: world.ledger.at[player] ?? 'saloon',
        clock: world.ledger.clock,
        participants,
      })
    }

    const calls = beatUsage.cognition.calls + beatUsage.referee.calls + beatUsage.narration.calls + beatUsage.suggest.calls
    console.log(
      `[${arm}] ${beat}/${BEATS} ${fmt(world.ledger.clock)} ${(wallMs / 1000).toFixed(1)}s calls=${calls}` +
        (FOCUS ? ` focus=${m.focusTarget === undefined ? '所有人' : (pack.names[m.focusTarget] ?? m.focusTarget)}` : '') +
        (res.notes.length ? ` notes=${res.notes.length}` : ''),
    )

    // 自走：玩家一拍之后，世界自己往前走，直到软停/硬停或数满 maxBeats（40 §3.2）。
    // 循环放在客户端这一侧：没有请求就没有拍。
    lastStop = r.stop
    let autoBeats = 0
    while (autoBeats < MAX_ADVANCE && lastStop?.hard === undefined && lastStop?.soft === undefined) {
      await runAutoBeat(autoBeats + 1 >= MAX_ADVANCE)
      autoBeats += 1
    }
    // 与服务端同一条规则：回合结束没写正文就补一次（幂等）
    await finalizeRound()
  }

  store.close()
  const summary = summaryOf(metrics)
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ arm, tag: TAG, beats: BEATS, summary, metrics }, null, 2))
  return { arm, summary, samples: beatSamples, dir }
}

async function main(): Promise<void> {
  if (MODE !== 'baseline') throw new Error(`--mode 只剩 baseline（当前 ${MODE}）：同拍多轮已删除，多轮改由多拍表达`)
  const wanted: Arm[] = ['baseline']
  // focus 的轮换顺序直接印出来：跑完对 metrics.jsonl 时不用猜第几拍该轮到谁。
  const focusOrder = pack.characters.map((c) => pack.names[c.id] ?? c.id).join(' → ')
  console.log(`实验 ${TAG}：${BEATS} 拍，${wanted.join(' + ')}${FOCUS ? `，focus=${focusOrder}（每拍轮换一个在场人物）` : ''}`)
  console.log(`模型：cognition=${CFG.models.cognition} referee=${CFG.models.referee} narration=${CFG.models.narration} suggest=${CFG.models.suggest}`)
  const arms = []
  for (const arm of wanted) {
    const result = await runArm(arm)
    arms.push(result)
    console.log(`[${arm}] done → ${result.dir}`)
  }
  const outDir = join(DATA_ROOT, TAG)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'report.md'), report(TAG, BEATS, arms))
  console.log(`\n报告：${join(outDir, 'report.md')}`)
  for (const arm of arms) {
    const s = arm.summary
    console.log(
      `${arm.arm.padEnd(10)} 拍 ${s.beats} 时钟 ${s.clockAdvance}min 硬冲突 ${s.hardConflicts} ` +
        `双花 ${s.doubleSpend} 失败op ${s.failedOps} no_rate ${pct(s.noRate)}`,
    )
  }
}

void main()
