import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import {
  board,
  boardLabels,
  button,
  cellAt,
  clashIn,
  expectSavedEvents,
  openHome,
  putDigit,
  resumeSaved,
  solveBoard,
  startGame,
} from './helpers.ts'

const dialog = (page: Page) => page.getByRole('dialog', { name: '설정' })

async function inSettings(page: Page, change: () => Promise<void>): Promise<void> {
  await button(page, '설정').click()
  await expect(dialog(page)).toBeVisible()
  await change()
  await dialog(page).getByRole('button', { name: '닫기' }).click()
  await expect(dialog(page)).toBeHidden()
}

const contrast = async (page: Page, state: string): Promise<void> => {
  const { violations } = await new AxeBuilder({ page }).withRules('color-contrast').analyze()
  const found = violations.flatMap(({ nodes }) =>
    nodes.map(node => `${node.target.join(' ')} ${node.any[0]?.message ?? ''}`),
  )
  expect.soft(found, state).toEqual([])
}

for (const theme of ['솔', '종이', '맑음', '노을', '바다', '벚꽃', '밤', '고대비']) {
  test(`TC-E2E-06 ${theme} 테마에서 값, 메모, 힌트가 그대로이고 글자가 또렷하다`, async ({ page }) => {
    const fixture = await startGame(page, '초급')
    const { blanks, solution } = fixture
    await button(page, '메모 채우기').click()
    const { cell, digit: clash } = clashIn(fixture)
    const other = blanks.find(blank => blank !== cell)!
    await putDigit(page, cell, clash)
    await putDigit(page, other, solution[other]!)
    await page.keyboard.press('KeyH')
    const hint = page.locator('.notice')
    await expect(hint.getByRole('group', { name: '힌트 단계' })).toBeVisible()
    const [labels, text] = [await boardLabels(page), await hint.innerText()]

    await inSettings(page, async () => {
      // 라디오 단추는 그림으로 대신 그리므로 이름표를 누른다.
      await dialog(page).locator('label.theme', { hasText: theme }).click()
      await expect(dialog(page).getByRole('radio', { name: theme })).toBeChecked()
      await contrast(page, `${theme} 설정`)
    })
    // 설정 창이 닫힌 직후에는 보드 크기를 다시 재느라 칸이 잠깐 없을 수 있다.
    await expect.poll(() => boardLabels(page)).toEqual(labels)
    expect(await hint.innerText()).toBe(text)
    await contrast(page, `${theme} 플레이와 힌트`)
    await page.keyboard.press('Escape')
    await cellAt(page, other).click()
    await contrast(page, `${theme} 충돌과 같은 숫자`)
    await button(page, '일시정지').click()
    await contrast(page, `${theme} 일시정지`)
    await button(page, '이어서 풀기').click()

    // 완주할 때까지 같은 테마이고, 다시 열어도 유지된다.
    await putDigit(page, cell, solution[cell]!)
    await expectSavedEvents(page, 5)
    await page.reload()
    await contrast(page, `${theme} 홈`)
    await resumeSaved(page).click()
    await expect(board(page)).toBeVisible()
    await solveBoard(page, fixture)
    await expect(page.getByRole('heading', { level: 1, name: /^초급 한 판을/ })).toBeVisible()
    await page.keyboard.press('Shift')
    await contrast(page, `${theme} 완주`)
  })
}

test('TC-E2E-06 플레이 방식 세 가지와 집중 모드, 시간 숨기기가 바로 적용된다', async ({ page }) => {
  await startGame(page, '초급')
  const timer = page.getByRole('timer', { name: '경과 시간' })
  const settled = async (): Promise<string[]> => {
    const boxes = dialog(page).getByRole('checkbox')
    return boxes.evaluateAll(list =>
      list.flatMap(box => ((box as HTMLInputElement).checked ? [box.id.split('-').at(-1)!] : [])),
    )
  }
  const seen: string[][] = []
  for (const index of [0, 1, 2]) {
    await inSettings(page, async () => {
      await dialog(page).locator('label.preset').nth(index).click()
      seen.push(await settled())
    })
  }
  expect(seen).toHaveLength(3)
  expect(new Set(seen.map(String)).size).toBe(3)

  await expect(timer).toBeVisible()
  await inSettings(page, () => dialog(page).getByRole('checkbox', { name: '시간 표시' }).uncheck())
  await expect(timer).toBeHidden()
  await inSettings(page, () => dialog(page).getByRole('checkbox', { name: '시간 표시' }).check())

  await button(page, '집중').click()
  await expect(button(page, '설정')).toBeHidden()
  await expect(timer).toBeHidden()
  await expect(button(page, '일시정지')).toBeVisible()
  await expect(board(page)).toBeVisible()
  await button(page, '집중 모드 끄기').click()
  await expect(button(page, '설정')).toBeVisible()
  await expect(timer).toBeVisible()
})

