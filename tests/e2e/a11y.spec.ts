import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import {
  board,
  button,
  cellAt,
  clashIn,
  expectCell,
  givenLabel,
  openHome,
  placedLabel,
  putDigit,
  selectedCells,
  solveBoard,
  startGame,
} from './helpers.ts'

async function expectNoSerious(page: Page, state: string): Promise<void> {
  // 보이는 글자가 이름에 들어 있어야 한다는 규칙은 음성 명령으로 버튼을 부를 때 필요하다.
  // 메모 1, 3이 있는 칸은 "13"이 아니라 docs/04 5.2의 "메모 1, 3"으로 읽혀야 하므로 보드만 제외한다.
  const NAME_RULE = 'label-content-name-mismatch'
  const results = [
    await new AxeBuilder({ page }).disableRules(NAME_RULE).analyze(),
    await new AxeBuilder({ page }).withRules(NAME_RULE).exclude('[role=grid]').analyze(),
  ]
  const serious = results
    .flatMap(({ violations }) => violations)
    .filter(({ impact }) => impact === 'critical' || impact === 'serious')
    .map(({ id, nodes }) => `${id}: ${nodes.slice(0, 3).map(node => node.html.slice(0, 160)).join(' | ')}`)
  // 한 화면에서 걸려도 나머지 화면을 마저 검사한다.
  expect.soft(serious, state).toEqual([])
}

test('TC-E2E-08 홈, 플레이, 메모, 충돌, 일시정지, 설정에 심각한 접근성 문제가 없다', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await openHome(page)
  await expect(button(page, '시작')).toBeVisible()
  await expectNoSerious(page, '첫 실행 홈')
  const fixture = await startGame(page)
  const { blanks, solution } = fixture
  await expectNoSerious(page, '플레이')

  await button(page, '메모 채우기').click()
  await expectNoSerious(page, '메모')
  await cellAt(page, blanks[3]!).click({ button: 'right' })
  await expect(page.getByRole('dialog', { name: /열에 숫자 넣기$/ })).toBeVisible()
  await expectNoSerious(page, '칸 옆 숫자판')
  await page.keyboard.press('Escape')
  await button(page, '마법봉').click()
  await expect(page.locator('.notice .primary')).toBeVisible()
  await expectNoSerious(page, '마법봉')
  await page.keyboard.press('Escape')
  const { cell, digit: clash, at: clashAt } = clashIn(fixture)
  await putDigit(page, cell, clash)
  await expectCell(page, cell, placedLabel(cell, clash, true))
  await expect(cellAt(page, cell)).toHaveAttribute('aria-invalid', 'true')
  // 고른 칸과 같은 줄에 있어도 충돌한 칸의 바탕이 옅은 강조에 덮이지 않는다.
  const colorOf = (at: number) => cellAt(page, at).evaluate(node => getComputedStyle(node).backgroundColor)
  expect(await colorOf(clashAt)).toBe(await colorOf(cell))
  await expectNoSerious(page, '충돌')
  await putDigit(page, cell, solution[cell]!)
  await expectNoSerious(page, '같은 숫자 강조')

  await button(page, '일시정지').click()
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  await expectNoSerious(page, '일시정지')
  await button(page, '이어서 풀기').click()
  await button(page, '설정').click()
  await expect(page.getByRole('dialog', { name: '설정' })).toBeVisible()
  await expectNoSerious(page, '설정')
  await page.keyboard.press('Escape')
  await button(page, '홈').click()
  await expect(button(page, '시작')).toBeVisible()
  await expectNoSerious(page, '진행 중인 판이 있는 홈')
})

test('TC-E2E-08 힌트, 기록, 복기, 숲길, 도감, 연습, 문제 가져오기에 심각한 접근성 문제가 없다', async ({
  page,
}) => {
  // 화면 열두 곳을 차례로 검사한다.
  test.setTimeout(120_000)
  await solveBoard(page, await startGame(page, '초급'))
  await button(page, '풀이 다시 보기').click()
  await button(page, '다음').click()
  await expectNoSerious(page, '복기')
  await page.getByRole('tab', { name: '추천 풀이' }).click()
  await button(page, '다음').click()
  await expectNoSerious(page, '추천 풀이')

  await startGame(page, '중급')
  for (const name of ['1 구역', '2 근거', '3 설명']) {
    await page.keyboard.press('KeyH')
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
  }
  await expectNoSerious(page, '힌트')

  await openHome(page)
  await button(page, '기록').click()
  for (const tab of ['나이테', '도전', '통계', '칭호·업적']) {
    await page.getByRole('tab', { name: tab }).click()
    await expect(page.getByRole('tabpanel')).not.toBeEmpty()
    await expectNoSerious(page, `기록 ${tab}`)
  }
  await openHome(page)
  await page.getByRole('button', { name: /^숲길/ }).click()
  await expect(page.getByRole('navigation', { name: '숲길 정거장' })).toBeVisible()
  await expectNoSerious(page, '숲길')
  await button(page, '기법 도감').click()
  await expect(page.getByRole('heading', { level: 1, name: '기법 도감' })).toBeVisible()
  await expectNoSerious(page, '도감')
  await page.getByRole('button', { name: /^X-윙/ }).click()
  await expectNoSerious(page, '도감 한 기법')
  await button(page, '한 수 연습').click()
  await expect(page.getByRole('application')).toBeVisible()
  await expectNoSerious(page, '연습')
  await openHome(page)
  await button(page, '문제 가져오기').click()
  await expect(button(page, '문제 확인')).toBeVisible()
  await expectNoSerious(page, '문제 가져오기')
})

