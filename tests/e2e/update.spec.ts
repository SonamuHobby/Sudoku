import { gzipSync } from 'node:zlib'
import AxeBuilder from '@axe-core/playwright'
import { type Browser, expect, type Page, test } from '@playwright/test'
import { button, cellAt, home, openHome, padKey, startFromHome, storedGames } from './helpers.ts'

/**
 * Windows 앱에서만 되는 기능이라 앱의 명령(src-tauri/src/update.rs)을 흉내 낸다.
 * 서명을 확인하고 실제로 설치하는 것은 여기서 볼 수 없어 docs/08 8.2에서 확인한다.
 */
interface AppState {
  /** 켜져 있는 앱의 버전 */
  version: string
  /** 서버에 있는 새 버전. 없으면 null */
  next: { version: string; notes: string } | null
  /** 명령이 실패하면 던지는 말 */
  errors: Partial<Record<'update_check' | 'update_download' | 'update_install', string>>
  /** 로그인한 계정에 더 새로운 앱이 쓴 기록이 있다 */
  newer?: boolean
  /** 있으면 확인하는 답이 이만큼 늦는다 */
  hold?: Promise<void>
}

const NOTES = {
  ko: '네 언어로 할 수 있습니다.\n<b>자동</b>으로 업데이트합니다.',
  en: 'Four languages.',
}
const NEXT = { version: '1.0.12', notes: JSON.stringify(NOTES) }

interface App {
  page: Page
  state: AppState
  /** 창에 시킨 일과 설치. 저장과의 순서를 본다 */
  calls: string[]
  /** 창 닫기 단추를 누른다 */
  close(): Promise<void>
}

async function openApp(browser: Browser, more: Partial<AppState> = {}): Promise<App> {
  const context = await browser.newContext()
  const state: AppState = { version: '1.0.9', next: NEXT, errors: {}, ...more }
  const calls: string[] = []
  await context.exposeFunction('answer', async (command: string, args: { restart?: boolean }) => {
    if (command.startsWith('plugin:window|')) calls.push(command.slice('plugin:window|'.length))
    if (command === 'update_install') calls.push(args.restart ? 'install, restart' : 'install')
    if (command === 'update_check') await state.hold
    const error = state.errors[command as keyof AppState['errors']]
    if (error) return { error }
    if (command === 'update_version') return { value: state.version }
    if (command === 'update_check') return { value: state.next }
    if (state.newer) {
      if (command === 'sync_linked') return { value: { account: 'pine@example.com' } }
      if (command === 'sync_list') return { value: [{ id: 'office', stamp: '1', mine: false }] }
      if (command === 'sync_write') return { value: { id: 'mine', stamp: '1', mine: true } }
      if (command === 'sync_read') return { bytes: [...gzipSync('{"schemaVersion":2}')] }
    }
    return { value: null }
  })
  await context.addInitScript(() => {
    const scope = globalThis as unknown as {
      answer(command: string, args: unknown): Promise<{ value?: unknown; bytes?: number[]; error?: string }>
      isTauri: boolean
      onClose?: number
      callbacks: Map<number, (event: unknown) => void>
      __TAURI_INTERNALS__: unknown
      __TAURI_EVENT_PLUGIN_INTERNALS__: unknown
    }
    scope.isTauri = true
    scope.callbacks = new Map()
    scope.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined }
    scope.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback(callback: (event: unknown) => void) {
        const id = scope.callbacks.size + 1
        scope.callbacks.set(id, callback)
        return id
      },
      async invoke(command: string, args?: Record<string, unknown> | Uint8Array) {
        if (command === 'plugin:event|listen') {
          const { event, handler } = args as { event: string; handler: number }
          if (event === 'tauri://close-requested') scope.onClose = handler
          return handler
        }
        const sent = args instanceof Uint8Array ? {} : (args ?? {})
        const { value, bytes, error } = await scope.answer(command, sent)
        if (error) throw error
        return bytes ? new Uint8Array(bytes).buffer : value
      },
    }
  })
  const page = await context.newPage()
  await openHome(page)
  return {
    page,
    state,
    calls,
    close: () =>
      page.evaluate(() => {
        const scope = globalThis as unknown as {
          onClose: number
          callbacks: Map<number, (event: unknown) => void>
        }
        scope.callbacks.get(scope.onClose)!({ event: 'tauri://close-requested', id: 1, payload: null })
      }),
  }
}

