/**
 * 숲길 11개 정거장의 문제를 만들어 src/data/trail.ts에 쓴다. `node scripts/build-trail.ts`
 * 완성판의 번호가 시드이므로 다시 돌려도 같은 파일이 나온다.
 */
import { writeFileSync } from 'node:fs'
import { formatGrid } from '../src/engine/board.ts'
import { advancedSteps, GRADE_RULES, lastKnotAt } from '../src/engine/generator.ts'
import { solveLogically } from '../src/engine/logicalSolver.ts'
import { TECHNIQUES, techniqueOf } from '../src/engine/techniques/index.ts'
import type { Difficulty, TechniqueCode } from '../src/engine/types.ts'
import { carve, drillPositions, splitWork } from './mine.ts'

const BOARDS = 40_000

const STATIONS: readonly TechniqueCode[] = [
  'NAKED_SINGLE',
  'HIDDEN_SINGLE_LINE',
  'POINTING_PAIR',
  'BOX_LINE_REDUCTION',
  'NAKED_PAIR',
  'HIDDEN_PAIR',
  'NAKED_TRIPLE',
  'X_WING',
  'XY_WING',
  'SWORDFISH',
  'SIMPLE_COLORING',
]
const BASICS: readonly TechniqueCode[] = ['FULL_HOUSE', 'HIDDEN_SINGLE_BOX']
const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']
const STEPS = ['gate', 'board2', 'board1', 'lesson'] as const
type Step = (typeof STEPS)[number]

interface Found {
  board: number
  technique: TechniqueCode
  step: Step
  /** 앞에서부터 비교해 작은 쪽을 고른다 */
  score: number[]
  /** 판은 [초기 숫자, 예상 옹이 수], 배우기는 [숫자, 후보] */
  data: [string, string | number]
}

const compare = (a: Found, b: Found): number => {
  for (let i = 0; i < a.score.length; i++) {
    if (a.score[i] !== b.score[i]) return a.score[i]! - b.score[i]!
  }
  return a.board - b.board
}

/** 완성판 하나에서 정거장과 단계마다 가장 좋은 보드 하나씩 */
function search(board: number): Found[] {
  const best = new Map<string, Found>()
  const offer = (found: Found): void => {
    const key = `${found.technique}:${found.step}`
    const before = best.get(key)
    if (!before || compare(found, before) < 0) best.set(key, found)
  }

  const last = carve(`trail1:${board}`, 22, (values, clues) => {
    if (clues > 40) return
    const result = solveLogically(values)
    if (result.status !== 'solved') return
    const { maxTier, path, knots } = result.rating!
    const rule = GRADE_RULES[LEVELS[maxTier - 1]!]
    if (clues < rule.clues[0] || clues > rule.clues[1]) return
    const technique = STATIONS.findLast(code => path.some(step => step.technique === code))
    if (!technique || techniqueOf(technique).tier !== maxTier) return
    // 아직 배우지 않은 기법이 필요한 문제는 이 정거장에 놓지 않는다.
    const known = [...BASICS, ...STATIONS.slice(0, STATIONS.indexOf(technique) + 1)]
    if (!path.every(step => known.includes(step.technique))) return

    const uses = path.filter(step => step.technique === technique).length
    const advanced = advancedSteps(result.rating!)
    const others = advanced - (maxTier >= 3 ? uses : 0)
    const late = -lastKnotAt(result.rating!)
    const data: Found['data'] = [formatGrid(values), knots]
    // 첫 판은 다른 어려운 기법 없이 이 기법을 두 번쯤, 숫자를 놓는 기법이면 되도록 자주 쓰는 문제
    const practice = knots ? Math.abs(uses - 2) : -uses
    offer({ board, technique, step: 'board1', score: [others, practice, late], data })
    // 두 번째 판은 새 판과 같은 등급 조건
    if (advanced >= rule.advanced[0] && advanced <= rule.advanced[1]) {
      offer({ board, technique, step: 'board2', score: [-Math.min(uses, 2), late, -uses], data })
    }
    const rest = TECHNIQUES.filter(({ code }) => code !== technique)
    const without = (list: typeof rest): boolean => solveLogically(values, list).status === 'stuck'
    if (!without(rest.filter(({ tier }) => tier <= maxTier))) return
    // 더 어려운 기법으로도 돌아갈 수 없는 문제가 있으면 그것을 먼저 쓴다.
    offer({ board, technique, step: 'gate', score: [without(rest) ? 0 : 1, late, -uses], data })
  })
  if (!last) return []

  for (const { step, values, cands, blanks } of drillPositions(last)) {
    if (blanks < 20 || !STATIONS.includes(step.technique)) continue
    // 배우기는 볼 것이 적을수록 좋다. 컬러링은 짧은 사슬을 먼저 고른다.
    const score = [step.cells.length, blanks]
    offer({ board, technique: step.technique, step: 'lesson', score, data: [values, cands] })
  }
  return [...best.values()]
}

