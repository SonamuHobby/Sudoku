import { describe, expect, it } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { VARIANT_PUZZLES } from '../../src/data/variants.ts'
import { ALL_DIGITS, digitsFromMask, digitToBit } from '../../src/engine/bitmask.ts'
import { parseGrid } from '../../src/engine/board.ts'
import { Coach } from '../../src/engine/coach.ts'
import type { CoachBoard, HintAction, HintView } from '../../src/engine/coachTypes.ts'
import { NODE_LIMIT, solveExact } from '../../src/engine/exactSolver.ts'
import { explainStep, type HintPart, hintParts } from '../../src/engine/explain.ts'
import { logicalCandidates, nextStep } from '../../src/engine/logicalSolver.ts'
import { createRandom, shuffle } from '../../src/engine/prng.ts'
import {
  type LogicState,
  TECHNIQUES,
  techniqueOf,
  techniquesFor,
} from '../../src/engine/techniques/index.ts'
import { CLASSIC, rulesFor, UNITS } from '../../src/engine/topology.ts'
import type { SolveStep, TechniqueCode, VariantPayload } from '../../src/engine/types.ts'

/** 판을 끝까지 여러 번 푸는 시험의 제한 시간. 다른 작업과 함께 돌면 몇 초 걸린다. */
const SLOW = 120_000

/** 1행 1열부터 세는 칸 번호 */
const at = (r: number, c: number): number => (r - 1) * 9 + c - 1
const puzzle = (id: string): number[] => parseGrid(PUZZLES.find(p => p.id === id)!.givens)!
const solve = (givens: readonly number[], variant?: VariantPayload): number[] => {
  const exact = solveExact(givens, NODE_LIMIT, rulesFor(variant))
  if (exact.status !== 'unique') throw new Error(exact.status)
  return exact.solution
}
const boardOf = (givens: readonly number[], patch: Partial<CoachBoard> = {}): CoachBoard => ({
  sessionId: 's1',
  revision: 0,
  givens,
  values: givens,
  proofs: [],
  ...patch,
})
/** 상태 저장소가 하듯 힌트의 결과를 보드에 반영한다. 메모는 처음부터 끝까지 없다. */
function perform(board: CoachBoard, action: HintAction): CoachBoard {
  const values = [...board.values]
  let { proofs } = board
  if (action.kind === 'PLACE_DIGIT') values[action.cell] = action.digit
  else if (action.kind === 'FIX_ERROR') values[action.cell] = 0
  else proofs = [...proofs, action.proof]
  return { ...board, values, proofs, revision: board.revision + 1 }
}
async function openViews(
  coach: Coach,
  board: CoachBoard,
): Promise<[HintView, HintView, HintView]> {
  const reply = await coach.open(board)
  if (reply.status !== 'ok') throw new Error(reply.message)
  const { hintId } = reply.view
  return [reply.view, (await coach.show(hintId, 2))!, (await coach.show(hintId, 3))!]
}
async function applyNext(coach: Coach, board: CoachBoard) {
  const views = await openViews(coach, board)
  const reply = await coach.apply(views[0].hintId, board)
  if (reply.status !== 'ok') throw new Error('stale')
  return { views, ...reply, board: perform(board, reply.action) }
}


/** 여러 단계의 화면을 합쳐 사용자가 알게 되는 칸과 숫자. 줄 번호와 합은 숫자로 치지 않는다. */
function revealed(
  views: readonly HintPart[],
  { values, rules }: Pick<LogicState, 'values' | 'rules'>,
) {
  const cells = new Set<number>()
  /** 빈칸이 하나인 구역을 가리켜서 알게 되는 칸 */
  const implied = new Set<number>()
  let digits = 0
  for (const view of views) {
    for (const cell of view.focusCells) cells.add(cell)
    for (const { from, to } of view.links) cells.add(from).add(to)
    digits |= view.focusDigits ?? 0
    const text = `${view.title} ${view.message}`.replace(/(\d)행 (\d)열/g, (_, r, c) => {
      cells.add(at(Number(r), Number(c)))
      return ''
    })
    const rest = text.replace(/\d행|\d열|\d번 박스|1부터 9까지|합이 \d+(인|입니다)/g, '')
    for (const digit of rest.match(/[1-9]/g) ?? []) digits |= digitToBit(Number(digit))
    const areas = [
      ...view.units.map(unit => rules.units[unit]!),
      ...view.cages.map(cage => rules.cages[cage]!.cells),
    ]
    for (const area of areas) {
      const blanks = area.filter(cell => !values[cell])
      if (blanks.length === 1) implied.add(blanks[0]!)
    }
  }
  return { cells, implied, digits }
}

