import { ALL_DIGITS, digitToBit, popcount9, singleBitToDigit } from './bitmask.ts'
import { reachableDigits } from './killer.ts'
import { boxOf, CLASSIC, colOf, rowOf, type Rules } from './topology.ts'
import type { Values } from './types.ts'

export type SolveResult =
  | { status: 'unique'; solution: number[]; nodes: number }
  | { status: 'multiple'; nodes: number }
  /** 규칙 위반은 없지만 해가 없다 */
  | { status: 'none'; nodes: number }
  /** 형식 오류, 같은 유닛이나 케이지의 중복, 다 채운 케이지의 합 불일치 */
  | { status: 'invalid'; nodes: 0 }
  /** 탐색 한도를 넘겨 판정을 보류했다. 무해로 취급하지 않는다. */
  | { status: 'aborted'; nodes: number }

export const NODE_LIMIT = 100_000

/** 해가 정확히 하나인지 판별한다. 두 번째 해를 찾으면 바로 멈춘다. */
export function solveExact(
  givens: Values,
  nodeLimit = NODE_LIMIT,
  rules: Rules = CLASSIC,
): SolveResult {
  if (givens.length !== 81 || givens.some(v => !Number.isInteger(v) || v < 0 || v > 9)) {
    return { status: 'invalid', nodes: 0 }
  }
  // 클래식은 생성기가 수천 번 부르므로 추가 규칙을 확인하지 않는 전용 탐색을 쓴다.
  if (rules.kind === 'classic') return solveClassic(givens, nodeLimit)
  return solveVariant(givens, nodeLimit, rules)
}

function solveClassic(givens: Values, nodeLimit: number): SolveResult {
  const values = [...givens]
  const rows = new Uint16Array(9)
  const cols = new Uint16Array(9)
  const boxes = new Uint16Array(9)
  for (let cell = 0; cell < 81; cell++) {
    if (!values[cell]) continue
    const bit = digitToBit(values[cell]!)
    if ((rows[rowOf(cell)]! | cols[colOf(cell)]! | boxes[boxOf(cell)]!) & bit) {
      return { status: 'invalid', nodes: 0 }
    }
    rows[rowOf(cell)]! |= bit
    cols[colOf(cell)]! |= bit
    boxes[boxOf(cell)]! |= bit
  }

  let nodes = 0
  let found = 0
  let aborted = false
  let solution: number[] = []

  const search = (): void => {
    if (++nodes > nodeLimit) {
      aborted = true
      return
    }
    // 후보가 가장 적은 빈칸부터. 0개면 막힌 가지, 1개면 분기 없이 진행된다.
    let best = -1
    let bestMask = 0
    let bestCount = 10
    for (let cell = 0; cell < 81; cell++) {
      if (values[cell]) continue
      const mask = ALL_DIGITS & ~(rows[rowOf(cell)]! | cols[colOf(cell)]! | boxes[boxOf(cell)]!)
      const count = popcount9(mask)
      if (count < bestCount) {
        best = cell
        bestMask = mask
        bestCount = count
        if (count < 2) break
      }
    }
    if (best < 0) {
      found++
      if (found === 1) solution = [...values]
      return
    }
    const r = rowOf(best)
    const c = colOf(best)
    const b = boxOf(best)
    for (let rest = bestMask; rest; rest &= rest - 1) {
      const bit = rest & -rest
      values[best] = singleBitToDigit(bit)
      rows[r]! |= bit
      cols[c]! |= bit
      boxes[b]! |= bit
      search()
      rows[r]! &= ~bit
      cols[c]! &= ~bit
      boxes[b]! &= ~bit
      values[best] = 0
      if (found > 1 || aborted) return
    }
  }
  search()

  if (found > 1) return { status: 'multiple', nodes }
  if (aborted) return { status: 'aborted', nodes }
  return found === 1 ? { status: 'unique', solution, nodes } : { status: 'none', nodes }
}

