import { expect, type Locator, type Page, test } from '@playwright/test'
import { digitsFromMask, digitToBit } from '../../src/engine/bitmask.ts'
import { legalCandidates } from '../../src/engine/board.ts'
import { createState, nextStep } from '../../src/engine/logicalSolver.ts'
import { PEERS } from '../../src/engine/topology.ts'
import type { SolveStep } from '../../src/engine/types.ts'
import {
  blankLabel,
  board,
  boardLabels,
  button,
  cellAt,
  clickNote,
  expectCell,
  expectSavedEvents,
  type Fixture,
  openHome,
  padKey,
  putDigit,
  resumeSaved,
  startFromHome,
  startGame,
  storedGames,
} from './helpers.ts'

const card = (page: Page): Locator => page.locator('.notice')
const stage = (page: Page, name: string): Locator =>
  page.getByRole('group', { name: '힌트 단계' }).getByRole('button', { name })

/** 놓기 힌트를 받아들이며 처음으로 후보를 지워야 하는 곳까지 간다. */
async function toElimination(page: Page, { givens }: Fixture): Promise<SolveStep> {
  const state = createState(givens)
  for (;;) {
    const step = nextStep(state)
    if (!step) throw new Error('지원 기법으로 풀리지 않는 문제')
    if (!step.place) return step
    const { cell, digit } = step.place
    await putDigit(page, cell, digit)
    state.values[cell] = digit
    state.cands = legalCandidates(state.values)
  }
}

