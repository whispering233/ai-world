/**
 * 一拍：把九块零件串成一个闭环（见 docs/design/40-time-and-loop.md §3）。
 *
 * 收集 claim → 裁判 → 提交账本 → 分发观测 → 渲染 → 场景追加 → 折场检查 → 落 journal。
 * 这一层是唯一知道"顺序"的地方，下面每一块都保持纯函数或单一职责。
 */
import { calledActors, selfAdvanceActors } from './clock.ts'
import { applyDriveHit, canWriteSelf, remember, selfInWindow, type Character, type Experience } from './character.ts'
import type { Cognition } from './cognition.ts'
import { presentLine } from './content.ts'
import { fallbackPassage, type NarrationEvent, type NarrationInput, type Narrator } from './narrate.ts'
import { commit, type Claim, type Referee, type RefereeOutput, type Verdict } from './referee.ts'
import { appendBeat, contextOf, fold, foldReason, openScene, type FoldMaterial, type Scene } from './scene.ts'
import type { BeatTelemetry, JournalEntry, Store } from './store.ts'
import { autoStop, shouldStop, type StopDecision } from './stop.ts'
import type { SuggestInput, Suggester } from './suggest.ts'
import type { EntId, Fact, World } from './world.ts'

export interface BeatDeps {
  referee: Referee
  narrator: Narrator
  cognition: Cognition
  store: Store
  /** 动作提示；CLI 试玩器不传就跳过，也不算降级 */
  suggester?: Suggester
}

export interface ClaimDrawInput {
  /** 只读：抽卡层拿不到写入口 */
  world: World
  clock: number
  present: readonly EntId[]
  /** 本拍已收集的主张（玩家 + 人物） */
  claims: readonly Claim[]
}

/** 第三来源：世界事件。无因返回空数组；产出的仍是 claim，仍由裁判裁决。 */
export interface ClaimSource {
  draw(input: ClaimDrawInput): Claim[] | Promise<Claim[]>
}

export interface BeatInput {
  world: World
  scene: Scene
  characters: Map<EntId, Character>
  player: EntId
  /** 本拍是这一局的第几拍（1 起）；只用于成长闸的稀缺窗口 */
  beatIndex: number
  /** 场景的静态描述（装配时拼好的那一段：当前地点卡 + 在场者） */
  sceneText: string
  /** 世界基底（作者层）：只给人物与旁白，裁判不拿 */
  premise?: string
  canon: readonly string[]
  /** 人物显示名：id → 名字；缺省时正文/prompt 回退 id */
  names?: Record<EntId, string>
  /** 物品显示名：id → 名字；缺省时正文/prompt 回退 id */
  items?: Record<string, string>
  /** 额外检索词：id → 别名；只用于事实切片的“提到谁”匹配 */
  aliases?: Record<EntId, string[]>
  /** 玩家自由输入原文；为空表示玩家这拍不发言 */
  playerClaim?: string
  /**
   * 自走拍（决策 #54）：被叫到的人 = 被指向者 + 最热的一人（k=2），而不是“所有热人物”。
   * 显式开关，不从 `playerClaim` 缺失推断：CLI 与测试也会发“没有玩家主张”的拍。
   */
  selfAdvance?: boolean
  /**
   * 上一拍已提交的 claim（决策 #54）：自走拍的“被指向者”从这里读 `to`。
   * 不传时自走拍只醒最热的一人；传了也不会把非人物当成收件人。
   */
  previousClaims?: readonly Claim[]
  /**
   * 玩家这拍对谁说（实体 id，由服务端按显示名解析）；不在本场时按“所有人”结算并留 note。
   * 聚焦只影响“谁被叫到”，不改裁判与旁白的 op（决策 #48）。
   */
  playerTo?: EntId
  /** 世界事件来源（storylet 抽卡）：可选，缺省时一拍只有玩家与人物 */
  claimSource?: ClaimSource
  /**
   * 本拍是不是**回合最后一拍**（决策 #61）：缺省 `true`。
   * `false` 时不调旁白、也不写 passage，留给本回合最后一拍或 `POST /api/finalize` 一次写完。
   */
  final?: boolean
  /**
   * 运行观测：调用方传入一个**会被持续填充的可变对象**。
   * runBeat 只在 appendBeat 时读它，不深拷贝；本拍没落 journal 就不会被写出去。
   */
  telemetry?: BeatTelemetry
  /** 账本在内存落定后调一次（旁白之前）：此刻世界已定，正文还没写 */
  onSettled?: () => void
  deps: BeatDeps
}

