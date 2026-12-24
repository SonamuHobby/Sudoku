import { parseGrid } from './board.ts'
import { generateFromSeed } from './generateFromSeed.ts'
import { solveLogically } from './logicalSolver.ts'
import type { Puzzle } from './types.ts'
import { weightOf } from './weight.ts'

export interface Weighed {
  puzzle: Puzzle
  /** weightOf로 잰 분 */
  weight: number
}

/** 무게는 비율로 견준다. 원하는 무게의 절반과 두 배는 똑같이 멀다. 같으면 앞의 것 */
export function nearest(list: readonly Weighed[], wanted: number): Weighed | null {
  const away = ({ weight }: Weighed): number => Math.abs(Math.log(weight / wanted))
  return list.reduce<Weighed | null>(
    (best, one) => (!best || away(one) < away(best) ? one : best),
    null,
  )
}

/** 시드마다 문제를 만들어 원하는 무게(분)에 가장 가까운 것을 고른다. 하나도 만들지 못하면 null */
export function generateNear(seeds: readonly string[], wanted: number): Weighed | null {
  const made = seeds.flatMap(seed => {
    const { puzzle } = generateFromSeed(seed)
    const logical = puzzle && solveLogically(parseGrid(puzzle.givens)!)
    if (logical?.status !== 'solved' || !logical.rating) return []
    return [{ puzzle: puzzle!, weight: weightOf(logical.rating.path) }]
  })
  return nearest(made, wanted)
}
