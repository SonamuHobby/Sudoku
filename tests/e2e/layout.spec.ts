import { expect, type Locator, type Page, test } from '@playwright/test'
import { board, button, cellAt, startGame } from './helpers.ts'

const SIZES = [
  [390, 844],
  [420, 680],
  [859, 860],
  [860, 860],
  [1179, 860],
  [1180, 860],
  [1280, 860],
] as const

type Box = { x: number; y: number; width: number; height: number }
const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

const TOOLS = [
  '되돌리기',
  '다시 실행',
  '지우기',
  '메모',
  '숫자 고정',
  '마법봉',
  '힌트',
  '이유 묻기',
  '메모 채우기',
  '보드 보관',
]

for (const [width, height] of SIZES) {
  test(`TC-E2E-07 ${width}x${height}에서 잘리지 않고 모든 도구에 닿는다`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(button(page, '시작')).toBeVisible()
    expect(await overflow(page), '홈 가로 넘침').toBeLessThanOrEqual(0)
    await startGame(page)
    expect(await overflow(page), '플레이 가로 넘침').toBeLessThanOrEqual(0)

    const pad = page.getByRole('group', { name: '숫자 입력' })
    const parts: [string, Locator][] = [
      ['보드', board(page)],
      ...Array.from({ length: 9 }, (_, i): [string, Locator] => [
        `숫자 ${i + 1}`,
        pad.getByRole('button').nth(i),
      ]),
      ...[...TOOLS, '홈', '설정', '다시 시작', '일시정지'].map((name): [string, Locator] => [
        name,
        button(page, name),
      ]),
    ]
    const boxes: [string, Box][] = []
    for (const [name, locator] of parts) {
      await expect(locator, name).toBeVisible()
      const box = (await locator.boundingBox())!
      expect(box.x, `${name} 왼쪽`).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, `${name} 오른쪽`).toBeLessThanOrEqual(width + 0.5)
      boxes.push([name, box])
    }
    const clashes = boxes.flatMap(([a, p], i) =>
      boxes.slice(i + 1).flatMap(([b, q]) => (overlaps(p, q) ? [`${a} / ${b}`] : [])),
    )
    expect(clashes).toEqual([])
    // 도구 버튼의 글자는 좁은 화면에서도 숨기지 않는다.
    for (const name of ['되돌리기', '지우기', '메모']) {
      await expect(button(page, name).getByText(name, { exact: true })).toBeVisible()
    }
    if (width === 1280) {
      // Windows 기본 창에서는 스크롤 없이 한 화면에 들어온다.
      for (const [name, box] of boxes) {
        expect(box.y + box.height, `${name} 아래쪽`).toBeLessThanOrEqual(height)
      }
    }
  })
}

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`배율 ${scale * 100}%에서 칸과 선이 물리 픽셀에 맞는다`, async ({ browser, baseURL }) => {
    for (const viewport of [
      { width: 1280, height: 860 },
      { width: 1003, height: 777 },
      { width: 411, height: 731 },
    ]) {
      const context = await browser.newContext({
        baseURL,
        deviceScaleFactor: scale,
        viewport,
      })
      const page = await context.newPage()
      await startGame(page)
      const cells = await board(page)
        .getByRole('gridcell')
        .evaluateAll(list =>
          list.map(cell => {
            const { left, top, right, bottom } = cell.getBoundingClientRect()
            return [left, top, right, bottom].map(edge => edge * devicePixelRatio)
          }),
        )
      expect(cells).toHaveLength(81)
      const at = `${viewport.width}px, 배율 ${scale}`
      // CSS 좌표는 1/64px 단위로 저장되므로 그만큼의 오차만 허용한다.
      const drift = Math.max(...cells.flat().map(edge => Math.abs(edge - Math.round(edge))))
      expect(drift, at).toBeLessThan(0.05)
      const edges = cells.map(cell => cell.map(Math.round) as [number, number, number, number])
      expect(new Set(edges.flatMap(([l, t, r, b]) => [r - l, b - t])).size, `${at} 칸 크기`).toBe(1)
      const gaps = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => [
        edges[i + 1]![0] - edges[i]![2],
        edges[(i + 1) * 9]![1] - edges[i * 9]![3],
      ])
      const box = gaps.filter((_, i) => (i >> 1) % 3 === 2)
      const thin = gaps.filter((_, i) => (i >> 1) % 3 !== 2)
      expect(new Set(thin).size, `${at} 셀 선`).toBe(1)
      expect(new Set(box).size, `${at} 박스선`).toBe(1)
      expect(thin[0]).toBeGreaterThanOrEqual(1)
      expect(box[0]).toBeGreaterThan(thin[0]!)
      await context.close()
    }
  })
}

/** 칸 안에서 메모 숫자를 그리는 요소의 글자 크기 */
const noteSize = (page: Page, cell: number, digit: number): Promise<number> =>
  cellAt(page, cell).evaluate((element, text) => {
    const leaf = [...element.querySelectorAll('*')].find(
      child => !child.children.length && child.textContent === text,
    )
    return leaf ? Number.parseFloat(getComputedStyle(leaf).fontSize) : 0
  }, String(digit))

for (const width of [1280, 390]) {
  test(`TC-E2E-07 ${width}px에서 메모 글자는 11px, 큰 메모는 13px 이상이다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const { blanks } = await startGame(page)
    const cell = blanks[0]!
    await cellAt(page, cell).click()
    for (let digit = 1; digit <= 9; digit++) await page.keyboard.press(`Shift+Digit${digit}`)
    expect(await noteSize(page, cell, 5)).toBeGreaterThanOrEqual(11)
    await button(page, '설정').click()
    const dialog = page.getByRole('dialog', { name: '설정' })
    await dialog.getByRole('checkbox', { name: '큰 메모' }).check()
    await dialog.getByRole('button', { name: '닫기' }).click()
    expect(await noteSize(page, cell, 5)).toBeGreaterThanOrEqual(13)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    // 아홉 숫자가 서로 겹치거나 칸 밖으로 나가지 않는다.
    const rect = (await cellAt(page, cell).boundingBox())!
    const glyphs = await cellAt(page, cell).evaluate(element =>
      [...element.querySelectorAll('*')]
        .filter(child => !child.children.length && /^[1-9]$/.test(child.textContent ?? ''))
        .map(child => {
          const range = document.createRange()
          range.selectNodeContents(child)
          const box = range.getBoundingClientRect()
          // 줄 상자의 위아래 여백을 뺀 숫자 높이만 비교한다.
          const inset = box.height * 0.15
          return { x: box.x, y: box.y + inset, width: box.width, height: box.height - 2 * inset }
        }),
    )
    expect(glyphs).toHaveLength(9)
    for (const [i, glyph] of glyphs.entries()) {
      expect(glyph.x).toBeGreaterThanOrEqual(rect.x)
      expect(glyph.x + glyph.width).toBeLessThanOrEqual(rect.x + rect.width)
      expect(glyph.y).toBeGreaterThanOrEqual(rect.y)
      expect(glyph.y + glyph.height).toBeLessThanOrEqual(rect.y + rect.height)
      for (const other of glyphs.slice(i + 1)) expect(overlaps(glyph, other)).toBe(false)
    }
  })
}
