import { expect, type Page, test } from '@playwright/test'
import { PEERS } from '../../src/engine/topology.ts'
import {
  blankLabel,
  blankRow,
  boardLabels,
  button,
  cellAt,
  dispatchKey,
  dragCells,
  expectCell,
  type Fixture,
  givenLabel,
  labelsWith,
  legalNotes,
  padKey,
  placedLabel,
  putDigit,
  selectedCells,
  startGame,
} from './helpers.ts'

const NO_NOTES = (): number[] => []
/** 해답에서 digit이 들어갈 빈칸 */
const homesOf = ({ blanks, solution }: Fixture, digit: number): number[] =>
  blanks.filter(cell => solution[cell] === digit)
/** 빈칸이 셋 이상 남은 숫자 */
const openDigit = (fixture: Fixture): number =>
  [1, 2, 3, 4, 5, 6, 7, 8, 9].find(digit => homesOf(fixture, digit).length >= 3)!

async function pinDigit(page: Page, digit: number): Promise<void> {
  await button(page, '숫자 고정').click()
  await expect(button(page, '숫자 고정')).toHaveAttribute('aria-pressed', 'true')
  await padKey(page, digit).click()
  await expect(padKey(page, digit)).toHaveAttribute('aria-pressed', 'true')
}

test('TC-E2E-02 숫자를 고정하고 칸을 이어서 누르면 바로 놓인다', async ({ page }) => {
  const fixture = await startGame(page)
  const digit = openDigit(fixture)
  const homes = homesOf(fixture, digit)
  await expect(padKey(page, digit)).toHaveAccessibleName(`숫자 ${digit}, ${homes.length}개 남음`)
  await pinDigit(page, digit)
  // 고정하는 동작 자체는 보드를 바꾸지 않는다.
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, NO_NOTES))

  for (const [i, cell] of homes.entries()) {
    await cellAt(page, cell).click()
    await expectCell(page, cell, placedLabel(cell, digit))
    const left = homes.length - i - 1
    await expect(padKey(page, digit)).toHaveAccessibleName(
      left ? `숫자 ${digit}, ${left}개 남음` : `숫자 ${digit}, 모두 놓음`,
    )
  }

  // 아홉 개를 모두 놓은 뒤에도 입력을 잠그지 않는다. 중복이면 완료 표시가 사라진다.
  const extra = fixture.blanks.find(cell => fixture.solution[cell] !== digit)!
  await cellAt(page, extra).click()
  await expectCell(page, extra, placedLabel(extra, digit, true))
  await expect(padKey(page, digit)).not.toHaveAccessibleName(/모두 놓음/)
  await button(page, '되돌리기').click()
  await expectCell(page, extra, blankLabel(extra))
  await expect(padKey(page, digit)).toHaveAccessibleName(`숫자 ${digit}, 모두 놓음`)
  await button(page, '되돌리기').click()
  await expect(padKey(page, digit)).toHaveAccessibleName(`숫자 ${digit}, 1개 남음`)
})

test('TC-E2E-02 중복이 있으면 아홉 개를 놓아도 완료로 표시하지 않는다', async ({ page }) => {
  const fixture = await startGame(page)
  const digit = openDigit(fixture)
  const homes = homesOf(fixture, digit)
  const wrong = fixture.blanks.find(cell => fixture.solution[cell] !== digit)!
  for (const cell of homes.slice(1)) await putDigit(page, cell, digit)
  await putDigit(page, wrong, digit)
  await expectCell(page, wrong, placedLabel(wrong, digit, true))
  await expect(padKey(page, digit)).not.toHaveAccessibleName(/모두 놓음/)
  // 충돌은 상대 칸에도 표시한다.
  const partner = PEERS[wrong]!.find(
    peer => fixture.solution[peer] === digit && peer !== homes[0],
  )!
  await expect(cellAt(page, partner)).toHaveAccessibleName(/, 규칙 충돌$/)
  await expect(cellAt(page, partner)).toHaveAttribute('aria-invalid', 'true')
})

test('TC-E2E-02 드래그로 고른 빈칸에 메모를 한 번에 쓰고 지운다', async ({ page }) => {
  const fixture = await startGame(page)
  const row = blankRow(fixture)
  await dragCells(page, row[0]!, row.at(-1)!)
  expect(await selectedCells(page)).toEqual(row)
  await page.keyboard.press('Digit1')
  for (const cell of row) await expectCell(page, cell, blankLabel(cell, [1]))
  await page.keyboard.press('Digit1')
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, NO_NOTES))
  // 여러 칸의 변경도 되돌리기 한 번이다.
  await button(page, '되돌리기').click()
  for (const cell of row) await expectCell(page, cell, blankLabel(cell, [1]))
})

