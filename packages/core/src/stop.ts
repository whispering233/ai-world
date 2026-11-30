/**
 * 停止判据：一拍结束后，世界该不该把控制权交还玩家（决策 #55，docs/design/40 §8）。
 *
 * 纯函数，输入只有本拍已提交的结果；**不含旁白文本**——旁白在它之后才写，
 * 而且提示只在交还控制权的那一拍跑，所以“要不要交还”必须先有值（40 §3.1）。
 *
 * 三层停止里这里管两层：
 * - 软停：有人对你说话，可被客户端“继续”关闭；
 * - 硬停：本拍没人开口，或折场条件成立，关不掉。
 * 第三层 `maxBeats` 是客户端播放上限，不进世界状态，也不在这里。
 */
import type { Claim } from './referee.ts'
import type { EntId } from './world.ts'

export type SoftStop = 'addressed'
export type HardStop = 'silence' | 'fold'

export interface StopInput {
  /** 本拍的全部主张（含被拒的：话照说，账不动，但它仍然是对你说的） */
  claims: readonly Claim[]
  player: EntId
  /** 本拍是否已折场（由调用方用 `foldReason` 判定） */
  folded: boolean
  /** 本拍是否有人开口；`false` 表示世界安静了 */
  spoke: boolean
}

export interface StopDecision {
  soft?: SoftStop
  hard?: HardStop
}

/**
 * 顺序即优先级：硬停先于软停。折场是场景边界，沉默是没人可接话，
 * 两者都比“有人对你说了句什么”更强——先交还控制权，别让软停把硬停盖掉。
 */
export function autoStop(input: StopInput): StopDecision {
  if (!input.spoke) return { hard: 'silence' }
  if (input.folded) return { hard: 'fold' }
  const addressed = input.claims.some((c) => c.actor !== input.player && c.to === input.player)
  return addressed ? { soft: 'addressed' } : {}
}

/** 是否该交还控制权。`ignoreSoftStop` 为真时（“继续”）只有硬停能拦。 */
export function shouldStop(decision: StopDecision, ignoreSoftStop: boolean): boolean {
  if (decision.hard !== undefined) return true
  return decision.soft !== undefined && !ignoreSoftStop
}
