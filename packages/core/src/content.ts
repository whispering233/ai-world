/**
 * 内容包：一次开局的全部作者层数据（人物 core、账本初值、canon）。
 *
 * 只做静态校验，不写账本、不调模型。玩家是半 actor（见 30-cognition §7），
 * 因此不要求出现在 characters 里，只要求有一个位置。
 */
import type { Character } from './character.ts'
import type { EntId, ItemId, PlaceId, World } from './world.ts'

/**
 * 作者层人物：只含人写的字段。`experience` 是运行时状态，由 seedCharacters() 补空。
 */
export type CharacterSeed = Omit<Character, 'experience'>

export interface ContentPack {
  /** 世界标题：玩家壳顶栏用它 */
  title: string
  /** 首屏散文：只给玩家读，不进任何上下文；空串与缺失同义 */
  opening?: string
  /**
   * 作者层静态背景（见 docs/design/10-world-model.md §1.1）：只影响 prompt，不进账本、不参与 replay。
   * `places` 的键必须在 `world.places` 里；空串与缺失同义。
   */
  background?: {
    /** 世界基底：时代 / 地域 / 一条硬设定 / 基调；进人物 system 与旁白 user */
    premise?: string
    /** 地点卡：id → 空间与陈设的描述；只注入玩家当前所在的那个地点 */
    places?: Record<PlaceId, string>
  }
  /** 一两句现场描述：拼在 sceneText 之前，进人物/裁判/旁白上下文；空串与缺失同义 */
  scene?: string
  world: World
  characters: CharacterSeed[]
  canon: string[]
  player: EntId
  /** 人物/实体显示名：id → 人读的名字；作者层静态内容，不进账本 */
  names: Record<EntId, string>
  /** 物品显示名：id → 人读的名字；作者层静态内容，不进账本 */
  items: Record<ItemId, string>
  /**
   * 额外检索词：id → 别名。只用于事实切片里“这句话提到谁”的匹配，不是显示名。
   * 典型：裁判把玩家写成“玩家”，而显示名是“你”（第二人称留给旁白）。
   */
  aliases?: Record<EntId, string[]>
}

/** 内容包 → 开局人物：运行时字段补空。 */
export function seedCharacters(pack: ContentPack): Character[] {
  return pack.characters.map((seed) => ({ ...seed, experience: [] }))
}

const CORE_MIN = 200
const CORE_MAX = 400
const CANON_MAX = 60
const CANON_TOTAL_MAX = 600
const OPENING_MAX = 600
const SCENE_MAX = 160
const PREMISE_MAX = 300
const PLACE_DESC_MAX = 200

