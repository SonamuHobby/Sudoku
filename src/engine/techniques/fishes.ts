import { digitToBit, popcount9 } from '../bitmask.ts'
import { UNITS } from '../topology.ts'
import type { TechniqueCode } from '../types.ts'
import { COMBINATIONS, eliminationsIn, type Finder } from './shared.ts'

/** size개 줄에서 숫자의 자리가 같은 size개 교차 줄에만 있으면 교차 줄의 나머지에서 지운다. */
const fish = (technique: TechniqueCode, size: number): Finder =>
  function* ({ cands }) {
    for (const [base, cover] of [[0, 9], [9, 0]] as const) {
      for (let digit = 1; digit <= 9; digit++) {
        const bit = digitToBit(digit)
        const pool: { line: number; spots: number }[] = []
        for (let line = 0; line < 9; line++) {
          let spots = 0
          UNITS[base + line]!.forEach((cell, x) => {
            if (cands[cell]! & bit) spots |= 1 << x
          })
          const count = popcount9(spots)
          if (count >= 2 && count <= size) pool.push({ line, spots })
        }
        for (const combo of COMBINATIONS[pool.length]![size]!) {
          let spots = 0
          for (const i of combo) spots |= pool[i]!.spots
          if (popcount9(spots) !== size) continue
          const lines = combo.map(i => pool[i]!.line)
          const crossings = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(x => spots & (1 << x))
          const rest = crossings.flatMap(x =>
            UNITS[cover + x]!.filter((_, line) => !lines.includes(line)),
          )
          const eliminations = eliminationsIn(cands, rest, bit)
          if (!eliminations.length) continue
          yield {
            technique,
            cells: lines.flatMap(line =>
              crossings.map(x => UNITS[base + line]![x]!).filter(cell => cands[cell]! & bit),
            ),
            digits: bit,
            units: [...lines.map(line => base + line), ...crossings.map(x => cover + x)],
            eliminations,
          }
        }
      }
    }
  }

export const xWing = fish('X_WING', 2)
export const swordfish = fish('SWORDFISH', 3)
