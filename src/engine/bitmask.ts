/** 숫자 d의 비트는 1 << (d - 1)이다. */
export const ALL_DIGITS = 0x1ff

const POPCOUNT = new Uint8Array(512)
for (let mask = 1; mask < 512; mask++) POPCOUNT[mask] = POPCOUNT[mask >> 1]! + (mask & 1)

export const popcount9 = (mask: number): number => POPCOUNT[mask]!

export const digitToBit = (digit: number): number => 1 << (digit - 1)

/** 후보가 하나일 때의 숫자. 하나가 아니면 0. */
export const singleBitToDigit = (mask: number): number =>
  POPCOUNT[mask] === 1 ? 32 - Math.clz32(mask) : 0

export function digitsFromMask(mask: number): number[] {
  const digits: number[] = []
  for (let digit = 1; digit <= 9; digit++) if (mask & digitToBit(digit)) digits.push(digit)
  return digits
}