export interface BeatResult {
  world: World
  scene: Scene
  characters: Map<EntId, Character>
  passage: string
  journalSeq: number
  /**
   * 这一拍到底怎么了（40 §3.1）：
   * - `settled`：落账了，`journalSeq > 0`；
   * - `silent`：被叫到的人全都成功、都没开口。世界安静了，不落 journal、不推 clock；
   * - `failed`：裁判挂了，或有人物调用失败导致一条 claim 都没有。降级必须带走 `notes`。
   */
  outcome: 'settled' | 'silent' | 'failed'
  /** 本拍被叫到的人（含玩家；决策 #54 的自走拍 k=2 靠它验证） */
  called: EntId[]
  /** 本拍所有 op 都通过、真正落账的 claim id */
  committedClaims: string[]
  /** 本拍生成的动作提示；没传 suggester 或提示失败时缺省 */
  hints?: string[]
  /** 本拍之后该不该交还控制权（决策 #55）；silent/failed 的拍没有落账，不带它 */
  stop?: StopDecision
  folded?: FoldMaterial
  notes: string[]
}

/** shortcut: token 按字符数估算——供应商报回的 input 数不稳定（同一 prompt 实测 25~1433） */
export function estimateTokens(text: string): number {
  return Math.ceil(Array.from(text).length * 0.9)
}