function width(text: string): number {
  return [...text].length
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 返回错误列表，空数组 = 通过；各条检查互不短路，一次报全。 */
export function validatePack(pack: ContentPack): string[] {
  const errors: string[] = []
  // 作者壳回传的是 JSON 原文：先确认最外层形状，否则后面每一行都是 TypeError
  const ledger = pack?.world?.ledger
  if (!isRecord(ledger) || !isRecord(ledger.at)) return ['world.ledger.at 缺失']
  const at = ledger.at
  if (!isRecord(ledger.holds)) errors.push('ledger.holds 必须是对象')
  if (!isRecord(ledger.phys)) errors.push('ledger.phys 必须是对象')
  if (!isRecord(ledger.rel)) errors.push('ledger.rel 必须是对象')
  if (!isRecord(ledger.knows)) errors.push('ledger.knows 必须是对象')

  if (typeof pack.title !== 'string' || pack.title.trim() === '') errors.push('title 为空')
  if (!Array.isArray(pack.characters)) {
    errors.push('characters 必须是数组')
    return errors
  }

  // at 是 Record，键天然唯一；实体 id 重复只可能出现在 characters 列表里。
  const ids = new Set<EntId>()
  for (const ch of pack.characters) {
    if (ids.has(ch.id)) errors.push(`characters 里的实体 id 重复：${ch.id}`)
    ids.add(ch.id)
    if (!(ch.id in at)) errors.push(`人物 ${ch.id} 不在 ledger.at 里`)
  }
  if (!(pack.player in at)) errors.push(`玩家 ${pack.player} 不在 ledger.at 里`)
  for (const [ent, place] of Object.entries(at)) {
    if (!(place in pack.world.places)) errors.push(`实体 ${ent} 所在地点 ${place} 不在 places 里`)
    if ((pack.names[ent] ?? '').trim() === '') errors.push(`实体 ${ent} 缺少显示名`)
  }
  // 物品名对整张 items 生效：作者壳能改任一显示名，只查被 holds 引用的那些会放过没上身的物品。
  // 缺键与空名合并成一次检查，避免同一个物品被多个持有者各报一遍。
  if (isRecord(pack.items)) {
    const named = new Set(Object.keys(pack.items))
    for (const bag of Object.values(pack.world.ledger.holds)) {
      for (const item of Object.keys(bag)) named.add(item)
    }
    for (const item of named) {
      const name = pack.items[item]
      if (typeof name !== 'string' || name.trim() === '') errors.push(`物品 ${item} 缺少显示名`)
    }
  } else {
    errors.push('items 必须是对象')
  }

  for (const ch of pack.characters) {
    const coreWidth = width(ch.core ?? '')
    if (coreWidth < CORE_MIN || coreWidth > CORE_MAX) {
      errors.push(`${ch.id} 的 core 是 ${coreWidth} 字，要求 ${CORE_MIN}–${CORE_MAX}`)
    }
    if ((ch.voice ?? '').trim() === '') errors.push(`${ch.id} 的 voice 为空`)

    const driveIds = new Set<string>()
    for (const drive of ch.drives) {
      if (driveIds.has(drive.id)) errors.push(`${ch.id} 的 drive id 重复：${drive.id}`)
      driveIds.add(drive.id)
      // 写成取非，NaN 也会被拒绝
      if (!(drive.heat >= 0 && drive.heat <= 1)) {
        errors.push(`${ch.id} 的 drive ${drive.id} 的 heat 是 ${drive.heat}，要求 0..1`)
      }
    }
  }

  // 账本子对象也是作者可编辑输入：坏的那一份要在保存时就拒，不能等到第一次 op 把整拍打死
  if (!Number.isFinite(ledger.clock) || ledger.clock < 0) errors.push(`ledger.clock 不合法：${String(ledger.clock)}`)
  if (!isRecord(pack.world.places) || Object.keys(pack.world.places).length === 0) {
    errors.push('places 为空')
  } else {
    for (const [place, name] of Object.entries(pack.world.places)) {
      if (typeof name !== 'string' || name.trim() === '') errors.push(`地点 ${place} 缺少显示名`)
    }
  }
  // 背景是作者层散文：只影响 prompt，所以这里只管形状、键归属与字数。
  // 空串与缺失同义：旧包没有这个字段，作者把输入框清空也不该被拒。
  const background: unknown = pack.background
  if (background !== undefined) {
    if (!isRecord(background)) errors.push('background 必须是对象')
    else {
      const premise = background['premise']
      if (premise !== undefined) {
        if (typeof premise !== 'string') errors.push('background.premise 必须是字符串')
        else {
          const premiseWidth = width(premise.trim())
          if (premiseWidth > PREMISE_MAX) {
            errors.push(`background.premise 是 ${premiseWidth} 字，要求 ≤ ${PREMISE_MAX}`)
          }
        }
      }
      const backgrounds = background['places']
      if (backgrounds !== undefined) {
        if (!isRecord(backgrounds)) errors.push('background.places 必须是对象')
        else {
          for (const [place, desc] of Object.entries(backgrounds)) {
            // 孤儿描述永远渲染不出来：键不在白名单就当场拒，不让它静默躺着
            if (isRecord(pack.world.places) && !(place in pack.world.places)) {
              errors.push(`背景里的地点 ${place} 不在 places 里`)
            }
            if (typeof desc !== 'string') {
              errors.push(`background.places.${place} 必须是字符串`)
              continue
            }
            const descWidth = width(desc.trim())
            if (descWidth > PLACE_DESC_MAX) {
              errors.push(`background.places.${place} 是 ${descWidth} 字，要求 ≤ ${PLACE_DESC_MAX}`)
            }
          }
        }
      }
    }
  }
  for (const [ent, bag] of Object.entries(ledger.holds)) {
    if (!(ent in at)) errors.push(`holds 里的实体 ${ent} 不在 ledger.at 里`)
    for (const [item, n] of Object.entries(bag)) {
      // schema 的取値域是 count ≥ 0；运行时不产生 0 值，但作者写了也不该直接拒
      if (!Number.isInteger(n) || n < 0) errors.push(`${ent} 持有的 ${item} 数量是 ${String(n)}，要求非负整数`)
    }
  }
  for (const [ent, row] of Object.entries(ledger.phys)) {
    if (!(ent in at)) errors.push(`phys 里的实体 ${ent} 不在 ledger.at 里`)
    for (const [key, value] of Object.entries(row)) {
      const bad = typeof value === 'number' ? !Number.isFinite(value) : typeof value !== 'boolean'
      if (bad) errors.push(`${ent} 的 phys.${key} 只能是有限数字或布尔`)
    }
  }
  for (const [from, row] of Object.entries(ledger.rel)) {
    if (!(from in at)) errors.push(`rel 里的实体 ${from} 不在 ledger.at 里`)
    for (const [to, delta] of Object.entries(row)) {
      if (!(to in at)) errors.push(`关系 ${from} → ${to}：对方不在 ledger.at 里`)
      if (!Number.isFinite(delta)) errors.push(`关系 ${from} → ${to} 的值不是有限数`)
    }
  }
  for (const [ent, ids] of Object.entries(ledger.knows)) {
    if (!(ent in at)) errors.push(`knows 里的实体 ${ent} 不在 ledger.at 里`)
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) errors.push(`${ent} 的 knows 必须是字符串数组`)
  }

  // 空串视为缺失：旧内容包没有这两个字段，作者把 textarea 清空也不该被拒
  for (const [field, max] of [
    ['opening', OPENING_MAX],
    ['scene', SCENE_MAX],
  ] as const) {
    const value: unknown = pack[field]
    if (value === undefined) continue
    if (typeof value !== 'string') {
      errors.push(`${field} 必须是字符串`)
      continue
    }
    const proseWidth = width(value.trim())
    if (proseWidth > max) errors.push(`${field} 是 ${proseWidth} 字，要求 ≤ ${max}`)
  }

  if (pack.canon.length === 0) errors.push('canon 为空')
  pack.canon.forEach((line, i) => {
    const canonWidth = width(line.trim())
    if (canonWidth === 0) errors.push(`canon 第 ${i + 1} 条为空`)
    else if (canonWidth > CANON_MAX) errors.push(`canon 第 ${i + 1} 条是 ${canonWidth} 字，要求 ≤ ${CANON_MAX}`)
  })
  // 单条上限挡不住“很多条短规则”把裁判的规则段拉长；总长是背景段成本的另一半
  const canonTotal = pack.canon.reduce((sum, line) => sum + width(line.trim()), 0)
  if (canonTotal > CANON_TOTAL_MAX) errors.push(`canon 总长是 ${canonTotal} 字，要求 ≤ ${CANON_TOTAL_MAX}`)

  return errors
}

