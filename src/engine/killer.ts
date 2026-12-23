import { digitsFromMask, popcount9 } from './bitmask.ts'

const digitSum = (mask: number): number => digitsFromMask(mask).reduce((a, b) => a + b, 0)

/** KILLER_COMBINATIONS[k][S]: 서로 다른 숫자 k개로 합 S를 만드는 조합. 작은 숫자가 든 조합부터 */
export const KILLER_COMBINATIONS: readonly (readonly (readonly number[])[])[] = (() => {
  const table: number[][][] = Array.from({ length: 10 }, () =>
    Array.from({ length: 46 }, () => []),
  )
  for (let mask = 0; mask < 512; mask++) table[popcount9(mask)]![digitSum(mask)]!.push(mask)
  const text = (mask: number): string => digitsFromMask(mask).join('')
  for (const list of table.flat()) list.sort((a, b) => (text(a) < text(b) ? -1 : 1))
  return table
})()

/**
 * 화면의 조합 도우미. 케이지에 이미 놓은 숫자는 모두 들어가고 제외한 숫자는 들어가지 않는 조합만 남긴다.
 * size와 sum은 빈칸이 아니라 케이지 전체의 값이다.
 */
export const cageCombos = (
  size: number,
  sum: number,
  usedMask = 0,
  excludedMask = 0,
): readonly number[] =>
  (KILLER_COMBINATIONS[size]?.[sum] ?? []).filter(
    combo => (combo & usedMask) === usedMask && !(combo & excludedMask),
  )

/** available의 숫자만으로 만들 수 있는 조합들의 합집합. 탐색 중에 매 칸 읽으므로 미리 펼쳐 둔다. */
const REACH = new Uint16Array(10 * 46 * 512)
for (let available = 0; available < 512; available++) {
  for (let combo = available; ; combo = (combo - 1) & available) {
    REACH[(popcount9(combo) * 46 + digitSum(combo)) * 512 + available]! |= combo
    if (!combo) break
  }
}

/** 빈칸 count개로 남은 합 sum을 채울 때 쓸 수 있는 숫자. 만들 수 없으면 0. */
export const reachableDigits = (count: number, sum: number, available: number): number =>
  sum < 0 || sum > 45 ? 0 : REACH[(count * 46 + sum) * 512 + available]!
