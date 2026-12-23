import { expect, test } from '@playwright/test'
import { putDigit, startGame } from './helpers.ts'

test('G0 외부 네트워크 없이 기동하고 글꼴이 표시된다', async ({ page }) => {
  const outside: string[] = []
  const errors: string[] = []
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'localhost' || url.protocol === 'data:') return route.continue()
    outside.push(url.href)
    return route.abort()
  })

  const { blanks, solution } = await startGame(page)
  await putDigit(page, blanks[0]!, solution[blanks[0]!]!)
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts]
      .filter(font => font.status === 'loaded')
      .map(font => `${font.family.replaceAll('"', '').replaceAll("'", '')} ${font.weight}`)
  })
  expect(loaded.some(name => name.startsWith('Pretendard Variable'))).toBe(true)
  // 초기 숫자는 굵게, 입력 숫자는 가늘게
  expect(loaded).toContain('Sonamu Numerals 700')
  expect(loaded).toContain('Sonamu Numerals 400')
  expect(outside).toEqual([])
  expect(errors).toEqual([])
})