/** TC-UNIT-07. 1~3단계를 모두 합쳐도 확정할 칸과 숫자의 연결이나 지울 칸이 없어야 한다. */
function expectNoAnswer(step: SolveStep, views: readonly HintPart[], state: LogicState): void {
  const { cells, implied, digits } = revealed(views, state)
  if (step.place) {
    const { cell, digit } = step.place
    const both = (cells.has(cell) || implied.has(cell)) && (digits & digitToBit(digit)) !== 0
    if (both) throw new Error(`${step.technique}: ${JSON.stringify(views)}`)
    return
  }
  const targets = step.eliminations.map(({ cell }) => cell)
  const hit = targets.filter(cell => cells.has(cell))
  // 컬러링은 이어진 칸 전체가 근거이고 어느 색이 지워지는지만 숨긴다.
  const allowed = step.technique === 'SIMPLE_COLORING' && cells.size > targets.length
  if (hit.length && !allowed) throw new Error(`${step.technique}: ${JSON.stringify(views)}`)
}

const FIELDS = [
  'sessionId', 'revision', 'hintId', 'stage', 'kind', 'title', 'message', 'units', 'cages',
  'focusCells', 'focusDigits', 'technique', 'links', 'cands',
]

/** 힌트만으로 끝까지 풀면서 매번 확인한다. 쓰인 기법을 돌려준다. */
async function solveByHints(givens: number[], variant?: VariantPayload): Promise<TechniqueCode[]> {
  const rules = rulesFor(variant)
  const solution = solve(givens, variant)
  const coach = new Coach()
  const used: TechniqueCode[] = []
  let board = boardOf(givens, { variant })
  while (board.values.includes(0)) {
    const { cands } = logicalCandidates(board.values, board.proofs, rules)
    const state = { values: [...board.values], cands, rules }
    const next = await applyNext(coach, board)
    const { views, action, message } = next
    const technique = views[1].technique!
    used.push(technique)

    views.forEach((view, i) => {
      expect(view.stage).toBe(i + 1)
      expect(Object.keys(view).filter(key => !FIELDS.includes(key))).toEqual([])
      expect(view.technique).toBe(i ? technique : undefined)
      expect(view.cands).toEqual(i === 2 && view.kind === 'eliminate' ? cands : undefined)
    })
    expect(`${views[0].title} ${views[0].message}`).not.toContain(techniqueOf(technique).name)
    expect(views[2].message.endsWith('?')).toBe(true)

    if (action.kind === 'PLACE_DIGIT') {
      const { cell, digit } = action
      expect(digit).toBe(solution[cell])
      expect(message).toContain(`${Math.floor(cell / 9) + 1}행 ${(cell % 9) + 1}열`)
      expect(message).toContain(String(digit))
      expectNoAnswer(
        { technique, cells: [], digits: 0, units: [], place: { cell, digit }, eliminations: [] },
        views,
        state,
      )
    } else if (action.kind === 'ELIMINATE_NOTES') {
      expectNoAnswer(action.proof, views, state)
      for (const { cell, mask } of action.targets) {
        expect(cands[cell]! & mask).toBe(mask)
        expect(mask & digitToBit(solution[cell]!)).toBe(0)
        expect(message).toContain(`${Math.floor(cell / 9) + 1}행 ${(cell % 9) + 1}열`)
        for (const digit of digitsFromMask(mask)) expect(message).toContain(String(digit))
      }
      // 메모가 없어도 소거가 쌓여 같은 힌트가 되풀이되지 않는다.
      const after = logicalCandidates(next.board.values, next.board.proofs, rules).cands
      for (const { cell, mask } of action.targets) expect(after[cell]! & mask).toBe(0)
    } else throw new Error('오답이 없는 판에서 교정 힌트가 나왔다')
    board = next.board
  }
  expect(board.values).toEqual(solution)
  return used
}