export async function runBeat(input: BeatInput): Promise<BeatResult> {
  const { deps } = input
  const clock = input.world.ledger.clock
  const characters = new Map(input.characters)

  const present = Object.entries(input.world.ledger.at)
    .filter(([, place]) => place === input.scene.place)
    .map(([ent]) => ent)
  // 新走进来的人从下一场开始参与，本场只认原班人马
  const inScene = input.scene.participants.filter((ent) => present.includes(ent))
  const heat: Record<EntId, number[]> = {}
  for (const ent of inScene) heat[ent] = (characters.get(ent)?.drives ?? []).map((d) => d.heat)

  // 聚焦（决策 #48）：目标不在本场就退回“所有人”，并留一条注记，不静默改变调度。
  // 玩家自己不是聚焦目标：那等于“对所有人”，写在 claims 里只会让显示名映射多一条废数据。
  const focus =
    input.playerTo !== undefined && input.playerTo !== input.player && inScene.includes(input.playerTo)
      ? input.playerTo
      : undefined
  const focusNotes: string[] =
    input.playerTo === undefined || focus !== undefined
      ? []
      : [
          input.playerTo === input.player
            ? '聚焦目标是你自己（本拍按所有人结算）'
            : `聚焦目标不在场（本拍按所有人结算）：${input.playerTo}`,
        ]

  const called =
    input.selfAdvance === true
      ? [
          input.player,
          ...selfAdvanceActors({
            present: inScene,
            heat,
            player: input.player,
            people: new Set([input.player, ...characters.keys()]),
            addressed: (input.previousClaims ?? []).flatMap((c) => (c.to === undefined ? [] : [c.to])),
          }),
        ]
      : calledActors({
          present: inScene,
          heat,
          touched: [],
          player: input.player,
          ...(focus === undefined ? {} : { focus }),
        })

  const claims: Claim[] = []
  if (input.playerClaim) {
    claims.push({
      id: `p${clock}`,
      actor: input.player,
      text: input.playerClaim,
      kind: 'act',
      ...(focus === undefined ? {} : { to: focus }),
    })
  }
  // 玩家输入是未裁决主张（30 §7）：人物看到的是“他提出”，不是“已经发生”。
  // 被聚焦的那人看到的是“对你说”：本拍只有他和玩家被叫到。
  const playerLine = (ent: EntId): string => {
    if (!input.playerClaim) return ''
    return ent === focus
      ? `玩家这一拍对你说（尚未裁决）：${input.playerClaim}`
      : `玩家这一拍提出（尚未裁决）：${input.playerClaim}`
  }
  // 人物与裁判看同一份现场（决策 #42）：切片取场景内全部实体（含门/灯），不是本场原班人马，
  // 否则裁判按已变化的 phys 驳回，而物件的状态人物从未看见。
  const sceneFor = (ent: EntId): string =>
    [input.sceneText, playerLine(ent), describeLedger(input.world, present, { names: input.names, items: input.items, aliases: input.aliases }), contextOf(input.scene, ent)]
      .filter(Boolean)
      .join('\n')
  // 同一拍内多个 actor 的认知互不依赖：并发跑，但按人位顺序落 claims（结算顺序仍由裁判给）。
  const thinkers: { ent: EntId; ch: Character }[] = []
  for (const ent of called) {
    if (ent === input.player) continue
    const ch = characters.get(ent)
    if (ch) thinkers.push({ ent, ch })
  }
  const thoughts = await Promise.all(
    thinkers.map(async ({ ent, ch }) => {
      try {
        const res = await deps.cognition.think({
          character: ch,
          sceneText: sceneFor(ent),
          ...(input.premise ? { premise: input.premise } : {}),
          canon: [...input.canon],
          now: clock,
          ...(input.names ? { names: input.names } : {}),
        })
        return { ok: true as const, ent, ch, res }
      } catch (error) {
        // 一个人物调用失败不该毁掉整拍：它这一拍就是没开口，其余人照常结算。
        return { ok: false as const, ent, reason: (error as Error).message }
      }
    }),
  )
  const degraded: string[] = [...focusNotes]
  // 自我修订要等裁判给完签名才能定（30 §4）：认知阶段只暂存，不落 experience
  const pendingSelf = new Map<EntId, string>()
  for (const t of thoughts) {
    if (!t.ok) {
      degraded.push(`认知失败（本拍沉默）：${t.ent}：${t.reason}`)
      continue
    }
    // 没开口就不成 claim（30 §3）：空 outward 不占 claim id，也不进裁判。
    if (t.res.output.outward.trim() !== '') {
      const to = addressee(t.res.output.to, t.ent, present, characters, input.names, input.player)
      claims.push({
        id: `${t.ent}${clock}`,
        actor: t.ent,
        text: t.res.output.outward,
        kind: 'act',
        ...(to === undefined ? {} : { to }),
      })
    }
    let next = t.ch
    for (const e of t.res.experience) next = remember(next, e)
    if (t.res.output.selfChange) pendingSelf.set(t.ent, t.res.output.selfChange)
    characters.set(t.ent, next)
  }

  if (input.claimSource) {
    try {
      const drawn = await input.claimSource.draw({ world: input.world, clock, present: inScene, claims })
      claims.push(...drawn)
    } catch (error) {
      // 抄不到世界事件不该毁掉整拍：本拍就是没有世界事件。
      degraded.push(`抽卡失败（本拍无世界事件）：${(error as Error).message}`)
    }
  }

  if (claims.length === 0) {
    // 未落 journal 的拍不推进记忆：否则重启后记忆会比 journal 多一条。
    // 全都成功但都没开口 = 世界安静了（silent）；只要有人物调用失败，就是降级（failed），不能混为一谈。
    const failed = degraded.some((n) => n.startsWith('认知失败'))
    return {
      world: input.world,
      scene: input.scene,
      characters: input.characters,
      passage: '',
      journalSeq: 0,
      outcome: failed ? 'failed' : 'silent',
      called: [...called],
      committedClaims: [],
      notes: [...degraded, failed ? '被叫到的人都失败了，本拍没有发生' : '没有主张，本拍未发生'],
    }
  }

  // 裁判只看结构：地点行 + 账本切片 + 玩家的场景追加。
  // `sceneText` 里的地点卡与 `premise` 是给“说话的角色”的散文，不进判定（决策 #58）。
  const refereePlace = input.world.places[input.scene.place] ?? input.scene.place
  const peopleHere = [...new Set([input.player, ...characters.keys()])]
    .filter((ent) => input.world.ledger.at[ent] === input.scene.place)
    .map((ent) => input.names?.[ent] ?? ent)
  let out: RefereeOutput
  try {
    out = await deps.referee.judge({
      clock,
      claims,
      canon: input.canon,
      context: [
        presentLine(refereePlace, peopleHere),
        describeLedger(input.world, present, { names: input.names, items: input.items, aliases: input.aliases, withIds: true }),
        contextOf(input.scene, input.player),
      ]
        .filter(Boolean)
        .join('\n'),
    })
  } catch (error) {
    // 裁判挂了 = 这一拍没有任何事被确认发生。宁可整拍空转，也不编一个没结算过的世界。
    return {
      world: input.world,
      scene: input.scene,
      characters: input.characters,
      passage: '',
      journalSeq: 0,
      outcome: 'failed',
      called: [...called],
      committedClaims: [],
      notes: [...degraded, `裁决失败（本拍无进展）：${(error as Error).message}`],
    }
  }
  // 先 dry run 找出真正会提交的 claim：被拒绝或整条回滚的 claim 不推进 clock。
  // 再用 clockAfter 做真实 commit，保证本拍新建 fact 的 at 落在结束时刻，replay 仍相等。
  const dry = commit(input.world, out)
  const committedIds = new Set(dry.applied.filter((a) => a.committed).map((a) => a.claimId))
  const clockAfter = clock + maxDuration(out.verdicts.filter((v) => committedIds.has(v.claimId)))
  const at = { ...input.world, ledger: { ...input.world.ledger, clock: clockAfter } }
  const { world, applied } = commit(at, out)
  input.onSettled?.()
  const notes = applied.flatMap((a) => a.results.filter((r) => !r.ok).map((r) => `${a.claimId}: ${r.why ?? 'op 失败'}`))

  // 整条裁决被回滚时，当事人记住的是"没成"，不是"我成功了"
  const rolledBack = new Map(applied.filter((a) => !a.committed).map((a) => [a.claimId, a.results]))
  const seen = distribute(out.observations, out.verdicts, characters, clock, rolledBack)
  for (const [ent, ch] of seen) characters.set(ent, ch)
  applyDriveHits(characters, out.driveHits)

  // 成长闸：只追加 + 要签名 + 稀缺（30 §4）。窗口按拍号算：场景长度不受控，按场景算会把闸放松一个数量级
  // 签名看的是“账本真的变了”（40 §7）：裁判判 ok 但整条回滚的 claim 不算签名
  const signed = out.verdicts.some((v) => isSigned(v) && (!v.ok || committedIds.has(v.claimId)))
  for (const [ent, text] of pendingSelf) {
    const ch = characters.get(ent)
    if (!ch) continue
    if (!canWriteSelf({ signed, recentSelf: selfInWindow(ch, input.beatIndex) })) continue
    characters.set(ent, remember(ch, { t: clock, kind: 'self', text, w: 3, ref: input.beatIndex }))
  }

  // 旁白按回合写（决策 #61）：先把本回合已经发生、还没写进正文的拍从 journal 补回来，
  // 再拼上本拍。本拍自己带玩家 claim 时它就是回合开头，不需要回溯。
  const isFinal = input.final ?? true
  const prefix = isFinal ? roundPrefix(deps.store.readJournal(), input.player, input.playerClaim !== undefined) : { beats: [] }
  const narratorEvents: NarrationEvent[] = narrationEvents(
    [
      ...prefix.beats.map((b) => ({ claims: b.claims, order: b.order, verdicts: b.verdicts, ...(b.committed === undefined ? {} : { committed: b.committed }) })),
      { claims, order: out.order, verdicts: out.verdicts, committed: [...committedIds] },
    ],
    input.names,
  )
  // 只在最后一拍写；整回合算一次 elapsed，免得把回合拆成几段各写一遍
  const narrationClockBefore = prefix.clockBefore ?? clock

  // 每个参与者只拿到自己的那句 + 裁判给本人的感知摘要（决策 #42）。绝不把别人的原话广播出去：
  // 旁白看得到整拍，人物只看得到自己感知到的。
  const own: Record<EntId, string> = {}
  for (const e of narratorEvents) {
    const line = `${e.name}：${e.text} → ${e.outcome}`
    own[e.actor] = own[e.actor] === undefined ? line : `${own[e.actor]}\n${line}`
  }
  const texts: Record<EntId, string> = {}
  const projectionNotes: string[] = []
  for (const ent of input.scene.participants) {
    const seen = out.observations[ent]?.summary.trim() ?? ''
    if (own[ent] !== undefined && seen === '') projectionNotes.push(`无感知摘要（只留本人那句）：${ent}`)
    const lines = [own[ent] ?? '', seen === '' ? '' : `我感知到的：${seen}`].filter((line) => line !== '')
    if (lines.length > 0) texts[ent] = lines.join('\n')
  }
  // appendBeat 会把 lastBeatAt 推到本拍结束；判断“本拍是否时间跳跃”必须用上一拍结束时刻。
  const previousLastBeatAt = input.scene.lastBeatAt
  // 上下文预算取**最长那个人的上下文**（40 §2）：不是本拍增量，也不是所有人之和
  const contextTokens = (ent: EntId): number => {
    const lines = input.scene.context[ent] ?? []
    return estimateTokens([...lines, ...(texts[ent] === undefined ? [] : [texts[ent]])].join('\n'))
  }
  const scene = appendBeat(input.scene, {
    clock: clockAfter,
    tokens: Math.max(0, ...input.scene.participants.map(contextTokens)),
    texts,
    signed,
    playerSpoke: input.playerClaim !== undefined,
  })
  // 停止判据必须在旁白之前算出（40 §3.1）：提示只在交还控制权的那一拍跑，
  // 而它的输入只有 claims 与本拍已落定的 clock/place，不靠旁白文本。
  const place = world.ledger.at[input.player] ?? scene.place
  const foldReasonNow = foldReason(
    { ...scene, lastBeatAt: previousLastBeatAt },
    { place, clock: clockAfter, tokens: scene.tokens },
  )
  const stop = autoStop({ claims, player: input.player, folded: foldReasonNow !== undefined, spoke: true })
  // 空对象不带出去：`stop` 缺省就是“可以继续”，调用方不必区分 {} 与 undefined
  const stopOrUndefined = stop.soft === undefined && stop.hard === undefined ? undefined : stop

  // 动作提示与旁白并行（50 §2）：输入只有玩家可见的东西，失败只丢提示，不影响正文与账本。
  // 只在交还控制权的那一拍跑（决策 #57）：中间自走拍给的提示对应的是已经过去的现场。
  // 先发起再 await 旁白，两者才真的同时跑；等旁白写完才开始就会白等一遍模型。
  const suggested =
    deps.suggester === undefined || !shouldStop(stop, false)
      ? undefined
      : suggestHints(deps.suggester, suggestInput(input, world, out), leakIds(input, world))

  const narrated = isFinal
    ? await narrateRound(deps.narrator, {
        clockBefore: narrationClockBefore,
        clockAfter,
        sceneText: input.sceneText,
        ...(input.premise ? { premise: input.premise } : {}),
        events: narratorEvents,
      })
    : { passage: '', failed: false, notes: [] }
  const { passage } = narrated
  const narrationFailed = narrated.failed
  const narrationNotes: string[] = [...narrated.notes]
  // 提示失败只是少一行可选内容：本拍的 passage、账本与 seq 都不受影响。
  const hintResult = suggested === undefined ? undefined : await suggested
  if (hintResult !== undefined) narrationNotes.push(...hintResult.notes)
  const hints = hintResult === undefined || hintResult.hints.length === 0 ? undefined : hintResult.hints

  // 本拍新增的记忆条目：人物状态不进账本，但必须进 journal，否则进程一停记忆就没了。
  const newExperience: Record<EntId, Experience[]> = {}
  for (const [ent, ch] of characters) {
    const before = input.characters.get(ent)?.experience.length ?? 0
    const fresh = ch.experience.slice(before)
    if (fresh.length > 0) newExperience[ent] = fresh
  }
  // journal 是账本的凭据；先落 journal，再落派生的 passage。
  const entry = deps.store.appendBeat({
    type: 'beat',
    scene: scene.id,
    clock: clockAfter,
    claims,
    order: out.order,
    verdicts: out.verdicts,
    observations: out.observations,
    driveHits: out.driveHits,
    // 落账名单：verdicts 是裁判原话，可能含 ok 但整条回滚的条目
    committed: [...committedIds],
    ...(Object.keys(newExperience).length > 0 ? { experience: newExperience } : {}),
    ...(input.telemetry && Object.keys(input.telemetry.usage).length > 0 ? { telemetry: input.telemetry } : {}),
  })
  // 非回合尾拍没有正文：不写 passage，账本与 journal 照旧。
  if (isFinal) {
    try {
      deps.store.appendPassage({
        clock: clockAfter,
        text: passage,
        source: narrationFailed ? 'fallback' : 'narrator',
        beatSeq: entry.seq,
        ...(hints === undefined ? {} : { hints }),
      })
    } catch (error) {
      // passage 是派生文本；写失败不能反过来抹掉已经落盘的 journal。
      narrationNotes.push(`passage 写入失败（journal 已落）：${(error as Error).message}`)
    }
  }

  const result: BeatResult = {
    world,
    scene,
    characters,
    passage,
    journalSeq: entry.seq,
    outcome: 'settled',
    called: [...called],
    ...(stopOrUndefined === undefined ? {} : { stop: stopOrUndefined }),
    committedClaims: applied.filter((a) => a.committed).map((a) => a.claimId),
    ...(hints === undefined ? {} : { hints }),
    notes: [...degraded, ...notes, ...narrationNotes, ...projectionNotes],
  }

  if (foldReasonNow !== undefined) {
    const folded = deps.store.appendBeat({ type: 'scene/fold', scene: scene.id, clock: clockAfter, claims: [], order: [], verdicts: [], observations: {}, driveHits: [] })
    result.folded = fold(scene, foldReasonNow)
    result.notes.push(`折场：${foldReasonNow}`)
    // 重开是结算的一部分：两份循环各记一次这条责任时，必然有一份会漏（40 §2）
    result.scene = openScene({ id: `s${folded.seq}`, place, clock: clockAfter, participants: scene.participants })
  }
  return result
}

