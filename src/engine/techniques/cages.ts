import { digitToBit } from '../bitmask.ts'
import { KILLER_COMBINATIONS } from '../killer.ts'
import { type Rules, UNITS } from '../topology.ts'
import type { Cage, Elimination, SolveStep } from '../types.ts'
import type { Finder, LogicState } from './shared.ts'

/**
 * 조합의 숫자를 칸마다 하나씩 나눠 놓는 배치를 모두 찾아, 칸별로 쓰인 숫자를 support에 더한다.
 * 배치가 하나라도 있으면 true.
 */
function arrange(masks: readonly number[], combo: number, support: number[], at = 0): boolean {
  if (at === masks.length) return true
  let any = false
  for (let rest = masks[at]! & combo; rest; rest &= rest - 1) {
    const bit = rest & -rest
    if (!arrange(masks, combo & ~bit, support, at + 1)) continue
    support[at]! |= bit
    any = true
  }
  return any
}

/** 케이지 하나에서 지울 수 있는 후보. 없으면 null. */
export function cageSumStep({ values, cands }: LogicState, { sum, cells }: Cage): SolveStep | null {
  const blanks: number[] = []
  const masks: number[] = []
  let used = 0
  let left = sum
  for (const cell of cells) {
    if (values[cell]) {
      used |= digitToBit(values[cell]!)
      left -= values[cell]!
    } else {
      blanks.push(cell)
      masks.push(cands[cell]!)
    }
  }
  if (!blanks.length) return null
  const support = blanks.map(() => 0)
  for (const combo of KILLER_COMBINATIONS[blanks.length]?.[left] ?? []) {
    if (combo & used) continue
    // 어느 칸에나 조합의 숫자가 다 들어갈 수 있으면 나눠 볼 필요가 없다.
    if (masks.every(mask => (mask & combo) === combo)) {
      for (let i = 0; i < support.length; i++) support[i]! |= combo
    } else if (masks.some((mask, i) => mask & combo & ~support[i]!)) {
      arrange(masks, combo, support)
    }
  }
  // 배치가 하나도 없으면 앞서 놓은 숫자가 틀린 것이라 지울 근거가 되지 않는다.
  if (!support[0]) return null
  const eliminations: Elimination[] = blanks.flatMap((cell, i) => {
    const mask = masks[i]! & ~support[i]!
    return mask ? [{ cell, mask }] : []
  })
  if (!eliminations.length) return null
  return {
    technique: 'CAGE_SUM',
    cells: [...cells],
    digits: support.reduce((a, b) => a | b, 0),
    units: [],
    eliminations,
  }
}

/** 케이지의 합, 중복 금지, 남은 칸의 후보를 함께 만족하는 배치에 한 번도 쓰이지 않는 후보를 지운다. */
export const cageSum: Finder = function* (state) {
  for (const cage of state.rules.cages) {
    const step = cageSumStep(state, cage)
    if (step) yield step
  }
}

const from = (start: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => start + i)

/** 칸 묶음을 27칸씩 나눈 비트. 구역과 케이지가 겹치는지 한 번에 비교한다. */
type Bits = readonly [number, number, number]

const ALL_CELLS = from(0, 81)
const bitsOf = (cells: readonly number[]): Bits => {
  const bits: [number, number, number] = [0, 0, 0]
  for (const cell of cells) bits[Math.floor(cell / 27)]! |= 1 << (cell % 27)
  return bits
}
/** 세 묶음에 모두 드는 칸이 있는지 */
const share = (a: Bits, b: Bits, c: Bits): boolean =>
  ((a[0] & b[0] & c[0]) | (a[1] & b[1] & c[1]) | (a[2] & b[2] & c[2])) !== 0

/** 45 규칙을 적용할 구역. 유닛 하나, 이웃한 두 줄이나 두 박스, 이웃한 세 줄 순서 */
const REGIONS = [
  ...from(0, 27).map(unit => [unit]),
  ...[...from(0, 8), ...from(9, 8)].map(line => [line, line + 1]),
  ...[18, 19, 21, 22, 24, 25].map(box => [box, box + 1]),
  ...from(18, 6).map(box => [box, box + 3]),
  ...[...from(0, 7), ...from(9, 7)].map(line => [line, line + 1, line + 2]),
].map(units => {
  const cells = new Set(units.flatMap(unit => UNITS[unit]!))
  const outside = bitsOf(ALL_CELLS.filter(cell => !cells.has(cell)))
  return { units, cells, inside: bitsOf([...cells]), outside }
})

