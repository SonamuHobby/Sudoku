import { expect, type Page, test } from '@playwright/test'
import { legalCandidates } from '../../src/engine/board.ts'
import { createState, nextStep } from '../../src/engine/logicalSolver.ts'
import {
  board,
  boardLabels,
  button,
  type Fixture,
  home,
  openHome,
  putDigit,
  solveBoard,
  startGame,
  storedGames,
} from './helpers.ts'

const result = (page: Page) => page.getByRole('heading', { level: 1, name: /에 풀었습니다$/ })

/** 사람이 풀듯 쉬운 수부터 놓고, 후보를 지워야 하는 곳마다 minutes분씩 머문다. */
async function solveSlowly(page: Page, { givens, solution }: Fixture, minutes: number): Promise<number> {
  const state = createState(givens)
  let stops = 0
  while (state.values.includes(0)) {
    const step = nextStep(state)!
    if (!step.place) {
      // 옹이를 지나는 동안 화면은 아무것도 알리지 않는다.
      stops++
      await page.clock.runFor(minutes * 60_000)
      await expect(page.locator('.notice')).toHaveCount(0)
      const cell = state.values.findIndex(value => !value)
      state.values[cell] = solution[cell]!
    } else {
      state.values[step.place.cell] = step.place.digit
      await page.clock.runFor(1500)
    }
    const cell = state.values.findIndex((value, i) => value && !givens[i] && !placed.has(i))
    placed.add(cell)
    await putDigit(page, cell, state.values[cell]!)
    state.cands = legalCandidates(state.values)
  }
  placed.clear()
  return stops
}
const placed = new Set<number>()

test('TC-E2E-15 오래 머문 곳이 나이테의 옹이가 되고, 같은 내용을 글로도 적는다', async ({ page }) => {
  await page.clock.install()
  const fixture = await startGame(page, '상급')
  const stops = await solveSlowly(page, fixture, 2)
  expect(stops).toBeGreaterThan(0)
  await page.clock.runFor(5000)
  await expect(result(page)).toBeVisible()
  await expect(result(page)).toBeFocused()

  const listed = page.locator('.knots li')
  const badges = await listed.count()
  expect(badges).toBeGreaterThan(0)
  expect(await page.locator('.knot-number').allTextContents()).toEqual(
    Array.from({ length: badges }, (_, i) => String(i + 1)),
  )
  await expect(listed.first()).toContainText('분')
  await expect(listed.first()).toContainText(/\d행 \d열에 \d[을를] 놓으면서 풀렸습니다/)
  const seals = page.getByRole('list', { name: '도장' }).getByRole('listitem')
  await expect(seals).toHaveCount(3)
  await expect(seals.nth(0)).toContainText('힌트 없이')
  await expect(seals.nth(1)).toContainText('실수 없이')
  await expect(seals.nth(2)).toContainText('3판 더')
})

test('TC-E2E-15 남은 칸을 한 번에 마무리하고, 그리는 동안 아무 키나 누르면 바로 완성된다', async ({
  page,
}) => {
  const fixture = await startGame(page, '초급')
  const left = await solveBoard(page, fixture, { leave: 5 })
  await button(page, `남은 ${left.length}칸 한 번에 마무리`).click()
  await expect(result(page)).toBeVisible()
  const face = page.locator('main.result')
  await expect(face).not.toHaveClass(/drawn/)
  await page.keyboard.press('Shift')
  await expect(face).toHaveClass(/drawn/)
  expect((await storedGames(page))[0]).toMatchObject({
    status: 'completed',
    values: fixture.solution.join(''),
  })
  await expect(button(page, '초급 한 판 더')).toBeVisible()
})

test('TC-E2E-15 틀린 칸이 있어도 마무리 단추는 똑같이 나오고, 누르면 어디인지 말하지 않고 알린다', async ({
  page,
}) => {
  const { blanks, solution, givens } = await startGame(page, '초급')
  const target = blanks[0]!
  const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(digit => digit !== solution[target])!
  await putDigit(page, target, wrong)
  await solveBoard(page, { blanks, solution, givens }, { leave: 4 })
  const before = await boardLabels(page)
  await button(page, '남은 4칸 한 번에 마무리').click()
  await expect(page.locator('.notice')).toBeVisible()
  await expect(result(page)).toBeHidden()
  expect(await boardLabels(page)).toEqual(before)
})