/** 첫 화면의 안내. 닫혀 있는 설정 창에도 같은 글이 있어 나눈다 */
const notice = (page: Page) => page.locator('.ask')
const ready = (page: Page) => notice(page).getByText('새 버전이 준비되었습니다.')
const settings = (page: Page) => page.getByRole('dialog', { name: '설정' })
const section = (page: Page) => page.getByRole('group', { name: '업데이트', exact: true })
const inSection = (page: Page, name: string) => section(page).getByRole('button', { name, exact: true })
/** 창에 시킨 일 가운데 제목을 바꾸는 것은 빼고 본다 */
const done = ({ calls }: App) => calls.filter(call => call !== 'set_title')

test.describe('TC-E2E-24 자동 업데이트', () => {
  test('첫 화면에서 달라진 점을 보고 바로 업데이트한다', async ({ browser }) => {
    const app = await openApp(browser)
    const { page } = app
    await expect(ready(page)).toBeVisible()
    const notes = notice(page).getByText('네 언어로 할 수 있습니다.')
    await expect(notes).toBeHidden()
    await button(page, '달라진 점').click()
    await expect(button(page, '달라진 점')).toHaveAttribute('aria-expanded', 'true')
    // 글은 태그로 읽지 않고 적은 그대로 보인다.
    await expect(notes).toContainText('<b>자동</b>으로 업데이트합니다.')
    await button(page, '달라진 점').click()
    await expect(notes).toBeHidden()
    expect(done(app)).toEqual([])
    await button(page, '지금 업데이트').click()
    await expect.poll(() => done(app)).toEqual(['install, restart'])
  })

  test('설치하지 못하면 까닭을 알리고 그대로 놀 수 있다', async ({ browser }) => {
    const { page } = await openApp(browser, { errors: { update_install: 'busy' } })
    await button(page, '지금 업데이트').click()
    await expect(notice(page).getByText('게임이 하나 더 켜져 있습니다.')).toBeVisible()
    await expect(button(page, '지금 업데이트')).toBeEnabled()
    await startFromHome(page, '초급')
  })

  test('푸는 중에는 알리지 않고, 홈으로 나오면 보인다', async ({ browser }) => {
    let release = (): void => undefined
    const hold = new Promise<void>(resolve => (release = resolve))
    const { page } = await openApp(browser, { hold })
    await startFromHome(page, '초급')
    release()
    // 다 받을 시간을 준다.
    await page.waitForTimeout(500)
    await expect(page.getByText('새 버전')).toHaveCount(0)
    await expect(page.getByText('업데이트')).toHaveCount(0)
    await button(page, '홈').click()
    await expect(ready(page)).toBeVisible()
  })

  test('게임을 끄면 마지막 입력을 저장한 뒤 창을 숨기고 설치한다', async ({ browser }) => {
    const app = await openApp(browser)
    const { page } = app
    await expect(ready(page)).toBeVisible()
    const { blanks, solution } = await startFromHome(page, '초급')
    await cellAt(page, blanks[0]!).click()
    await padKey(page, solution[blanks[0]!]!).click()
    await app.close()
    await expect.poll(() => done(app)).toEqual(['hide', 'install', 'destroy'])
    expect((await storedGames(page)).find(game => game.status === 'active')?.events).toBe(1)
  })

  test('확인하지 못하면 첫 화면은 조용하고, 설정에서 직접 확인하면 결과를 알린다', async ({ browser }) => {
    const app = await openApp(browser, { errors: { update_check: 'offline' } })
    const { page, state } = app
    await button(page, '설정').click()
    await expect(section(page)).toContainText('1.0.9')
    await expect(section(page).getByRole('status')).toBeEmpty()
    await inSection(page, '업데이트 확인').click()
    await expect(section(page).getByRole('status')).toContainText('인터넷에 연결되지 않아')
    state.errors = { update_download: 'failed' }
    await inSection(page, '업데이트 확인').click()
    await expect(section(page).getByRole('status')).toContainText('새 버전을 받지 못했습니다.')
    Object.assign(state, { errors: {}, next: null })
    await inSection(page, '업데이트 확인').click()
    await expect(section(page).getByRole('status')).toContainText('가장 새로운 버전입니다.')
    state.next = NEXT
    await inSection(page, '업데이트 확인').click()
    await expect(section(page).getByRole('status')).toContainText('1.0.12가 준비되었습니다.')
    await inSection(page, '달라진 점').click()
    await expect(section(page)).toContainText('네 언어로 할 수 있습니다.')
    await inSection(page, '지금 업데이트').click()
    await expect.poll(() => done(app)).toEqual(['install, restart'])
  })

  test('다른 PC가 더 새로운 버전을 쓴다는 안내에서 바로 받아 업데이트한다', async ({ browser }) => {
    const app = await openApp(browser, { newer: true, next: null })
    const { page, state } = app
    await button(page, '설정').click()
    const account = page.getByRole('group', { name: '내 계정' })
    await expect(account.getByRole('alert')).toContainText('더 새로운 버전')
    state.next = NEXT
    await account.getByRole('button', { name: '지금 업데이트' }).click()
    await expect.poll(() => done(app)).toEqual(['install, restart'])
  })

  test('자동 업데이트를 끄면 다시 켜도 확인하지 않고, 끌 때 설치하지 않는다', async ({ browser }) => {
    const app = await openApp(browser, { next: null })
    const { page, state } = app
    await button(page, '설정').click()
    const auto = section(page).getByRole('checkbox', { name: '자동으로 업데이트' })
    await expect(auto).toBeChecked()
    await auto.uncheck()
    state.next = NEXT
    await page.reload()
    await button(page, '설정').click()
    await expect(auto).not.toBeChecked()
    await expect(section(page)).toContainText('1.0.9')
    await expect(section(page).getByRole('status')).toBeEmpty()
    await inSection(page, '업데이트 확인').click()
    await expect(inSection(page, '지금 업데이트')).toBeVisible()
    await app.close()
    await expect.poll(() => done(app)).toEqual(['destroy'])
  })

  test('새 버전을 처음 켜면 업데이트했다고 한 번만 알린다', async ({ browser }) => {
    const { page, state } = await openApp(browser, { next: null })
    const updated = page.getByText('1.0.12로 업데이트했습니다.')
    await button(page, '설정').click()
    await expect(section(page)).toContainText('1.0.9')
    await expect(updated).toHaveCount(0)
    state.version = '1.0.12'
    await page.reload()
    await expect(updated).toBeVisible()
    await startFromHome(page, '초급')
    await button(page, '홈').click()
    await expect(home(page)).toBeVisible()
    await expect(updated).toHaveCount(0)
    await page.reload()
    await button(page, '설정').click()
    await expect(section(page)).toContainText('1.0.12')
    await expect(updated).toHaveCount(0)
  })

  for (const theme of ['솔', '종이', '맑음', '노을', '바다', '벚꽃', '밤', '고대비']) {
    test(`업데이트 안내와 설정이 ${theme} 테마에서도 읽히고 좁은 창에서 넘치지 않는다`, async ({ browser }) => {
      const { page } = await openApp(browser, { errors: { update_install: 'busy' } })
      const check = async (within: string): Promise<void> => {
        for (const width of [1280, 420]) {
          await page.setViewportSize({ width, height: 860 })
          expect(await page.locator(within).evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
          const { violations } = await new AxeBuilder({ page }).include(within).analyze()
          expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([])
        }
      }
      await button(page, '설정').click()
      await page.locator('label.theme', { hasText: theme }).click()
      await inSection(page, '달라진 점').click()
      await inSection(page, '지금 업데이트').click()
      await expect(section(page)).toContainText('게임이 하나 더 켜져 있습니다.')
      await check('dialog.settings')
      await settings(page).getByRole('button', { name: '닫기' }).click()
      await button(page, '달라진 점').click()
      await check('main')
    })
  }
})

test('TC-E2E-24 웹에서는 업데이트가 나오지 않는다', async ({ page }) => {
  await openHome(page)
  await expect(page.getByText('업데이트')).toHaveCount(0)
  await button(page, '설정').click()
  await expect(page.getByText('기록 백업', { exact: true })).toBeVisible()
  await expect(section(page)).toHaveCount(0)
})
