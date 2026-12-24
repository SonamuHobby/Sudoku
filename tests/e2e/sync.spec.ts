import AxeBuilder from '@axe-core/playwright'
import { type Browser, expect, type Page, test } from '@playwright/test'
import {
  board,
  button,
  cellAt,
  openHome,
  padKey,
  resumeSaved,
  solveBoard,
  startFromHome,
} from './helpers.ts'

/**
 * Windows 앱에서만 되는 기능이라 앱의 명령(src-tauri/src/sync.rs)을 흉내 낸다.
 * 파일은 시험이 들고 있어 두 브라우저가 같은 구글 계정으로 로그인한 두 PC가 된다. 실제 앱은 docs/08 8.2에서 확인한다.
 */
class Cloud {
  files = new Map<string, { data: string; stamp: number }>()
  error: string | null = null
  private clock = 1

  answer(pc: PcState, command: string, args: Record<string, unknown>) {
    const link = { account: 'pine.tree.on.the.hill@example.com' }
    const entry = (id: string) => ({ id, stamp: String(this.files.get(id)!.stamp), mine: id === pc.file })
    if (this.error && ['sync_list', 'sync_read', 'sync_write'].includes(command)) return { error: this.error }
    switch (command) {
      case 'sync_linked':
        return { value: pc.linked ? link : null }
      case 'sync_login':
        if (!pc.registered) return { error: 'unregistered' }
        if (pc.refused) return { error: 'failed' }
        this.error = null
        return pc.away ? new Promise(resolve => (pc.finish = () => resolve({ value: null }))) : { value: link }
      case 'sync_refusal':
        return { value: 'drive 500 backendError' }
      case 'sync_cancel':
        pc.finish?.()
        return { value: null }
      case 'sync_confirm':
        pc.linked = true
        return { value: null }
      case 'sync_unlink':
        pc.linked = false
        return { value: null }
      case 'sync_list':
        return { value: [...this.files.keys()].map(entry) }
      case 'sync_read':
        return { bytes: this.files.get(String(args.id))!.data }
      case 'sync_write':
        this.files.set(pc.file, { data: String(args.data), stamp: this.clock++ })
        return { value: entry(pc.file) }
      default:
        return { value: null }
    }
  }
}

interface PcState {
  file: string
  /** 구글에 등록한 정보를 넣고 만든 앱 */
  registered: boolean
  /** 구글이 까닭을 알 수 없게 거절한다 */
  refused?: boolean
  linked: boolean
  /** 브라우저를 열어 두고 로그인하지 않는다 */
  away: boolean
  finish?: () => void
}

interface Pc {
  page: Page
  state: PcState
  /** 앱이 창에 시킨 일 */
  window: string[]
  /** 창 닫기 단추를 누른다 */
  close(): Promise<void>
}