/** 힌트를 3단계까지 연다. */
async function openThree(page: Page): Promise<void> {
  await page.keyboard.press('KeyH')
  await expect(stage(page, '1 구역')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('KeyH')
  await expect(stage(page, '2 근거')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('KeyH')
  await expect(stage(page, '3 설명')).toHaveAttribute('aria-pressed', 'true')
}

test('TC-E2E-03 단계만 넘기고, 단추를 눌러야 적용한다', async ({ page }) => {
  await startGame(page, '초급')
  const before = await boardLabels(page)
  await openThree(page)
  for (const key of ['KeyH', 'KeyH', 'Enter', 'KeyH', 'Enter']) await page.keyboard.press(key)
  expect(await boardLabels(page)).toEqual(before)
  await expect(stage(page, '3 설명')).toHaveAttribute('aria-pressed', 'true')

  // 앞 단계로 돌아갈 수 있고, Escape는 힌트만 닫는다.
  await stage(page, '1 구역').click()
  await expect(stage(page, '1 구역')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(card(page)).toBeHidden()
  await expect(board(page)).toBeVisible()

  await openThree(page)
  await button(page, '대신 놓기').click()
  await expect
    .poll(async () => (await boardLabels(page)).filter(label => label.includes('입력 숫자')))
    .toHaveLength(1)
  await button(page, '되돌리기').click()
  expect(await boardLabels(page)).toEqual(before)
})

test('TC-E2E-03 이미 놓인 숫자가 근거이면 칸만 두르고 숫자를 겹쳐 적지 않는다', async ({ page }) => {
  const { givens } = await startGame(page, '초급')
  const state = createState(givens)
  let filled = 0
  for (let i = 0; i < 25 && filled === 0; i++) {
    const { cell, digit } = nextStep(state)!.place!
    await page.keyboard.press('KeyH')
    await expect(stage(page, '1 구역')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('KeyH')
    await expect(stage(page, '2 근거')).toHaveAttribute('aria-pressed', 'true')
    const marks = await page.locator('.mark-focus').evaluateAll(groups =>
      groups.map(group => {
        const { x, y, width, height } = group.querySelector('rect')!.getBoundingClientRect()
        const under = document
          .elementsFromPoint(x + width / 2, y + height / 2)
          .find(element => element.matches('[data-cell]'))!
        return { cell: Number(under.getAttribute('data-cell')), digits: group.querySelectorAll('.mark-digit').length }
      }),
    )
    for (const mark of marks) {
      if (!state.values[mark.cell]) continue
      filled++
      expect(mark.digits).toBe(0)
    }
    await page.keyboard.press('Escape')
    await putDigit(page, cell, digit)
    state.values[cell] = digit
    state.cands = legalCandidates(state.values)
  }
  expect(filled).toBeGreaterThan(0)
})

test('TC-E2E-03 메모 없이 직접 지우고, 다시 물으면 다음 근거가 나온다', async ({ page }) => {
  const fixture = await startGame(page, '상급')
  const { eliminations } = await toElimination(page, fixture)
  const before = await boardLabels(page)
  await openThree(page)
  const first = await card(page).getByRole('heading').innerText()
  await button(page, '직접 지워 보기').click()
  await expect(button(page, '확인')).toBeDisabled()

  const values = before.map(label => Number(/숫자 (\d)/.exec(label)?.[1] ?? 0))
  const cands = legalCandidates(values)
  const target = new Map(eliminations.map(({ cell, mask }) => [cell, mask]))
  const wrong = cands.findIndex((mask, cell) => mask && !target.has(cell))
  const wrongDigit = digitsFromMask(cands[wrong]!)[0]!
  const targets = eliminations.flatMap(({ cell, mask }) =>
    digitsFromMask(mask).map(digit => [cell, digit] as const),
  )

  // 잘못 고르면 근거를 다시 보라고만 알린다. 지울 자리는 알려 주지 않는다.
  await clickNote(page, wrong, wrongDigit)
  await button(page, '1개 확인').click()
  await expect(card(page)).toContainText('지울 수 없는 것이 있습니다')
  await expect(cellAt(page, wrong)).toHaveAccessibleName(new RegExp(`고른 후보 ${wrongDigit}$`))
  await clickNote(page, wrong, wrongDigit)
  await expect(button(page, '확인')).toBeDisabled()

  if (targets.length > 1) {
    await clickNote(page, ...targets[0]!)
    await button(page, '1개 확인').click()
    await expect(card(page).locator('.feedback')).toBeVisible()
    await clickNote(page, ...targets[0]!)
  }
  // 칸을 고르고 숫자를 눌러도 같은 뜻이다.
  for (const [i, [cell, digit]] of targets.entries()) {
    if (i % 2) await clickNote(page, cell, digit)
    else {
      await page.keyboard.press('Tab')
      await cellAt(page, cell).focus()
      await clickNote(page, cell, digit)
    }
  }
  await button(page, `${targets.length}개 확인`).click()
  await expect(button(page, '확인')).toHaveCount(0)
  await expect(card(page).getByRole('heading')).toHaveText('풀이 도움')

  // 메모가 없던 보드는 그대로지만 증명한 소거는 남아, 같은 근거를 되풀이하지 않는다.
  expect(await boardLabels(page)).toEqual(before)
  const title = async (): Promise<string> => {
    await openThree(page)
    const text = `${await card(page).getByRole('heading').innerText()} ${await card(page).locator('p').innerText()}`
    await page.keyboard.press('Escape')
    return text
  }
  const second = await title()
  await button(page, '되돌리기').click()
  const again = await title()
  expect(again).not.toBe(second)
  expect(again).toContain(first)
})

test('TC-E2E-03 정답과 다른 숫자를 먼저 고치고, 닫았다 열어도 힌트가 이어진다', async ({ page }) => {
  const { givens, blanks, solution } = await startGame(page, '초급')
  const legal = legalCandidates(givens)
  const cell = blanks.find(at => digitsFromMask(legal[at]!).length > 1)!
  const wrong = digitsFromMask(legal[cell]! & ~digitToBit(solution[cell]!)).find(digit =>
    PEERS[cell]!.every(peer => givens[peer] !== digit),
  )!
  await putDigit(page, cell, wrong)
  await expectSavedEvents(page, 1)
  await page.keyboard.press('KeyH')
  await expect(stage(page, '1 구역')).toHaveAttribute('aria-pressed', 'true')
  // 첫 단계는 어느 칸인지 말하지 않는다.
  await expect(card(page)).not.toContainText(`${Math.floor(cell / 9) + 1}행 ${(cell % 9) + 1}열`)
  await page.keyboard.press('KeyH')
  await expect(stage(page, '2 근거')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await storedGames(page))[0]!.revision).toBe(3)

  await page.reload()
  await resumeSaved(page).click()
  await expect(stage(page, '2 근거')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('KeyH')
  await button(page, '이 칸 지우기').click()
  await expectCell(page, cell, blankLabel(cell))
})

test('FR-HINT-04 이유 묻기는 근거가 있을 때만 배제하고, 오답이라고 단정하지 않는다', async ({
  page,
}) => {
  const { givens, blanks, solution } = await startGame(page, '중급')
  const cell = blanks[0]!
  const blocked = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(digit =>
    PEERS[cell]!.some(peer => givens[peer] === digit),
  )!
  await button(page, '이유 묻기').click()
  await cellAt(page, cell).click()
  await padKey(page, blocked).click()
  await expect(card(page).locator('p')).not.toHaveText('')
  const reason = await card(page).locator('p').innerText()
  await padKey(page, solution[cell]!).click()
  await expect(card(page).locator('p')).not.toHaveText(reason)
  const honest = await card(page).locator('p').innerText()
  expect(honest).not.toMatch(/정답|틀렸|맞습니다/)
  // 묻는 동안에는 숫자가 놓이지 않는다.
  await expectCell(page, cell, blankLabel(cell))
  await button(page, '이유 묻기').click()
  await expect(card(page)).toBeHidden()
})

test('TC-E2E-17 마법봉은 다음 한 수를 미리 보이고, 한 번 더 쓰면 그대로 놓는다', async ({ page }) => {
  await startGame(page, '초급')
  const before = await boardLabels(page)
  await button(page, '마법봉').click()
  await expect(card(page).getByRole('heading')).toHaveText(/^\d행 \d열에 \d$/)
  const [row, col, digit] = (await card(page).getByRole('heading').innerText()).match(/\d/g)!.map(Number)
  const cell = (row! - 1) * 9 + col! - 1
  await expect(page.locator('.wand-cell')).toHaveText(`${digit}`)
  // 보여 주기만 했고 보드는 그대로다. Escape로 그만둘 수 있다.
  expect(await boardLabels(page)).toEqual(before)
  await page.keyboard.press('Escape')
  await expect(page.locator('.wand-cell')).toBeHidden()

  await page.keyboard.press('KeyF')
  await expect(page.locator('.wand-cell')).toBeVisible()
  await page.keyboard.press('KeyF')
  await expectCell(page, cell, `${before[cell]!.replace('빈 칸', `입력 숫자 ${digit}`)}`)
  await button(page, '되돌리기').click()
  expect(await boardLabels(page)).toEqual(before)
})

test('TC-E2E-09 새 판을 준비하는 동안에도 난이도를 바꾸고, 다섯 등급을 모두 연다', async ({ page }) => {
  await openHome(page)
  const grades = page.getByRole('group', { name: '난이도' })
  for (const name of ['마스터', '초급', '전문가', '상급', '중급', '마스터', '초급']) {
    await grades.getByRole('button', { name }).click()
  }
  const seen = new Set<string>()
  for (const grade of ['초급', '중급', '상급', '전문가', '마스터'] as const) {
    const { givens } = await startFromHome(page, grade)
    seen.add(givens.join(''))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(grade)
    // 뒤에서 다음 문제를 만드는 중에도 힌트가 답한다.
    await page.keyboard.press('KeyH')
    await expect(stage(page, '1 구역')).toHaveAttribute('aria-pressed', 'true')
    await button(page, '홈').click()
    await openHome(page)
  }
  expect(seen.size).toBe(5)

  // 같은 난이도를 이어서 열어도 같은 문제가 나오지 않는다.
  for (let i = 0; i < 3; i++) {
    seen.add((await startFromHome(page, '마스터')).givens.join(''))
    await button(page, '홈').click()
  }
  expect(seen.size).toBe(8)
})