/**
 * 旁白：一次调用写整回合（决策 #61）。失败不丢拍——用事实摘要兜底，只报告不改写。
 * 成功后的两条确定性检查也都只记 notes（20 §6.3）。
 */
/** 一段 journal 记录 → 旁白的输入事件（决策 #61）。每拍按**它自己**的 order 排，没列出的保持原序。 */
export interface NarrationBeat {
  claims: readonly Claim[]
  order: readonly EntId[]
  verdicts: readonly Verdict[]
  committed?: readonly string[]
}

export function narrationEvents(beats: readonly NarrationBeat[], names?: Record<EntId, string>): NarrationEvent[] {
  const out: NarrationEvent[] = []
  for (const beat of beats) {
    const committed = new Set(beat.committed ?? [])
    const rank = new Map(beat.order.map((ent, i) => [ent, i]))
    const sorted = beat.claims
      .map((claim, index) => ({ claim, index }))
      .sort((a, b) => (rank.get(a.claim.actor) ?? beat.order.length) - (rank.get(b.claim.actor) ?? beat.order.length) || a.index - b.index)
    for (const { claim } of sorted) {
      const verdict = beat.verdicts.find((v) => v.claimId === claim.id)
      out.push({
        actor: claim.actor,
        name: names?.[claim.actor] ?? claim.actor,
        text: claim.text,
        outcome: describe(verdict),
        committed: committed.has(claim.id),
      })
    }
  }
  return out
}
export async function narrateRound(
  narrator: Narrator,
  input: NarrationInput,
): Promise<{ passage: string; failed: boolean; notes: string[] }> {
  const notes: string[] = []
  try {
    const narration = await narrator.narrate(input)
    const passage = narration.text
    // 空文本和抛错同样是“没有旁白”：不能把空 passage 当成正常结果落盘。
    if (passage.trim() === '') throw new Error('旁白为空')
    notes.push(...narration.absoluteTime.map((t) => `叙述里出现绝对时间：${t}`))
    // 漏写只报告、不改写（决策 #44）：文本已经发出去了，已落账的动作不能从叙事里悄悄消失。
    for (const e of input.events) {
      const name = e.name ?? e.actor
      if (e.committed && !passage.includes(name)) notes.push(`旁白漏写：${name}`)
    }
    // 段落数一样只报告、不改写（20 §6）：给玩家的正文不能事后重排。
    const paragraphs = passage.split(/\n{2,}/).filter((p) => p.trim() !== '').length
    if (paragraphs > 3) notes.push(`旁白段落数 ${paragraphs} > 3`)
    return { passage, failed: false, notes }
  } catch (error) {
    return {
      passage: fallbackPassage(input.events),
      failed: true,
      notes: [...notes, `旁白失败（事实摘要兜底）：${(error as Error).message}`],
    }
  }
}

