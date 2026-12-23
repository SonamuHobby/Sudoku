import { expect, type Page, test } from '@playwright/test'
import {
  board,
  boardLabels,
  button,
  expectSavedEvents,
  home,
  openHome,
  putDigit,
  readPuzzle,
  resumeSaved,
  solveBoard,
  startGame,
  storedGames,
} from './helpers.ts'

const NOON = new Date('2026-12-23T12:00:00+09:00')
const daily = (page: Page) => page.getByRole('region', { name: /^도전/ })
const goHome = async (page: Page): Promise<void> => {
  await button(page, '홈').click()
  await expect(home(page)).toBeVisible()
}

test.use({ timezoneId: 'Asia/Seoul' })

test('TC-E2E-05 클래식과 오늘의 도전 두 가지를 오가도 세 판이 모두 남는다', async ({ page }) => {
  await page.clock.install({ time: NOON })
  const saved: string[][] = []
  const playOne = async (): Promise<void> => {
    const { blanks, solution } = await readPuzzle(page)
    await putDigit(page, blanks[saved.length]!, solution[blanks[saved.length]!]!)
    saved.push(await boardLabels(page))
    await goHome(page)
  }
  await startGame(page)
  await playOne()
  await daily(page).getByRole('button', { name: /상급/ }).click()
  await expect(board(page)).toBeVisible()
  await playOne()
  await daily(page).getByRole('button', { name: /초급/ }).click()
  await expect(board(page)).toBeVisible()
  await playOne()

  await page.reload()
  await expect(home(page)).toBeVisible()
  expect((await storedGames(page)).map(({ status, mode }) => `${mode} ${status}`).sort()).toEqual([
    'classic active',
    'daily active',
    'daily active',
  ])
  await resumeSaved(page).click()
  await expect.poll(() => boardLabels(page)).toEqual(saved[2])
  await goHome(page)
  await daily(page).getByRole('button', { name: /상급/ }).click()
  await expect.poll(() => boardLabels(page)).toEqual(saved[1])
  await goHome(page)
  await page.getByRole('button', { name: /^중급.*이어 풀기$/ }).click()
  await expect.poll(() => boardLabels(page)).toEqual(saved[0])
})

test('TC-E2E-05 오늘의 도전은 날짜가 같으면 언제 어디서 열어도 같은 문제다', async ({ browser }) => {
  const read = async (time: string): Promise<{ standard: number[]; easy: number[] }> => {
    const context = await browser.newContext({ timezoneId: 'Asia/Seoul', locale: 'ko-KR' })
    const page = await context.newPage()
    await page.clock.install({ time: new Date(time) })
    await openHome(page)
    await page.getByRole('button', { name: /^오늘의 도전/ }).first().click()
    const standard = (await readPuzzle(page)).givens
    await goHome(page)
    await daily(page).getByRole('button', { name: /초급/ }).click()
    const easy = (await readPuzzle(page)).givens
    await context.close()
    return { standard, easy }
  }
  const [morning, night, tomorrow] = await Promise.all([
    read('2026-12-23T00:10:00+09:00'),
    read('2026-12-23T23:50:00+09:00'),
    read('2026-12-24T00:10:00+09:00'),
  ])
  expect(night).toEqual(morning)
  expect(tomorrow.standard).not.toEqual(morning.standard)
  expect(tomorrow.easy).not.toEqual(morning.easy)
})

