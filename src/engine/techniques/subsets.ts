import { ALL_DIGITS, digitToBit, popcount9 } from '../bitmask.ts'
import type { TechniqueCode } from '../types.ts'
import { COMBINATIONS, eliminationsIn, type Finder } from './shared.ts'

/** size칸의 후보를 모두 합쳐도 숫자가 size개뿐이면 유닛의 다른 칸에서 지운다. */
const nakedSubset = (technique: TechniqueCode, size: number): Finder =>
  function* ({ cands, rules: { units } }) {
    for (let unit = 0; unit < units.length; unit++) {
      const blanks = units[unit]!.filter(cell => cands[cell])
      if (blanks.length <= size) continue
      const pool = blanks.filter(cell => popcount9(cands[cell]!) <= size)
      for (const combo of COMBINATIONS[pool.length]![size]!) {
        let digits = 0
        for (const i of combo) digits |= cands[pool[i]!]!
        if (popcount9(digits) !== size) continue
        const cells = combo.map(i => pool[i]!)
        const rest = blanks.filter(cell => !cells.includes(cell))
        const eliminations = eliminationsIn(cands, rest, digits)
        if (eliminations.length) yield { technique, cells, digits, units: [unit], eliminations }
      }
    }
  }

/** 숫자 size개의 자리가 같은 size칸뿐이면 그 칸들의 다른 후보를 지운다. */
const hiddenSubset = (technique: TechniqueCode, size: number): Finder =>
  function* ({ cands, rules: { units } }) {
    for (let unit = 0; unit < units.length; unit++) {
      const cells = units[unit]!
      const pool: { bit: number; spots: number }[] = []
      for (let digit = 1; digit <= 9; digit++) {
        const bit = digitToBit(digit)
        let spots = 0
        cells.forEach((cell, x) => {
          if (cands[cell]! & bit) spots |= 1 << x
        })
        if (spots && popcount9(spots) <= size) pool.push({ bit, spots })
      }
      for (const combo of COMBINATIONS[pool.length]![size]!) {
        let spots = 0
        let digits = 0
        for (const i of combo) {
          spots |= pool[i]!.spots
          digits |= pool[i]!.bit
        }
        if (popcount9(spots) !== size) continue
        const held = cells.filter((_, x) => spots & (1 << x))
        const eliminations = eliminationsIn(cands, held, ALL_DIGITS & ~digits)
        if (eliminations.length) yield { technique, cells: held, digits, units: [unit], eliminations }
      }
    }
  }

export const nakedPair = nakedSubset('NAKED_PAIR', 2)
export const nakedTriple = nakedSubset('NAKED_TRIPLE', 3)
export const nakedQuad = nakedSubset('NAKED_QUAD', 4)
export const hiddenPair = hiddenSubset('HIDDEN_PAIR', 2)
export const hiddenTriple = hiddenSubset('HIDDEN_TRIPLE', 3)