describe('TC-UNIT-07 정답 보호', () => {
  const seen = new Set<TechniqueCode>()

  it.each(PUZZLES)('$id 힌트만으로 완주하고 1~3단계에 답이 없다', async ({ givens }) => {
    for (const technique of await solveByHints(parseGrid(givens)!)) seen.add(technique)
  })

  it('내장 문제에서 나오지 않는 기법도 답을 드러내지 않고, 마지막 설명은 답을 말한다', () => {
    const open = (): LogicState => ({
      values: Array<number>(81).fill(0),
      cands: Array<number>(81).fill(ALL_DIGITS),
      rules: CLASSIC,
    })
    const only = (state: LogicState, digit: number, spots: number[]): LogicState => {
      for (const cell of UNITS[0]!) {
        if (!spots.includes(cell)) state.cands[cell]! &= ~digitToBit(digit)
      }
      return state
    }
    const triple = open()
    for (const digit of [1, 2, 3]) only(triple, digit, [0, 4, 8])
    const quad = open()
    for (const cell of [0, 2, 4, 8]) quad.cands[cell] = 0b1111
    const states: Partial<Record<TechniqueCode, LogicState>> = {
      HIDDEN_TRIPLE: triple,
      NAKED_QUAD: quad,
    }
    for (const { code } of TECHNIQUES) {
      if (seen.has(code)) continue
      const state = states[code]
      if (!state) throw new Error(`${code}를 확인하지 못했다`)
      const step = techniqueOf(code).find(state).next().value as SolveStep
      const parts = hintParts(step, state)
      expectNoAnswer(step, parts, state)
      expect(parts[2].message.endsWith('?')).toBe(true)
      const { cell } = step.eliminations[0]!
      expect(explainStep(step, state)).toContain(`${Math.floor(cell / 9) + 1}행 ${(cell % 9) + 1}열`)
    }
  })

  it('검사기가 실제로 노출을 잡아낸다', () => {
    const state: LogicState = {
      values: Array<number>(81).fill(0),
      cands: Array<number>(81).fill(ALL_DIGITS),
      rules: CLASSIC,
    }
    const view = { title: '', message: '', units: [], cages: [], focusCells: [], links: [] }
    const step: SolveStep = {
      technique: 'NAKED_SINGLE',
      cells: [40],
      digits: digitToBit(7),
      units: [],
      place: { cell: 40, digit: 7 },
      eliminations: [],
    }
    const leaks: Partial<HintPart>[][] = [
      [{ focusCells: [40], focusDigits: digitToBit(7) }],
      [{ focusCells: [40] }, { message: '7의 자리를 보세요' }],
      [{ title: '5행 5열을 보세요' }, { focusDigits: digitToBit(7) }],
    ]
    for (const parts of leaks) {
      expect(() => expectNoAnswer(step, parts.map(p => ({ ...view, ...p })), state)).toThrow()
    }
    const safe = { ...view, message: '7행과 7번 박스를 보세요', focusCells: [40] }
    expect(() => expectNoAnswer(step, [safe], state)).not.toThrow()
    const pair: SolveStep = {
      ...step, technique: 'HIDDEN_PAIR', place: undefined, eliminations: [{ cell: 40, mask: 1 }],
    }
    expect(() => expectNoAnswer(pair, [{ ...view, focusCells: [40] }], state)).toThrow()
  })

  it('힌트 번호는 앱을 다시 켜도 같고, 보드나 근거가 바뀌면 달라진다', async () => {
    let board = boardOf(puzzle('b1:master:01'))
    const ids: string[] = []
    const coach = new Coach()
    for (let i = 0; i < 25; i++) {
      const next = await applyNext(coach, board)
      const { hintId } = next.views[0]
      ids.push(hintId)
      const reopened = JSON.parse(JSON.stringify(board)) as CoachBoard
      const [again] = await openViews(new Coach(), { ...reopened, sessionId: 's2', revision: 99 })
      expect(again.hintId).toBe(hintId)
      expect(hintId).toMatch(/^h[0-9a-z]{1,8}$/)
      board = next.board
    }
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('TC-UNIT-08 교정 우선', () => {
  const givens = puzzle('b1:hard:01')
  const solution = solve(givens)
  const blanks = givens.flatMap((value, cell) => (value ? [] : [cell]))
  const wrongAt = (cell: number, clash: boolean): number => {
    const used = new Set(CLASSIC.peers[cell]!.map(peer => givens[peer]))
    for (let digit = 1; digit <= 9; digit++) {
      if (digit !== solution[cell] && used.has(digit) === clash) return digit
    }
    return 0
  }
  const withWrong = (cells: readonly number[], clash: boolean): number[] => {
    const values = [...givens]
    for (const cell of cells) values[cell] = wrongAt(cell, clash)
    return values
  }
  const lone = blanks.filter(cell => wrongAt(cell, false))

  it.each([['중복이 없는 오답', false], ['중복 오답', true]] as const)(
    '%s: 점검 안내 → 구역 → 칸 → 지우기',
    async (_, clash) => {
      for (const cell of clash ? blanks : lone) {
        const board = boardOf(givens, { values: withWrong([cell], clash) })
        const { views, action, message, board: after } = await applyNext(new Coach(), board)
        const name = `${Math.floor(cell / 9) + 1}행 ${(cell % 9) + 1}열`
        expect(views.map(view => view.kind)).toEqual(['fix', 'fix', 'fix'])
        expect(views.every(view => view.technique === undefined && !view.cands)).toBe(true)

        expect(views[0]).toMatchObject({ units: [], cages: [], focusCells: [] })
        expect(views[0].message).not.toMatch(/\d/)
        expect(views[1].focusCells).toEqual([])
        expect(CLASSIC.units[views[1].units[0]!]).toContain(cell)
        expect(`${views[1].title}${views[1].message}`).not.toContain(name)
        expect(views[2].focusCells).toEqual([cell])
        expect(views[2].title).toContain(name)

        // 겹치지 않는 오답을 겹친다고 하지 않는다.
        expect(views[1].message.includes('같은 숫자가 겹쳐')).toBe(clash)
        expect(message.includes('와 겹쳤습니다') || message.includes('과 겹쳤습니다')).toBe(clash)
        // 맞는 숫자는 알리지 않는다.
        const { digits } = revealed(views, { values: [...board.values], rules: CLASSIC })
        expect(digits & digitToBit(solution[cell]!)).toBe(0)

        expect(action).toEqual({ kind: 'FIX_ERROR', cell })
        expect(after.values).toEqual(givens)
      }
    },
  )

  it('오답이 여러 개면 칸 순서대로 하나씩 고치고 나서 다음 단계를 알려 준다', async () => {
    const cells = [lone[1]!, lone[4]!, lone[7]!]
    let board = boardOf(givens, { values: withWrong(cells, false) })
    const coach = new Coach()
    const fixed: number[] = []
    for (;;) {
      const next = await applyNext(coach, board)
      if (next.action.kind !== 'FIX_ERROR') break
      fixed.push(next.action.cell)
      board = next.board
    }
    expect(fixed).toEqual(cells)
  })

  it('맞게 놓은 숫자와 겹쳐도 잘못 놓은 쪽을 고친다', async () => {
    const cell = blanks.at(-1)!
    const peer = CLASSIC.peers[cell]!.find(
      other => !givens[other] && other < cell && solution[other] !== solution[cell],
    )!
    const values = [...givens]
    values[peer] = solution[peer]!
    values[cell] = solution[peer]!
    const { action } = await applyNext(new Coach(), boardOf(givens, { values }))
    expect(action).toEqual({ kind: 'FIX_ERROR', cell })
  })

  it('메모는 받지 않으므로 잘못된 메모가 있어도 정상 힌트가 나온다', async () => {
    const board = { ...boardOf(givens), notes: Array<number>(81).fill(1) }
    const [view] = await openViews(new Coach(), board)
    const [plain] = await openViews(new Coach(), boardOf(givens))
    expect(view).toEqual(plain)
    expect(view.kind).not.toBe('fix')
  })

  it('81칸을 채웠지만 틀렸으면 고치고, 다 맞으면 힌트가 없다', async () => {
    const values = [...solution]
    values[blanks[0]!] = (solution[blanks[0]!]! % 9) + 1
    const { action } = await applyNext(new Coach(), boardOf(givens, { values }))
    expect(action).toEqual({ kind: 'FIX_ERROR', cell: blanks[0] })
    expect((await new Coach().open(boardOf(givens, { values: solution }))).status).toBe('none')
  })
})

/** 쉬운 기법부터가 아니라 아무 기법이나 골라 풀면서, 매번 힌트가 나오는지 확인한다. */
async function solveOutOfOrder(
  givens: number[],
  random: () => number,
  variant?: VariantPayload,
): Promise<number> {
  const rules = rulesFor(variant)
  const solution = solve(givens, variant)
  const coach = new Coach()
  let eliminations = 0
  let board = boardOf(givens, { variant })
  while (board.values.includes(0)) {
    const { action } = await applyNext(coach, board)
    if (action.kind === 'PLACE_DIGIT') expect(action.digit).toBe(solution[action.cell])
    else if (action.kind === 'ELIMINATE_NOTES') eliminations++
    else throw new Error('맞는 숫자를 고치라고 했다')

    const { cands } = logicalCandidates(board.values, board.proofs, rules)
    const state = { values: [...board.values], cands, rules }
    // 소거만 고르다 증명이 끝없이 쌓이지 않게 절반은 쉬운 순서를 따른다.
    const order = techniquesFor(rules)
    const step = nextStep(state, random() < 0.5 ? order : shuffle([...order], random))!
    board = perform(
      board,
      step.place
        ? { kind: 'PLACE_DIGIT', ...step.place }
        : { kind: 'ELIMINATE_NOTES', targets: step.eliminations, proof: step },
    )
    // 되돌려서 증명 일부가 빠진 경우
    if (random() < 0.1) board = { ...board, proofs: board.proofs.filter(() => random() < 0.8) }
  }
  expect(board.values).toEqual(solution)
  return eliminations
}

describe('다른 순서로 풀던 중의 힌트', () => {
  it('쉬운 순서를 따르지 않고 증명이 일부 사라져도 다음 단계가 있다', async () => {
    const random = createRandom('다른 순서')
    let eliminations = 0
    for (const { givens } of PUZZLES) {
      eliminations += await solveOutOfOrder(parseGrid(givens)!, random)
    }
    expect(eliminations).toBeGreaterThan(50)
  }, SLOW)

  it('지원 기법으로 풀 수 없는 상태면 적용할 것 없이 알린다', async () => {
    const reply = await new Coach().open(boardOf(Array<number>(81).fill(0)))
    expect(reply.status).toBe('none')
  })
})

/** 처음으로 소거가 나오는 순간의 보드 */
async function eliminationBoard(id: string) {
  const coach = new Coach()
  let board = boardOf(puzzle(id))
  for (;;) {
    const next = await applyNext(coach, board)
    if (next.action.kind === 'ELIMINATE_NOTES') {
      return { board, targets: next.action.targets, message: next.message }
    }
    board = next.board
  }
}

describe('직접 도전', () => {
  it('전부 고르면 정답, 일부면 부분, 하나라도 아니면 오답이고 보드는 그대로다', async () => {
    let partials = 0
    for (const { id } of PUZZLES.filter(p => p.difficulty === 'master')) {
      const { board, targets, message } = await eliminationBoard(id)
      const before = JSON.stringify(board)
      const coach = new Coach()
      const [{ hintId }, , { cands }] = await openViews(coach, board)

      const right = await coach.attempt(hintId, board, [...targets].reverse())
      expect(right).toMatchObject({ status: 'correct', message })

      const singles = targets.flatMap(({ cell, mask }) =>
        digitsFromMask(mask).map(digit => ({ cell, mask: digitToBit(digit) })),
      )
      // 한 칸에서 여러 번 나눠 골라도 같은 답이다.
      expect((await coach.attempt(hintId, board, singles)).status).toBe('correct')
      if (singles.length > 1) {
        partials++
        const some = await coach.attempt(hintId, board, singles.slice(1))
        if (some.status !== 'partial') throw new Error(some.status)
        expect(some.message).not.toMatch(/\d|한 개|하나|칸/)
      }

      const extra = cands!.findIndex(
        (mask, cell) => mask && !targets.some(target => target.cell === cell),
      )
      const wrong = [...targets, { cell: extra, mask: cands![extra]! & -cands![extra]! }]
      const reply = await coach.attempt(hintId, board, wrong)
      if (reply.status !== 'wrong') throw new Error(reply.status)
      expect(reply.message).not.toMatch(/\d/)
      expect(await coach.attempt(hintId, board, [])).toMatchObject({ status: 'partial' })
      expect(JSON.stringify(board)).toBe(before)
    }
    expect(partials).toBeGreaterThan(0)
  })

  it('판이나 보드가 바뀌었거나 다른 힌트를 열었으면 오래된 요청이다', async () => {
    const { board, targets } = await eliminationBoard('b1:master:01')
    const coach = new Coach()
    const [{ hintId }] = await openViews(coach, board)
    const stale = { status: 'stale' }
    for (const other of [
      { ...board, revision: board.revision + 1 },
      { ...board, sessionId: 's2' },
      // 번호가 같아도 근거가 사라졌으면 적용하지 않는다.
      { ...board, proofs: [], values: board.givens.map(() => 0) },
    ]) {
      expect(await coach.attempt(hintId, other, targets)).toEqual(stale)
      expect(await coach.apply(hintId, other)).toEqual(stale)
    }
    expect((await coach.apply(hintId, board)).status).toBe('ok')

    await coach.open(boardOf(puzzle('b1:easy:01')))
    expect(await coach.show(hintId, 2)).toBeNull()
    expect(await coach.apply(hintId, board)).toEqual(stale)
    expect(await new Coach().apply(hintId, board)).toEqual(stale)
  })

  it('숫자를 놓는 힌트와 고치는 힌트에는 도전이 없다', async () => {
    const coach = new Coach()
    const board = boardOf(puzzle('b1:easy:01'))
    const [{ hintId, kind }] = await openViews(coach, board)
    expect(kind).toBe('place')
    expect(await coach.attempt(hintId, board, [])).toEqual({ status: 'stale' })
  })
})

describe('이 후보가 불가능한 이유', () => {
  const NONE = '지금 단계에서는 뺄 수 없습니다.'

  it('같은 줄이나 박스의 숫자는 어느 칸 때문인지 말한다', async () => {
    const givens = puzzle('b1:hard:01')
    const coach = new Coach()
    for (let cell = 0; cell < 81; cell++) {
      if (givens[cell]) continue
      for (let digit = 1; digit <= 9; digit++) {
        const reply = await coach.explain(boardOf(givens), cell, digit)
        const blocked = CLASSIC.peers[cell]!.some(peer => givens[peer] === digit)
        const about = { sessionId: 's1', revision: 0, cell, digit }
        expect(reply).toMatchObject({ ...about, excluded: blocked })
        if (blocked) {
          const [peer] = reply.focusCells as [number]
          expect(givens[peer]).toBe(digit)
          expect(CLASSIC.units[reply.units[0]!]).toEqual(expect.arrayContaining([cell, peer]))
          expect(reply.message).toContain(`${Math.floor(peer / 9) + 1}행 ${(peer % 9) + 1}열`)
        } else {
          // 정답이든 아니든 근거가 없으면 같은 말만 한다.
          expect(reply.message).toBe(NONE)
          expect([...reply.units, ...reply.focusCells]).toEqual([])
        }
      }
    }
  })

  it('증명한 소거는 기법과 근거를 말하고, 증명하기 전에는 뺄 수 없다고만 한다', async () => {
    for (const { id } of PUZZLES.filter(p => p.difficulty === 'master')) {
      const { board, targets } = await eliminationBoard(id)
      const coach = new Coach()
      const { action, views } = await applyNext(coach, board)
      if (action.kind !== 'ELIMINATE_NOTES') throw new Error()
      const after = perform(board, action)
      const { cell, mask } = targets[0]!
      const [digit] = digitsFromMask(mask) as [number]
      expect((await coach.explain(board, cell, digit)).message).toBe(NONE)
      const reply = await coach.explain(after, cell, digit)
      expect(reply).toMatchObject({ excluded: true, units: action.proof.units })
      expect(reply.message).toContain(techniqueOf(views[1].technique!).name)
    }
  })

  it('이미 숫자가 있는 칸은 맞는지 알리지 않는다', async () => {
    const givens = puzzle('b1:hard:01')
    const solution = solve(givens)
    const cell = givens.indexOf(0)
    const given = givens.findIndex(Boolean)
    const coach = new Coach()
    const replies = [solution[cell]!, (solution[cell]! % 9) + 1].map(async digit => {
      const values = [...givens]
      values[cell] = digit
      const reply = await coach.explain(boardOf(givens, { values }), cell, 5)
      return { ...reply, message: reply.message.replace(/\d(이|가) /, '') }
    })
    const [right, wrong] = await Promise.all(replies)
    expect(right).toEqual(wrong)
    expect(right!.excluded).toBe(false)
    const other = (givens[given]! % 9) + 1
    expect((await coach.explain(boardOf(givens), given, other)).excluded).toBe(true)
    expect((await coach.explain(boardOf(givens), given, givens[given]!)).excluded).toBe(false)
  })
})

const bundled = (kind: VariantPayload['kind']) =>
  VARIANT_PUZZLES.filter(one => one.variant!.kind === kind).map(({ givens, variant }) => ({
    givens: parseGrid(givens)!,
    variant: variant!,
  }))

describe.each(['diagonal', 'killer'] as const)('%s 내장 문제', kind => {
  const puzzles = bundled(kind)

  it('30판을 힌트만으로 완주하고 답을 드러내지 않는다', async () => {
    const used = new Set<TechniqueCode>()
    for (const { givens, variant } of puzzles) {
      for (const technique of await solveByHints(givens, variant)) used.add(technique)
    }
    expect(puzzles).toHaveLength(30)
    if (kind === 'killer') {
      expect([...used]).toEqual(expect.arrayContaining(['CAGE_SUM', 'CAGE_45']))
    }
  }, SLOW)

  it('다른 순서로 풀어도 다음 단계가 있다', async () => {
    const random = createRandom(kind)
    for (const { givens, variant } of puzzles.filter((_, i) => i % 6 === 0)) {
      await solveOutOfOrder(givens, random, variant)
    }
  }, SLOW)
})

describe('변형 규칙의 이유', () => {
  it('대각선에서만 겹친 숫자는 대각선의 이름으로 설명한다', async () => {
    // 1행 1열과 5행 5열이 비어 있고, 줄과 박스만 봐서는 1행 1열에 그 숫자를 놓을 수 있는 문제
    const { givens, variant } = bundled('diagonal').find(one => {
      const center = solve(one.givens, one.variant)[at(5, 5)]
      const near = CLASSIC.peers[at(1, 1)]!.some(cell => one.givens[cell] === center)
      return !one.givens[at(1, 1)] && !one.givens[at(5, 5)] && !near
    })!
    const solution = solve(givens, variant)
    // 5행 5열의 숫자를 줄과 박스가 다른 1행 1열에도 놓는다.
    const values = [...givens]
    values[at(5, 5)] = solution[at(5, 5)]!
    const name = '왼쪽 위에서 오른쪽 아래 대각선'
    const coach = new Coach()
    const board = boardOf(givens, { values, variant })
    const reply = await coach.explain(board, at(1, 1), solution[at(5, 5)]!)
    expect(reply).toMatchObject({ excluded: true, units: [27], focusCells: [at(5, 5)] })
    expect(reply.message).toContain(name)

    values[at(1, 1)] = solution[at(5, 5)]!
    const { views } = await applyNext(coach, boardOf(givens, { values, variant }))
    expect(views[1]).toMatchObject({ kind: 'fix', units: [27] })
    expect(views[1].message).toContain(name)
  })

  it('케이지 안의 중복과 합으로 불가능한 후보를 설명한다', async () => {
    const { givens, variant } = bundled('killer')[0]!
    const rules = rulesFor(variant)
    const solution = solve(givens, variant)
    const coach = new Coach()
    let bySum = 0
    for (let cell = 0; cell < 81; cell++) {
      if (givens[cell]) continue
      for (let digit = 1; digit <= 9; digit++) {
        const reply = await coach.explain(boardOf(givens, { variant }), cell, digit)
        if (reply.excluded) expect(digit).not.toBe(solution[cell])
        if (reply.excluded && !reply.units.length) {
          bySum++
          expect(reply.message).toContain(String(rules.cages[rules.cageOf[cell]!]!.sum))
        }
      }
    }
    expect(bySum).toBeGreaterThan(0)
  })
})
