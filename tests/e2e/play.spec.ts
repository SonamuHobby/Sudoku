import { expect, type Page, test } from '@playwright/test'
import { colOf, rowOf } from '../../src/engine/topology.ts'
import {
  board,
  button,
  cellAt,
  dispatchKey,
  openHome,
  expectCell,
  padKey,
  placedLabel,
  putDigit,
  readPuzzle,
  resumeSaved,
  selectedCells,
  shownSeconds,
  startGame,
  storedGames,
} from './helpers.ts'

const finished = (page: Page) =>
  page.getByRole('heading', { level: 1, name: /^중급 한 판을 .+ 풀었습니다$/ })

/** 가까운 쪽으로 돌아가는 이동 키. 보드 끝에서 반대편으로 이어진다. */
function route(from: number, to: number): string[] {
  const steps = (distance: number, back: string[], forward: string[]): string[] => {
    const d = ((distance % 9) + 9) % 9
    const [keys, count] = d > 4 ? [back, 9 - d] : [forward, d]
    return Array.from({ length: count }, (_, i) => keys[i % keys.length]!)
  }
  return [
    ...steps(rowOf(to) - rowOf(from), ['ArrowUp', 'KeyW'], ['ArrowDown', 'KeyS']),
    ...steps(colOf(to) - colOf(from), ['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']),
  ]
}

test('TC-E2E-01 키보드만으로 시작부터 완주까지', async ({ page }) => {
  await openHome(page)
  await button(page, '시작').focus()
  await page.keyboard.press('Enter')
  await expect(board(page)).toBeVisible()
  const { blanks, solution } = await readPuzzle(page)

  let [cursor] = await selectedCells(page)
  for (const [i, cell] of blanks.entries()) {
    for (const key of route(cursor!, cell)) await page.keyboard.press(key)
    cursor = cell
    const digit = solution[cell]!
    if (i % 2) await page.keyboard.press(`Digit${digit}`)
    else await dispatchKey(page, { key: String(digit), code: `Numpad${digit}` })
    if (i === 0) await expectCell(page, cell, placedLabel(cell, digit))
  }
  await expect(finished(page)).toBeVisible()
})

test('TC-E2E-01 마우스만으로 완주하고 홈으로 돌아간다', async ({ page }) => {
  const { blanks, solution } = await startGame(page)
  for (const cell of blanks) {
    await cellAt(page, cell).click()
    await padKey(page, solution[cell]!).click()
  }
  await expect(finished(page)).toBeVisible()
  expect(await storedGames(page)).toMatchObject([
    { status: 'completed', values: solution.join(''), events: blanks.length + 1 },
  ])

  await expect(button(page, '중급 한 판 더')).toBeVisible()
  await button(page, '홈').click()
  await expect(page.getByRole('heading', { level: 1, name: '소나무 스도쿠' })).toBeVisible()
  await expect(resumeSaved(page)).toHaveCount(0)
})

test('완주 화면에서 바로 다른 문제로 한 판 더 시작한다', async ({ page }) => {
  const { givens, blanks, solution } = await startGame(page)
  for (const cell of blanks) await putDigit(page, cell, solution[cell]!)
  await button(page, '중급 한 판 더').click()
  await expect(board(page)).toBeVisible()
  const next = await board(page)
    .getByRole('gridcell')
    .evaluateAll(cells =>
      cells.map(cell => Number(/고정 숫자 (\d)$/.exec(cell.getAttribute('aria-label')!)?.[1] ?? 0)),
    )
  expect(next).not.toEqual(givens)
})

test('TC-E2E-01 한글 입력 상태에서도 단축키가 동작한다', async ({ page }) => {
  await startGame(page)
  const memo = button(page, '메모')
  await expect(memo).toHaveAttribute('aria-pressed', 'false')
  await dispatchKey(page, { key: 'ㅜ', code: 'KeyN' })
  await expect(memo).toHaveAttribute('aria-pressed', 'true')

  const [before] = await selectedCells(page)
  await dispatchKey(page, { key: 'ㅇ', code: 'KeyD' })
  const right = rowOf(before!) * 9 + ((colOf(before!) + 1) % 9)
  expect(await selectedCells(page)).toEqual([right])

  // 조합 중인 키와 길게 누른 키는 모드를 바꾸지 않는다.
  await dispatchKey(page, { key: 'Process', code: 'KeyN', isComposing: true })
  await dispatchKey(page, { key: 'n', code: 'KeyN', repeat: true })
  await expect(memo).toHaveAttribute('aria-pressed', 'true')
})

test.describe('경과 시간', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install()
  })

  const expectAround = async (page: Page, seconds: number): Promise<void> => {
    await expect.poll(() => shownSeconds(page)).toBeGreaterThanOrEqual(seconds)
    expect(await shownSeconds(page)).toBeLessThanOrEqual(seconds + 8)
  }

  test('일시정지하면 시간이 멈추고 이어서 풀면 다시 흐른다', async ({ page }) => {
    await startGame(page)
    await page.clock.runFor(12_000)
    await expectAround(page, 12)
    await button(page, '일시정지').click()
    await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
    await page.clock.runFor(120_000)
    await button(page, '이어서 풀기').click()
    await expect(board(page)).toBeVisible()
    await expectAround(page, 12)
    await page.clock.runFor(30_000)
    await expectAround(page, 42)
  })

  test('창이 비활성이 되면 멈추고, P로 이어서 푼다', async ({ page }) => {
    await startGame(page)
    await page.clock.runFor(12_000)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
    await page.clock.runFor(120_000)
    await page.keyboard.press('KeyP')
    await expect(board(page)).toBeVisible()
    await expectAround(page, 12)
    await page.keyboard.press('KeyP')
    await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  })

  test('설정 창이 열려 있는 동안 멈춘다', async ({ page }) => {
    await startGame(page)
    await page.clock.runFor(12_000)
    await button(page, '설정').click()
    const dialog = page.getByRole('dialog', { name: '설정' })
    await expect(dialog).toBeVisible()
    await page.clock.runFor(120_000)
    await dialog.getByRole('button', { name: '닫기' }).click()
    await expect(dialog).toBeHidden()
    await expect(board(page)).toBeVisible()
    await expectAround(page, 12)
    await page.clock.runFor(30_000)
    await expectAround(page, 42)
  })
})