const PICKS = STATIONS.length * STEPS.length

const found = await splitWork(import.meta.url, BOARDS, numbers => {
  const lists = new Map<string, Found[]>()
  for (const board of numbers) {
    for (const one of search(board)) {
      const key = `${one.technique}:${one.step}`
      const list = lists.get(key) ?? []
      lists.set(key, list)
      list.push(one)
      // 같은 완성판을 두 번 쓰지 않으려고 건너뛰는 것까지 세어도 PICKS개면 충분하다.
      if (list.length > PICKS * 4) list.sort(compare).splice(PICKS)
    }
  }
  return [...lists.values()].flatMap(list => list.sort(compare).slice(0, PICKS))
})

const used = new Set<number>()
const rows = STATIONS.map(technique => {
  const picks = {} as Record<Step, Found>
  for (const step of STEPS) {
    const pick = found
      .filter(one => one.technique === technique && one.step === step && !used.has(one.board))
      .sort(compare)[0]
    if (!pick) throw new Error(`${technique} ${step}: 조건에 맞는 문제가 없습니다`)
    used.add(pick.board)
    picks[step] = pick
    console.log(technique, step, `#${pick.board}`, pick.score.map(x => +x.toFixed(2)).join(' '))
  }
  const text = (step: Step): string => {
    const [head, tail] = picks[step].data
    return `['${head}', ${typeof tail === 'number' ? tail : `\n      '${tail}'`}]`
  }
  return `  {
    technique: '${technique}',
    difficulty: '${LEVELS[techniqueOf(technique).tier - 1]}',
    lesson: [
      '${picks.lesson.data[0]}',
      '${picks.lesson.data[1]}',
    ],
    board1: ${text('board1')},
    board2: ${text('board2')},
    gate: ${text('gate')},
  },`
})

writeFileSync(
  new URL('../src/data/trail.ts', import.meta.url),
  `// scripts/build-trail.ts가 만든 파일입니다. 직접 고치지 않습니다.
import type { Drill } from '../engine/practice.ts'
import type { Difficulty, Puzzle, TechniqueCode } from '../engine/types.ts'
import type { TrailStep } from '../storage/types.ts'

/** 정거장 하나. 판과 관문은 station[trailStep]으로 꺼낸다. */
export interface TrailStation extends Record<TrailStep, Puzzle> {
  technique: TechniqueCode
  /** 한 수 배우기 */
  lesson: Drill
}

interface Row extends Record<TrailStep, readonly [givens: string, knots: number]> {
  technique: TechniqueCode
  difficulty: Difficulty
  lesson: readonly [values: string, cands: string]
}

const ROWS: readonly Row[] = [
${rows.join('\n')}
]

/** 지나는 순서대로 11곳. 각 정거장의 문제는 그때까지 배운 기법만으로 풀린다. */
export const TRAIL: readonly TrailStation[] = ROWS.map(({ technique, difficulty, ...row }) => {
  const puzzle = (step: TrailStep): Puzzle => ({
    id: \`t1:\${technique}:\${step}\`,
    version: 'trail1',
    difficulty,
    givens: row[step][0],
    knots: row[step][1],
  })
  const [values, cands] = row.lesson
  return {
    technique,
    lesson: { id: \`t1:\${technique}:lesson\`, technique, values, cands },
    board1: puzzle('board1'),
    board2: puzzle('board2'),
    gate: puzzle('gate'),
  }
})
`,
)
