import { expect, type Page, test } from '@playwright/test'
import {
  blankLabel,
  blankRow,
  board,
  boardLabels,
  button,
  cellAt,
  dragCells,
  expectCell,
  expectSavedEvents,
  givenLabel,
  home,
  openHome,
  placedLabel,
  putDigit,
  readPuzzle,
  resumeSaved,
  shownSeconds,
  startFromHome,
  startGame,
  storedGames,
} from './helpers.ts'

async function reopen(page: Page): Promise<void> {
  await page.reload()
  await resumeSaved(page).click()
  await expect(board(page)).toBeVisible()
}

/** 이 페이지에서 IndexedDB 쓰기를 막거나 다시 연다. */
const blockWrites = (page: Page, blocked: boolean): Promise<void> =>
  page.evaluate(on => {
    const proto = IDBObjectStore.prototype as IDBObjectStore & { real?: [unknown, unknown] }
    proto.real ??= [proto.put, proto.add]
    const fail = () => {
      throw new DOMException('저장 공간이 부족합니다', 'QuotaExceededError')
    }
    proto.put = (on ? fail : proto.real[0]) as typeof proto.put
    proto.add = (on ? fail : proto.real[1]) as typeof proto.add
  }, blocked)

test('TC-E2E-04 다시 열면 값, 메모, 시간, 되돌리기와 다시 실행이 그대로다', async ({ page }) => {
  await page.clock.install()
  const fixture = await startGame(page)
  const { blanks, solution } = fixture
  const row = blankRow(fixture)
  const others = blanks.filter(cell => !row.includes(cell))
  const history = [await boardLabels(page)]
  const step = async (action: () => Promise<void>): Promise<void> => {
    await action()
    await expect.poll(() => boardLabels(page)).not.toEqual(history.at(-1))
    history.push(await boardLabels(page))
  }
  await step(async () => {
    await dragCells(page, row[0]!, row.at(-1)!)
    await page.keyboard.press(`Digit${solution[row[0]!]}`)
  })
  await step(() => putDigit(page, row[0]!, solution[row[0]!]!))
  await step(() => putDigit(page, others[0]!, solution[others[0]!]!))
  await page.clock.runFor(95_000)
  await step(() => putDigit(page, others[1]!, solution[others[1]!]!))
  await button(page, '되돌리기').click()
  expect(await boardLabels(page)).toEqual(history[3])
  await expectSavedEvents(page, 5)
  const before = await shownSeconds(page)
  expect(before).toBeGreaterThanOrEqual(95)

  await page.reload()
  await expect(resumeSaved(page)).toHaveAccessibleName(/중급/)
  // 닫혀 있던 시간은 더하지 않는다.
  await page.clock.runFor(600_000)
  await resumeSaved(page).click()
  await expect(board(page)).toBeVisible()
  expect(await boardLabels(page)).toEqual(history[3])
  const after = await shownSeconds(page)
  expect(after).toBeGreaterThanOrEqual(95)
  expect(after).toBeLessThanOrEqual(before + 8)

  await button(page, '다시 실행').click()
  expect(await boardLabels(page)).toEqual(history[4])
  for (const labels of [history[3], history[2], history[1], history[0]]) {
    await button(page, '되돌리기').click()
    expect(await boardLabels(page)).toEqual(labels)
  }
  await expect(button(page, '되돌리기')).toBeDisabled()
})

