import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { DRILLS } from '../../src/data/drills.ts'
import { TRAIL } from '../../src/data/trail.ts'
import { digitsFromMask } from '../../src/engine/bitmask.ts'
import { type Drill, drillState } from '../../src/engine/practice.ts'
import { techniqueOf } from '../../src/engine/techniques/index.ts'
import type { TechniqueCode } from '../../src/engine/types.ts'
import {
  blankLabel,
  board,
  boardLabels,
  button,
  expectCell,
  expectSavedEvents,
  type Fixture,
  home,
  openHome,
  putDigit,
  readPuzzle,
  resumeSaved,
  solveBoard,
  startGame,
  storedGames,
} from './helpers.ts'

const nameOf = (code: TechniqueCode): string => techniqueOf(code).name
const field = (page: Page) => page.getByRole('application')
const stepOf = (drill: Drill) => techniqueOf(drill.technique).find(drillState(drill)).next().value!

/** 연습 보드에서 키보드로 칸을 옮겨 숫자를 고른다. 커서는 첫 빈칸에서 시작한다. */
async function answer(page: Page, drill: Drill, picks: readonly (readonly [number, number])[]) {
  await field(page).focus()
  let at = drillState(drill).values.indexOf(0)
  for (const [cell, digit] of picks) {
    const [rows, cols] = [Math.floor(cell / 9) - Math.floor(at / 9), (cell % 9) - (at % 9)]
    for (let i = 0; i < Math.abs(rows); i++) await page.keyboard.press(rows > 0 ? 'ArrowDown' : 'ArrowUp')
    for (let i = 0; i < Math.abs(cols); i++) await page.keyboard.press(cols > 0 ? 'ArrowRight' : 'ArrowLeft')
    await page.keyboard.press(`Digit${digit}`)
    at = cell
  }
  await page.keyboard.press('Enter')
}
function rightAnswer(drill: Drill): (readonly [number, number])[] {
  const { place, eliminations } = stepOf(drill)
  return place
    ? [[place.cell, place.digit]]
    : eliminations.flatMap(({ cell, mask }) => digitsFromMask(mask).map(digit => [cell, digit] as const))
}

const stop = (page: Page, code: TechniqueCode) =>
  page.getByRole('navigation', { name: '숲길 정거장' }).getByRole('button', { name: nameOf(code) })
const openTrail = async (page: Page): Promise<void> => {
  await openHome(page)
  await page.getByRole('button', { name: /^숲길/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: '숲길' })).toBeVisible()
}
const finished = (page: Page) => page.getByRole('heading', { level: 1, name: /에 풀었습니다$/ })
async function solveShown(page: Page): Promise<Fixture> {
  await expect(board(page)).toBeVisible()
  const fixture = await readPuzzle(page)
  await solveBoard(page, fixture)
  await expect(finished(page)).toBeVisible()
  return fixture
}

test('TC-E2E-16 배우기, 판, 관문을 차례로 지나고 다시 열어도 이어진다', async ({ page }) => {
  // 판 네 개를 처음부터 끝까지 푼다.
  test.setTimeout(120_000)
  const [first, second] = TRAIL as [(typeof TRAIL)[number], (typeof TRAIL)[number]]
  await openTrail(page)
  await expect(stop(page, second.technique)).toHaveAccessibleName(/아직 열리지 않음/)

  await button(page, '한 수 배우기').click()
  await answer(page, first.lesson, rightAnswer(first.lesson))
  await expect(page.getByRole('heading', { name: '맞습니다' })).toBeVisible()
  await button(page, '숲길로').click()
  await expect(page.getByRole('button', { name: /^한 수 배우기.*마침/ })).toBeVisible()

  await button(page, '첫째 판 시작').click()
  await solveShown(page)
  // 판 하나를 완주하면 다음 정거장이 열린다.
  await button(page, '둘째 판 풀기').click()
  await solveShown(page)
  await button(page, `${nameOf(first.technique)} 관문에 도전`).click()

  // 힌트를 쓴 관문은 완주해도 통과가 아니다.
  await expect(board(page)).toBeVisible()
  await page.keyboard.press('KeyH')
  await expect(page.getByRole('group', { name: '힌트 단계' })).toBeVisible()
  await page.keyboard.press('Escape')
  await solveShown(page)
  await button(page, '관문에 다시 도전').click()
  await solveShown(page)
  await button(page, `다음 길, ${nameOf(second.technique)}`).click()
  await expect(stop(page, first.technique)).toHaveAccessibleName(/관문 통과/)

  await openTrail(page)
  await expect(page.getByText('관문 11곳 중 1곳 통과')).toBeVisible()
  await expect(stop(page, second.technique)).toHaveAttribute('aria-current', 'step')
})