/** 케이지가 구역에 어떻게 걸치는지. 숫자를 놓아도 그대로라 판마다 한 번만 구한다. */
interface Splits {
  bits: Bits[]
  /** 구역마다 45의 합에서 안에 온전히 든 케이지를 뺀 값과, 경계에 걸친 케이지의 번호 */
  regions: { rest: number; crossings: number[] }[]
}
const SPLITS = new WeakMap<Rules, Splits>()

function splitsOf(rules: Rules): Splits {
  let splits = SPLITS.get(rules)
  if (!splits) {
    const bits = rules.cages.map(cage => bitsOf(cage.cells))
    const regions = REGIONS.map(({ units, inside, outside }) => {
      let rest = units.length * 45
      const crossings: number[] = []
      for (let i = 0; i < bits.length; i++) {
        const cage = bits[i]!
        if (!share(cage, inside, cage)) continue
        if (share(cage, outside, cage)) crossings.push(i)
        else rest -= rules.cages[i]!.sum
      }
      return { rest, crossings }
    })
    splits = { bits, regions }
    SPLITS.set(rules, splits)
  }
  return splits
}

/**
 * 구역의 합은 유닛 하나당 45다. 걸친 케이지는 합을 통째로 세고 밖으로 나간 칸을 빼거나,
 * 케이지 대신 안쪽 칸을 그대로 센다. 모르는 칸이 하나만 남으면 그 칸의 숫자가 정해진다.
 */
export const cage45: Finder = function* ({ values, cands, rules }) {
  // 케이지에 들지 않은 칸이 있으면 구역의 합을 셀 수 없다.
  if (rules.cageOf.includes(-1)) return
  const { bits, regions } = splitsOf(rules)
  const sumOf = (cells: readonly number[]): number =>
    cells.reduce((sum, cell) => sum + values[cell]!, 0)
  const blankBits = (): Bits => bitsOf(ALL_CELLS.filter(cell => !values[cell]))
  let blank = blankBits()
  for (let r = 0; r < regions.length; r++) {
    const { rest, crossings } = regions[r]!
    const region = REGIONS[r]!
    // 안팎에 모두 빈칸이 있는 케이지가 하나일 때만 셈이 끝난다.
    let open = -1
    let several = false
    for (const i of crossings) {
      const cage = bits[i]!
      if (!share(cage, region.inside, blank) || !share(cage, region.outside, blank)) continue
      several = open >= 0
      if (several) break
      open = i
    }
    if (open < 0 || several) continue
    let left = rest
    for (const i of crossings) {
      if (i === open) continue
      const { sum, cells } = rules.cages[i]!
      left -= share(bits[i]!, region.outside, blank)
        ? sumOf(cells.filter(cell => region.cells.has(cell)))
        : sum - sumOf(cells.filter(cell => !region.cells.has(cell)))
    }
    // left는 open의 안쪽 칸을 모두 더한 값이고, 바깥쪽 칸의 합은 케이지의 합에서 그만큼 뺀 값이다.
    const { sum, cells } = rules.cages[open]!
    for (const isInside of [true, false]) {
      const side = cells.filter(cell => region.cells.has(cell) === isInside)
      const blanks = side.filter(cell => !values[cell])
      if (blanks.length !== 1) continue
      const cell = blanks[0]!
      const digit = (isInside ? left : sum - left) - sumOf(side)
      if (digit < 1 || digit > 9 || !(cands[cell]! & digitToBit(digit))) continue
      yield {
        technique: 'CAGE_45',
        cells: [cell],
        digits: digitToBit(digit),
        units: [...region.units],
        place: { cell, digit },
        eliminations: [],
      }
      // 받은 쪽이 바로 놓았을 수 있다.
      blank = blankBits()
    }
  }
}
