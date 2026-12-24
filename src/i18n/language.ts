import { type Language, LANGUAGES } from './index.ts'

const KEY = 'language'
const known = (id: string | null): Language | undefined => LANGUAGES.find(one => one.id === id)?.id

/** 사용자가 쓰는 언어 가운데 앞에 있는 것. 없으면 영어 */
export function matchLanguage(wanted: readonly string[]): Language {
  for (const tag of wanted) {
    const [base] = tag.toLowerCase().split('-')
    const found = base === 'zh' ? 'zh-CN' : known(base!)
    if (found) return found
  }
  return 'en'
}

/** 고른 언어. 처음이면 기기의 언어를 따르고, 언어가 생기기 전부터 쓰던 사람은 한국어로 둔다. */
export function preferredLanguage(): Language {
  try {
    const chosen = known(localStorage.getItem(KEY))
    if (chosen) return chosen
    const first = localStorage.getItem('theme') ? 'ko' : matchLanguage(navigator.languages)
    localStorage.setItem(KEY, first)
    return first
  } catch {
    return matchLanguage(navigator.languages)
  }
}

/** 다음에 화면을 열 때부터 쓸 언어. 적지 못하면 false */
export function rememberLanguage(next: Language): boolean {
  try {
    localStorage.setItem(KEY, next)
    return true
  } catch {
    return false
  }
}
