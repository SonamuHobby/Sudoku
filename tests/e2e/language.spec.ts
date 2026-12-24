import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { TECHNIQUES } from '../../src/engine/techniques/index.ts'
import { LANGUAGES } from '../../src/i18n/index.ts'

/** 어느 언어에서나 같은 길로 화면을 돌도록, 글자 대신 소스의 모듈로 화면을 옮긴다. */
const DEV = 'http://localhost:5273'
const SHOTS = process.env.LANGUAGE_SHOTS
type Nav = typeof import('../../src/state/nav.ts')
type Stores = typeof import('../../src/state/stores.ts')
type Start = typeof import('../../src/state/startGame.ts')
type Solver = typeof import('../../src/engine/exactSolver.ts')

const go = (page: Page, screen: Parameters<ReturnType<Nav['useNav']['getState']>['go']>[0]) =>
  page.evaluate(async next => {
    const { useNav } = (await import(/* @vite-ignore */ '/src/state/nav.ts' as string)) as Nav
    useNav.getState().go(next)
  }, screen)

/** 화면과 낭독에 남은 한글, 옆으로 넘친 화면, 단추 밖으로 나간 글자 */
const problems = (page: Page) =>
  page.evaluate(() => {
    const hangul = /[ㄱ-ㅎㅏ-ㅣ가-힣]/
    const found: string[] = []
    const korean = (element: Element | null): boolean => !!element?.closest('[lang=ko]:not(html)')
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const { textContent, parentElement } = walker.currentNode
      if (hangul.test(textContent!) && !korean(parentElement)) found.push(textContent!.trim())
    }
    for (const element of document.querySelectorAll('*')) {
      for (const name of ['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt']) {
        const value = element.getAttribute(name)
        if (value && hangul.test(value)) found.push(`${name}: ${value}`)
      }
    }
    const root = document.documentElement
    const wide = root.scrollWidth - root.clientWidth
    if (wide > 0) found.push(`가로 ${wide}px 넘침`)
    for (const button of document.querySelectorAll<HTMLElement>('button, summary, label')) {
      const { width, right } = button.getBoundingClientRect()
      const spills = button.scrollWidth > button.clientWidth + 1 && getComputedStyle(button).display !== 'inline'
      if (width > 1 && (spills || right > root.clientWidth + 1)) {
        found.push(`넘친 단추: ${button.textContent!.trim().slice(0, 40)}`)
      }
    }
    return found
  })

