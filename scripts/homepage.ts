import { matchLanguage } from '../src/i18n/languages.ts'

/** 브라우저가 보낸 언어를 좋아하는 순서로. 예: ja,en-US;q=0.7 */
export const wantedLanguages = (header: string | null): string[] =>
  (header ?? '')
    .split(',')
    .map(part => {
      const [tag = '', ...options] = part.trim().split(/\s*;\s*/)
      const q = options.find(option => option.startsWith('q='))
      return { tag, q: q ? Number(q.slice(2)) : 1 }
    })
    .filter(({ tag, q }) => tag && q > 0)
    .sort((a, b) => b.q - a.q)
    .map(({ tag }) => tag)

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
}

/**
 * 게임 소개 홈페이지. 언어가 없는 주소(/, /privacy)에서는 방문한 사람의 언어로 된 페이지를 그대로 보여 준다.
 * 다른 언어는 페이지에서 골라 /ja/처럼 언어가 든 주소로 간다. 고른 언어를 쿠키에 적지 않는다.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const language = matchLanguage(wantedLanguages(request.headers.get('accept-language')))
    url.pathname = `/${language}/${url.pathname.startsWith('/privacy') ? 'privacy' : ''}`
    const page = await env.ASSETS.fetch(new Request(url, request))
    const response = new Response(page.body, page)
    response.headers.set('content-language', language)
    response.headers.set('vary', 'accept-language')
    return response
  },
}
