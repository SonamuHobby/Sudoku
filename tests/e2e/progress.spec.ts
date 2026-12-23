import { expect, test } from '@playwright/test'
import { PEERS } from '../../src/engine/topology.ts'
import {
  boardLabels,
  button,
  cellAt,
  expectSavedEvents,
  home,
  putDigit,
  readPuzzle,
  resumeSaved,
  solveBoard,
  startGame,
  storedGames,
} from './helpers.ts'

const growth = (page: import('@playwright/test').Page) => page.getByRole('region', { name: '칭호' })

test('TC-E2E-19 같은 문제를 처음부터 풀고, 첫 숫자를 넣기 전에는 풀던 판이 남는다', async ({ page }) => {
  const { givens, blanks, solution } = await startGame(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  const before = await boardLabels(page)

  await button(page, '다시 시작').click()
  await button(page, '그대로 두기').click()
  expect(await boardLabels(page)).toEqual(before)

  await button(page, '다시 시작').click()
  await button(page, '같은 문제 처음부터').click()
  await expect(button(page, '같은 문제 처음부터')).toHaveCount(0)
  const again = await readPuzzle(page)
  expect(again.givens).toEqual(givens)
  expect(again.blanks).toEqual(blanks)

  // 아직 아무것도 넣지 않았으므로 홈으로 나가면 풀던 판으로 돌아갈 수 있다.
  await button(page, '홈').click()
  await resumeSaved(page).click()
  await expect.poll(() => boardLabels(page)).toEqual(before)

  await button(page, '다시 시작').click()
  await button(page, '같은 문제 처음부터').click()
  await expect(cellAt(page, blanks[0]!)).toHaveAccessibleName(/빈 칸/)
  await putDigit(page, blanks[1]!, solution[blanks[1]!]!)
  await expectSavedEvents(page, 1)
  expect((await storedGames(page)).map(game => game.status).sort()).toEqual(['abandoned', 'active'])
})

test('TC-E2E-19 같은 등급의 새 문제로 바꾸고, 숫자를 넣기 전에 또 바꿔도 된다', async ({ page }) => {
  const first = await startGame(page, '초급')
  await putDigit(page, first.blanks[0]!, first.solution[first.blanks[0]!]!)
  await expectSavedEvents(page, 1)
  const seen = [first.givens.join('')]
  for (let i = 0; i < 2; i++) {
    await button(page, '다시 시작').click()
    await button(page, '초급 새 문제').click()
    await expect(button(page, '초급 새 문제')).toHaveCount(0)
    seen.push((await readPuzzle(page)).givens.join(''))
  }
  expect(new Set(seen).size).toBe(3)
  const { blanks, solution } = await readPuzzle(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  expect((await storedGames(page)).map(game => game.status).sort()).toEqual(['abandoned', 'active'])
})

test('TC-E2E-20 플레이 중에 칭호와 남은 솔방울, 이 판으로 얻을 양이 보인다', async ({ page }) => {
  const fixture = await startGame(page, '초급')
  const { givens, blanks, solution } = fixture
  await expect(growth(page)).toContainText('씨앗')
  await expect(growth(page)).toContainText('뿌리까지 솔방울 30개')
  await expect(growth(page)).toContainText('이 판을 끝내면 솔방울 13개, 실수가 없으면 2개 더')

  // 스스로 찾는 판에서는 틀려도 이 줄이 달라지지 않아야 한다.
  const cell = blanks.find(one =>
    [1, 2, 3, 4, 5, 6, 7, 8, 9].some(
      d => d !== solution[one] && PEERS[one]!.every(peer => givens[peer] !== d),
    ),
  )!
  const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
    d => d !== solution[cell] && PEERS[cell]!.every(peer => givens[peer] !== d),
  )!
  const text = await growth(page).innerText()
  await putDigit(page, cell, wrong)
  expect(await growth(page).innerText()).toBe(text)
  await putDigit(page, cell, solution[cell]!)

  await solveBoard(page, fixture)
  await expect(page.getByText('솔방울 13개')).toBeVisible()
  await button(page, '홈').click()
  await expect(home(page)).toBeVisible()

  // 다음 판에서는 방금 얻은 만큼 줄어 있다.
  await button(page, '바로 알려 주기').click()
  await button(page, '시작').click()
  await expect(growth(page)).toContainText('뿌리까지 솔방울 17개')
  await expect(growth(page)).toContainText('이 판을 끝내면 솔방울 15개')
})

test('TC-E2E-20 이름을 정하면 칭호 앞에 나오고 다시 열어도 남는다', async ({ page }) => {
  await page.goto('/')
  await button(page, '설정').click()
  await page.getByRole('textbox', { name: '내 이름' }).fill('솔이')
  await page.getByRole('dialog', { name: '설정' }).getByRole('button', { name: '닫기' }).click()
  await expect(page.locator('.tally')).toContainText('솔이 님 씨앗')
  await page.reload()
  await expect(page.locator('.tally')).toContainText('솔이 님 씨앗')
  await button(page, '시작').click()
  await expect(growth(page)).toContainText('솔이 님 씨앗')
})

test('TC-E2E-19 숫자 크기를 바꾸면 보드에 바로 반영되고, 가장 커도 칸 안에 들어간다', async ({ page }) => {
  const { givens } = await startGame(page)
  const cell = givens.findIndex(Boolean)
  const size = () =>
    cellAt(page, cell).evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize))
  const sizes: number[] = []
  for (const name of ['작게', '보통', '크게']) {
    await button(page, '설정').click()
    await page.getByRole('radio', { name }).check({ force: true })
    await page.getByRole('dialog', { name: '설정' }).getByRole('button', { name: '닫기' }).click()
    sizes.push(await size())
  }
  expect(sizes[0]).toBeLessThan(sizes[1]!)
  expect(sizes[1]).toBeLessThan(sizes[2]!)
  expect(sizes[2]).toBeLessThan((await cellAt(page, cell).boundingBox())!.height * 0.8)
})