test('TC-E2E-16 아는 기법은 관문부터 도전하고, 풀던 판은 물어본 뒤에만 바꾼다', async ({ page }) => {
  const [a, b] = [TRAIL[4]!, TRAIL[5]!]
  await openTrail(page)
  await stop(page, a.technique).click()
  await button(page, '관문부터 도전').click()
  const { givens, blanks, solution } = await readPuzzle(page)
  expect(givens.join('')).toBe(a.gate.givens)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  await button(page, '홈').click()

  await openTrail(page)
  await expect(button(page, '이어서 풀기')).toBeVisible()
  await stop(page, b.technique).click()
  await button(page, '관문부터 도전').click()
  await button(page, '그대로 두기').click()
  await stop(page, a.technique).click()
  await button(page, '이어서 풀기').click()
  await solveBoard(page, { givens, blanks, solution })
  await expect(finished(page)).toBeVisible()
  await openTrail(page)
  await expect(stop(page, a.technique)).toHaveAccessibleName(/관문 통과/)
})

test('TC-E2E-12 힌트에서 도감과 연습을 거쳐 풀던 판으로 그대로 돌아온다', async ({ page }) => {
  await startGame(page, '중급')
  const before = await boardLabels(page)
  for (const name of ['1 구역', '2 근거', '3 설명']) {
    await page.keyboard.press('KeyH')
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
  }
  const link = page.getByRole('button', { name: /알아보기$/ })
  const technique = (await link.innerText()).replace(/ 알아보기$/, '')
  await link.click()
  await expect(page.getByRole('heading', { level: 2, name: technique })).toBeVisible()
  await button(page, '한 수 연습').click()

  const drills = DRILLS.filter(drill => nameOf(drill.technique) === technique)
  const cands = drillState(drills[0]!).cands
  const right = rightAnswer(drills[0]!)
  const wrongCell = cands.findIndex((mask, cell) => mask && !right.some(([one]) => one === cell))
  const wrong = [wrongCell, digitsFromMask(cands[wrongCell]!)[0]!] as const
  await answer(page, drills[0]!, [wrong])
  await expect(page.locator('.bench-result')).not.toBeEmpty()
  // 틀렸으면 이 보드의 근거를 보여 주고 다음 문제로 간다.
  if (await button(page, '다음 문제').isHidden()) await answer(page, drills[0]!, right)
  await button(page, '다음 문제').click()
  await answer(page, drills[1]!, rightAnswer(drills[1]!))
  await expect(page.getByRole('heading', { name: '맞습니다' })).toBeVisible()

  await button(page, '도감').click()
  await button(page, '풀던 판').click()
  await expect(board(page)).toBeVisible()
  expect(await boardLabels(page)).toEqual(before)
  await expect(button(page, '3 설명')).toHaveAttribute('aria-pressed', 'true')

  // 연습은 게임 기록과 섞이지 않는다.
  await button(page, '홈').click()
  await page.getByRole('button', { name: '기법 도감' }).click()
  await expect(page.getByRole('button', { name: new RegExp(`^${technique}.*연습 2회 중 \\d회 성공`) })).toBeVisible()
  expect((await storedGames(page)).filter(({ status }) => status === 'completed')).toHaveLength(0)
})

const open = async (page: Page, text: string): Promise<void> => {
  await page.getByRole('textbox', { name: '문제나 공유 코드 붙여넣기' }).fill(text)
  await button(page, '문제 확인').click()
}
const CLEAN = '003020600900305001001806400008102900700000008006708200002609500800203009005010300'

