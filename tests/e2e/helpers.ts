import { expect, type Locator, type Page } from '@playwright/test'
import { legalCandidates } from '../../src/engine/board.ts'
import { digitsFromMask } from '../../src/engine/bitmask.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { boxOf, CLASSIC, colOf, rowOf, type Rules } from '../../src/engine/topology.ts'
import type { Difficulty } from '../../src/engine/types.ts'

export type GradeName = '초급' | '중급' | '상급' | '전문가' | '마스터'

export interface Fixture {
  givens: number[]
  solution: number[]
  /** 처음부터 비어 있는 칸 */
  blanks: number[]
}

/** 새 문제는 매번 다르므로, 화면에 나온 초기 숫자를 읽어 그 자리에서 푼다. */
export async function readPuzzle(page: Page, rules: Rules = CLASSIC): Promise<Fixture> {
  await expect(board(page)).toBeVisible()
  const labels = await boardLabels(page)
  const givens = labels.map(label => Number(/고정 숫자 (\d)/.exec(label)?.[1] ?? 0))
  const exact = solveExact(givens, undefined, rules)
  if (exact.status !== 'unique') throw new Error(`화면의 문제가 유일해가 아닙니다: ${exact.status}`)
  const blanks = givens.flatMap((value, cell) => (value ? [] : [cell]))
  return { givens, solution: exact.solution, blanks }
}

export const button = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true })
export const board = (page: Page): Locator =>
  page.getByRole('grid', { name: '9곱하기 9 스도쿠 보드' })
export const cellAt = (page: Page, cell: number): Locator =>
  page.getByRole('gridcell', { name: new RegExp(`^${rowOf(cell) + 1}행 ${colOf(cell) + 1}열,`) })
export const padKey = (page: Page, digit: number): Locator =>
  page
    .getByRole('group', { name: '숫자 입력' })
    .getByRole('button', { name: new RegExp(`^숫자 ${digit},`) })
export const resumeSaved = (page: Page): Locator =>
  page.getByRole('button', { name: /^이어서 풀기/ })

const place = (cell: number): string =>
  `${rowOf(cell) + 1}행 ${colOf(cell) + 1}열, ${boxOf(cell) + 1}번 박스`
export const givenLabel = (cell: number, digit: number): string =>
  `${place(cell)}, 고정 숫자 ${digit}`
export const placedLabel = (cell: number, digit: number, conflict = false): string =>
  `${place(cell)}, 입력 숫자 ${digit}${conflict ? ', 규칙 충돌' : ''}`
export const blankLabel = (cell: number, notes: readonly number[] = []): string =>
  `${place(cell)}, 빈 칸${notes.length ? `, 메모 ${notes.join(', ')}` : ''}`

export const expectCell = (page: Page, cell: number, label: string): Promise<void> =>
  expect(cellAt(page, cell)).toHaveAccessibleName(label)

/** 81칸의 이름. 숫자, 메모, 충돌 상태를 모두 담는다. */
export const boardLabels = (page: Page): Promise<string[]> =>
  board(page)
    .getByRole('gridcell')
    .evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-label') ?? ''))

export const labelsWith = (fixture: Fixture, notes: (cell: number) => number[]): string[] =>
  fixture.givens.map((value, cell) =>
    value ? givenLabel(cell, value) : blankLabel(cell, notes(cell)),
  )

export function legalNotes(values: readonly number[]): (cell: number) => number[] {
  const cands = legalCandidates(values)
  return cell => digitsFromMask(cands[cell]!)
}

/** 홈에서 난이도를 고르고 새 판을 연다. 진행 중인 클래식 판이 있으면 새로 시작까지 누른다. */
export async function startFromHome(page: Page, grade: GradeName = '중급'): Promise<Fixture> {
  await page.getByRole('group', { name: '난이도' }).getByRole('button', { name: grade }).click()
  await button(page, '시작').click()
  const confirm = button(page, '새로 시작')
  await expect(board(page).or(confirm)).toBeVisible()
  if (await confirm.isVisible()) await confirm.click()
  await expect(board(page)).toBeVisible()
  return readPuzzle(page)
}

export const home = (page: Page): Locator =>
  page.getByRole('heading', { level: 1, name: '소나무 스도쿠' })

export async function openHome(page: Page): Promise<void> {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
}

export async function startGame(page: Page, grade: GradeName = '중급'): Promise<Fixture> {
  await openHome(page)
  return startFromHome(page, grade)
}

