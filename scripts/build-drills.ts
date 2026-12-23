/**
 * 기법 15개의 한 수 연습 문제를 골라 src/data/drills.ts에 쓴다. `node scripts/build-drills.ts`
 * 완성판의 번호가 시드이므로 다시 돌려도 같은 파일이 나온다.
 */
import { writeFileSync } from 'node:fs'
import { popcount9 } from '../src/engine/bitmask.ts'
import { TECHNIQUES } from '../src/engine/techniques/index.ts'
import { boxOf } from '../src/engine/topology.ts'
import type { SolveStep, TechniqueCode } from '../src/engine/types.ts'
import { carve, drillPositions, type Position, splitWork } from './mine.ts'

/** 드러난 사중쌍은 완성판 1,300개에 하나쯤 나온다. */
const BOARDS = 40_000
/** 최근 10회로 성공률을 내므로 같은 문제가 되풀이되지 않게 10개씩 둔다. */
const PER_TECHNIQUE = 10
/** 프로세스가 기법과 모양마다 남길 후보 수 */
const KEEP = 40

interface Found extends Position {
  board: number
  shape: string
}

/** 근거가 놓인 유닛의 종류. 유닛이 없는 기법은 근거 칸이 있는 박스로 나눈다. */
const shapeOf = ({ units, cells }: SolveStep): string =>
  units.length
    ? units.map(unit => (unit < 9 ? '행' : unit < 18 ? '열' : '박스')).join('')
    : `박스 ${boxOf(cells[0]!)}`

const found = await splitWork(import.meta.url, BOARDS, numbers => {
  const lists = new Map<string, Found[]>()
  for (const board of numbers) {
    const givens = carve(`drill1:${board}`, 22, () => {})
    if (!givens) continue
    const seen = new Set<TechniqueCode>()
    for (const position of drillPositions(givens)) {
      const { step, blanks } = position
      // 거의 다 찬 보드는 찾을 것이 없고, 긴 컬러링 사슬은 한눈에 따라가기 어렵다.
      if (seen.has(step.technique) || blanks < 20 || step.cells.length > 9) continue
      const shape = shapeOf(step)
      const key = `${step.technique}:${shape}`
      const list = lists.get(key) ?? []
      if (list.length >= KEEP) continue
      seen.add(step.technique)
      lists.set(key, list)
      list.push({ ...position, board, shape })
    }
  }
  return [...lists.values()].flat()
})

/** 모양과 숫자가 덜 겹치는 것부터 고르고, 빈칸이 적은 것부터 늘어놓는다. */
function choose(technique: TechniqueCode, boards: Set<number>): Found[] {
  const pool = found
    .filter(one => one.step.technique === technique)
    .sort((a, b) => a.board - b.board)
  const chosen: Found[] = []
  while (chosen.length < PER_TECHNIQUE) {
    const cost = (one: Found): number =>
      chosen.filter(other => other.shape === one.shape).length * 10 +
      chosen.reduce((sum, other) => sum + popcount9(other.step.digits & one.step.digits), 0)
    const left = pool.filter(one => !boards.has(one.board))
    if (!left.length) throw new Error(`${technique}: 문제가 모자랍니다`)
    const best = left.reduce((a, b) => (cost(b) < cost(a) ? b : a))
    boards.add(best.board)
    chosen.push(best)
  }
  console.log(technique, pool.length, chosen.map(one => one.shape).join(', '))
  return chosen.sort((a, b) => a.blanks - b.blanks || a.board - b.board)
}

const boards = new Set<number>()
const rows = new Map<TechniqueCode, Found[]>()
// 드문 기법부터 골라야 다른 기법이 먼저 쓴 완성판 때문에 모자라지 않는다.
for (const { code } of TECHNIQUES.toReversed()) rows.set(code, choose(code, boards))

const text = TECHNIQUES.map(({ code }) => {
  const drills = rows.get(code)!.map(one => `      ['${one.values}', '${one.cands}'],`)
  return `  [\n    '${code}',\n    [\n${drills.join('\n')}\n    ],\n  ],`
})

writeFileSync(
  new URL('../src/data/drills.ts', import.meta.url),
  `// scripts/build-drills.ts가 만든 파일입니다. 직접 고치지 않습니다.
import type { Drill } from '../engine/practice.ts'
import type { TechniqueCode } from '../engine/types.ts'

/** [기법, [숫자, 후보][]]. 기법마다 빈칸이 적은 것부터. 모두 더 쉬운 기법으로는 풀리지 않는 상태다. */
const ROWS: readonly (readonly [TechniqueCode, readonly (readonly [string, string])[]])[] = [
${text.join('\n')}
]

/** 한 수 연습. 기법마다 ${PER_TECHNIQUE}개 */
export const DRILLS: readonly Drill[] = ROWS.flatMap(([technique, list]) =>
  list.map(([values, cands], i) => ({
    id: \`d1:\${technique}:\${String(i + 1).padStart(2, '0')}\`,
    technique,
    values,
    cands,
  })),
)
`,
)
