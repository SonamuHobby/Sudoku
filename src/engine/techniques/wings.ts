import { digitToBit, popcount9 } from '../bitmask.ts'
import { cellsWith, eliminationsIn, type Finder } from './shared.ts'

/** 피벗 XY와 날개 XZ, YZ. 두 날개를 모두 보는 칸에서 Z를 지운다. 대상이 피벗을 볼 필요는 없다. */
export const xyWing: Finder = function* ({ cands, rules: { peers, sees } }) {
  const pairs: number[] = []
  for (let cell = 0; cell < 81; cell++) if (popcount9(cands[cell]!) === 2) pairs.push(cell)
  for (const pivot of pairs) {
    for (const a of pairs) {
      const x = cands[a]! & cands[pivot]!
      if (!sees(pivot, a) || popcount9(x) !== 1) continue
      const y = cands[pivot]! & ~x
      const z = cands[a]! & ~x
      for (const b of pairs) {
        if (b <= a || !sees(pivot, b) || cands[b] !== (y | z)) continue
        const targets = peers[a]!.filter(cell => cell !== pivot && sees(b, cell))
        const eliminations = eliminationsIn(cands, targets, z)
        if (eliminations.length) {
          yield {
            technique: 'XY_WING',
            cells: [pivot, a, b],
            digits: cands[pivot]! | z,
            units: [],
            eliminations,
          }
        }
      }
    }
  }
}

/** 한 숫자의 강한 연결을 두 색으로 칠한다. 한 색이 서로 보면 그 색이, 두 색을 모두 보는 칸은 그 칸이 틀렸다. */
export const simpleColoring: Finder = function* ({ cands, rules: { units, sees } }) {
  for (let digit = 1; digit <= 9; digit++) {
    const bit = digitToBit(digit)
    const links = new Map<number, Set<number>>()
    for (const unit of units) {
      const spots = cellsWith(cands, unit, bit)
      if (spots.length !== 2) continue
      const [a, b] = spots as [number, number]
      links.set(a, (links.get(a) ?? new Set()).add(b))
      links.set(b, (links.get(b) ?? new Set()).add(a))
    }
    const color = new Map<number, 0 | 1>()
    for (const start of links.keys()) {
      if (color.has(start)) continue
      const groups: [number[], number[]] = [[start], []]
      color.set(start, 0)
      const queue = [start]
      while (queue.length) {
        const cell = queue.pop()!
        const next = color.get(cell) === 0 ? 1 : 0
        for (const linked of links.get(cell)!) {
          if (color.has(linked)) continue
          color.set(linked, next)
          groups[next].push(linked)
          queue.push(linked)
        }
      }
      const base = {
        technique: 'SIMPLE_COLORING' as const,
        cells: [...groups[0], ...groups[1]],
        digits: bit,
        units: [],
      }
      for (const group of groups) {
        if (group.some((a, i) => group.some((b, j) => j > i && sees(a, b)))) {
          yield { ...base, eliminations: eliminationsIn(cands, group, bit) }
        }
      }
      const trapped = cands.flatMap((mask, cell) =>
        mask & bit &&
        !base.cells.includes(cell) &&
        groups.every(group => group.some(other => sees(other, cell)))
          ? [cell]
          : [],
      )
      if (trapped.length) yield { ...base, eliminations: eliminationsIn(cands, trapped, bit) }
    }
  }
}