test('TC-E2E-11 취소한 수도 내 기록에 남고, 복기해도 기록은 바뀌지 않는다', async ({ page }) => {
  const fixture = await startGame(page, '초급')
  const { blanks, solution } = fixture
  const cell = blanks[0]!
  const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(digit => digit !== solution[cell])!
  await putDigit(page, cell, wrong)
  await button(page, '되돌리기').click()
  await solveBoard(page, fixture)
  await expect(result(page)).toBeVisible()
  const read = () =>
    page.evaluate(async () => {
      const open = indexedDB.open('sonamu_sudoku_v1')
      const db = await new Promise<IDBDatabase>(done => (open.onsuccess = () => done(open.result)))
      const names = ['games', 'events', 'achievements']
      const tx = db.transaction(names)
      const all = await Promise.all(
        names.map(
          name =>
            new Promise(done => {
              const request = tx.objectStore(name).getAll()
              request.onsuccess = () => done(request.result)
            }),
        ),
      )
      db.close()
      return JSON.stringify(all)
    })
  const before = await read()

  await button(page, '풀이 다시 보기').click()
  const next = button(page, '다음')
  const text = page.locator('.player-text')
  await next.click()
  await expect(text).toContainText(String(wrong))
  await next.click()
  await expect(text).toContainText('되돌')
  const order = page.getByRole('slider', { name: '풀이 순서' })
  // 놓은 수, 되돌리기, 정답 입력, 완주 확인까지 모두 남는다.
  expect(Number(await order.getAttribute('max'))).toBeGreaterThanOrEqual(blanks.length + 2)
  await order.press('End')
  await expect(next).toHaveAttribute('aria-disabled', 'true')

  await page.getByRole('tab', { name: '추천 풀이' }).click()
  await expect(page.getByRole('slider', { name: '풀이 순서' })).toHaveAttribute(
    'max',
    String(blanks.length),
  )
  await next.click()
  await expect(text).not.toHaveText('처음 받은 문제입니다.')
  expect(await read()).toBe(before)
})

test('나이테를 눌러도 화면을 가르는 테두리가 생기지 않고, Tab으로 가면 옆의 글에 초점을 표시한다', async ({
  page,
}) => {
  await solveBoard(page, await startGame(page, '초급'))
  await expect(result(page)).toBeVisible()
  await openHome(page)
  const outline = (selector: string) =>
    page.locator(selector).evaluate(element => getComputedStyle(element).outlineStyle)
  const tree = page.getByRole('slider', { name: '나이테에서 판 고르기' })

  await tree.click()
  await expect(tree).toBeFocused()
  expect(await outline('.tree')).toBe('none')
  expect(await outline('.tally')).toBe('none')

  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(tree).toBeFocused()
  expect(await outline('.tree')).toBe('none')
  expect(await outline('.tally')).toBe('solid')

  await button(page, '기록').click()
  await tree.click()
  await expect(tree).toBeFocused()
  expect(await outline('.tree')).toBe('none')
})