/** 대각선과 케이지까지 지키는 탐색. 케이지는 남은 합을 만들 수 있는 숫자만 후보로 둔다. */
function solveVariant(givens: Values, nodeLimit: number, rules: Rules): SolveResult {
  const { units, unitsOf, cages, cageOf } = rules
  const values = [...givens]
  const unitUsed = new Uint16Array(units.length)
  const cageUsed = new Uint16Array(cages.length)
  const cageSum = cages.map(cage => cage.sum)
  const cageBlanks = cages.map(cage => cage.cells.length)

  const put = (cell: number, bit: number): void => {
    values[cell] = singleBitToDigit(bit)
    for (const unit of unitsOf[cell]!) unitUsed[unit]! |= bit
    const cage = cageOf[cell]!
    if (cage < 0) return
    cageUsed[cage]! |= bit
    cageSum[cage]! -= values[cell]!
    cageBlanks[cage]!--
  }
  const clear = (cell: number, bit: number): void => {
    for (const unit of unitsOf[cell]!) unitUsed[unit]! &= ~bit
    const cage = cageOf[cell]!
    if (cage >= 0) {
      cageUsed[cage]! &= ~bit
      cageSum[cage]! += values[cell]!
      cageBlanks[cage]!++
    }
    values[cell] = 0
  }

  for (let cell = 0; cell < 81; cell++) {
    if (!givens[cell]) continue
    const bit = digitToBit(givens[cell]!)
    const cage = cageOf[cell]!
    const taken = unitsOf[cell]!.some(unit => unitUsed[unit]! & bit)
    if (taken || (cage >= 0 && cageUsed[cage]! & bit)) return { status: 'invalid', nodes: 0 }
    put(cell, bit)
  }
  if (cages.some((_, i) => !cageBlanks[i] && cageSum[i])) return { status: 'invalid', nodes: 0 }

  let nodes = 0
  let found = 0
  let aborted = false
  let solution: number[] = []

  /** 빈칸마다 가능한 숫자. 막힌 칸, 케이지, 유닛이 있으면 null. */
  const candidates = (): Uint16Array | null => {
    const cands = new Uint16Array(81)
    for (let cell = 0; cell < 81; cell++) {
      if (values[cell]) continue
      let used = 0
      for (const unit of unitsOf[cell]!) used |= unitUsed[unit]!
      if (!(cands[cell] = ALL_DIGITS & ~used)) return null
    }
    for (let i = 0; i < cages.length; i++) {
      if (!cageBlanks[i]) continue
      const { cells } = cages[i]!
      let available = 0
      for (const cell of cells) available |= cands[cell]!
      const digits = reachableDigits(cageBlanks[i]!, cageSum[i]!, available & ~cageUsed[i]!)
      if (!digits) return null
      for (const cell of cells) if (!values[cell] && !(cands[cell]! &= digits)) return null
    }
    return cands
  }

  const search = (): void => {
    if (++nodes > nodeLimit) {
      aborted = true
      return
    }
    const cands = candidates()
    if (!cands) return
    let best = -1
    let bestMask = 0
    let bestCount = 10
    for (let cell = 0; cell < 81; cell++) {
      if (values[cell]) continue
      const count = popcount9(cands[cell]!)
      if (count >= bestCount) continue
      best = cell
      bestMask = cands[cell]!
      bestCount = count
      if (count < 2) break
    }
    if (best < 0) {
      found++
      if (found === 1) solution = [...values]
      return
    }
    // 초기 숫자가 적은 판은 칸만 봐서는 갈래가 너무 많다. 유닛에서 자리가 하나뿐인 숫자를 먼저 놓는다.
    if (bestCount > 1) {
      for (let unit = 0; unit < units.length; unit++) {
        let once = 0
        let twice = 0
        for (const cell of units[unit]!) {
          twice |= once & cands[cell]!
          once |= cands[cell]!
        }
        if ((once | unitUsed[unit]!) !== ALL_DIGITS) return
        const single = once & ~twice
        if (!single || bestCount === 1) continue
        bestMask = single & -single
        bestCount = 1
        best = units[unit]!.find(cell => cands[cell]! & bestMask)!
      }
    }
    for (let rest = bestMask; rest; rest &= rest - 1) {
      const bit = rest & -rest
      put(best, bit)
      search()
      clear(best, bit)
      if (found > 1 || aborted) return
    }
  }
  search()

  if (found > 1) return { status: 'multiple', nodes }
  if (aborted) return { status: 'aborted', nodes }
  return found === 1 ? { status: 'unique', solution, nodes } : { status: 'none', nodes }
}
