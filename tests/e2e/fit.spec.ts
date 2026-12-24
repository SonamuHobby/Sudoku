import { expect, type Page, test } from '@playwright/test'
import type { Difficulty } from '../../src/engine/types.ts'
import {
  board,
  button,
  expectSavedEvents,
  home,
  openHome,
  putDigit,
  readPuzzle,
  solveBoard,
  startGame,
  storedGames,
} from './helpers.ts'

const grades = (page: Page) => page.getByRole('group', { name: '난이도' }).getByRole('button')
const grade = (page: Page, name: string) =>
  page.getByRole('group', { name: '난이도' }).getByRole('button', { name, exact: true })
/** 난이도에서 골라진 것. 언제나 하나여야 한다 */
const chosen = (page: Page) =>
  page.getByRole('group', { name: '난이도' }).locator('[aria-pressed=true]')
const kind = (page: Page, name: string) =>
  page.getByRole('group', { name: '종류' }).getByRole('button', { name, exact: true })
const text = (page: Page) => page.locator('.new-game-text')
const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

const FIRST_DAY = '첫 판은 중급으로 시작합니다. 푸는 대로 다음 판을 맞춰 갑니다.'
const PICKED = /^지금까지 푼 기록에 맞춰 .+ 판을 골랐습니다\. 막히는 구간.+$/
const COMPARED =
  /^(이번보다 조금 더 어려운|이번과 비슷한|이번보다 조금 더 가벼운) (초급|중급|상급) 판을 골랐습니다\.$/

