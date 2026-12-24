import { ko } from './messages.ts'

/** 고를 수 있는 언어. 이름은 그 언어로 적는다. */
export const LANGUAGES = [
  { id: 'ko', name: '한국어', locale: 'ko-KR' },
  { id: 'en', name: 'English', locale: 'en-US' },
  { id: 'zh-CN', name: '简体中文', locale: 'zh-CN' },
  { id: 'ja', name: '日本語', locale: 'ja-JP' },
] as const
export type Language = (typeof LANGUAGES)[number]['id']

type Messages = typeof ko
/** 문구 파일 안의 자리. home.start처럼 점으로 잇는다. */
type Paths<T, Leaf, Before extends string = ''> = {
  [K in keyof T & string]: T[K] extends Leaf
    ? `${Before}${K}`
    : T[K] extends string | readonly string[]
      ? never
      : Paths<T[K], Leaf, `${Before}${K}.`>
}[keyof T & string]
export type TextKey = Paths<Messages, string>
export type TextListKey = Paths<Messages, readonly string[]>

/** 하나와 여럿이 다른 문장. count에 맞는 것을 고른다. */
type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }
type Entry = string | Plural | readonly string[]
export type Values = Readonly<Record<string, string | number>>

const isPlural = (value: object): value is Plural => 'other' in value

function flatten(messages: object, before = '', into = new Map<string, Entry>()): Map<string, Entry> {
  for (const [key, value] of Object.entries(messages) as [string, Entry | object][]) {
    if (typeof value === 'string' || Array.isArray(value) || isPlural(value)) {
      into.set(before + key, value as Entry)
    } else flatten(value, `${before}${key}.`, into)
  }
  return into
}

let current: Language = 'ko'
let entries = flatten(ko)
let plurals = new Intl.PluralRules('ko-KR')

export const language = (): Language => current
/** 날짜와 수를 적을 때 쓰는 이름 */
export const locale = (): string => LANGUAGES.find(({ id }) => id === current)!.locale

const FILES: Record<Exclude<Language, 'ko'>, () => Promise<{ default: object }>> = {
  en: () => import('../locales/en.json'),
  'zh-CN': () => import('../locales/zh-CN.json'),
  ja: () => import('../locales/ja.json'),
}

/**
 * 언어를 정한다. 문구를 담은 상수가 만들어지기 전에 한 번만 부르고, 바꿀 때는 화면을 다시 연다.
 * 한국어는 언제나 들어 있어 따로 받지 않는다.
 */
export async function loadLanguage(next: Language): Promise<void> {
  if (next === current) return
  const messages = next === 'ko' ? ko : (await FILES[next]()).default
  entries = flatten(messages)
  current = next
  plurals = new Intl.PluralRules(locale())
}

export const numberText = (value: number): string => value.toLocaleString(locale())

const NATIVE = ['한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']

/** 읽는 소리에 받침이 있는지. 숫자는 0(영, 십), 1, 3, 6, 7, 8에 있고, ㄹ로 끝나는 것은 1, 7, 8이다. */
function finalOf(word: string): 'none' | 'rieul' | 'other' {
  const last = word.at(-1) ?? ''
  if (/\d/.test(last)) return '178'.includes(last) ? 'rieul' : '036'.includes(last) ? 'other' : 'none'
  const final = (last.charCodeAt(0) - 0xac00) % 28
  return final === 8 ? 'rieul' : final > 0 ? 'other' : 'none'
}

/** {digit:을/를}의 조사, {count:한}의 세는 말. '으로/로'는 ㄹ 받침 뒤에서 '로'가 된다. */
function dress(text: string, form: string): string {
  if (form === '한') {
    const word = NATIVE[Number(text) - 1]
    return word ? `${word} ` : text
  }
  const [closed, open] = form.split('/') as [string, string]
  const final = finalOf(text)
  return text + (final === 'none' || (final === 'rieul' && closed === '으로') ? open : closed)
}

type Piece = string | { name: string; form: string | undefined }

/** 문장을 그대로 둘 글과 값이 들어갈 자리로 나눈다. */
export function pieces(key: string, count?: string | number): Piece[] {
  const entry = entries.get(key)
  if (entry === undefined || Array.isArray(entry)) throw new Error(`없는 문구: ${key}`)
  const text =
    typeof entry === 'string'
      ? entry
      : ((entry as Plural)[plurals.select(Number(count))] ?? (entry as Plural).other)
  return text.split(/(\{\w+(?::[^}]*)?\})/).flatMap((part): Piece[] => {
    const [, name, form] = /^\{(\w+)(?::([^}]*))?\}$/.exec(part) ?? []
    return name ? [{ name, form }] : part ? [part] : []
  })
}

export function fill(name: string, form: string | undefined, value: string | number | undefined): string {
  if (value === undefined) throw new Error(`문구에 넣을 값이 없습니다: ${name}`)
  return form ? dress(String(value), form) : String(value)
}

/** 문구 파일의 문장에 값을 넣는다. t('home.daysLeft', { days: 3 }) */
export const t = (key: TextKey, values: Values = {}): string =>
  pieces(key, values.count)
    .map(part => (typeof part === 'string' ? part : fill(part.name, part.form, values[part.name])))
    .join('')

/** 문구 파일의 목록 */
export function texts(key: TextListKey): readonly string[] {
  const entry = entries.get(key)
  if (!Array.isArray(entry)) throw new Error(`없는 목록: ${key}`)
  return entry
}

/** 이름을 나란히 적는다. 7과 9, 1, 3, 5 */
export function listText(words: readonly (string | number)[]): string {
  if (words.length === 2) return t('list.two', { a: words[0]!, b: words[1]! })
  const last = words.length > 1 ? t('list.last') + words.at(-1) : ''
  return words.slice(0, last ? -1 : undefined).join(t('list.separator')) + last
}
