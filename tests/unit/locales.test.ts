import { globSync, readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '../../src/i18n/index.ts'
import { ko } from '../../src/i18n/messages.ts'

type Entry = string | readonly string[] | Record<string, string>
const HANGUL = /[ㄱ-ㅎㅏ-ㅣ가-힣]/

function flatten(messages: object, before = ''): [string, Entry][] {
  return Object.entries(messages).flatMap(([key, value]): [string, Entry][] =>
    typeof value === 'string' || Array.isArray(value) || 'other' in value
      ? [[before + key, value as Entry]]
      : flatten(value as object, `${before}${key}.`),
  )
}
const linesOf = (entry: Entry): string[] => (typeof entry === 'string' ? [entry] : Object.values(entry))
/** 문장 하나에 들어가는 값의 이름. 같은 값을 두 번 써도 된다. */
const slotsOf = (line: string): string =>
  [...new Set([...line.matchAll(/\{(\w+)/g)].map(([, name]) => name!))].sort().join(',')

const korean = new Map(flatten(ko))

describe.each(LANGUAGES.filter(({ id }) => id !== 'ko'))('$name 문구 파일', ({ id }) => {
  const path = `src/locales/${id}.json`
  const entries = new Map(flatten(JSON.parse(readFileSync(path, 'utf8')) as object))

  it('한국어 파일과 항목이 같다', () => {
    expect([...entries.keys()].filter(key => !korean.has(key)), '남는 항목').toEqual([])
    expect([...korean.keys()].filter(key => !entries.has(key)), '빠진 항목').toEqual([])
  })
  it('문장마다 넣는 값이 같다', () => {
    const wrong = [...entries].filter(([key, entry]) => {
      const base = korean.get(key)
      if (base === undefined) return false
      if (Array.isArray(base)) {
        return !Array.isArray(entry) || linesOf(entry).map(slotsOf).join() !== base.map(slotsOf).join()
      }
      // 하나일 때의 문장에서는 수를 빼도 된다.
      return linesOf(entry).some(
        line => slotsOf(line) !== slotsOf(base as string) && line !== (entry as { one?: string }).one,
      )
    })
    expect(wrong.map(([key]) => key)).toEqual([])
  })
  it('한글과 한국어 표시가 남아 있지 않다', () => {
    // 문장이나 이름을 잇는 글은 빈칸이거나 없을 수 있다.
    const left = [...entries].filter(([key, entry]) =>
      linesOf(entry).some(
        line => HANGUL.test(line) || /\{\w+:/.test(line) || (!line.trim() && !key.startsWith('list.')),
      ),
    )
    expect(left.map(([key]) => key)).toEqual([])
  })
})

it('한국어 문장에 없는 조사나 닫지 않은 괄호가 없다', () => {
  const wrong = [...korean].filter(([, entry]) =>
    linesOf(entry).some(line => /[{}]/.test(line.replace(/\{\w+(:(한|[가-힣]*\/[가-힣]*))?\}/g, ''))),
  )
  expect(wrong.map(([key]) => key)).toEqual([])
})

/** 화면에 나오지 않는 글. 개발자가 보는 오류와 언어 이름, 조사를 고르는 표 */
const EXEMPT = /^src\/i18n\/|^src\/data\/(puzzles|drills|variants|trail|dailyFallback)\.ts$/
const isInternalError = (node: ts.Node): boolean =>
  !!node.parent &&
  ((ts.isNewExpression(node.parent) && /Error$/.test(node.parent.expression.getText())) ||
    (ts.isCallExpression(node.parent) && node.parent.expression.kind === ts.SyntaxKind.SuperKeyword) ||
    isInternalError(node.parent))

it('화면의 문구를 코드에 직접 쓰지 않는다', () => {
  const found: string[] = []
  for (const file of globSync('src/**/*.{ts,tsx}').map(path => path.replaceAll('\\', '/'))) {
    if (EXEMPT.test(file)) continue
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const visit = (node: ts.Node): void => {
      const text =
        ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateExpression(node)
          ? node.getText(source)
          : ''
      if (HANGUL.test(text) && !isInternalError(node)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
        found.push(`${file}:${line + 1} ${text.trim().slice(0, 60)}`)
      } else ts.forEachChild(node, visit)
    }
    visit(source)
  }
  expect(found).toEqual([])
})

it('쓰지 않는 문구가 없다', () => {
  const code = globSync('src/**/*.{ts,tsx}').map(path => readFileSync(path, 'utf8')).join('\n')
  const used = [...code.matchAll(/(['"`])([a-zA-Z][\w.${}()[\]!?, ]*\.[\w.${}()[\]!?, ]+)\1/g)].map(
    ([, , key]) =>
      new RegExp(`^${key!.split(/\$\{[^}]*\}/).map(part => part.replace(/[^\w]/g, '\\$&')).join('[\\w-]+')}$`),
  )
  expect([...korean.keys()].filter(key => !used.some(pattern => pattern.test(key)))).toEqual([])
})
