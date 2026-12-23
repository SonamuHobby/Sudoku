import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { formatGrid } from '../src/engine/board.ts'
import { solveExact } from '../src/engine/exactSolver.ts'
import { fillBoard, symmetricGroups } from '../src/engine/generator.ts'
import { applyStep, createState, nextStep } from '../src/engine/logicalSolver.ts'
import { createRandom, shuffle } from '../src/engine/prng.ts'
import { type LogicState, techniqueOf } from '../src/engine/techniques/index.ts'
import type { SolveStep } from '../src/engine/types.ts'

const PROCESSES = 4

/**
 * 0부터 count 전까지의 번호를 프로세스 4개가 나눠 맡는다. work는 맡은 번호의 결과를 돌려준다.
 * 결과는 번호로만 정해지므로 어느 프로세스가 먼저 끝나도 모은 내용이 같다.
 */
export async function splitWork<T>(
  scriptUrl: string,
  count: number,
  work: (numbers: Iterable<number>) => T[],
): Promise<T[]> {
  const share = process.argv[2]
  if (share !== undefined) {
    const mine = Array.from({ length: count }, (_, n) => n).filter(n => n % PROCESSES === +share)
    process.send!(work(mine), () => process.exit())
    return new Promise(() => {})
  }
  const parts = Array.from({ length: PROCESSES }, (_, i) => {
    const child = fork(fileURLToPath(scriptUrl), [String(i)])
    return new Promise<T[]>((resolve, reject) => {
      child.once('message', message => resolve(message as T[]))
      child.once('exit', code => reject(new Error(`프로세스 ${i}이 결과 없이 끝났습니다(${code})`)))
    })
  })
  return (await Promise.all(parts)).flat()
}

/** 완성판에서 칸을 대칭으로 비운다. 해가 하나인 보드가 될 때마다 visit에 넘긴다. */
export function carve(
  seed: string,
  minClues: number,
  visit: (givens: number[], clues: number) => void,
): number[] | null {
  const random = createRandom(seed)
  const solution = fillBoard(random)
  if (!solution) return null
  const values = [...solution]
  let clues = 81
  for (const group of shuffle(symmetricGroups(), random)) {
    if (clues - group.length < minClues) break
    for (const cell of group) values[cell] = 0
    if (solveExact(values).status === 'unique') {
      clues -= group.length
      visit(values, clues)
    } else {
      for (const cell of group) values[cell] = solution[cell]!
    }
  }
  return values
}

export interface Position {
  step: SolveStep
  values: string
  /** 칸마다 16진수 3자리 */
  cands: string
  blanks: number
}

const formatCands = (state: LogicState): string =>
  state.cands.map(mask => mask.toString(16).padStart(3, '0')).join('')

/**
 * 표준 풀이를 따라가며 연습에 쓸 만한 상태를 모은다. 표준 풀이가 고른 단계이므로 더 쉬운 기법은
 * 성립하지 않는다. 같은 기법의 다른 답이 없는 상태만 넘긴다.
 */
export function drillPositions(givens: number[]): Position[] {
  const list: Position[] = []
  const state = createState(givens)
  for (let step = nextStep(state); step; step = nextStep(state)) {
    const patterns = techniqueOf(step.technique).find(state)
    patterns.next()
    if (patterns.next().done) {
      list.push({
        step,
        values: formatGrid(state.values),
        cands: formatCands(state),
        blanks: state.values.filter(value => !value).length,
      })
    }
    applyStep(state, step)
  }
  return list
}
