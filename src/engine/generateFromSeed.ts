import { type Generated, generateClassic } from './generator.ts'
import { parseSeed } from './seed.ts'
import { generateDiagonal, generateKiller } from './variantGenerator.ts'

/**
 * 시드 하나로 문제를 만든다. 같은 시드는 언제나 같은 문제다.
 * 한도 안에서 찾지 못하면 puzzle이 null이고, 해석할 수 없는 시드는 예외다. 공유 코드는 parseSeed로 먼저 확인한다.
 */
export function generateFromSeed(seed: string): Generated {
  const parsed = parseSeed(seed)
  if (parsed.status !== 'ok') throw new Error(`만들 수 없는 시드입니다: ${seed}`)
  const { kind, difficulty } = parsed.seed
  const id = seed.trim()
  if (kind === 'diagonal') return generateDiagonal(id, difficulty)
  if (kind === 'killer') return generateKiller(id, difficulty)
  return generateClassic(id, difficulty)
}