test('TC-E2E-04 입력 직후 강제로 새로고침해도 마지막 커밋과 같은 보드가 열린다', async ({ page }) => {
  const { blanks, solution } = await startGame(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  for (const cell of blanks.slice(1, 6)) await putDigit(page, cell, solution[cell]!)
  await page.reload()
  const [saved] = await storedGames(page)
  await resumeSaved(page).click()
  await expect(board(page)).toBeVisible()
  const shown = (await boardLabels(page)).map(label => /숫자 (\d)/.exec(label)?.[1] ?? '0').join('')
  expect(shown).toBe(saved!.values)
})

test('TC-E2E-04 입력하지 않은 새 판은 진행 중인 판을 덮어쓰지 않는다', async ({ page }) => {
  const { blanks, solution } = await startGame(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  await expectSavedEvents(page, 1)
  const mine = await boardLabels(page)
  await button(page, '홈').click()
  await expect(home(page)).toBeVisible()

  // 확인 단계에서 그만두면 홈에 그대로 있다.
  await page.getByRole('group', { name: '난이도' }).getByRole('button', { name: '상급' }).click()
  await button(page, '시작').click()
  await button(page, '그대로 두기').click()
  await expect(home(page)).toBeVisible()

  await startFromHome(page, '상급')
  expect(await boardLabels(page)).not.toEqual(mine)
  await button(page, '홈').click()
  await expect(resumeSaved(page)).toHaveAccessibleName(/중급/)
  await startFromHome(page, '상급')
  await reopen(page)
  expect(await boardLabels(page)).toEqual(mine)
  expect(await storedGames(page)).toHaveLength(1)

  // 첫 숫자를 넣는 순간 이전 판은 포기로 바뀌고 새 판이 진행 중이 된다.
  await button(page, '홈').click()
  const hard = await startFromHome(page, '상급')
  await putDigit(page, hard.blanks[0]!, hard.solution[hard.blanks[0]!]!)
  await expect
    .poll(async () => (await storedGames(page)).map(g => `${g.difficulty} ${g.status}`).sort())
    .toEqual(['hard active', 'medium abandoned'])
})

test('TC-E2E-04 저장에 실패하면 알리고, 다시 저장하면 그동안의 입력이 모두 남는다', async ({
  page,
}) => {
  const { blanks, solution } = await startGame(page)
  const [a, b, c] = blanks as [number, number, number]
  await putDigit(page, a, solution[a]!)
  await expectSavedEvents(page, 1)

  await blockWrites(page, true)
  await putDigit(page, b, solution[b]!)
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('저장하지 못했습니다')
  // 실패한 동안에도 계속 풀 수 있고 입력은 화면에 남는다.
  await putDigit(page, c, solution[c]!)
  await expectCell(page, c, placedLabel(c, solution[c]!))
  expect((await storedGames(page))[0]!.events).toBe(1)

  // 저장하지 못한 채로는 홈으로 나가지 않는다.
  await button(page, '홈').click()
  await expect(alert).toContainText('저장하지 못했습니다')
  await expect(home(page)).toBeHidden()

  await blockWrites(page, false)
  await button(page, '다시 저장').click()
  await expect(alert.filter({ hasText: '저장하지 못했습니다' })).toBeHidden()
  await expectSavedEvents(page, 3)
  await reopen(page)
  for (const cell of [a, b, c]) await expectCell(page, cell, placedLabel(cell, solution[cell]!))
})

test('TC-UNIT-15 두 탭에서 같은 판을 풀면 늦은 탭은 읽기 전용이 된다', async ({ page, context }) => {
  const { blanks, solution } = await startGame(page)
  const [a, b, c, d] = blanks as [number, number, number, number]
  await putDigit(page, a, solution[a]!)
  await expectSavedEvents(page, 1)

  const late = await context.newPage()
  await late.goto('/')
  await resumeSaved(late).click()
  await expect(board(late)).toBeVisible()
  await putDigit(page, b, solution[b]!)
  await expectSavedEvents(page, 2)
  const winner = await boardLabels(page)

  await putDigit(late, c, solution[c]!)
  await expect(late.getByText('다른 창에서 이 판을 이어서 풀었습니다')).toBeVisible()
  await putDigit(late, d, solution[d]!)
  await expect(cellAt(late, d)).toHaveAccessibleName(/빈 칸/)
  expect((await storedGames(late))[0]!.events).toBe(2)

  await button(late, '다시 불러오기').click()
  await expect(late.getByText('다른 창에서 이 판을 이어서 풀었습니다')).toBeHidden()
  expect(await boardLabels(late)).toEqual(winner)
  await putDigit(late, c, solution[c]!)
  await expectSavedEvents(late, 3)
})

test('저장소를 열지 못하면 빈 기록으로 시작하지 않고 다시 시도하게 한다', async ({ page }) => {
  await page.addInitScript(() => {
    const real = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...args) {
      if (!('allowDb' in window)) throw new DOMException('열 수 없음', 'UnknownError')
      return real.apply(this, args)
    }
  })
  await page.goto('/')
  await expect(
    page.getByRole('heading', { level: 1, name: '저장된 기록을 열지 못했습니다' }),
  ).toBeVisible()
  await button(page, '다시 시도').click()
  await expect(home(page)).toBeHidden()
  await page.evaluate(() => Object.assign(window, { allowDb: true }))
  await button(page, '다시 시도').click()
  await expect(home(page)).toBeVisible()
})

test('설정은 다시 열어도 유지된다', async ({ page }) => {
  await page.goto('/')
  await button(page, '설정').click()
  const dialog = page.getByRole('dialog', { name: '설정' })
  await expect(dialog.getByRole('checkbox', { name: '큰 메모' })).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: '큰 메모' }).check()
  await dialog.getByRole('checkbox', { name: '숫자를 놓으면 메모 지우기' }).uncheck()
  await dialog.getByRole('button', { name: '닫기' }).click()
  await page.reload()
  await button(page, '설정').click()
  await expect(dialog.getByRole('checkbox', { name: '큰 메모' })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: '숫자를 놓으면 메모 지우기' })).not.toBeChecked()
})

for (const mode of ['클래식', '오늘의 도전'] as const) {
  test(`${mode} 기록이 손상돼 이어서 열 수 없으면 알리고, 같은 문제를 처음부터 풀 수 있다`, async ({
    page,
  }) => {
    await openHome(page)
    if (mode === '클래식') await startFromHome(page)
    else await page.getByRole('button', { name: /^오늘의 도전.*요일/ }).click()
    await expect(board(page)).toBeVisible()
    const { blanks, givens } = await readPuzzle(page)
    for (const cell of blanks.slice(0, 3)) await putDigit(page, cell, 5)
    await expectSavedEvents(page, 3)
    await page.evaluate(async () => {
      const wait = <T>(request: IDBRequest<T>): Promise<T> =>
        new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
      const db = await wait(indexedDB.open('sonamu_sudoku_v1'))
      const events = db.transaction('events', 'readwrite').objectStore('events')
      await wait(events.delete((await wait(events.getAllKeys()))[1]!))
      db.close()
    })
    await page.reload()
    await resumeSaved(page).click()
    const notice = page.getByRole('alert')
    await expect(notice).toContainText('이어서 열 수 없습니다')
    await notice.getByRole('button', { name: '처음부터 풀기' }).click()
    await expect(board(page)).toBeVisible()
    expect(await boardLabels(page)).toEqual(
      givens.map((digit, cell) => (digit ? givenLabel(cell, digit) : blankLabel(cell))),
    )

    // 첫 숫자를 넣어야 손상된 판이 자리를 내준다.
    expect((await storedGames(page)).map(({ status }) => status)).toEqual(['active'])
    await putDigit(page, blanks[0]!, 5)
    await expect
      .poll(async () => (await storedGames(page)).map(({ status }) => status).sort())
      .toEqual(['abandoned', 'active'])
  })
}
