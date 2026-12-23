import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8')

type Rgb = [number, number, number]

function tokensOf(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`${selector} 묶음이 없습니다`)
  const block = css.slice(start, css.indexOf('\n}', start))
  return Object.fromEntries(
    [...block.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]),
  )
}

const rgb = (hex: string): Rgb =>
  [1, 3, 5].map(i => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }) as Rgb

const luminance = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b

function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

/** CSS color-mix(in srgb)와 같은 섞기 */
function mixHex(a: string, b: string, weight: number): string {
  const parts = [1, 3, 5].map(i => {
    const [x, y] = [a, b].map(hex => parseInt(hex.slice(i, i + 2), 16)) as [number, number]
    return Math.round(x * weight + y * (1 - weight)).toString(16).padStart(2, '0')
  })
  return `#${parts.join('')}`
}

/** CSS color-mix(in oklab)와 같은 섞기. 놓을 수 없는 칸의 음영에 쓴다 */
function mixOklab(a: Rgb, b: Rgb, weight: number): Rgb {
  const toLab = ([r, g, bl]: Rgb): Rgb => {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const [p, q] = [toLab(a), toLab(b)]
  const [L, A, B] = p.map((value, i) => value * weight + q[i]! * (1 - weight)) as Rgb
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(channel => Math.min(1, Math.max(0, channel))) as Rgb
}

/** 메모가 놓이는 칸. 같은 숫자로 강조하는 칸에는 메모가 없다 */
const NOTED = ['bg-board', 'cell-selected', 'cell-peer', 'state-conflict-bg']
const CELLS = [...NOTED, 'cell-same-digit']
const SURFACES = ['bg-canvas', 'bg-panel', 'bg-board']

/** [글자나 선, 바탕들, 기준] */
const RULES: [string, string[], number][] = [
  ['ink-given', CELLS, 7],
  ['ink-placed', NOTED, 4.5],
  ['ink-note', NOTED, 4.5],
  ['state-conflict-ink', ['state-conflict-bg'], 4.5],
  // 충돌 배지의 느낌표
  ['bg-board', ['state-conflict-ink'], 4.5],
  ['border-box', CELLS, 3],
  ['border-outer', [...CELLS, 'bg-canvas'], 3],
  ['hint-focus', CELLS, 3],
  ['hint-eliminate', CELLS, 3],
  // 고른 칸의 바탕과 포커스 표시
  ['accent', [...CELLS, ...SURFACES], 3],
  ['ink', [...SURFACES, 'state-conflict-bg'], 4.5],
  ['ink-muted', SURFACES, 4.5],
  // 숫자판
  ['ink-placed', ['bg-panel', 'cell-selected'], 4.5],
  ['on-accent', ['accent'], 4.5],
  // 홈, 완주, 숲길
  ['on-forest', ['forest', 'forest-deep', 'forest-raised'], 7],
  ['on-forest-muted', ['forest', 'forest-deep', 'forest-raised'], 4.5],
  ['wood', ['forest'], 3],
  ['resin', ['forest', 'forest-raised'], 3],
]

const names = ['pine', 'paper', 'clean', 'sunset', 'sea', 'blossom', 'night', 'contrast']

describe.each(names)('%s 테마의 대비', name => {
  const own = tokensOf(`[data-theme='${name}']`)
  const tokens = { ...tokensOf(':root'), ...own }

  it('기본 테마와 같은 토큰을 모두 갖는다', () => {
    expect(Object.keys(own).sort()).toEqual(Object.keys(tokensOf("[data-theme='pine']")).sort())
  })

  it.each(RULES)('%s', (front, backs, minimum) => {
    const low = backs
      .map(back => ({ back, ratio: contrast(rgb(tokens[front]!), rgb(tokens[back]!)) }))
      .filter(({ ratio }) => ratio < minimum)
    expect(low).toEqual([])
  })

  it('같은 숫자 칸은 옆 칸보다 뚜렷하게 짙고, 고른 칸은 그보다 더 뚜렷하다', () => {
    const [peer, same, cursor] = ['cell-peer', 'cell-same-digit', 'accent'].map(token =>
      rgb(tokens[token]!),
    ) as [Rgb, Rgb, Rgb]
    expect(contrast(same, peer)).toBeGreaterThanOrEqual(1.24)
    expect(contrast(cursor, same)).toBeGreaterThanOrEqual(3)
    // 입력한 숫자는 같은 숫자 칸에서 조금 짙어진다(play.css의 .cell.same).
    const mixed = mixHex(tokens['ink-placed']!, tokens['ink-given']!, 0.45)
    expect(contrast(rgb(mixed), same)).toBeGreaterThanOrEqual(4.5)
  })

  it('놓을 수 없는 칸의 음영에서도 메모와 선이 보인다', () => {
    const shade = mixOklab(rgb(tokens['border-cell']!), rgb(tokens['bg-board']!), 0.62)
    expect(contrast(rgb(tokens['ink-note']!), shade)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(rgb(tokens['border-box']!), shade)).toBeGreaterThanOrEqual(3)
    expect(contrast(rgb(tokens['hint-focus']!), shade)).toBeGreaterThanOrEqual(3)
    expect(contrast(rgb(tokens['hint-eliminate']!), shade)).toBeGreaterThanOrEqual(3)
  })
})

it('나무와 송진의 색은 테마가 바꾸지 않는다', () => {
  const shared = tokensOf(':root')
  expect(contrast(rgb(shared['resin-ink']!), rgb(shared['resin']!))).toBeGreaterThan(4.5)
  expect(contrast(rgb(shared['resin-ink']!), rgb(shared['resin-hover']!))).toBeGreaterThan(4.5)
  for (const name of names) {
    const own = Object.keys(tokensOf(`[data-theme='${name}']`))
    expect(own.filter(token => token in shared)).toEqual([])
  }
})