test('기기가 어두운 화면이면 밤 테마를 한 번만 권하고, 묻지 않고 바꾸지는 않는다', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openHome(page)
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'pine')
  await button(page, '밤 테마로 바꾸기').click()
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'night')
  // 다시 열 때 기본 색이 먼저 보였다가 바뀌지 않는다.
  await page.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { seenThemes: seen })
    new MutationObserver(() => {
      const theme = document.body?.dataset.theme
      if (theme) seen.push(theme)
    }).observe(document, { subtree: true, childList: true, attributes: true })
  })
  await page.reload()
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'night')
  await expect(button(page, '시작')).toBeVisible()
  const seen = await page.evaluate(() => (window as unknown as { seenThemes: string[] }).seenThemes)
  expect([...new Set(seen)]).toEqual(['night'])
  await inSettings(page, () => dialog(page).locator('label.theme', { hasText: '솔' }).click())
  await page.reload()
  await expect(button(page, '시작')).toBeVisible()
  await expect(button(page, '밤 테마로 바꾸기')).toHaveCount(0)
})

test('TC-E2E-10 연출이 도는 동안에도 입력을 모두 받고, 완주까지 오류가 없다', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  const { blanks, solution } = await startGame(page, '초급')
  // 사람이 낼 수 없는 속도로 이어서 넣는다. 유닛 완성과 물결이 여러 개 겹친다.
  await page.evaluate(
    ([cells, digits]) => {
      for (const cell of cells!) {
        const target = document.querySelector<HTMLElement>(`[data-cell="${cell}"]`)!
        const { x, y } = target.getBoundingClientRect()
        const at = { clientX: x + 9, clientY: y + 9, isPrimary: true, bubbles: true, pointerId: 1 }
        // 실제 포인터가 아니므로 포인터를 붙잡는 요청은 넘긴다.
        target.parentElement!.parentElement!.setPointerCapture = () => {}
        target.dispatchEvent(new PointerEvent('pointerdown', at))
        target.dispatchEvent(new PointerEvent('pointerup', at))
        const init = { bubbles: true, key: `${digits![cell]}`, code: `Digit${digits![cell]}` }
        target.focus()
        target.dispatchEvent(new KeyboardEvent('keydown', init))
      }
    },
    [blanks.slice(0, -1), solution],
  )
  await expect
    .poll(async () => (await boardLabels(page)).filter(label => label.includes('빈 칸')).length)
    .toBe(1)
  await putDigit(page, blanks.at(-1)!, solution[blanks.at(-1)!]!)
  await expect(page.getByRole('heading', { level: 1, name: /^초급 한 판을/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('TC-E2E-10 소리를 쓸 수 없어도 게임은 그대로이고, 설정에서 다시 시도한다', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    Object.assign(window, {
      AudioContext: class {
        constructor() {
          throw new DOMException('장치 없음', 'NotSupportedError')
        }
      },
    })
  })
  const { blanks, solution } = await startGame(page, '초급')
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await putDigit(page, blanks[1]!, solution[blanks[1]!]!)
  await expectSavedEvents(page, 2)
  await button(page, '설정').click()
  await expect(dialog(page).getByRole('alert')).toContainText('소리를 시작하지 못했습니다')
  await dialog(page).getByRole('button', { name: '다시 시도' }).click()
  await dialog(page).getByRole('checkbox', { name: '효과음' }).uncheck()
  await expect(dialog(page).getByRole('alert')).toBeHidden()
  await dialog(page).getByRole('button', { name: '닫기' }).click()
  await expect(button(page, '소리')).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})