test('TC-E2E-08 완주 화면에 심각한 접근성 문제가 없다', async ({ page }) => {
  const { blanks, solution } = await startGame(page, '초급')
  for (const cell of blanks) await putDigit(page, cell, solution[cell]!)
  await expect(page.getByRole('heading', { level: 1, name: /^초급 한 판을/ })).toBeVisible()
  await expect(button(page, '홈')).toBeVisible()
  await expectNoSerious(page, '완주')
})

test('TC-E2E-08 보드의 Tab 진입점은 하나이고 방향키는 반대편으로 이어진다', async ({ page }) => {
  const { givens } = await startGame(page)
  await expect(board(page).getByRole('row')).toHaveCount(9)
  await expect(board(page).getByRole('gridcell')).toHaveCount(81)
  await expect(board(page).locator('[tabindex="0"]')).toHaveCount(1)
  for (const [i, value] of givens.entries()) if (value) await expectCell(page, i, givenLabel(i, value))

  await cellAt(page, 0).click()
  await expect(cellAt(page, 0)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  expect(await selectedCells(page)).toEqual([72])
  await expect(cellAt(page, 72)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  expect(await selectedCells(page)).toEqual([80])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  expect(await selectedCells(page)).toEqual([0])
  await expect(board(page).locator('[tabindex="0"]')).toHaveCount(1)

  // Tab 한 번이면 보드를 벗어나고, 돌아오면 같은 칸이다.
  await page.keyboard.press('Tab')
  expect(await board(page).evaluate(grid => grid.contains(document.activeElement))).toBe(false)
  await page.keyboard.press('Shift+Tab')
  await expect(cellAt(page, 0)).toBeFocused()
})

test('TC-E2E-08 설정을 닫으면 설정 버튼으로 포커스가 돌아온다', async ({ page }) => {
  await startGame(page)
  const dialog = page.getByRole('dialog', { name: '설정' })
  await button(page, '설정').focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  // Escape는 설정만 닫고 일시정지로 이어지지 않는다.
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeHidden()
  await expect(button(page, '설정')).toBeFocused()
})

test('TC-E2E-08 일시정지하면 보드 숫자가 화면과 접근성 트리에서 사라진다', async ({ page }) => {
  const { givens } = await startGame(page)
  const cursor = await selectedCells(page)
  await button(page, '일시정지').click()
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  await expect(page.getByRole('gridcell')).toHaveCount(0)
  expect(await page.locator('body').ariaSnapshot()).not.toContain('고정 숫자')
  // 해결 단서가 되는 숫자가 다른 요소에도 남지 않는다.
  const text = await page.locator('main').innerText()
  expect(text.replace(/\s/g, '')).not.toContain(givens.filter(Boolean).join('').slice(0, 9))
  await button(page, '이어서 풀기').click()
  await expect(page.getByRole('gridcell')).toHaveCount(81)
  expect(await selectedCells(page)).toEqual(cursor)
  await expect(cellAt(page, cursor[0]!)).toBeFocused()
})

test('TC-E2E-08 모션 축소를 켜면 움직임이 바로 끝난다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const longest = (): Promise<number> =>
    page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll('*')].flatMap(element => {
          const style = getComputedStyle(element)
          return [style.animationDuration, style.transitionDuration, style.animationDelay]
            .join(',')
            .split(',')
            .map(value => Number.parseFloat(value) * (value.trim().endsWith('ms') ? 1 : 1000))
        }),
      ),
    )
  await page.goto('/')
  await expect(button(page, '시작')).toBeVisible()
  expect(await longest()).toBeLessThanOrEqual(1)
  const { blanks, solution } = await startGame(page, '초급')
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  expect(await longest()).toBeLessThanOrEqual(1)
  for (const cell of blanks.slice(1)) await putDigit(page, cell, solution[cell]!)
  await expect(page.getByRole('heading', { level: 1, name: /^초급 한 판을/ })).toBeVisible()
  expect(await longest()).toBeLessThanOrEqual(1)
})
