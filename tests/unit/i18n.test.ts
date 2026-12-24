import { afterEach, describe, expect, it } from 'vitest'
import { fill, listText, loadLanguage, numberText, t } from '../../src/i18n/index.ts'
import { matchLanguage } from '../../src/i18n/languages.ts'

afterEach(() => loadLanguage('ko'))

describe('조사와 세는 말', () => {
  it.each([
    ['7', '을/를', '7을'],
    ['5', '을/를', '5를'],
    ['7', '으로/로', '7로'],
    ['3', '으로/로', '3으로'],
    ['5', '으로/로', '5로'],
    ['3행', '이/가', '3행이'],
    ['포인팅', '은/는', '포인팅은'],
    ['소드피시', '과/와', '소드피시와'],
  ])('%s에 %s를 붙이면 %s', (word, form, expected) => {
    expect(fill('x', form, word)).toBe(expected)
  })
  it('열까지는 우리말로, 그 뒤는 숫자로 센다', () => {
    expect([1, 10, 11].map(n => `${fill('n', '한', n)}판`)).toEqual(['한 판', '열 판', '11판'])
  })
})

it('이름을 나란히 적는다', () => {
  expect([[7], [7, 9], [1, 3, 5]].map(listText)).toEqual(['7', '7과 9', '1, 3, 5'])
})

it('값이 빠진 문장은 그대로 내보내지 않는다', () => {
  expect(() => t('list.two', { a: 1 })).toThrow('b')
})

it('언어를 바꾸면 문구와 수가 함께 바뀐다', async () => {
  await loadLanguage('en')
  expect(t('app.name')).toBe('Sonamu Sudoku')
  expect(listText([1, 3, 5])).toBe('1, 3 and 5')
  expect(numberText(12000)).toBe('12,000')
})

it('기기의 언어 가운데 앞에 있는 것을 고르고, 없으면 영어로 한다', () => {
  expect(matchLanguage(['ja-JP', 'ko'])).toBe('ja')
  expect(matchLanguage(['fr-FR', 'zh-TW', 'en'])).toBe('zh-CN')
  expect(matchLanguage(['fr'])).toBe('en')
})