/** 저장소를 직접 고친다. 다시 읽게 하려면 새로고침한다. */
const store = (page: Page, name: string, change: string, value?: unknown): Promise<void> =>
  page.evaluate(
    async ([name, change, value]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('sonamu_sudoku_v1')
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const tx = db.transaction(name as string, 'readwrite')
      const target = tx.objectStore(name as string)
      if (change === 'settings') target.put(value, 'default')
      else {
        const games = await new Promise<Record<string, unknown>[]>(resolve => {
          const all = target.getAll()
          all.onsuccess = () => resolve(all.result)
        })
        for (const [i, more] of (value as object[]).entries()) {
          // 첫 판보다 나중에 끝낸 다른 문제로 남긴다.
          const endedAt = new Date(Date.parse(String(games[0]!.endedAt)) + (i + 1) * 1000).toISOString()
          const id = `copy-${i}`
          target.put({ ...games[0], id, puzzleId: id, endedAt, updatedAt: endedAt, ...more })
        }
      }
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    [name, change, value] as const,
  )

/** 첫 판을 혼자 풀고 그 기록을 본떠 여러 판을 푼 사람을 만든다. */
async function withRecords(
  page: Page,
  games: { difficulty: Difficulty; hintsUsed?: number }[],
): Promise<void> {
  await solveBoard(page, await startGame(page, '초급'))
  await expect(button(page, '초급 한 판 더')).toBeVisible()
  await store(page, 'games', 'copies', games)
  await openHome(page)
  await grade(page, '맞춤').click()
}

test.describe('TC-E2E-22 맞춤 판 고르기', () => {
  test('처음 켠 사람은 맞춤이 골라져 있고, 시작하면 중급이 열린다', async ({ page }) => {
    await openHome(page)
    await expect(grades(page)).toHaveText(['맞춤', '초급', '중급', '상급', '전문가', '마스터'])
    await expect(chosen(page)).toHaveText(['맞춤'])
    await expect(text(page)).toHaveText(FIRST_DAY)
    await expect(page.locator('.tally')).toContainText('중급 두 판이면 닿습니다.')
    await button(page, '시작').click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('중급')
    const { givens, blanks, solution } = await readPuzzle(page)
    await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
    await expectSavedEvents(page, 1)
    expect(await storedGames(page)).toMatchObject([{ mode: 'classic', difficulty: 'medium' }])

    // 풀던 판이 있으면 그만둘지 먼저 묻는다.
    await button(page, '홈').click()
    await button(page, '시작').click()
    await expect(page.getByText('풀던 중급 판을 그만두고 중급 판을 새로 시작할까요?')).toBeVisible()
    await button(page, '새로 시작').click()
    await expect(board(page)).toBeVisible()
    expect((await readPuzzle(page)).givens).not.toEqual(givens)
  })

  test('맞춤이 생기기 전의 설정이 있으면 고르던 등급이 그대로다', async ({ page }) => {
    await openHome(page)
    await store(page, 'settings', 'settings', { largeNotes: true, lastDifficulty: 'hard' })
    await page.reload()
    await expect(home(page)).toBeVisible()
    await expect(chosen(page)).toHaveText(['상급'])
    await expect(text(page)).toContainText('쌍과 교차 소거로 옹이를 넘는 단계입니다.')
    await expect(text(page)).not.toContainText('기록에 맞춰')
  })

  test('등급을 누르면 맞춤이 꺼지고, 다시 누르면 켜지며, 새로고침해도 그대로다', async ({ page }) => {
    await openHome(page)
    await grade(page, '전문가').click()
    await expect(chosen(page)).toHaveText(['전문가'])
    await expect(page.locator('.tally')).toContainText('전문가')
    await page.reload()
    await expect(chosen(page)).toHaveText(['전문가'])
    await grade(page, '맞춤').click()
    await expect(chosen(page)).toHaveText(['맞춤'])
    await expect(text(page)).toHaveText(FIRST_DAY)
    // 칭호까지 남은 판 수도 맞춤이 고른 등급으로 센다.
    await expect(page.locator('.tally')).toContainText('중급 두 판이면 닿습니다.')
    await page.reload()
    await expect(chosen(page)).toHaveText(['맞춤'])
  })

  test('대각선과 킬러에는 맞춤이 없고, 거기서 등급을 골라도 클래식의 맞춤은 켜져 있다', async ({
    page,
  }) => {
    await openHome(page)
    for (const name of ['대각선', '킬러']) {
      await kind(page, name).click()
      await expect(grade(page, '맞춤')).toHaveCount(0)
      await grade(page, '초급').click()
      await expect(chosen(page)).toHaveText(['초급'])
    }
    await kind(page, '클래식').click()
    await expect(chosen(page)).toHaveText(['맞춤'])
    await expect(text(page)).toHaveText(FIRST_DAY)
    await expect(page.locator('.tally')).toContainText('중급 두 판이면 닿습니다.')
  })

  test('완주하면 맞춤 한 판 더와 이유가 나오고, 이유가 나와도 단추는 움직이지 않는다', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await openHome(page)
    await button(page, '시작').click()
    const first = await readPuzzle(page)
    await solveBoard(page, first)
    const more = button(page, '맞춤 한 판 더')
    const reason = page.locator('.next > p')
    await expect(more).toBeVisible()
    const before = (await more.boundingBox())!
    await expect(reason).toHaveText(COMPARED, { timeout: 15_000 })
    expect(await more.boundingBox()).toEqual(before)
    const named = COMPARED.exec(await reason.innerText())![2]!

    await more.click()
    await expect(board(page)).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(named)
    const second = await readPuzzle(page)
    expect(second.givens).not.toEqual(first.givens)

    // 첫 판을 풀었으므로 홈의 설명도 첫날의 말이 아니다.
    await button(page, '홈').click()
    await expect(text(page)).toHaveText(PICKED, { timeout: 15_000 })
  })

  test('등급을 직접 고른 판은 지금까지처럼 같은 등급을 권한다', async ({ page }) => {
    await solveBoard(page, await startGame(page, '초급'))
    await expect(button(page, '초급 한 판 더')).toBeVisible()
    await expect(button(page, '맞춤 한 판 더')).toHaveCount(0)
    await expect(page.locator('.next > p')).toHaveCount(0)
  })

  test('기록이 쌓이면 고른 등급을, 한 단계 위면 그렇다고 알린다', async ({ page }) => {
    await withRecords(page, [{ difficulty: 'medium' }])
    await expect(text(page)).toHaveText(
      /^한 단계 위인 상급 판입니다\. 쌍과 교차 소거로 옹이를 넘는 단계입니다\. 옹이는 모두 \d+개입니다\.$/,
      { timeout: 15_000 },
    )
    await expect(page.locator('.tally')).toContainText('상급')

    // 상급까지 혼자 풀고 한 번 고전했으면 상급에 머문다.
    await store(page, 'games', 'copies', [
      { difficulty: 'medium' },
      { difficulty: 'hard' },
      { difficulty: 'hard', hintsUsed: 1 },
    ])
    await openHome(page)
    await expect(text(page)).toHaveText(
      /^지금까지 푼 기록에 맞춰 상급 판을 골랐습니다\. 막히는 구간인 옹이는 모두 \d+개입니다\.$/,
      { timeout: 15_000 },
    )
  })

  test('판을 미리 만들지 못해도 시작할 수 있다', async ({ page }) => {
    await page.addInitScript(() => {
      // 문제를 만드는 Worker만 열리지 않게 한다.
      const Real = window.Worker
      window.Worker = class extends Real {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(String(url).includes('generator') ? '/missing-worker.js' : url, options)
        }
      }
    })
    await openHome(page)
    await expect(text(page)).toHaveText(FIRST_DAY)
    await button(page, '시작').click()
    await expect(board(page)).toBeVisible()
    await solveBoard(page, await readPuzzle(page))
    await expect(page.locator('.next > p')).toHaveText('지금까지 푼 기록에 맞춰 판을 고릅니다.')
    await button(page, '맞춤 한 판 더').click()
    await expect(board(page)).toBeVisible()
  })

  test('390px에서도 여섯 단추가 잘리지 않고, 설명이 바뀌어도 단추가 움직이지 않는다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openHome(page)
    const check = async (): Promise<void> => {
      expect(await overflow(page)).toBeLessThanOrEqual(0)
      for (const one of await grades(page).all()) {
        const { inside, height } = await one.evaluate(element => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const [glyphs, box] = [range.getBoundingClientRect(), element.getBoundingClientRect()]
          return {
            inside:
              glyphs.left >= box.left && glyphs.right <= box.right && box.right <= innerWidth,
            height: glyphs.height,
          }
        })
        expect(inside, await one.innerText()).toBe(true)
        expect(height, '한 줄').toBeLessThan(30)
      }
    }
    await check()
    const row = async (): Promise<number> => (await grade(page, '맞춤').boundingBox())!.y
    const gap = async (): Promise<number> => (await row()) - (await text(page).boundingBox())!.y
    const before = await gap()
    await grade(page, '전문가').click()
    expect(await gap()).toBe(before)
    await withRecords(page, [{ difficulty: 'medium' }, { difficulty: 'hard' }])
    await expect(text(page)).toContainText('한 단계 위인 전문가 판', { timeout: 15_000 })
    await check()
    expect(await gap()).toBe(before)

    // 등급 설명이 가장 긴 마스터
    await store(page, 'games', 'copies', [
      { difficulty: 'medium' },
      { difficulty: 'hard' },
      { difficulty: 'expert' },
    ])
    await openHome(page)
    await expect(text(page)).toHaveText(/^한 단계 위인 마스터 판.+옹이는 모두 \d+개입니다\.$/, {
      timeout: 15_000,
    })
    expect(await gap()).toBe(before)
  })
})