test('TC-E2E-13 붙여넣은 문제를 가려내고, 풀 수 있는 문제만 시작한다', async ({ page }) => {
  await openHome(page)
  await button(page, '문제 가져오기').click()
  const result = page.locator('.bench-result')
  const cases: [string, RegExp][] = [
    ['', /붙여넣거나/],
    ['12x', /3번째 글자\(x\)/],
    [CLEAN.slice(1), /80칸을 읽었습니다/],
    [`33${CLEAN.slice(2)}`, /같은 숫자가 있습니다/],
    ['0'.repeat(80) + '1', /답이 여러 개/],
    ['v1:free:classic:hard', /공유 코드를 읽을 수 없습니다/],
    ['v9:free:classic:hard:abc', /지원하지 않는 버전/],
    // 유일해지만 지원 기법으로 끝까지 풀리지 않는다.
    ['800000000003600000070090200050007000000045700000100030001000068008500010090000400', /등급과 힌트를 드릴 수 없고/],
  ]
  for (const [text, message] of cases) {
    await open(page, text)
    await expect(result).toContainText(message)
    await expect(button(page, '이 문제 풀기')).toHaveCount(0)
  }
  // 줄바꿈과 점, 공백이 섞여 있어도 읽는다.
  await open(page, CLEAN.replace(/.{9}/g, '$&\n').replaceAll('0', '.'))
  await expect(result).toContainText('풀 수 있는 문제입니다')
  await button(page, '이 문제 풀기').click()
  expect((await readPuzzle(page)).givens.join('')).toBe(CLEAN)
  await solveBoard(page, await readPuzzle(page))
  await expect(finished(page)).toBeVisible()
  expect((await storedGames(page))[0]).toMatchObject({ mode: 'custom', status: 'completed' })
})

test('TC-E2E-13 완주한 판의 공유 코드로 다른 곳에서 같은 문제를 연다', async ({ browser }) => {
  const make = () => browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  const [mine, theirs] = [await (await make()).newPage(), await (await make()).newPage()]
  const { givens } = await startGame(mine, '상급')
  await solveBoard(mine, await readPuzzle(mine))
  await expect(finished(mine)).toBeVisible()
  await button(mine, '시드 복사').click()
  await expect(mine.getByText('복사했습니다.')).toBeVisible()
  const code = await mine.evaluate(() => navigator.clipboard.readText())
  expect(code).toMatch(/^v1:free:classic:hard:/)

  await openHome(theirs)
  await button(theirs, '문제 가져오기').click()
  await open(theirs, code)
  await button(theirs, '이 문제 풀기').click()
  expect((await readPuzzle(theirs)).givens).toEqual(givens)
  await mine.context().close()
  await theirs.context().close()
})

test('TC-E2E-13 보관한 보드로 돌아가고, 돌아간 것도 되돌린다', async ({ page }) => {
  const { blanks, solution } = await startGame(page)
  const [a, b, c] = blanks as [number, number, number]
  await putDigit(page, a, solution[a]!)
  await button(page, '보드 보관').click()
  await page.getByRole('textbox', { name: '보관할 이름' }).fill('갈림길')
  // 이름을 적는 동안 숫자와 단축키가 보드로 새지 않는다.
  await page.getByRole('textbox', { name: '보관할 이름' }).press('End')
  await page.keyboard.type(' 1')
  await button(page, '보관').click()
  const kept = await boardLabels(page)
  await putDigit(page, b, solution[b]!)
  await putDigit(page, c, solution[c]!)
  const later = await boardLabels(page)

  await button(page, '보드 보관').click()
  await button(page, '갈림길 1 보드로 돌아가기').click()
  await expect.poll(() => boardLabels(page)).toEqual(kept)
  await expectSavedEvents(page, 5)
  await button(page, '되돌리기').click()
  expect(await boardLabels(page)).toEqual(later)

  // 다시 열어도 보관한 보드가 남는다.
  await expectSavedEvents(page, 6)
  await page.reload()
  await resumeSaved(page).click()
  await button(page, '보드 보관').click()
  await button(page, '갈림길 1 보드로 돌아가기').click()
  await expectCell(page, b, blankLabel(b))
})

const settings = (at: Page) => at.getByRole('dialog', { name: '설정' })
const askHow = (at: Page) =>
  settings(at).getByRole('group', { name: '이 파일의 기록을 어떻게 가져올까요?' })

