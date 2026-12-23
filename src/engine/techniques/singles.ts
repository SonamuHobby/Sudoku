import { digitsFromMask, digitToBit, singleBitToDigit } from '../bitmask.ts'
import type { TechniqueCode } from '../types.ts'
import { cellsWith, type Finder } from './shared.ts'

export const fullHouse: Finder = function* ({ values, cands, rules: { units } }) {
  for (let unit = 0; unit < units.length; unit++) {
    const blanks = units[unit]!.filter(cell => !values[cell])
    if (blanks.length !== 1) continue
    const cell = blanks[0]!
    const digit = singleBitToDigit(cands[cell]!)
    if (!digit) continue
    yield {
      technique: 'FULL_HOUSE',
      cells: [cell],
      digits: cands[cell]!,
      units: [unit],
      place: { cell, digit },
      eliminations: [],
    }
  }
}

export const nakedSingle: Finder = function* ({ cands }) {
  for (let cell = 0; cell < 81; cell++) {
    const digit = singleBitToDigit(cands[cell]!)
    if (!digit) continue
    yield {
      technique: 'NAKED_SINGLE',
      cells: [cell],
      digits: cands[cell]!,
      units: [],
      place: { cell, digit },
      eliminations: [],
    }
  }
}

const hiddenSingle = (technique: TechniqueCode, skip: (unit: number) => boolean): Finder =>
  function* ({ cands, rules: { units } }) {
    for (let unit = 0; unit < units.length; unit++) {
      if (skip(unit)) continue
      const cells = units[unit]!
      let present = 0
      for (const cell of cells) present |= cands[cell]!
      for (const digit of digitsFromMask(present)) {
        const bit = digitToBit(digit)
        const spots = cellsWith(cands, cells, bit)
        if (spots.length !== 1) continue
        yield {
          technique,
          cells: spots,
          digits: bit,
          units: [unit],
          place: { cell: spots[0]!, digit },
          eliminations: [],
        }
      }
    }
  }

export const hiddenSingleBox = hiddenSingle('HIDDEN_SINGLE_BOX', unit => unit < 18 || unit > 26)
/** 대각선이 있는 판에서는 대각선도 줄로 본다. */
export const hiddenSingleLine = hiddenSingle('HIDDEN_SINGLE_LINE', unit => unit > 17 && unit < 27)