/**
 * 本回合已经发生、但还没写进正文的拍（决策 #61）：从 journal 末尾往回取，
 * 遇到“有玩家 claim 的拍”就停（含它）——那一拍是本回合的开头。
 * `startsRound` 为真时本拍自己就是开头，不需要回溯。
 * `clockBefore` 取回合**开始前**那一刻，用来算整回合过去的时间。
 */
export function roundPrefix(
  journal: readonly JournalEntry[],
  player: EntId,
  startsRound: boolean,
): { beats: JournalEntry[]; clockBefore?: number } {
  if (startsRound) return { beats: [] }
  const beats: JournalEntry[] = []
  for (let i = journal.length - 1; i >= 0; i -= 1) {
    const entry = journal[i]
    if (entry === undefined || entry.type !== 'beat') continue
    beats.unshift(entry)
    if (entry.claims.some((c) => c.actor === player)) {
      const before = journal[i - 1]
      return { beats, ...(before === undefined ? {} : { clockBefore: before.clock }) }
    }
  }
  return { beats }
}

/**
 * 人物声明的收件人（30 §3）：只认在场且有角色卡的显示名，同名歧义就丢弃。
 * 玩家也算收件人（`characters` 里没有玩家，所以单独放行）——那正是软停的判据；
 * 道具、陈设、地点都不算。
 */