/** 같은 행의 초기 숫자와 겹치는 입력. 초기 숫자가 하나도 없는 행도 있으므로 있는 행에서 고른다. */
export function clashIn({ givens, blanks }: Fixture): { cell: number; digit: number; at: number } {
  for (const cell of blanks) {
    const at = givens.findIndex((value, i) => value > 0 && Math.floor(i / 9) === Math.floor(cell / 9))
    if (at >= 0) return { cell, digit: givens[at]!, at }
  }
  throw new Error('초기 숫자가 없는 문제')
}

/** 칸을 눌러 고르고 숫자 키로 숫자를 놓는다. */
export async function putDigit(page: Page, cell: number, digit: number): Promise<void> {
  await cellAt(page, cell).click()
  await page.keyboard.press(`Digit${digit}`)
}

/** 남은 칸을 정답으로 채운다. leave칸은 남긴다. */
export async function solveBoard(
  page: Page,
  { solution }: Fixture,
  { leave = 0 }: { leave?: number } = {},
): Promise<number[]> {
  const labels = await boardLabels(page)
  const open = labels.flatMap((label, cell) => (label.includes('빈 칸') ? [cell] : []))
  const cells = leave ? open.slice(0, -leave) : open
  for (const cell of cells) await putDigit(page, cell, solution[cell]!)
  return leave ? open.slice(-leave) : []
}

/** 칸에서 그 숫자의 메모가 놓이는 자리를 누른다. */
export async function clickNote(page: Page, cell: number, digit: number): Promise<void> {
  const { width, height } = (await cellAt(page, cell).boundingBox())!
  const spot = [0.2, 0.5, 0.8]
  await cellAt(page, cell).click({
    position: { x: width * spot[(digit - 1) % 3]!, y: height * spot[Math.floor((digit - 1) / 3)]! },
  })
}

interface KeyInit {
  key: string
  code: string
  isComposing?: boolean
  repeat?: boolean
  modifierNumLock?: boolean
}

/** 브라우저가 만들 수 없는 키 상태(NumLock, 한글 입력기)를 흉내 낸다. */
export const dispatchKey = (page: Page, init: KeyInit): Promise<void> =>
  page.evaluate(options => {
    const target = document.activeElement ?? document.body
    target.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options }),
    )
  }, init)

export async function selectedCells(page: Page): Promise<number[]> {
  const flags = await board(page)
    .getByRole('gridcell')
    .evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-selected') === 'true'))
  return flags.flatMap((on, cell) => (on ? [cell] : []))
}

export async function dragCells(page: Page, from: number, to: number): Promise<void> {
  const center = async (cell: number): Promise<[number, number]> => {
    const rect = (await cellAt(page, cell).boundingBox())!
    return [rect.x + rect.width / 2, rect.y + rect.height / 2]
  }
  const [start, end] = [await center(from), await center(to)]
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(...end, { steps: 8 })
  await page.mouse.up()
}

/** 같은 행에 있는 빈칸 셋 이상. 드래그와 범위 선택에 쓴다. */
export function blankRow({ blanks }: Fixture): number[] {
  for (let r = 0; r < 9; r++) {
    const cells = blanks.filter(cell => rowOf(cell) === r)
    if (cells.length >= 3) return cells
  }
  throw new Error('빈칸이 셋 이상인 행이 없습니다')
}

/** 화면에 표시된 경과 시간(초) */
export async function shownSeconds(page: Page): Promise<number> {
  const text = await page.getByRole('timer', { name: '경과 시간' }).innerText()
  const parts = text.match(/\d+/g)!.map(Number)
  return parts.reduce((total, part) => total * 60 + part, 0)
}

export interface StoredGame {
  id: string
  status: string
  mode: string
  difficulty: Difficulty
  seed?: string
  elapsedMs: number
  revision: number
  values: string
  events: number
}

/** IndexedDB에 실제로 커밋된 판 */
export const storedGames = (page: Page): Promise<StoredGame[]> =>
  page.evaluate(async () => {
    const wait = <T>(request: IDBRequest<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const db = await wait(indexedDB.open('sonamu_sudoku_v1'))
    const tx = db.transaction(['games', 'events'])
    const games = await wait(tx.objectStore('games').getAll())
    const events = await wait(tx.objectStore('events').getAll())
    db.close()
    return games.map(game => ({
      id: game.id,
      status: game.status,
      mode: game.mode,
      difficulty: game.difficulty,
      seed: game.seed,
      elapsedMs: game.elapsedMs,
      revision: game.revision,
      values: game.snapshot.values,
      events: events.filter(event => event.gameId === game.id).length,
    }))
  })

/** 진행 중인 판에 입력 기록이 count개 저장될 때까지 기다린다. */
export const expectSavedEvents = (page: Page, count: number): Promise<void> =>
  expect
    .poll(async () => (await storedGames(page)).find(game => game.status === 'active')?.events)
    .toBe(count)