test('TC-E2E-13 백업을 내보내 다른 곳에서 가져오면 풀던 판과 기록이 그대로다', async ({
  page,
  browser,
}, info) => {
  await solveBoard(page, await startGame(page, '초급'))
  await expect(finished(page)).toBeVisible()
  const { blanks, solution } = await startGame(page, '상급')
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  const mine = await boardLabels(page)
  await button(page, '홈').click()
  await button(page, '설정').click()
  await settings(page).locator('label.theme', { hasText: '종이' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    settings(page).getByRole('button', { name: '내보내기' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^sonamu-sudoku-.*\.json$/)
  // 설정 창의 맨 아래에 있어도 안내가 잘리지 않아야 한다.
  await expect(settings(page).getByText(download.suggestedFilename())).toBeInViewport({ ratio: 1 })
  const file = info.outputPath('backup.json')
  await download.saveAs(file)

  const other = await (await browser.newContext()).newPage()
  const theirs = await startGame(other, '초급')
  await putDigit(other, theirs.blanks[0]!, theirs.solution[theirs.blanks[0]!]!)
  await expectSavedEvents(other, 1)
  await button(other, '홈').click()
  await expect(home(other)).toBeVisible()
  const previous = await storedGames(other)
  await button(other, '설정').click()
  const picker = settings(other).locator('input[type=file]')

  const text = await readFile(file, 'utf8')
  await picker.setInputFiles({ name: 'cut.json', mimeType: 'application/json', buffer: Buffer.from(text.slice(0, -9)) })
  await expect(settings(other).getByText('지금 기록은 그대로 있습니다')).toBeVisible()
  const broken = JSON.parse(text)
  broken.games[0].givens = '1'.repeat(81)
  await picker.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(broken)) })
  await expect(settings(other).getByText('지금 기록은 그대로 있습니다')).toBeVisible()
  expect(await storedGames(other)).toEqual(previous)

  await picker.setInputFiles(file)
  const ask = askHow(other)
  await expect(ask).toContainText('완주한 판 1개')
  // 두 곳 모두 클래식 판을 풀던 중이라, 합치면 하나만 이어서 풀 수 있다.
  await expect(ask).toContainText('다른 판 1개는 그만둔 판이 됩니다')
  const [kept] = await Promise.all([
    other.waitForEvent('download'),
    ask.getByRole('button', { name: /바꾸기/ }).click(),
  ])
  const saved = info.outputPath('before.json')
  await kept.saveAs(saved)
  expect(JSON.parse(await readFile(saved, 'utf8')).games).toHaveLength(1)
  await expect(settings(other)).toBeHidden()
  await expect(home(other)).toBeVisible()
  await expect(other.locator('body')).toHaveAttribute('data-theme', 'paper')
  expect(await storedGames(other)).toEqual(await storedGames(page))
  await resumeSaved(other).click()
  await expect.poll(() => boardLabels(other)).toEqual(mine)
  await other.context().close()
})

test('TC-E2E-13 두 곳에서 따로 푼 기록을 합치면 모두 남고, 두 번 합쳐도 늘지 않는다', async ({
  page,
  browser,
}, info) => {
  // 판 두 개를 처음부터 끝까지 푼다.
  test.setTimeout(120_000)
  await startGame(page, '초급')
  await solveShown(page)
  await openHome(page)
  await button(page, '설정').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    settings(page).getByRole('button', { name: '내보내기' }).click(),
  ])
  const file = info.outputPath('backup.json')
  await download.saveAs(file)

  const other = await (await browser.newContext()).newPage()
  await startGame(other, '초급')
  await solveShown(other)
  for (const _ of ['처음', '다시']) {
    await openHome(other)
    await button(other, '설정').click()
    await settings(other).locator('input[type=file]').setInputFiles(file)
    await expect(askHow(other).getByText('완주한 판 2개', { exact: true })).toBeVisible()
    await Promise.all([
      other.waitForEvent('download'),
      askHow(other).getByRole('button', { name: '합치기', exact: true }).click(),
    ])
    await expect(settings(other)).toBeHidden()
    await expect(home(other)).toBeVisible()
    const completed = (await storedGames(other)).filter(({ status }) => status === 'completed')
    expect(completed).toHaveLength(2)
  }
  await other.context().close()
})