function addressee(
  raw: string | undefined,
  actor: EntId,
  present: readonly EntId[],
  characters: Map<EntId, Character>,
  names: Record<EntId, string> | undefined,
  player: EntId,
): EntId | undefined {
  const wanted = raw?.trim() ?? ''
  if (wanted === '') return undefined
  const hits = present.filter(
    (ent) => ent !== actor && (ent === player || characters.has(ent)) && (names?.[ent] ?? ent) === wanted,
  )
  return hits.length === 1 ? hits[0] : undefined
}

/**
 * 提示器只看玩家可见的那份投影（60 §6）：地点/在场/持有/已知事实的显示名、玩家本拍的原话与本拍感知摘要。
 * 裁判意见、别人的主张、账本 id 一律不进——它不该说出玩家本来不知道的事。
 */
function suggestInput(input: BeatInput, world: World, out: RefereeOutput): SuggestInput {
  const player = input.player
  const place = world.ledger.at[player] ?? input.scene.place
  // 只列人：账本里还有灯、门、柜台这类实体，它们是陈设不是在场者
  // 在场者口径：本拍参与者（不是“当前地点里所有人”），排除玩家；为什么不同见 60-server.md §6
  const people = new Set<EntId>([player, ...input.scene.participants])
  const here = Object.entries(world.ledger.at)
    .filter(([ent, at]) => at === place && ent !== player && people.has(ent))
    .map(([ent]) => input.names?.[ent] ?? ent)
  const holds = Object.entries(world.ledger.holds[player] ?? {})
    .filter(([, n]) => n > 0)
    .map(([item, n]) => ({ name: input.items?.[item] ?? item, count: n }))
  const observation = out.observations[player]?.summary.trim() ?? ''
  return {
    sceneText: input.sceneText,
    place: world.places[place] ?? place,
    here,
    holds,
    knows: knownTexts(world, player),
    playerClaim: input.playerClaim ?? '',
    ...(observation === '' ? {} : { observation }),
  }
}

