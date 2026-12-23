/**
 * 대각선과 킬러의 내장 문제를 만들어 src/data/variants.ts에 쓴다. `node scripts/build-variants.ts`
 * 문제의 id가 시드이므로 다시 돌려도 같은 파일이 나온다.
 */
import { writeFileSync } from 'node:fs'
import type { Puzzle } from '../src/engine/types.ts'
import { generateDiagonal, generateKiller, VARIANT_LEVELS } from '../src/engine/variantGenerator.ts'

const PER_LEVEL = 6
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** 칸마다 케이지의 글자를 적은 81자와 케이지의 합 */
function layoutOf({ variant }: Puzzle): [string, number[]] | [] {
  if (variant?.kind !== 'killer') return []
  const letters = Array<string>(81)
  variant.cages.forEach(({ cells }, i) => {
    for (const cell of cells) letters[cell] = LETTERS[i]!
  })
  return [letters.join(''), variant.cages.map(cage => cage.sum)]
}

const block = (kind: 'diagonal' | 'killer'): string =>
  VARIANT_LEVELS[kind]
    .map(difficulty => {
      const rows = Array.from({ length: PER_LEVEL }, (_, i) => {
        const id = `b1:${kind}:${difficulty}:${String(i + 1).padStart(2, '0')}`
        const make = kind === 'diagonal' ? generateDiagonal : generateKiller
        const { puzzle } = make(id, difficulty)
        if (!puzzle) throw new Error(`만들지 못했습니다: ${id}`)
        const [layout, sums] = layoutOf(puzzle)
        const head = `'${puzzle.givens}', ${puzzle.knots}`
        return layout
          ? `    [\n      ${head},\n      '${layout}',\n      '${sums!.join(' ')}',\n    ],`
          : `    [${head}],`
      })
      return `  ${difficulty}: [\n${rows.join('\n')}\n  ],`
    })
    .join('\n')

const text = `import type { Cage, Difficulty, Puzzle, VariantPayload } from '../engine/types.ts'

// scripts/build-variants.ts가 만든 파일이다. 직접 고치지 않는다.
// 유일해, 논리 완주, 등급 조건, 옹이 수는 tests/unit/variants.test.ts가 전수 검사한다.

/** [초기 숫자, 옹이 수] */
const DIAGONAL_BUNDLE: Record<Difficulty, readonly (readonly [string, number])[]> = {
${block('diagonal')}
}

/** [초기 숫자, 옹이 수, 칸마다 케이지의 글자, 글자 순서대로 적은 케이지의 합] */
const KILLER_BUNDLE: Record<
  Difficulty,
  readonly (readonly [string, number, string, string])[]
> = {
${block('killer')}
}

/** 글자는 케이지의 첫 칸 순서로 A부터 붙어 있다. */
function cagesOf(layout: string, sums: string): Cage[] {
  const letters = [...new Set(layout)]
  const totals = sums.split(' ').map(Number)
  return letters.map((letter, id) => ({
    id,
    sum: totals[id]!,
    cells: Array.from(layout).flatMap((own, cell) => (own === letter ? [cell] : [])),
  }))
}

const puzzlesOf = <Row extends readonly [string, number, ...string[]]>(
  bundle: Record<Difficulty, readonly Row[]>,
  variantOf: (row: Row) => VariantPayload,
): Puzzle[] =>
  Object.entries(bundle).flatMap(([difficulty, rows]) =>
    rows.map((row, i) => {
      const variant = variantOf(row)
      return {
        id: \`b1:\${variant.kind}:\${difficulty}:\${String(i + 1).padStart(2, '0')}\`,
        version: 'bundle1',
        difficulty: difficulty as Difficulty,
        givens: row[0],
        knots: row[1],
        variant,
      }
    }),
  )

/** 새 문제를 제때 만들지 못했을 때 쓰는 대각선과 킬러 문제 */
export const VARIANT_PUZZLES: readonly Puzzle[] = [
  ...puzzlesOf(DIAGONAL_BUNDLE, () => ({ kind: 'diagonal' })),
  ...puzzlesOf(KILLER_BUNDLE, ([, , layout, sums]) => ({
    kind: 'killer',
    cages: cagesOf(layout, sums),
  })),
]
`
writeFileSync(new URL('../src/data/variants.ts', import.meta.url), text)
console.log(`src/data/variants.ts에 ${text.length}자를 썼습니다`)
