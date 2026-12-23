import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { board, expectSavedEvents, startFromHome } from './helpers.ts'

test.use({ serviceWorkers: 'allow' })

const DIST = join(import.meta.dirname, '../../dist')
const home = (page: Page) => page.getByRole('heading', { level: 1, name: '소나무 스도쿠' })
const ready = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => true))

/** 고를 수 있는 첫 빈칸에 1을 놓는다. 여기서는 맞는 숫자인지 중요하지 않다. */
async function putOne(page: Page): Promise<void> {
  await board(page).getByRole('gridcell', { name: /빈 칸/ }).first().click()
  await page.keyboard.press('Digit1')
  await expectSavedEvents(page, 1)
}

test('TC-WIN-03 준비가 끝나면 네트워크 없이 다시 열어 새 판을 시작한다', async ({ page, context }) => {
  const failures: string[] = []
  page.on('pageerror', error => failures.push(error.message))
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await ready(page)

  await context.setOffline(true)
  // 캐시에 없는 주소는 실제로 받지 못해야 한다.
  await expect(page.evaluate(() => fetch(`/none-${Date.now()}`))).rejects.toThrow()
  page.on('requestfailed', request => failures.push(request.url()))
  await page.reload()
  await expect(home(page)).toBeVisible()
  await page.getByRole('button', { name: '설정' }).click()
  await expect(page.getByText('인터넷이 끊겨도 열어서 풀 수 있습니다')).toBeVisible()
  await page.getByRole('button', { name: '닫기' }).click()
  await startFromHome(page, '상급')
  await putOne(page)
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].filter(font => font.status === 'loaded').map(font => font.family)
  })
  expect(fonts.join()).toContain('Pretendard Variable')
  expect(fonts.join()).toContain('Sonamu Numerals')

  await page.reload()
  await page.getByRole('button', { name: /^이어서 풀기/ }).click()
  await expect(board(page).getByRole('gridcell', { name: /입력 숫자 1/ })).toHaveCount(1)
  expect(failures).toEqual([])
})

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

test.describe('새 버전 배포', () => {
  let server: Server
  let url: string
  /** 새 버전을 올린 상태. missing이면 새 버전의 파일 하나가 아직 없다 */
  let next: { missing: boolean } | null

  test.beforeEach(async () => {
    next = null
    server = createServer(async (request, response) => {
      const path = new URL(request.url!, 'http://localhost').pathname.replace(/\/$/, '/index.html')
      const send = (type: string, body: string | Buffer): void => {
        response.writeHead(200, { 'content-type': TYPES[type] }).end(body)
      }
      const page = async (): Promise<string> => {
        const html = await readFile(join(DIST, 'index.html'), 'utf8')
        return next ? html.replace('<title>', '<title>새 ') : html
      }
      if (path === '/index.html') return send('.html', await page())
      if (path === '/sw.js') {
        const worker = await readFile(join(DIST, 'sw.js'), 'utf8')
        const added = worker
          .replace(/'[0-9a-f]{12}'/, "'next'")
          .replace('const FILES = [', 'const FILES = ["assets/next.js",')
        return send('.js', next ? added : worker)
      }
      if (path === '/assets/next.js' && next && !next.missing) return send('.js', 'export {}')
      try {
        send(extname(path), await readFile(join(DIST, path)))
      } catch {
        // 없는 주소에 첫 화면을 돌려주는 호스트를 흉내 낸다.
        send('.html', await page())
      }
    })
    await new Promise<void>(done => server.listen(0, done))
    url = `http://localhost:${(server.address() as AddressInfo).port}/`
  })
  test.afterEach(() => {
    server.closeAllConnections()
    server.close()
  })

  /** 새 버전을 확인하고, 설치가 끝난 상태('installed' 또는 'redundant')를 돌려준다. */
  const update = (page: Page): Promise<string> =>
    page.evaluate(async () => {
      const registration = (await navigator.serviceWorker.getRegistration())!
      await registration.update().catch(() => undefined)
      const worker = registration.installing ?? registration.waiting
      while (worker?.state === 'installing') await new Promise(done => setTimeout(done, 50))
      return worker?.state ?? 'none'
    })

  test('모두 받은 뒤에만, 풀던 창을 건드리지 않고 다음에 열 때 바뀐다', async ({ page, context }) => {
    await page.goto(url)
    await ready(page)
    await startFromHome(page)
    await putOne(page)
    await page.evaluate(() => Object.assign(window, { sameWindow: true }))

    next = { missing: true }
    expect(await update(page)).toBe('redundant')
    await page.reload()
    await expect(page).toHaveTitle('소나무 스도쿠')

    next = { missing: false }
    await page.getByRole('button', { name: /^이어서 풀기/ }).click()
    await page.evaluate(() => Object.assign(window, { sameWindow: true }))
    expect(await update(page)).toBe('installed')
    await expect(board(page)).toBeVisible()
    expect(await page.evaluate(() => 'sameWindow' in window)).toBe(true)
    await page.reload()
    await expect(page).toHaveTitle('소나무 스도쿠')

    await page.close()
    const reopened = await context.newPage()
    await expect(async () => {
      await reopened.goto(url)
      await expect(reopened).toHaveTitle('새 소나무 스도쿠', { timeout: 500 })
    }).toPass()
    await expect
      .poll(() => reopened.evaluate(() => caches.keys()))
      .toEqual(['sonamu-next'])
    await expect(reopened.getByRole('button', { name: /^이어서 풀기/ })).toBeVisible()
  })
})