test('완주한 판은 홈의 나무와 기록에 남고, 기록에서 다시 볼 수 있다', async ({ page }) => {
  await solveBoard(page, await startGame(page, '초급'))
  await expect(result(page)).toBeVisible()
  await button(page, '홈').click()
  await expect(home(page)).toBeVisible()
  await openHome(page)
  await expect(page.locator('.log')).toContainText(/1/)
  await button(page, '기록').click()
  for (const tab of ['도전', '통계', '칭호·업적', '나이테']) {
    await page.getByRole('tab', { name: tab }).click()
    await expect(page.getByRole('tabpanel')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
  await page.getByRole('tab', { name: '통계' }).click()
  await expect(page.getByRole('table', { name: '클래식' })).toContainText('1판')
  await page.getByRole('tab', { name: '칭호·업적' }).click()
  await expect(page.getByRole('tabpanel')).toContainText('첫 번째 한 판')
})

test('TC-E2E-17 완주하면 솔방울을 얻고, 다음 칭호까지 남은 양이 완주 화면과 홈과 기록에 같게 보인다', async ({
  page,
}) => {
  // 네 판을 끝까지 푼다.
  test.setTimeout(90_000)
  await openHome(page)
  const tally = page.locator('.tally')
  await expect(tally).toContainText('씨앗')
  await expect(tally).toContainText('다음 칭호 뿌리까지 솔방울 30개')

  // 초급을 힌트와 실수 없이 풀면 10 + 3 + 2개다.
  await solveBoard(page, await startGame(page, '초급'))
  const gain = page.locator('.cone-gain')
  await expect(gain).toContainText('솔방울 15개를 얻었습니다')
  await expect(gain).toContainText('다음 칭호 뿌리까지 솔방울 15개. 초급 두 판이면 닿습니다.')
  await expect(gain).not.toContainText('새 칭호')
  await button(page, '홈').click()
  await expect(tally).toContainText('다음 칭호 뿌리까지 솔방울 15개')
  await expect(tally).toContainText('초급 두 판이면 닿습니다.')

  // 중급은 20 + 6 + 4개라서 모두 45개가 되고 칭호가 바뀐다.
  await solveBoard(page, await startGame(page, '중급'))
  await expect(gain).toContainText('새 칭호, 뿌리')
  await expect(gain).toContainText('솔방울 30개를 얻었습니다')
  await expect(gain).toContainText('다음 칭호 새싹까지 솔방울 55개. 중급 세 판이면 닿습니다.')
  await button(page, '홈').click()
  await expect(tally).toContainText('뿌리')
  await expect(tally).toContainText('올해 완주한 2판')

  await tally.getByRole('button').click()
  await expect(page.getByRole('tab', { name: '칭호·업적' })).toHaveAttribute('aria-selected', 'true')
  const titles = page.getByRole('region', { name: /^칭호/ })
  await expect(titles.getByRole('listitem')).toHaveCount(12)
  await expect(titles.locator('[aria-current=step]')).toContainText('뿌리')
  await expect(titles).toContainText('솔방울 45개')

  // 답을 아는 문제를 되풀이해도 늘지 않는다.
  await button(page, '홈').click()
  const again = await startGame(page, '초급')
  await solveBoard(page, again)
  await expect(gain).toContainText('솔방울 15개를 얻었습니다')
  await button(page, '같은 문제 다시').click()
  await expect(board(page)).toBeVisible()
  await solveBoard(page, again)
  await expect(gain).toContainText('전에 푼 문제라 솔방울은 그대로입니다')
})

test('통계 위의 카드는 마지막에 푼 등급부터 보여 주고, 등급을 바꿀 수 있다', async ({ page }) => {
  await solveBoard(page, await startGame(page, '중급'))
  await expect(result(page)).toBeVisible()
  await solveBoard(page, await startGame(page, '초급'))
  await expect(result(page)).toBeVisible()
  await button(page, '홈').click()
  await button(page, '기록').click()
  await page.getByRole('tab', { name: '통계' }).click()

  const cards = page.getByRole('region', { name: '한눈에 보기' })
  const grade = (name: string) => cards.getByRole('button', { name, exact: true })
  await expect(cards.getByRole('listitem')).toHaveCount(5)
  await expect(cards.getByRole('group', { name: '난이도' }).getByRole('button')).toHaveCount(2)
  await expect(grade('초급')).toHaveAttribute('aria-pressed', 'true')
  await expect(cards.getByRole('listitem').first()).toContainText('최근 7일 동안 1판 늘었습니다.')
  // 비교할 이전 판이 없으면 시간의 변화는 그리지 않는다.
  await expect(cards.getByRole('listitem').nth(3).locator('.change')).toHaveCount(0)
  await grade('중급').click()
  await expect(grade('중급')).toHaveAttribute('aria-pressed', 'true')
  await expect(cards.getByRole('listitem').first()).toContainText('1판')
})