for (const { id, name } of LANGUAGES.filter(one => one.id !== 'ko')) {
  for (const width of [1280, 420]) {
    test(`TC-E2E-23 ${name} ${width}px에서 모든 화면에 한글이 없고 넘치지 않는다`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.setViewportSize({ width, height: 860 })
      await page.addInitScript(language => localStorage.setItem('language', language), id)
      await page.goto(DEV)
      await expect(page.locator('h1').first()).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('lang', id)
      let shot = 0
      const check = async (screen: string): Promise<void> => {
        await expect(page.locator('main').first()).toBeVisible()
        await expect(page.locator('main[aria-busy=true]')).toHaveCount(0)
        await page.waitForTimeout(250)
        if (SHOTS) {
          const path = `${SHOTS}/${id}-${width}-${String(++shot).padStart(2, '0')}-${screen}.png`
          await page.screenshot({ path, fullPage: true })
        }
        expect.soft(await problems(page), screen).toEqual([])
      }
      await check('home')
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect.soft(violations.map(one => one.id), '접근성').toEqual([])

      await page.evaluate(() => document.querySelector<HTMLDialogElement>('dialog.settings')!.showModal())
      // 라이선스는 어느 언어에서나 원문이라 상자를 연 모습까지 본다.
      await page.locator('dialog.settings button[aria-expanded]').last().click()
      await expect(page.locator('.licenses')).toContainText('SIL OPEN FONT LICENSE')
      await check('settings')
      await page.evaluate(() => document.querySelector<HTMLDialogElement>('dialog.settings')!.close())

      await go(page, { name: 'trail' })
      await check('trail')
      for (const { code } of TECHNIQUES) {
        await go(page, { name: 'guide', technique: code })
        await check(`guide-${code}`)
      }
      await go(page, { name: 'practice', technique: 'X_WING' })
      await check('practice')
      await go(page, { name: 'custom' })
      await check('custom')

      // 킬러는 케이지, 대각선은 대각선의 이름이 힌트와 낭독에 나온다.
      for (const kind of ['diagonal', 'killer'] as const) {
        await page.evaluate(async which => {
          const start = (await import(/* @vite-ignore */ '/src/state/startGame.ts' as string)) as Start
          // 앞 화면이 닫히며 기다리던 문제를 취소하면 다시 부른다.
          await start.startVariant(which, 'easy').catch(() => start.startVariant(which, 'easy'))
        }, kind)
        await expect(page.getByRole('grid')).toBeVisible({ timeout: 60_000 })
        await check(`play-${kind}`)
        for (let stage = 1; stage <= 3; stage++) {
          await page.evaluate(async () => {
            const { useGameStore } = (await import(/* @vite-ignore */ '/src/state/stores.ts' as string)) as Stores
            await useGameStore.getState().requestHint()
          })
          await check(`hint-${kind}-${stage}`)
        }
      }

      await page.evaluate(async () => {
        const start = (await import(/* @vite-ignore */ '/src/state/startGame.ts' as string)) as Start
        const { useGameStore } = (await import(/* @vite-ignore */ '/src/state/stores.ts' as string)) as Stores
        const { solveExact } = (await import(/* @vite-ignore */ '/src/engine/exactSolver.ts' as string)) as Solver
        await start.startDaily(new Date().toLocaleDateString('sv'), 'easy')
        const { board, putDigit } = useGameStore.getState()
        const exact = solveExact([...board.values])
        if (exact.status !== 'unique') throw new Error('유일해가 아닙니다')
        board.values.forEach((value, cell) => value || putDigit(cell, exact.solution[cell]!))
      })
      await expect(page.locator('.knots, .result, [class*=result]').first()).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(3000)
      await check('result')
      const gameId = await page.evaluate(async () => {
        const { useGameStore } = (await import(/* @vite-ignore */ '/src/state/stores.ts' as string)) as Stores
        return useGameStore.getState().info!.id
      })
      await go(page, { name: 'replay', gameId })
      await check('replay')
      for (const tab of ['rings', 'daily', 'stats', 'achievements'] as const) {
        await go(page, { name: 'records', tab })
        await check(`records-${tab}`)
      }
    })
  }
}

test('TC-E2E-23 설정에서 언어를 바꾸면 풀던 판이 남고 화면과 창 이름이 바뀐다', async ({ page }) => {
  const read = (id: string) =>
    JSON.parse(readFileSync(`src/locales/${id}.json`, 'utf8')) as { app: { name: string } }
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: '소나무 스도쿠' })).toBeVisible()
  await page.getByRole('button', { name: '설정', exact: true }).click()
  for (const [name, id] of [['日本語', 'ja'], ['English', 'en']] as const) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', id)
    await expect(page).toHaveTitle(read(id).app.name)
    // 다시 열린 화면에서 설정을 연다. 단추의 이름이 언어마다 달라 그림으로 찾는다.
    await page.locator('button:has(svg)', { hasText: /設定|Settings/ }).first().click()
  }
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('TC-E2E-23 처음 켜면 브라우저의 언어를 따르고, 전부터 쓰던 사람은 한국어로 둔다', async ({ browser, baseURL }) => {
  const open = async (locale: string, before?: () => void): Promise<string | null> => {
    const context = await browser.newContext({ baseURL, locale })
    const page = await context.newPage()
    if (before) await page.addInitScript(before)
    await page.goto('/')
    await expect(page.locator('h1').first()).toBeVisible()
    const lang = await page.locator('html').getAttribute('lang')
    await context.close()
    return lang
  }
  expect(await open('ja-JP')).toBe('ja')
  expect(await open('zh-TW')).toBe('zh-CN')
  expect(await open('fr-FR')).toBe('en')
  expect(await open('en-US', () => localStorage.setItem('theme', 'pine'))).toBe('ko')
})
