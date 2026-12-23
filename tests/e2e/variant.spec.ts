import { expect, type Page, test } from '@playwright/test'
import { conflictCells } from '../../src/engine/board.ts'
import { rulesFor, type Rules } from '../../src/engine/topology.ts'
import type { VariantPayload } from '../../src/engine/types.ts'
import {
  board,
  boardLabels,
  button,
  cellAt,
  expectSavedEvents,
  type Fixture,
  home,
  openHome,
  putDigit,
  readPuzzle,
  resumeSaved,
  solveBoard,
  storedGames,
} from './helpers.ts'

type Kind = VariantPayload['kind']
const NAMES: Record<Kind, string> = { diagonal: '대각선', killer: '킬러' }
/** 생성이 상한까지 갔다가 내장 문제로 바뀌는 때까지 기다린다. */
const READY_MS = 20_000

async function startVariant(page: Page, kind: Kind, grade = '중급'): Promise<void> {
  await page.getByRole('group', { name: '종류' }).getByRole('button', { name: NAMES[kind] }).click()
  await page.getByRole('group', { name: '난이도' }).getByRole('button', { name: grade }).click()
  await button(page, '시작').click()
  await expect(board(page)).toBeVisible({ timeout: READY_MS })
}

/** 케이지는 화면에서 읽기 어려우므로 저장된 규칙을 쓴다. 메모 하나를 적어 저장하게 한다. */
async function readVariant(page: Page): Promise<{ rules: Rules; fixture: Fixture }> {
  await page.getByRole('gridcell', { name: /빈 칸/ }).first().click()
  await page.keyboard.press('Shift+Digit1')
  await expectSavedEvents(page, 1)
  const variant = await page.evaluate(async () => {
    const wait = <T>(request: IDBRequest<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const db = await wait(indexedDB.open('sonamu_sudoku_v1'))
    const games = await wait(db.transaction('games').objectStore('games').getAll())
    db.close()
    return games.find(game => game.status === 'active').variant
  })
  const rules = rulesFor(variant)
  return { rules, fixture: await readPuzzle(page, rules) }
}

for (const kind of ['diagonal', 'killer'] as const) {
  test(`TC-E2E-14 ${NAMES[kind]} 판을 시작해 힌트를 받고, 이어서 끝까지 풀어 기록이 따로 남는다`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await openHome(page)
    await startVariant(page, kind)
    const { rules, fixture } = await readVariant(page)
    expect(rules.kind).toBe(kind)

    // 규칙이 그림과 칸 이름에 모두 나온다.
    const cage = rules.cages[0]
    if (cage) {
      await expect(page.locator('.cage')).toHaveCount(rules.cages.length)
      await cellAt(page, cage.cells[0]!).click()
      const text = `${cage.cells.length}칸의 합 ${cage.sum}`
      await expect(cellAt(page, cage.cells[0]!)).toHaveAccessibleName(new RegExp(`, ${text}, `))
      await expect(page.getByRole('region', { name: '합 조합' })).toContainText(text)
    } else {
      await expect(page.getByRole('gridcell', { name: /, 대각선, / })).toHaveCount(17)
    }

    // 힌트를 끝까지 따라가면 그 수가 정답과 어긋나지 않는다.
    await button(page, '힌트').click()
    await button(page, '근거 보기').click()
    await button(page, '설명 보기').click()
    await page.getByRole('button', { name: /^대신 (지우기|놓기)$/ }).click()
    await expect(page.getByRole('group', { name: '힌트 단계' })).toHaveCount(0)
    await button(page, '홈').click()
    await expect(home(page)).toBeVisible()
    await page.reload()
    await expect(resumeSaved(page)).toContainText(NAMES[kind])
    await resumeSaved(page).click()
    await expect(board(page)).toBeVisible()

    await solveBoard(page, fixture)
    await expect(
      page.getByRole('heading', { level: 1, name: new RegExp(`${NAMES[kind]} 중급.*풀었습니다`) }),
    ).toBeVisible({ timeout: 10_000 })
    const [stored, ...others] = await storedGames(page)
    expect(others).toEqual([])
    expect(stored).toMatchObject({ mode: kind, status: 'completed', values: fixture.solution.join('') })

    // 클래식 기록과 섞이지 않는다.
    await button(page, '홈').click()
    await button(page, '기록').click()
    await page.getByRole('tab', { name: '통계' }).click()
    await expect(page.getByRole('table', { name: NAMES[kind] })).toBeVisible()
    await expect(page.getByRole('table')).toHaveCount(1)
  })
}

test('TC-E2E-14 대각선에서 겹친 숫자를 행·열·박스와 똑같이 충돌로 알린다', async ({ page }) => {
  await openHome(page)
  await startVariant(page, 'diagonal', '초급')
  const { rules, fixture } = await readVariant(page)
  // 대각선으로만 만나는 빈칸 두 곳
  const pair = rules.units.slice(27).flatMap(unit => {
    const open = unit.filter(cell => !fixture.givens[cell])
    return open.flatMap((a, i) => open.slice(i + 1).map(b => [a, b] as const))
  })
  const found = pair.flatMap(([a, b]) =>
    [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(digit => {
      const values = [...fixture.givens]
      values[a] = values[b] = digit
      const bad = conflictCells(values, rules)
      return bad.size === 2 && bad.has(a) && bad.has(b) ? [[a, b, digit] as const] : []
    }),
  )[0]!
  const [a, b, digit] = found
  await putDigit(page, a, digit)
  await putDigit(page, b, digit)
  const labels = await boardLabels(page)
  expect(labels.flatMap((label, cell) => (label.includes('규칙 충돌') ? [cell] : []))).toEqual([a, b])
})

test('TC-E2E-14 합 조합은 놓은 숫자가 맞는지 알려 주지 않는다', async ({ page }) => {
  await openHome(page)
  await startVariant(page, 'killer', '중급')
  const { rules, fixture } = await readVariant(page)
  const { cells, sum } = rules.cages.find(({ cells }) => cells.length === 2)!
  const [first, second] = cells as [number, number]
  // 합은 만들 수 있지만 정답이 아닌 숫자
  const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
    digit =>
      digit !== fixture.solution[first] && sum - digit > 0 && sum - digit < 10 && sum !== digit * 2,
  )!
  await cellAt(page, first).click()
  const helper = page.getByRole('region', { name: '합 조합' })
  await putDigit(page, first, wrong)
  await expect(helper.getByRole('listitem')).toHaveText([[wrong, sum - wrong].sort().join('')])
  await expect(page.locator('.notice')).toHaveCount(0)
  expect(fixture.givens[second]).toBe(0)
})