test('TC-E2E-02 숫자를 고정한 채 드래그해도 숫자가 들어가지 않는다', async ({ page }) => {
  const fixture = await startGame(page)
  await pinDigit(page, openDigit(fixture))
  const row = blankRow(fixture)
  await dragCells(page, row[0]!, row.at(-1)!)
  expect(await selectedCells(page)).toEqual(row)
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, NO_NOTES))
  // 다중 선택 중의 클릭은 선택만 풀고 입력하지 않는다.
  await cellAt(page, row[1]!).click()
  expect(await selectedCells(page)).toEqual([row[1]])
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, NO_NOTES))
})

test('FR-PLAY-08 Shift+방향키와 Ctrl+클릭으로 여러 칸을 고른다', async ({ page }) => {
  const fixture = await startGame(page)
  const row = blankRow(fixture)
  await cellAt(page, row[0]!).click()
  for (let cell = row[0]!; cell < row.at(-1)!; cell++) await page.keyboard.press('Shift+ArrowRight')
  expect(await selectedCells(page)).toEqual(row)

  const [a, b] = fixture.blanks.filter(cell => !row.includes(cell))
  await cellAt(page, a!).click()
  expect(await selectedCells(page)).toEqual([a])
  await page.keyboard.press('Shift+Digit4')
  await cellAt(page, b!).click({ modifiers: ['Control'] })
  await cellAt(page, row[0]!).click({ modifiers: ['Control'] })
  const picked = [a!, b!, row[0]!].sort((x, y) => x - y)
  expect(await selectedCells(page)).toEqual(picked)
  // 하나라도 빠져 있으면 모두 채우고, 모두 있으면 모두 지운다.
  await page.keyboard.press('Digit4')
  for (const cell of picked) await expectCell(page, cell, blankLabel(cell, [4]))
  await page.keyboard.press('Digit4')
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, NO_NOTES))
  // Ctrl+클릭으로 다시 누르면 선택에서 빠진다.
  await cellAt(page, b!).click({ modifiers: ['Control'] })
  expect(await selectedCells(page)).toEqual(picked.filter(cell => cell !== b))
})

test('Shift+숫자는 모드를 바꾸지 않고 한 번만 반대로 입력한다', async ({ page }) => {
  const { blanks, solution } = await startGame(page)
  const [a, b] = [blanks[3]!, blanks[7]!]
  await cellAt(page, a).click()
  await page.keyboard.press('Shift+Digit3')
  await expectCell(page, a, blankLabel(a, [3]))
  await expect(button(page, '메모')).toHaveAttribute('aria-pressed', 'false')
  // NumLock이 켜진 숫자패드에서 Shift를 누르면 key가 Home 같은 이동 키로 온다.
  await dispatchKey(page, { key: 'Home', code: 'Numpad7', modifierNumLock: true })
  await expectCell(page, a, blankLabel(a, [3, 7]))

  await page.keyboard.press('KeyN')
  await expect(button(page, '메모')).toHaveAttribute('aria-pressed', 'true')
  await cellAt(page, b).click()
  await page.keyboard.press(`Shift+Digit${solution[b]}`)
  await expectCell(page, b, placedLabel(b, solution[b]!))
})

test('메모 모드에서 고른 칸의 후보 자리를 누르면 그 숫자만 바뀐다', async ({ page }) => {
  const { blanks } = await startGame(page)
  const cell = blanks[5]!
  await button(page, '메모').click()
  await cellAt(page, cell).click()
  await expectCell(page, cell, blankLabel(cell))
  const { width, height } = (await cellAt(page, cell).boundingBox())!
  const spot = (x: number, y: number) => ({ position: { x: width * x, y: height * y } })
  await cellAt(page, cell).click(spot(0.5, 0.5))
  await cellAt(page, cell).click(spot(0.8, 0.8))
  await cellAt(page, cell).click(spot(0.2, 0.2))
  await expectCell(page, cell, blankLabel(cell, [1, 5, 9]))
  await cellAt(page, cell).click(spot(0.5, 0.5))
  await expectCell(page, cell, blankLabel(cell, [1, 9]))
})

