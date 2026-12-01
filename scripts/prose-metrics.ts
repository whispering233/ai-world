/**
 * 散文质量四指标（一次性驱动脚本，不属于生产路径）。
 *
 * 口径在 `packages/core/src/prose-metrics.ts`（docs/design/20-referee.md §7.2）。
 * 每个参数目录读 `passage.jsonl`（只算 `source === 'narrator'` 且正文非空的段）
 * 与 `journal.jsonl`（覆盖率的“已落账人数”分母）；世界按人名命中数从 `content/*.json` 自动认出。
 *
 * 用法（目录可以是绝对路径，历史产物常在别的 worktree 的 `data/` 下）：
 *   pnpm metrics:prose data/experiment/baseline-20/baseline
 *   pnpm metrics:prose /abs/p1-base-1/baseline /abs/p1-base-2/baseline /abs/p1-base-3/baseline
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mergeProseMetrics, proseMetrics, proseRates, type EntId, type ProseMetrics, type ProseNames } from '@ai-world/core'
import { CONTENT_DIR, isWorldId, loadContentPack } from '@ai-world/content'

interface WorldNames extends ProseNames {
  world: string
  /** 玩家 id：用来从 journal 推出回合边界 */
  player: EntId
}

function readJsonl(path: string): unknown[] {
  if (!existsSync(path)) throw new Error(`读不到 ${path}：先确认目录参数指到了某一臂的产物目录`)
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as unknown)
}

/** `content/*.json` 里能当名字表的世界：名字与别名都从内容包取，脚本里不写任何名字。 */
function worlds(): WorldNames[] {
  const out: WorldNames[] = []
  for (const file of readdirSync(CONTENT_DIR).sort()) {
    if (!file.endsWith('.json')) continue
    const world = file.slice(0, -'.json'.length)
    if (!isWorldId(world)) continue
    const { pack } = loadContentPack(join(CONTENT_DIR, file))
    out.push({
      world,
      names: pack.names,
      aliases: pack.aliases,
      people: [...pack.characters.map((c) => c.id), pack.player],
      player: pack.player,
    })
  }
  return out
}

/** 哪个世界：人名命中数最多的那个；并列时取文件名靠前的，保证同一份数据永远同一个答案。 */
function worldOf(texts: readonly string[], candidates: readonly WorldNames[]): WorldNames {
  let best: WorldNames | undefined
  let bestHits = -1
  for (const candidate of candidates) {
    let hits = 0
    for (const text of texts) for (const person of candidate.people) if (text.includes(candidate.names[person] ?? '')) hits += 1
    if (hits > bestHits) {
      best = candidate
      bestHits = hits
    }
  }
  if (best === undefined) throw new Error(`content/ 下没有内容包，认不出世界`)
  return best
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

function print(summary: string, metrics: ProseMetrics): void {
  const rates = proseRates(metrics)
  const counted = Math.max(1, metrics.coveragePassages)
  console.log(`${summary}：${metrics.passages} 段，覆盖率计入 ${metrics.coveragePassages} 段`)
  console.log(`  首句无人率        ${pct(rates.firstNoPersonRate)}（${metrics.firstNoPerson}/${metrics.passages}）`)
  console.log(`  末句扫场率        ${pct(rates.lastTwoNamesRate)}（${metrics.lastTwoNames}/${metrics.passages}）`)
  console.log(
    `  段内人名覆盖率    ${rates.nameCoverage.toFixed(2)}（人名 ${rates.namesPerPassage.toFixed(2)} / 已落账 ${(
      metrics.committedSum / counted
    ).toFixed(2)}）`,
  )
  console.log(`  4-gram 回声率     ${pct(rates.echoRate)}（${metrics.echoPassages} 段有前段）`)
  if (metrics.coverageSkipped > 0) {
    console.log(`  覆盖率跳过        ${metrics.coverageSkipped} 段（beatSeq 连不上 journal 或本拍无人落账）`)
  }
}

function metricsOf(dir: string, candidates: readonly WorldNames[]): ProseMetrics {
  const passages = readJsonl(join(dir, 'passage.jsonl')) as Parameters<typeof proseMetrics>[0]['passages']
  const journal = readJsonl(join(dir, 'journal.jsonl')) as Parameters<typeof proseMetrics>[0]['journal']
  const texts = passages.filter((p) => p.source === 'narrator' && p.text.trim() !== '').map((p) => p.text)
  const world = worldOf(texts, candidates)
  const metrics = proseMetrics({
    passages,
    journal,
    names: world.names,
    aliases: world.aliases,
    people: world.people,
    player: world.player,
  })
  print(`${dir}（世界 ${world.world}）`, metrics)
  return metrics
}

function main(): void {
  const dirs = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  if (dirs.length === 0) {
    throw new Error('用法：pnpm metrics:prose <目录> [更多目录…]（每个目录读 passage.jsonl 与 journal.jsonl）')
  }
  const candidates = worlds()
  const parts = dirs.map((dir) => metricsOf(dir, candidates))
  if (parts.length > 1) print('合计', mergeProseMetrics(parts))
}

main()