test('TC-E2E-05 지난 날짜를 달력에서 다시 풀어도 연속 기록은 늘지 않는다', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await openHome(page)
  await daily(page).getByRole('button', { name: /초급/ }).click()
  await expect(board(page)).toBeVisible()
  await solveBoard(page, await readPuzzle(page))
  await expect(page.getByRole('heading', { level: 1, name: /오늘의 도전 초급/ })).toBeVisible()
  await goHome(page)

  await button(page, '기록').click()
  await page.getByRole('tab', { name: '도전' }).click()
  const today = page.getByRole('button', { name: /^23\s?일/ })
  await expect(today).toBeVisible()
  await expect(today).toHaveAccessibleName(/초급/)

  await page.getByRole('button', { name: /^22\s?일/ }).click()
  await page.getByRole('button', { name: /초급.*풀기/ }).first().click()
  await expect(board(page)).toBeVisible()
  const past = await readPuzzle(page)
  await solveBoard(page, past)
  await expect(page.getByRole('heading', { level: 1, name: /12월 22일/ })).toBeVisible()
  const stored = await storedGames(page)
  expect(stored.filter(({ status }) => status === 'completed')).toHaveLength(2)
  expect(stored.map(({ seed }) => seed).sort()).toEqual([
    'v1:daily:classic:2026-12-22:easy:easy',
    'v1:daily:classic:2026-12-23:easy:easy',
  ])
})

test('오늘의 도전을 풀다가 자정이 지나도 풀던 판이 그대로 이어진다', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T23:58:00+09:00') })
  await openHome(page)
  await daily(page).getByRole('button', { name: /초급/ }).click()
  const { givens, blanks, solution } = await readPuzzle(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  await page.clock.runFor(5 * 60_000)
  await goHome(page)
  await expect(page.getByRole('heading', { name: /^도전.*24일/ })).toBeAttached()
  await resumeSaved(page).click()
  expect((await readPuzzle(page)).givens).toEqual(givens)
})

test('주간과 월간 도전을 홈에서 시작하고, 완주하면 도전 기록에 남는다', async ({ page }) => {
  await page.clock.install({ time: NOON })
  await openHome(page)
  const weekly = daily(page).getByRole('button', { name: /^주간 도전 전문가/ })
  const monthly = daily(page).getByRole('button', { name: /^월간 도전 마스터/ })
  await expect(weekly).toContainText('3일 남음')
  await expect(monthly).toContainText('8일 남음')

  await weekly.click()
  await expect(board(page)).toBeVisible()
  await solveBoard(page, await readPuzzle(page))
  await expect(page.getByRole('heading', { level: 1, name: /^주간 도전 전문가/ })).toBeVisible()
  await expect(button(page, '오늘의 도전 상급 풀기')).toBeVisible()
  await goHome(page)
  await expect(weekly).toContainText('다시 풀기')

  // 풀던 월간 도전은 다시 눌러도 같은 판이 이어진다.
  await monthly.click()
  const { blanks, solution } = await readPuzzle(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  const labels = await boardLabels(page)
  await goHome(page)
  await expect(resumeSaved(page)).toContainText('월간 도전 마스터')
  await resumeSaved(page).click()
  await expect.poll(() => boardLabels(page)).toEqual(labels)
  await goHome(page)
  expect((await storedGames(page)).map(({ mode, seed }) => `${mode} ${seed}`).sort()).toEqual([
    'monthly v1:daily:classic:2026-12-01:month:master',
    'weekly v1:daily:classic:2026-12-20:week:expert',
  ])

  await button(page, '기록').click()
  await page.getByRole('tab', { name: '도전' }).click()
  const calendar = page.getByRole('grid', { name: '도전 달력' })
  await expect(
    calendar.getByRole('gridcell', { name: '12월 20일~26일 주간 도전 완주' }),
  ).toBeVisible()
  await expect(
    calendar.getByRole('gridcell', { name: '12월 13일~19일 주간 도전 아직 풀지 않음' }),
  ).toBeVisible()
  await expect(page.getByRole('tabpanel')).toContainText('월간 도전은 아직 남아 있습니다.')
  await expect(page.getByRole('button', { name: /^주간, 전문가.*다시 풀기$/ })).toBeVisible()

  // 지난주의 주간 도전도 풀 수 있다.
  await page.getByRole('button', { name: /^16\s?일/ }).click()
  await page.getByRole('button', { name: /^주간, 전문가.*13일~19일.*풀기$/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: /12월 13일~19일 주간 도전 전문가/ }),
  ).toBeVisible()
})
