/** 고를 수 있는 언어. 이름은 그 언어로 적는다. 홈페이지(scripts/homepage.ts)도 이 목록을 쓴다. */
export const LANGUAGES = [
  { id: 'ko', name: '한국어', locale: 'ko-KR' },
  { id: 'en', name: 'English', locale: 'en-US' },
  { id: 'zh-CN', name: '简体中文', locale: 'zh-CN' },
  { id: 'ja', name: '日本語', locale: 'ja-JP' },
] as const
export type Language = (typeof LANGUAGES)[number]['id']

/** 사용자가 쓰는 언어 가운데 앞에 있는 것. 없으면 영어 */
export function matchLanguage(wanted: readonly string[]): Language {
  for (const tag of wanted) {
    const base = tag.toLowerCase().split('-')[0]
    const found = LANGUAGES.find(({ id }) => id.split('-')[0] === base)
    if (found) return found.id
  }
  return 'en'
}