/** 已知事实只给最近 5 条：提示要接得住刚才那句，不需要一整本账。 */
const KNOWS_FOR_HINT = 5

function knownTexts(world: World, player: EntId): string[] {
  return (world.ledger.knows[player] ?? [])
    .map((id) => world.facts[id])
    .filter((fact): fact is Fact => fact !== undefined)
    .sort((a, b) => a.at - b.at)
    .slice(-KNOWS_FOR_HINT)
    .map((fact) => fact.text)
}

/** 提示里出现 id 或引擎词就把这一条丢掉：玩家界面不能因此泄漏账本。 */
const ENGINE_WORDS = ['claim', 'verdict', 'delta', 'phys', 'ledger', 'token', 'cost', 'heat', 'rel', 'drives', 'beliefs']

function leakIds(input: BeatInput, world: World): string[] {
  return [...Object.keys(input.names ?? {}), ...Object.keys(input.items ?? {}), ...Object.keys(world.places)]
}

function leaks(hint: string, ids: readonly string[]): boolean {
  const lower = hint.toLowerCase()
  return ENGINE_WORDS.some((word) => lower.includes(word)) || ids.some((id) => id !== '' && lower.includes(id.toLowerCase()))
}

async function suggestHints(
  suggester: Suggester,
  input: SuggestInput,
  ids: readonly string[],
): Promise<{ hints: string[]; notes: string[] }> {
  try {
    const { hints, notes: modelNotes = [] } = await suggester.suggest(input)
    const kept: string[] = []
    const notes: string[] = [...modelNotes]
    for (const hint of hints) {
      // 过滤是降级，不是静默：丢掉的写进 notes，才能事后看出模型在泄漏什么
      if (leaks(hint, ids)) notes.push(`动作提示被丢弃（含 id 或引擎词）：${hint}`)
      else kept.push(hint)
    }
    return { hints: kept, notes }
  } catch (error) {
    return { hints: [], notes: [`动作提示失败：${(error as Error).message}`] }
  }
}

export interface LedgerView {
  names?: Record<EntId, string>
  items?: Record<string, string>
  aliases?: Record<EntId, string[]>
  /** 裁判视角：实体与物品名后面补 `(id)`，方便它写 op 参数 */
  withIds?: boolean
}

/** shortcut: 只给“在场者的持有物 + 地点表”，不做相关实体剪枝；实体多了再按场景切片 */
export function describeLedger(world: World, present: readonly EntId[], view: LedgerView = {}): string {
  const label = (id: string): string => (view.withIds ? `${view.names?.[id] ?? id}(${id})` : (view.names?.[id] ?? id))
  const itemLabel = (id: string): string => (view.withIds ? `${view.items?.[id] ?? id}(${id})` : (view.items?.[id] ?? id))
  const places = Object.entries(world.places).map(([id, name]) => `${name}(${id})`).join('、')
  const rows = present.map((ent) => {
    const place = world.ledger.at[ent] ?? '未知'
    const bag = Object.entries(world.ledger.holds[ent] ?? {}).map(([item, n]) => `${itemLabel(item)}×${n}`).join('、') || '空手'
    const phys = Object.entries(world.ledger.phys[ent] ?? {}).map(([k, v]) => `${k}=${String(v)}`).join('、')
    return `- ${label(ent)}：在 ${world.places[place] ?? place}；持有 ${bag}${phys === '' ? '' : `；${phys}`}`
  })
  const events = describeFacts(world, present, world.ledger.clock, view.names, view.aliases)
  return `已知地点：${places}\n账本现状：\n${rows.join('\n')}${events === '' ? '' : `\n最近发生过的事：\n${events}`}`
}