test('FR-PLAY-03 숫자를 놓으면 같은 유닛의 메모가 지워지고 함께 되돌아온다', async ({ page }) => {
  const fixture = await startGame(page)
  const { blanks, solution, givens } = fixture
  const cell = blanks[0]!
  const digit = solution[cell]!
  await button(page, '메모 채우기').click()
  const notes = legalNotes(givens)
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, notes))
  await putDigit(page, cell, digit)
  const after = givens.map((value, i) => (i === cell ? digit : value))
  const expected = labelsWith(fixture, legalNotes(after))
  expected[cell] = placedLabel(cell, digit)
  expect(await boardLabels(page)).toEqual(expected)
  await page.keyboard.press('Control+KeyZ')
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, notes))
  await page.keyboard.press('Control+KeyY')
  expect(await boardLabels(page)).toEqual(expected)
  await page.keyboard.press('Control+KeyZ')
  await page.keyboard.press('Control+Shift+KeyZ')
  expect(await boardLabels(page)).toEqual(expected)
})

test('FR-PLAY-03 메모가 있으면 확인하고 채우며 한 번에 되돌린다', async ({ page }) => {
  const fixture = await startGame(page)
  const cell = fixture.blanks[2]!
  const mine = labelsWith(fixture, i => (i === cell ? [1, 2] : []))
  const question = page.getByText('지금 쓴 메모를 모두 바꿀까요?')
  await cellAt(page, cell).click()
  await page.keyboard.press('Shift+Digit1')
  await page.keyboard.press('Shift+Digit2')

  await button(page, '메모 채우기').click()
  await expect(question).toBeVisible()
  await button(page, '그대로 두기').click()
  await expect(question).toBeHidden()
  expect(await boardLabels(page)).toEqual(mine)

  await button(page, '메모 채우기').click()
  await button(page, '바꾸기').click()
  expect(await boardLabels(page)).toEqual(labelsWith(fixture, legalNotes(fixture.givens)))
  await button(page, '되돌리기').click()
  expect(await boardLabels(page)).toEqual(mine)
})

test('초기 숫자는 바꾸거나 지울 수 없고, 입력한 숫자는 지울 수 있다', async ({ page }) => {
  const { givens, blanks, solution } = await startGame(page)
  const given = givens.findIndex(Boolean)
  await cellAt(page, given).click()
  await expect(cellAt(page, given)).toHaveAttribute('aria-readonly', 'true')
  await page.keyboard.press(`Digit${(givens[given]! % 9) + 1}`)
  await page.keyboard.press('Delete')
  await expectCell(page, given, givenLabel(given, givens[given]!))

  const cell = blanks[0]!
  for (const key of ['Backspace', 'Delete', 'Digit0']) {
    await putDigit(page, cell, solution[cell]!)
    await expectCell(page, cell, placedLabel(cell, solution[cell]!))
    await page.keyboard.press(key)
    await expectCell(page, cell, blankLabel(cell))
  }
  await putDigit(page, cell, solution[cell]!)
  await button(page, '지우기').click()
  await expectCell(page, cell, blankLabel(cell))
})

