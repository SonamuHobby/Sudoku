import { digitToBit } from '../bitmask.ts'
import { boxOf, colOf, rowOf, UNITS } from '../topology.ts'
import { cellsWith, eliminationsIn, type Finder } from './shared.ts'

/** 박스 안의 후보가 한 줄에만 있으면 같은 줄의 박스 밖에서 지운다. */
export const pointingPair: Finder = function* ({ cands }) {
  for (let unit = 18; unit < 27; unit++) {
    for (let digit = 1; digit <= 9; digit++) {
      const bit = digitToBit(digit)
      const cells = cellsWith(cands, UNITS[unit]!, bit)
      if (cells.length < 2) continue
      for (const [lineOf, offset] of [[rowOf, 0], [colOf, 9]] as const) {
        const line = lineOf(cells[0]!)
        if (!cells.every(cell => lineOf(cell) === line)) continue
        const outside = UNITS[offset + line]!.filter(cell => boxOf(cell) !== unit - 18)
        const eliminations = eliminationsIn(cands, outside, bit)
        if (eliminations.length) {
          yield {
            technique: 'POINTING_PAIR',
            cells,
            digits: bit,
            units: [unit, offset + line],
            eliminations,
          }
        }
      }
    }
  }
}

/** 줄 안의 후보가 한 박스에만 있으면 그 박스의 나머지 칸에서 지운다. */
export const boxLineReduction: Finder = function* ({ cands }) {
  for (let unit = 0; unit < 18; unit++) {
    const line = UNITS[unit]!
    for (let digit = 1; digit <= 9; digit++) {
      const bit = digitToBit(digit)
      const cells = cellsWith(cands, line, bit)
      if (cells.length < 2) continue
      const box = boxOf(cells[0]!)
      if (!cells.every(cell => boxOf(cell) === box)) continue
      const rest = UNITS[18 + box]!.filter(cell => !line.includes(cell))
      const eliminations = eliminationsIn(cands, rest, bit)
      if (eliminations.length) {
        yield {
          technique: 'BOX_LINE_REDUCTION',
          cells,
          digits: bit,
          units: [unit, 18 + box],
          eliminations,
        }
      }
    }
  }
}