/** 事件流给裁判的条数上限：太多会挤掉现场，太少会让早期后果静默消失。 */
export const FACT_BUDGET = 12

/**
 * 挑出要喂给裁判的事件：被推翻的不喂；提到在场者的、刚发生的优先；
 * 名额之外按时间倒序补齐，最后按时间正序排出——读起来像一条时间线。
 */
export function describeFacts(
  world: World,
  present: readonly EntId[],
  clock: number,
  names?: Record<EntId, string>,
  aliases?: Record<EntId, string[]>,
): string {
  // 事实文本是裁判用显示名写的（“安说…”），不是 id（ann）；只匹配 id 会让 +2 永远不命中。
  const mentionTokens = present.flatMap((ent) => [ent, names?.[ent] ?? ent, ...(aliases?.[ent] ?? [])])
  const weight = (fact: { text: string; at: number; actor?: EntId }): number => {
    const actorPresent = fact.actor !== undefined && present.includes(fact.actor)
    const textMatch = mentionTokens.some((token) => token !== '' && fact.text.includes(token))
    return (actorPresent || textMatch ? 2 : 0) + (clock - fact.at <= 10 ? 1 : 0)
  }
  return Object.values(world.facts)
    .filter((f) => f.supersededBy === undefined)
    .map((f) => ({ f, w: weight(f) }))
    .sort((a, b) => b.w - a.w || b.f.at - a.f.at)
    .slice(0, FACT_BUDGET)
    .sort((a, b) => a.f.at - b.f.at)
    .map(({ f }) => `- ${f.text}`)
    .join('\n')
}

/** 一拍的时长 = 本拍最长的那个动作；没有动作就不推进时间。 */
function maxDuration(verdicts: readonly Verdict[]): number {
  return verdicts.reduce((max, v) => Math.max(max, v.duration), 0)
}

/**
 * 世界签名（docs/design/40-time-and-loop.md §7）：
 * 账本变了、被拒绝了、或者时间流了一大截——三者之一才算这一拍真的发生过什么。
 */
function isSigned(v: Verdict): boolean {
  if (!v.ok) return true
  if (v.deltas.length > 0) return true
  return v.duration >= 240
}

/** 谁的观测写谁的记忆：他不在场就看不到这一句（docs/design/20-referee.md §2）。 */
function distribute(
  observations: Record<EntId, { claimIds: string[]; summary: string }>,
  verdicts: readonly Verdict[],
  characters: Map<EntId, Character>,
  clock: number,
  rolledBack: Map<string, { ok: boolean; why?: string }[]>,
): Map<EntId, Character> {
  const next = new Map<EntId, Character>()
  for (const [ent, obs] of Object.entries(observations)) {
    const ch = characters.get(ent)
    if (!ch || obs.summary === '') continue
    next.set(ent, remember(ch, { t: clock, kind: 'seen', text: obs.summary, w: 2 }))
  }
  // 失败的理由要回到当事人身上，这是"约束由后果施加"的落点
  for (const v of verdicts) {
    if (v.ok && rolledBack.has(v.claimId)) {
      const why = (rolledBack.get(v.claimId) ?? []).find((r) => !r.ok)?.why ?? '没成'
      const ch = next.get(v.actor) ?? characters.get(v.actor)
      if (ch) next.set(v.actor, remember(ch, { t: clock, kind: 'seen', text: `我的举动没成：${why}`, w: 2 }))
      continue
    }
    if (v.ok || !v.reason) continue
    const ch = next.get(v.actor) ?? characters.get(v.actor)
    if (!ch) continue
    next.set(v.actor, remember(ch, { t: clock, kind: 'seen', text: `我的举动失败了：${v.reason}`, w: 2 }))
  }
  return next
}

function applyDriveHits(
  characters: Map<EntId, Character>,
  hits: readonly { ent: EntId; driveId: string; delta: number }[],
): void {
  for (const hit of hits) {
    const ch = characters.get(hit.ent)
    if (ch) characters.set(hit.ent, applyDriveHit(ch, hit))
  }
}

function describe(v: Verdict | undefined): string {
  if (!v) return '未被裁决'
  if (!v.ok) return `被拒绝了：${v.reason ?? '没有给出理由'}`
  if (v.deltas.length === 0) return '说了，但没有改变什么'
  return `成立（${v.deltas.map((d) => d.op).join('/')}），耗时 ${v.duration} 分钟`
}