/**
 * 现场行：「地点：在场者」。人物、旁白、提示器与裁判共用这一条格式，不各自拼串。
 *
 * 只拼人名：门 / 灯 / 柜台这类陈设由 `describeLedger` 表达，不算“在场者”。
 */
export function presentLine(placeName: string, names: readonly string[]): string {
  return `${placeName}：${names.join('、')}在场。`
}

/**
 * 发言角色看到的现场：当前地点卡 + 当前地点的在场者。
 *
 * 服务端与 `scripts/play.ts` 喂的是**同一个消费点**（`BeatInput.sceneText`），所以只有这一份实现；
 * 试玩器因此与服务端同源，它的体检表数字才能代表服务端行为。
 *
 * **地点卡按当前地点整体替换**：没写卡的地点就是没有描述，不回退到别处文字。
 * 裁判不拿这份文本（它只看 `presentLine` + 账本切片，见 docs/design/10-world-model.md §1.1）。
 *
 * **含玩家自己**：这回答的是“屋子里有谁”，不是“你能跟谁说话”——后者是
 * `beat.ts` 的 `suggestInput.here`，那里必须排除玩家。
 */
export function sceneText(pack: ContentPack, world: World): string {
  const here = world.ledger.at[pack.player] ?? ''
  const present = [pack.player, ...pack.characters.map((character) => character.id)]
    .filter((ent) => world.ledger.at[ent] === here)
    .map((ent) => pack.names[ent] ?? ent)
  const card = pack.background?.places?.[here]?.trim() ?? ''
  return [card, presentLine(world.places[here] ?? here, present)].filter((line) => line !== '').join('\n')
}
