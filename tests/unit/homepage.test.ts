import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import homepage, { wantedLanguages } from '../../scripts/homepage.ts'
import { LANGUAGES } from '../../src/i18n/languages.ts'

/** 방문한 사람의 언어로 어느 파일을 보여 주는지 */
async function shown(path: string, accept?: string): Promise<{ file: string; response: Response }> {
  let file = ''
  const ASSETS = {
    fetch: async (request: Request) => {
      file = new URL(request.url).pathname
      return new Response(file)
    },
  }
  const headers = accept ? { 'accept-language': accept } : undefined
  const request = new Request(`https://sudoku.sonamudev.com${path}`, { headers })
  return { response: await homepage.fetch(request, { ASSETS }), file }
}

test('브라우저가 보낸 언어를 좋아하는 순서로 읽는다', () => {
  expect(wantedLanguages('en;q=0.5, ja-JP, ko;q=0.9')).toEqual(['ja-JP', 'ko', 'en'])
  expect(wantedLanguages('ko;q=0, en')).toEqual(['en'])
  expect(wantedLanguages(null)).toEqual([])
})

test('홈페이지는 있는 언어면 그 언어로, 없으면 영어로 보여 준다', async () => {
  const cases = [
    ['ko-KR,ko;q=0.9,en-US;q=0.8', 'ko'],
    ['en-GB', 'en'],
    ['zh-TW,zh;q=0.9', 'zh-CN'],
    ['ja', 'ja'],
    ['fr-FR,fr;q=0.9', 'en'],
    ['fr-FR,fr;q=0.9,ja;q=0.5', 'ja'],
    [undefined, 'en'],
  ] as const
  for (const [accept, language] of cases) {
    const { response, file } = await shown('/', accept)
    expect(file, accept).toBe(`/${language}/`)
    expect(response.headers.get('content-language')).toBe(language)
    expect(response.headers.get('vary')).toBe('accept-language')
    expect((await shown('/privacy.html', accept)).file).toBe(`/${language}/privacy`)
  }
})

describe.each(LANGUAGES)('$name 홈페이지', ({ id }) => {
  const read = (language: string, page: string): string => readFileSync(`site/${language}/${page}.html`, 'utf8')
  const tags = (html: string): string[] => html.match(/<\/?[a-z][a-z0-9]*/g)!.filter(tag => !/span$/.test(tag))

  test.each(['index', 'privacy'])('%s: 한국어 페이지와 짜임이 같고 이 언어로 적혀 있다', page => {
    const html = read(id, page)
    const place = page === 'index' ? '' : 'privacy'
    expect(html).toContain(`<html lang="${id}">`)
    expect(html).toContain(`<link rel="canonical" href="https://sudoku.sonamudev.com/${id}/${place}" />`)
    expect(html).toContain(`<a href="/${id}/${place}" lang="${id}" hreflang="${id}" aria-current="true">`)
    expect(tags(html)).toEqual(tags(read('ko', page)))
    for (const [, path] of html.matchAll(/(?:src|href)="\/((?:assets\/)?[\w./-]+\.\w+)"/g)) {
      // 설치 파일은 저장소에 두지 않는다.
      if (path!.startsWith('download/')) continue
      expect(existsSync(`site/${path}`), path).toBe(true)
    }
    if (id === 'ko') return
    const own = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(\w+)[^>]*lang="ko"[^>]*>.*?<\/\1>/g, '')
    expect(own.match(/.*[가-힣].*/g)).toBeNull()
  })
})