test('Escape는 다중 선택, 숫자 고정, 일시정지 순으로 처리한다', async ({ page }) => {
  const fixture = await startGame(page)
  await pinDigit(page, openDigit(fixture))
  const row = blankRow(fixture)
  await dragCells(page, row[0]!, row.at(-1)!)
  await page.keyboard.press('Escape')
  expect(await selectedCells(page)).toHaveLength(1)
  await expect(button(page, '숫자 고정')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(button(page, '숫자 고정')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
})

test('TC-E2E-18 바로 알려 주기를 고른 새 판부터 오답을 알리고, 가득 찬 오답 판은 끝나지 않는다', async ({
  page,
}) => {
  const { givens, blanks, solution } = await startGame(page, '초급')
  const cell = blanks[0]!
  // 규칙 충돌이 없으면서 정답과 다른 숫자
  const quiet = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
    digit => digit !== solution[cell] && PEERS[cell]!.every(peer => givens[peer] !== digit),
  )
  const digit = quiet ?? (solution[cell]! % 9) + 1
  await putDigit(page, cell, digit)
  await expect(cellAt(page, cell)).not.toHaveAccessibleName(/정답과 다름/)
  await expect(page.getByText(/칸 남음$/)).toBeVisible()
  // 풀던 판의 방식은 설정을 바꿔도 그대로다.
  await button(page, '설정').click()
  const dialog = page.getByRole('dialog', { name: '설정' })
  await dialog.getByRole('checkbox', { name: '정답과 다른 숫자 알리기' }).check()
  await dialog.getByRole('button', { name: '닫기' }).click()
  await expect(cellAt(page, cell)).not.toHaveAccessibleName(/정답과 다름/)
  await button(page, '다시 시작').click()
  await button(page, '같은 문제 처음부터').click()
  await expect(cellAt(page, cell)).toHaveAccessibleName(/빈 칸/)
  await putDigit(page, cell, digit)
  await expect(cellAt(page, cell)).toHaveAccessibleName(/정답과 다름/)
  await expect(page.getByText(/칸 남음, 실수 1번$/)).toBeVisible()

  for (const other of blanks.slice(1)) await putDigit(page, other, solution[other]!)
  await expect(page.getByText(/맞지 않는 칸이 있습니다/).first()).toBeVisible()
  await button(page, '힌트로 찾기').click()
  await expect(page.getByText(/맞지 않는 칸이 있습니다/)).toHaveCount(0)
  await putDigit(page, cell, solution[cell]!)
  await expect(page.getByRole('heading', { level: 1, name: /^초급 한 판을/ })).toBeVisible()
  await expect(page.getByText(/실수 1번만큼 줄어든 수입니다/)).toBeVisible()
})

const cellPad = (page: Page) => page.getByRole('dialog', { name: /열에 (숫자 넣기|메모 적기)$/ })

test('TC-E2E-17 칸을 오른쪽 클릭하면 그 옆에서 숫자를 골라 바로 넣는다', async ({ page }) => {
  const { blanks, givens, solution } = await startGame(page)
  const [first, second] = [blanks[0]!, blanks.at(-1)!]
  for (const cell of [first, second]) {
    await cellAt(page, cell).click({ button: 'right' })
    const pad = cellPad(page)
    await expect(pad).toBeVisible()
    expect(await selectedCells(page)).toEqual([cell])
    // 고른 칸을 가리지 않고 화면 안에 들어온다.
    const [box, at] = [(await pad.boundingBox())!, (await cellAt(page, cell).boundingBox())!]
    expect(box.x + box.width <= at.x || box.x >= at.x + at.width).toBe(true)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(860)
    await pad.getByRole('button', { name: `숫자 ${solution[cell]}` }).click()
    await expectCell(page, cell, placedLabel(cell, solution[cell]!))
    await expect(pad).toBeHidden()
  }
  // 이미 놓은 숫자는 같은 자리에서 지운다.
  await cellAt(page, first).click({ button: 'right' })
  await cellPad(page).getByRole('button', { name: '지우기' }).click()
  await expectCell(page, first, blankLabel(first))

  // 초기 숫자에서는 열리지 않고 칸만 고른다.
  const given = givens.findIndex(Boolean)
  await cellAt(page, given).click({ button: 'right' })
  await expect(cellPad(page)).toBeHidden()
  expect(await selectedCells(page)).toEqual([given])
})

test('TC-E2E-17 숫자판의 메모, 닫기, 키보드 조작', async ({ page }) => {
  const { blanks, solution } = await startGame(page)
  // 숫자판은 바로 옆 칸을 덮으므로 멀리 있는 칸을 함께 쓴다.
  const [cell, other] = [blanks[0]!, blanks.at(-1)!]
  await cellAt(page, cell).click({ button: 'right' })
  const pad = cellPad(page)
  // 오른쪽 단추는 언제나 메모이고, 여러 개를 적는 동안 열려 있다.
  await pad.getByRole('button', { name: '숫자 2' }).click({ button: 'right' })
  await pad.getByRole('button', { name: '메모', exact: true }).click()
  await pad.getByRole('button', { name: '메모 7' }).click()
  await expectCell(page, cell, blankLabel(cell, [2, 7]))
  await expect(pad).toBeVisible()
  await pad.getByRole('button', { name: '메모', exact: true }).click()

  // Escape는 일시정지보다 숫자판을 먼저 닫고, 바깥을 눌러도 닫힌다.
  await page.keyboard.press('Escape')
  await expect(pad).toBeHidden()
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeHidden()
  await cellAt(page, cell).click({ button: 'right' })
  await cellAt(page, other).click()
  await expect(pad).toBeHidden()

  // 키보드로 열면 숫자판으로 옮겨 가고, 넣고 나면 칸으로 돌아온다.
  await page.keyboard.press('Shift+F10')
  await expect(pad.getByRole('button', { name: '숫자 1' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(pad.getByRole('button', { name: '숫자 2' })).toBeFocused()
  await page.keyboard.press(`Digit${solution[other]}`)
  await expectCell(page, other, placedLabel(other, solution[other]!))
  await expect(cellAt(page, other)).toBeFocused()

  // 오른쪽 숫자판의 숫자를 오른쪽 클릭해도 메모로 적는다.
  await cellAt(page, cell).click()
  await padKey(page, 9).click({ button: 'right' })
  await expectCell(page, cell, blankLabel(cell, [2, 7, 9]))
})