async function openPc(browser: Browser, cloud: Cloud, id: string, more: Partial<PcState> = {}): Promise<Pc> {
  const context = await browser.newContext()
  const state: PcState = { file: id, registered: true, linked: false, away: false, ...more }
  const calls: string[] = []
  await context.exposeFunction('answer', (command: string, args: Record<string, unknown>) => {
    if (command.startsWith('plugin:window|')) calls.push(command.slice('plugin:window|'.length))
    return cloud.answer(state, command, args)
  })
  await context.addInitScript(() => {
    type Answer = { value?: unknown; bytes?: string; error?: string }
    const scope = globalThis as unknown as {
      answer(command: string, args: unknown): Promise<Answer>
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
      async invoke(command: string, args: Record<string, unknown> | Uint8Array) {
        if (command === 'plugin:event|listen') {
          const { event, handler } = args as { event: string; handler: number }
          if (event === 'tauri://close-requested') scope.onClose = handler
          return handler
        }
        const sent =
          args instanceof Uint8Array
            ? { data: btoa(Array.from(args, byte => String.fromCharCode(byte)).join('')) }
            : args
        const { value, bytes, error } = await scope.answer(command, sent)
        if (error) throw error
        if (bytes === undefined) return value
        return Uint8Array.from(atob(bytes), char => char.charCodeAt(0)).buffer
      },
    }
  })
  const page = await context.newPage()
  await openHome(page)
  return {
    page,
    state,
    window: calls,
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

const settings = (page: Page) => page.getByRole('dialog', { name: '설정' })
const section = (page: Page) => page.getByRole('group', { name: '내 계정' })
const account = (page: Page) => page.getByRole('button', { name: /^내 계정/ })

/** 첫 화면에서 로그인하고 기록을 가져올 때까지 기다린다 */
async function link(page: Page): Promise<void> {
  await button(page, '구글로 로그인').click()
  await expect(account(page)).toHaveAccessibleName(/저장됨$/)
}

/** 창으로 돌아온다 */
const comeBack = (page: Page): Promise<unknown> =>
  page.evaluate(() => window.dispatchEvent(new Event('focus')))
const goAway = (page: Page): Promise<unknown> =>
  page.evaluate(() => window.dispatchEvent(new Event('blur')))

/** work를 하면 그 PC의 파일이 새로 쓰인다 */
async function expectWrite(cloud: Cloud, id: string, work: () => Promise<unknown>): Promise<void> {
  const writtenAt = () => cloud.files.get(id)?.stamp ?? 0
  const before = writtenAt()
  await work()
  await expect.poll(writtenAt).toBeGreaterThan(before)
}

const finished = (page: Page, count: number) => page.getByText(`올해 완주한 ${count}판`)

test.describe('TC-E2E-21 구글 로그인', () => {
  test('다른 자리에서 로그인하면 묻지 않고 바로 칭호와 통계, 풀던 판이 이어진다', async ({ browser }) => {
    const cloud = new Cloud()
    const atHome = await openPc(browser, cloud, 'home')
    await link(atHome.page)
    // 로그인하고 돌아왔을 때 단추에 초점 테두리가 남지 않는다.
    await expect(account(atHome.page)).not.toBeFocused()
    await solveBoard(atHome.page, await startFromHome(atHome.page, '초급'))
    await expectWrite(cloud, 'home', () => expect(atHome.page.locator('.cone-gain')).toBeVisible())
    await button(atHome.page, '홈').click()
    const { blanks, solution } = await startFromHome(atHome.page, '중급')
    await cellAt(atHome.page, blanks[0]!).click()
    await padKey(atHome.page, solution[blanks[0]!]!).click()
    await expectWrite(cloud, 'home', atHome.close)

    const office = await openPc(browser, cloud, 'office')
    await expect(resumeSaved(office.page)).toHaveCount(0)
    const pick = office.page.locator('.new-game-text')
    await expect(pick).toContainText('첫 판은 중급으로 시작합니다.')
    await link(office.page)
    await expect(finished(office.page, 1)).toBeVisible()
    // 가져온 기록에 맞춰 맞춤도 다시 고른다.
    await expect(pick).toContainText('지금까지 푼 기록에 맞춰')
    await expect(office.page.getByRole('main')).toContainText('뿌리까지 솔방울 15개')
    await resumeSaved(office.page).click()
    await expect(cellAt(office.page, blanks[0]!)).toHaveAccessibleName(/입력 숫자/)
  })

  test('로그인하지 않고 푼 기록이 있으면 합칠지 묻고, 로그아웃하면 이 PC에서는 보이지 않는다', async ({
    browser,
  }) => {
    const cloud = new Cloud()
    const play = async (page: Page): Promise<void> => {
      await solveBoard(page, await startFromHome(page, '초급'))
      await expect(page.locator('.cone-gain')).toBeVisible()
      await button(page, '홈').click()
      await expect(finished(page, 1)).toBeVisible()
    }
    const atHome = await openPc(browser, cloud, 'home')
    await play(atHome.page)
    await link(atHome.page)
    const { page } = await openPc(browser, cloud, 'office')
    await play(page)
    await button(page, '구글로 로그인').click()
    await expect(page.getByRole('heading', { name: '로그인하지 않고 푼 기록이 있습니다' })).toBeVisible()
    await expect(button(page, '내 계정에 합치기')).toBeFocused()
    await button(page, '내 계정에 합치기').click()
    await expect(finished(page, 2)).toBeVisible()

    await account(page).click()
    await section(page).getByRole('button', { name: '로그아웃' }).click()
    await expect(section(page).getByRole('button', { name: '취소' })).toBeFocused()
    await section(page).getByRole('button', { name: '로그아웃' }).click()
    await expect(settings(page)).toBeHidden()
    await expect(page.getByText('올해 첫 판을 풀면')).toBeVisible()
    await link(page)
    await expect(finished(page, 2)).toBeVisible()
  })

  test('집에서 풀던 판을 회사에서 이어 풀고, 집에 열어 둔 창에서도 그 내용으로 이어진다', async ({
    browser,
  }) => {
    const cloud = new Cloud()
    const atHome = await openPc(browser, cloud, 'home')
    await link(atHome.page)
    const { blanks, solution } = await startFromHome(atHome.page, '초급')
    const [first, second] = [blanks[0]!, blanks[1]!]
    await cellAt(atHome.page, first).click()
    await padKey(atHome.page, solution[first]!).click()
    await expectWrite(cloud, 'home', () => goAway(atHome.page))

    const office = await openPc(browser, cloud, 'office')
    await link(office.page)
    await resumeSaved(office.page).click()
    await expect(cellAt(office.page, first)).toHaveAccessibleName(/입력 숫자/)
    await cellAt(office.page, second).click()
    await padKey(office.page, solution[second]!).click()
    await expectWrite(cloud, 'office', () => goAway(office.page))

    await comeBack(atHome.page)
    // 멈춰 있던 판은 멈춘 채로 바뀐다.
    await button(atHome.page, '이어서 풀기').click()
    await expect(cellAt(atHome.page, second)).toHaveAccessibleName(/입력 숫자/)
    const notice = atHome.page.getByRole('status').filter({ hasText: '다른 자리에서 푼 데까지 이어집니다' })
    await expect(notice).toBeVisible()
    await notice.getByRole('button', { name: '닫기' }).click()
    await expect(notice).toBeHidden()
    await expect(board(atHome.page)).toBeVisible()
    await button(atHome.page, '홈').click()
    await expect(resumeSaved(atHome.page)).toBeVisible()
    await expect(atHome.page.getByText('이미 마쳤습니다')).toBeHidden()

    // 회사에서 끝내면 집에서는 이어서 풀 것이 없다고 알린다.
    await resumeSaved(atHome.page).click()
    await expectWrite(cloud, 'home', () => goAway(atHome.page))
    await comeBack(office.page)
    await button(office.page, '이어서 풀기').click()
    await expectWrite(cloud, 'office', async () => {
      await solveBoard(office.page, { givens: [], blanks, solution })
      await expect(office.page.locator('.cone-gain')).toBeVisible()
    })
    await comeBack(atHome.page)
    await expect(atHome.page.getByText('열어 두었던 판은 다른 자리에서 이미 마쳤습니다.')).toBeVisible()
    await expect(finished(atHome.page, 1)).toBeVisible()
    await button(atHome.page, '확인').click()
    await expect(atHome.page.getByText('이미 마쳤습니다')).toBeHidden()
  })

  test('창을 닫으면 숨긴 채 마지막 기록까지 쓴 다음에 닫힌다', async ({ browser }) => {
    const cloud = new Cloud()
    const pc = await openPc(browser, cloud, 'home')
    await link(pc.page)
    const { blanks, solution } = await startFromHome(pc.page, '초급')
    await cellAt(pc.page, blanks[0]!).click()
    await padKey(pc.page, solution[blanks[0]!]!).click()
    await expectWrite(cloud, 'home', pc.close)
    await expect.poll(() => pc.window).toEqual(['set_title', 'hide', 'destroy'])
  })

  test('로그인이 풀리면 첫 화면에서 다시 로그인하고, 인터넷이 없는 것은 단추에만 보인다', async ({ browser }) => {
    const cloud = new Cloud()
    const { page } = await openPc(browser, cloud, 'home')
    await link(page)
    cloud.error = 'signedOut'
    await comeBack(page)
    await expect(page.getByText('구글 로그인이 풀렸습니다.')).toBeVisible()
    await expect(account(page)).toHaveAccessibleName(/로그인 풀림$/)
    await button(page, '다시 로그인').click()
    await expect(account(page)).toHaveAccessibleName(/저장됨$/)
    await expect(page.getByText('구글 로그인이 풀렸습니다.')).toBeHidden()

    cloud.error = 'offline'
    await comeBack(page)
    await expect(account(page)).toHaveAccessibleName(/연결 안 됨$/)
    await expect(page.getByText('저장하지 못하고 있습니다')).toBeHidden()
    await account(page).click()
    await expect(section(page).getByText('이 PC에 모아 두고 있습니다.')).toBeVisible()
  })

  test('브라우저에서 로그인하지 않아도 그만둘 수 있고, 등록하지 않은 앱이면 까닭을 알린다', async ({ browser }) => {
    const waiting = await openPc(browser, new Cloud(), 'home', { away: true })
    await button(waiting.page, '구글로 로그인').click()
    await expect(waiting.page.getByText('열린 브라우저에서')).toBeVisible()
    await button(waiting.page, '그만두기').click()
    await expect(waiting.page.getByText('열린 브라우저에서')).toBeHidden()
    await expect(button(waiting.page, '구글로 로그인')).toBeEnabled()

    const { page } = await openPc(browser, new Cloud(), 'office', { registered: false })
    await button(page, '구글로 로그인').click()
    await expect(page.getByRole('alert')).toContainText('아직 구글에 등록하지 않은 앱')
    await button(page, '확인').click()
    await expect(page.getByRole('alert')).toBeHidden()

    const refused = await openPc(browser, new Cloud(), 'cafe', { refused: true })
    await button(refused.page, '구글로 로그인').click()
    await expect(refused.page.getByRole('alert')).toContainText('오류 내용: drive 500 backendError')
  })

  for (const theme of ['솔', '종이', '맑음', '노을', '바다', '벚꽃', '밤', '고대비']) {
    test(`로그인과 내 계정이 ${theme} 테마에서도 읽히고 좁은 창에서 넘치지 않는다`, async ({ browser }) => {
      const cloud = new Cloud()
      const other = await openPc(browser, cloud, 'office')
      await solveBoard(other.page, await startFromHome(other.page, '초급'))
      await expect(other.page.locator('.cone-gain')).toBeVisible()
      await button(other.page, '홈').click()
      await link(other.page)

      const { page } = await openPc(browser, cloud, 'home')
      const { blanks, solution } = await startFromHome(page, '초급')
      await cellAt(page, blanks[0]!).click()
      await padKey(page, solution[blanks[0]!]!).click()
      await button(page, '홈').click()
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
      await check('dialog.settings')
      await settings(page).getByRole('button', { name: '닫기' }).click()
      await button(page, '구글로 로그인').click()
      await expect(button(page, '계정 기록만 쓰기')).toBeVisible()
      await check('main')
      await button(page, '계정 기록만 쓰기').click()
      await expect(account(page)).toHaveAccessibleName(/저장됨$/)
      await check('main')
      await account(page).click()
      await section(page).getByRole('button', { name: '로그아웃' }).click()
      await check('dialog.settings')
    })
  }
})

test('TC-E2E-21 웹에서는 로그인이 나오지 않는다', async ({ page }) => {
  await openHome(page)
  await expect(button(page, '구글로 로그인')).toHaveCount(0)
  await button(page, '설정').click()
  await expect(page.getByText('기록 백업', { exact: true })).toBeVisible()
  await expect(section(page)).toHaveCount(0)
})
