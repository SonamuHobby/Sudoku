import { digitsFromMask, digitToBit, popcount9 } from './bitmask.ts'
import type { HintLink, HintView } from './coachTypes.ts'
import type { LogicState } from './techniques/index.ts'
import { boxOf, colOf, rowOf, type Rules } from './topology.ts'
import type { Elimination, SolveStep } from './types.ts'

/** 숫자로 끝나는 말도 읽는 소리에 맞춘다. 0(영, 십), 1, 3, 6, 7, 8에는 받침이 있다. */
const hasFinal = (word: string): boolean => {
  const last = word.at(-1)!
  return /\d/.test(last) ? '013678'.includes(last) : (last.charCodeAt(0) - 0xac00) % 28 > 0
}
/** 받침에 맞는 조사를 붙인다. josa('7', '이', '가')는 7이 */
export const josa = (word: string | number, closed: string, open: string): string =>
  `${word}${hasFinal(String(word)) ? closed : open}`
export const subject = (word: string | number): string => josa(word, '이', '가')
export const topic = (word: string | number): string => josa(word, '은', '는')
export const object = (word: string | number): string => josa(word, '을', '를')
export const together = (word: string | number): string => josa(word, '과', '와')

export const paragraph = (...sentences: string[]): string => sentences.join(' ')

const DIAGONAL_NAMES = ['왼쪽 위에서 오른쪽 아래 대각선', '오른쪽 위에서 왼쪽 아래 대각선']
/** Rules.units 인덱스의 이름. 3행, 5열, 2번 박스 */
export const unitName = (unit: number): string =>
  unit < 9
    ? `${unit + 1}행`
    : unit < 18
      ? `${unit - 8}열`
      : unit < 27
        ? `${unit - 17}번 박스`
        : DIAGONAL_NAMES[unit - 27]!
const kindName = (unit: number): string =>
  unit < 9 ? '행' : unit < 18 ? '열' : unit < 27 ? '박스' : '대각선'

export const cellName = (cell: number): string => `${rowOf(cell) + 1}행 ${colOf(cell) + 1}열`

/** 둘이면 'A와 B', 셋부터는 'A, B, C' */
const listOf = (words: readonly (string | number)[]): string =>
  words.length === 2 ? `${together(words[0]!)} ${words[1]}` : words.join(', ')
const digitList = (mask: number): string => listOf(digitsFromMask(mask))
const unitList = (units: readonly number[]): string => listOf(units.map(unitName))
const cellList = (cells: readonly number[]): string => listOf(cells.map(cellName))

const COUNTS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉']

export const cageName = (rules: Rules, cage: number): string =>
  `합이 ${rules.cages[cage]!.sum}인 케이지`

const ascending = (cells: readonly number[]): number[] => [...cells].sort((a, b) => a - b)

/** 두 칸이 함께 속한 유닛. 케이지로만 이어졌으면 없다. */
export const sharedUnit = (rules: Rules, a: number, b: number): number | undefined =>
  rules.unitsOf[a]!.find(unit => rules.units[unit]!.includes(b))

/** 지울 후보를 '3행 1열에서 2와 6을, 3행 7열에서 2를 지울 수 있습니다'로 적는다. */
function eliminationText(eliminations: readonly Elimination[]): string {
  const groups = new Map<number, number[]>()
  for (const { cell, mask } of eliminations) groups.set(mask, [...(groups.get(mask) ?? []), cell])
  const parts = [...groups].map(
    ([mask, cells]) => `${cellList(ascending(cells))}에서 ${object(digitList(mask))}`,
  )
  return `${parts.join(', ')} 지울 수 있습니다.`
}

/** 단일 후보 칸을 막는 줄. 놓인 숫자 여덟 개가 다 보이는 가장 적은 줄만 고른다. */
function narrowing(cell: number, { values, rules }: LogicState) {
  const cage = rules.cageOf[cell]!
  const groups: { unit?: number; cells: readonly number[] }[] = rules.unitsOf[cell]!.map(unit => ({
    unit,
    cells: rules.units[unit]!,
  }))
  if (cage >= 0) groups.push({ cells: rules.cages[cage]!.cells })
  const covers = (chosen: typeof groups): boolean => {
    let seen = 0
    for (const { cells } of chosen) {
      for (const other of cells) if (values[other]) seen |= digitToBit(values[other]!)
    }
    return popcount9(seen) === 8
  }
  let best = groups
  for (let pick = 1; pick < 1 << groups.length; pick++) {
    const chosen = groups.filter((_, i) => pick & (1 << i))
    if (chosen.length < best.length && covers(chosen)) best = chosen
  }
  const units = best.flatMap(({ unit }) => (unit === undefined ? [] : [unit]))
  const cages = best.some(({ unit }) => unit === undefined) ? [cage] : []
  return {
    units,
    cages,
    names: listOf([...units.map(unitName), ...cages.map(index => cageName(rules, index))]),
    /** 놓인 숫자만으로는 모자라 앞에서 지운 후보까지 써야 한다 */
    proven: !covers(best),
  }
}

/** 유닛의 다른 빈칸에 digit이 들어가지 못하게 막는 숫자들. 되도록 적은 칸으로 설명한다. */
function blockers(step: SolveStep, { values, rules }: LogicState) {
  const { cell, digit } = step.place!
  const holders = values.flatMap((value, other) => (value === digit ? [other] : []))
  const chosen: number[] = []
  let open = rules.units[step.units[0]!]!.filter(other => other !== cell && !values[other])
  while (open.length) {
    const covered = (holder: number): number => open.filter(o => rules.sees(holder, o)).length
    const best = holders.reduce((a, b) => (covered(b) > covered(a) ? b : a), holders[0] ?? -1)
    if (best < 0 || !covered(best)) break
    chosen.push(best)
    open = open.filter(other => !rules.sees(best, other))
  }
  return { cells: ascending(chosen), proven: open.length > 0 }
}

/** 숫자의 자리가 둘뿐인 유닛에서 그 두 칸을 잇는다. */
function strongLinks(step: SolveStep, { cands, rules }: LogicState): HintLink[] {
  const links = new Map<string, HintLink>()
  for (const unit of rules.units) {
    const spots = unit.filter(cell => cands[cell]! & step.digits)
    if (spots.length !== 2 || !spots.every(cell => step.cells.includes(cell))) continue
    const [from, to] = ascending(spots) as [number, number]
    links.set(`${from}-${to}`, { from, to, strong: true })
  }
  return [...links.values()]
}

/** 물고기의 줄마다 이웃한 자리를 잇는다. 자리가 둘뿐인 기준 줄만 강한 연결이다. */
function fishLinks(step: SolveStep, { rules }: LogicState): HintLink[] {
  const half = step.units.length / 2
  return step.units.flatMap((unit, i) => {
    const spots = rules.units[unit]!.filter(cell => step.cells.includes(cell))
    return spots
      .slice(1)
      .map((to, k) => ({ from: spots[k]!, to, strong: i < half && spots.length === 2 }))
  })
}

/** 물고기의 기준 줄과 교차 줄을 부르는 말. units는 기준 줄부터 절반씩이다. */
function fishNames({ units }: SolveStep) {
  const half = units.length / 2
  return {
    size: COUNTS[half]!,
    bases: unitList(units.slice(0, half)),
    covers: unitList(units.slice(half)),
    baseKind: kindName(units[0]!),
    coverKind: kindName(units[half]!),
  }
}

/** 케이지 기법의 근거 칸은 언제나 한 케이지에 있다. */
const cageOf = (step: SolveStep, { rules }: LogicState): number => rules.cageOf[step.cells[0]!]!

/** XY-윙에서 피벗이 각 날개와 함께 가진 숫자와 두 날개가 함께 가진 숫자 */
function wingDigits({ cells: [pivot, a, b] }: SolveStep, { cands }: LogicState) {
  const x = cands[pivot!]! & cands[a!]!
  const y = cands[pivot!]! & cands[b!]!
  const z = cands[a!]! & ~x
  return { x: digitList(x), y: digitList(y), z: digitList(z), xy: digitList(x | y) }
}

function coloringText(step: SolveStep, { rules }: LogicState): string {
  const digit = digitList(step.digits)
  const painted = paragraph(
    `${digit}의 자리가 둘뿐인 줄과 박스를 이어 번갈아 두 색으로 칠하면`,
    `한 색은 모두 ${digit}이고 다른 색은 모두 아닙니다.`,
  )
  const removed = eliminationText(step.eliminations)
  const targets = step.eliminations.map(({ cell }) => cell)
  if (!step.cells.includes(targets[0]!)) {
    const reason = `두 색을 모두 보는 칸은 어느 쪽이든 ${subject(digit)} 될 수 없습니다.`
    return paragraph(painted, reason, removed)
  }
  const a = targets.find(cell => targets.some(other => rules.sees(cell, other)))!
  const b = targets.find(other => rules.sees(a, other))!
  const unit = sharedUnit(rules, a, b)
  const place = unit === undefined ? '한 케이지' : unitName(unit)
  return paragraph(
    painted,
    `그런데 같은 색인 ${subject(cellList([a, b]))} ${place}에서 만납니다.`,
    `한 곳에 ${object(digit)} 두 번 놓을 수 없으므로 이 색은 모두 ${subject(digit)} 아닙니다.`,
    removed,
  )
}

/** 45 규칙: 경계에 걸친 케이지에서 빈칸이 하나 남은 쪽의 합을 구한다. */
function cage45Text(step: SolveStep, state: LogicState): string {
  const { cell, digit } = step.place!
  const { rules, values } = state
  const index = cageOf(step, state)
  const cage = rules.cages[index]!
  const inside = (other: number): boolean =>
    step.units.some(unit => rules.units[unit]!.includes(other))
  const share = cage.cells
    .filter(other => inside(other) === inside(cell))
    .reduce((sum, other) => sum + values[other]!, digit)
  const [side, sums] = inside(cell)
    ? ['안쪽', `안쪽 칸은 합이 ${share}입니다.`]
    : ['바깥쪽', `안쪽 칸은 합이 ${cage.sum - share}이고, 바깥쪽 칸은 합이 ${share}입니다.`]
  return paragraph(
    `${unitList(step.units)}에 들어가는 숫자를 모두 더하면 ${step.units.length * 45}입니다.`,
    `다른 케이지의 몫을 빼면 ${cageName(rules, index)}의 ${sums}`,
    `${side}에 남은 빈칸은 하나이므로 ${topic(cellName(cell))} ${digit}입니다.`,
  )
}

/**
 * 근거와 결과를 모두 말하는 설명. 4단계로 적용한 뒤와 복기에서 쓴다.
 * state는 이 단계를 적용하기 직전의 상태다.
 */
export function explainStep(step: SolveStep, state: LogicState): string {
  const { technique, units, cells, digits, place } = step
  const where = units.length ? unitName(units[0]!) : ''
  const other = units.length > 1 ? unitName(units[1]!) : ''
  const digit = digitList(digits)
  const count = COUNTS[cells.length]
  const target = place ? cellName(place.cell) : ''
  const decided = place ? `${topic(target)} ${place.digit}입니다.` : ''
  const removed = eliminationText(step.eliminations)

  switch (technique) {
    case 'FULL_HOUSE':
      return paragraph(
        `${where}에 남은 빈칸은 ${target} 하나입니다.`,
        `${where}에 아직 없는 숫자가 ${digit}이므로 ${decided}`,
      )
    case 'HIDDEN_SINGLE_BOX':
    case 'HIDDEN_SINGLE_LINE':
      return paragraph(
        `${where}에서 ${subject(digit)} 들어갈 수 있는 칸은 ${target}뿐입니다.`,
        `그래서 ${decided}`,
      )
    case 'NAKED_SINGLE': {
      const { names, proven } = narrowing(place!.cell, state)
      const seen = `${names}에 있는 숫자${proven ? '와 앞에서 지운 후보를' : '를'}`
      return `${target}에서 ${seen} 빼면 ${digit}만 남습니다. 그래서 ${decided}`
    }
    case 'POINTING_PAIR':
      return paragraph(
        `${where}에서 ${subject(digit)} 들어갈 칸은 모두 ${other}에 있습니다.`,
        `어느 칸에 놓이든 ${other}의 ${topic(digit)} 이 박스 안에 들어갑니다.`,
        removed,
      )
    case 'BOX_LINE_REDUCTION':
      return paragraph(
        `${where}에서 ${subject(digit)} 들어갈 칸은 모두 ${other} 안에 있습니다.`,
        `그래서 ${other}의 ${topic(digit)} ${where}에 놓입니다.`,
        removed,
      )
    case 'NAKED_PAIR':
    case 'NAKED_TRIPLE':
    case 'NAKED_QUAD':
      return paragraph(
        `${cellList(cells)}의 후보를 합치면 ${digit}뿐입니다.`,
        `${where}의 ${topic(digit)} 이 ${count} 칸에 하나씩 들어갑니다.`,
        removed,
      )
    case 'HIDDEN_PAIR':
    case 'HIDDEN_TRIPLE':
      return paragraph(
        `${where}에서 ${subject(digit)} 들어갈 수 있는 칸은 ${cellList(cells)}뿐입니다.`,
        `이 ${count} 칸은 ${count} 숫자의 자리로 정해집니다.`,
        removed,
      )
    case 'X_WING':
    case 'SWORDFISH': {
      const { bases, covers, baseKind, coverKind, size } = fishNames(step)
      return paragraph(
        `${bases}에서 ${subject(digit)} 들어갈 수 있는 칸은 ${covers}에만 있습니다.`,
        `${size} ${baseKind}의 ${subject(digit)} ${size} ${object(coverKind)} 하나씩 차지합니다.`,
        removed,
      )
    }
    case 'XY_WING': {
      const [pivot, a, b] = cells.map(cellName) as [string, string, string]
      const { x, y, z, xy } = wingDigits(step, state)
      return paragraph(
        `${pivot}의 후보는 ${xy}입니다.`,
        `${x}이면 ${subject(a)} ${z}, ${y}이면 ${subject(b)} ${subject(z)} 되므로`,
        `둘 중 하나는 반드시 ${z}입니다.`,
        `두 칸을 모두 보는 ${removed}`,
      )
    }
    case 'SIMPLE_COLORING':
      return coloringText(step, state)
    case 'CAGE_SUM':
      return paragraph(
        `${cageName(state.rules, cageOf(step, state))}의 남은 칸에 합을 만드는 조합을 맞춰 보면`,
        '한 번도 쓰이지 않는 후보가 있습니다.',
        removed,
      )
    case 'CAGE_45':
      return cage45Text(step, state)
  }
}

/** 힌트 한 단계에서 화면에 보일 내용 */
export type HintPart = Pick<
  HintView,
  'title' | 'message' | 'units' | 'cages' | 'focusCells' | 'focusDigits' | 'links'
>

export const hintPart = (
  title: string,
  message: string,
  shown: Partial<Omit<HintPart, 'title' | 'message'>> = {},
): HintPart => ({ title, message, units: [], cages: [], focusCells: [], links: [], ...shown })

const PLACE_FIRST = '여기에서 숫자 하나를 확정할 수 있습니다.'
const REDUCE_FIRST = '후보를 줄일 단서가 여기에 있습니다. 숫자마다 들어갈 수 있는 칸을 살펴보세요.'

/**
 * 1~3단계의 내용. 결과는 어느 단계에도 말하지 않는다.
 * 확정은 칸과 숫자 가운데 하나만 보이고, 소거는 지울 칸을 말하지 않고 질문으로 끝낸다.
 */
export function hintParts(step: SolveStep, state: LogicState): [HintPart, HintPart, HintPart] {
  const { technique, digits } = step
  const units = [...step.units]
  const cells = ascending(step.cells)
  const where = units.length ? unitName(units[0]!) : ''
  const other = units.length > 1 ? unitName(units[1]!) : ''
  const digit = digitList(digits)
  const count = COUNTS[cells.length]
  const area = { units: units.slice(0, 1) }

  switch (technique) {
    case 'FULL_HOUSE': {
      const shown = { ...area, focusCells: cells }
      return [
        hintPart(`${object(where)} 보세요`, PLACE_FIRST, area),
        hintPart('남은 빈칸이 하나입니다', `${where}에는 빈칸이 한 곳만 남았습니다.`, shown),
        hintPart(
          '빠진 숫자를 찾아보세요',
          paragraph(
            `${where}에는 1부터 9까지 한 번씩 들어갑니다.`,
            '놓인 숫자를 차례로 짚어 보면 아직 없는 숫자는 무엇일까요?',
          ),
          shown,
        ),
      ]
    }

    // 자리를 찾는 문제이므로 숫자는 알리고 칸은 숨긴다.
    case 'HIDDEN_SINGLE_BOX':
    case 'HIDDEN_SINGLE_LINE': {
      const { cells: focusCells, proven } = blockers(step, state)
      const lines = state.rules.cages.length ? '줄, 박스, 케이지' : '줄이나 박스'
      const shown = { ...area, focusCells, focusDigits: digits }
      const last = `${subject(digit)} 들어갈 칸은 하나만 남습니다. 어디일까요?`
      return [
        hintPart(`${object(where)} 보세요`, PLACE_FIRST, area),
        hintPart(
          `${digit}의 자리를 찾아보세요`,
          paragraph(
            `${where}에는 아직 ${subject(digit)} 없습니다.`,
            focusCells.length
              ? `표시한 ${subject(digit)} 이 ${kindName(units[0]!)}의 빈칸을 어떻게 막는지 보세요.`
              : '앞에서 지운 후보를 빼고 남은 자리를 세어 보세요.',
          ),
          shown,
        ),
        hintPart(
          `${subject(digit)} 들어갈 수 없는 칸을 빼 보세요`,
          focusCells.length
            ? paragraph(
                `표시한 ${together(digit)} 같은 ${lines}에 있는 칸에는`,
                `${object(digit)} 놓을 수 없습니다.`,
                `${where}에서 그런 칸${proven ? '과 앞에서 지운 후보를' : '을'} 빼면`,
                last,
              )
            : `${where}에서 이미 ${object(digit)} 지운 칸을 빼면 ${last}`,
          shown,
        ),
      ]
    }

    // 숫자를 찾는 문제이므로 칸은 알리고 숫자는 숨긴다.
    case 'NAKED_SINGLE': {
      const { cell } = step.place!
      const { units: seen, cages, names, proven } = narrowing(cell, state)
      const first = seen[0] ?? 18 + boxOf(cell)
      const shown = { units: seen, cages, focusCells: [cell] }
      return [
        hintPart(`${object(unitName(first))} 보세요`, PLACE_FIRST, { units: [first] }),
        hintPart(
          `${object(cellName(cell))} 보세요`,
          paragraph(
            '이 칸에 들어갈 수 있는 숫자가 몇 개인지 세어 보세요.',
            `${names}에 있는 숫자는 들어갈 수 없습니다.`,
          ),
          shown,
        ),
        hintPart(
          '들어갈 수 없는 숫자를 빼 보세요',
          paragraph(
            `1부터 9까지에서 ${names}에 있는`,
            `숫자${proven ? '와 앞에서 지운 후보를' : '를'} 하나씩 빼 보세요.`,
            '하나만 남습니다. 무엇일까요?',
          ),
          shown,
        ),
      ]
    }

    case 'POINTING_PAIR':
    case 'BOX_LINE_REDUCTION': {
      const shown = { focusCells: cells, focusDigits: digits }
      const seen = `${where}에서 ${subject(digit)} 들어갈 수 있는 칸을 표시했습니다.`
      const [question, reason] =
        technique === 'POINTING_PAIR'
          ? [
              '어떤 모양으로 모여 있나요?',
              paragraph(
                `${where}에서 ${subject(digit)} 들어갈 칸은 모두 ${other}에 있습니다.`,
                `어느 칸에 놓이든 ${other}의 ${topic(digit)} 이 박스 안에 들어갑니다.`,
                `다른 박스의 같은 ${kindName(units[1]!)}에서는 무엇을 지울 수 있을까요?`,
              ),
            ]
          : [
              '어느 박스에 있나요?',
              paragraph(
                `${where}에서 ${subject(digit)} 들어갈 칸은 모두 ${other} 안에 있습니다.`,
                `어느 칸에 놓이든 ${other}의 ${topic(digit)} ${where}에 놓입니다.`,
                '이 박스의 나머지 칸에서는 무엇을 지울 수 있을까요?',
              ),
            ]
      return [
        hintPart(`${object(where)} 보세요`, REDUCE_FIRST, area),
        hintPart(`${digit}의 자리를 살펴보세요`, `${seen} ${question}`, { ...shown, ...area }),
        hintPart(`${other}에 모인 ${digit}`, reason!, { ...shown, units }),
      ]
    }

    case 'NAKED_PAIR':
    case 'NAKED_TRIPLE':
    case 'NAKED_QUAD':
      return [
        hintPart(`${object(where)} 보세요`, REDUCE_FIRST, area),
        hintPart(
          `${count} 칸의 후보를 비교해 보세요`,
          paragraph(
            `${where}에 표시한 ${count} 칸의 후보를 모아 보세요.`,
            '서로 다른 숫자가 몇 개인가요?',
          ),
          { ...area, focusCells: cells },
        ),
        hintPart(
          `${count} 칸을 나눠 갖는 ${count} 숫자`,
          paragraph(
            `표시한 ${count} 칸의 후보를 합치면 ${digit}뿐입니다.`,
            `이 ${count} 숫자는 ${count} 칸에 하나씩 들어갑니다.`,
            `${where}의 다른 칸에서는 무엇을 지울 수 있을까요?`,
          ),
          { ...area, focusCells: cells, focusDigits: digits },
        ),
      ]

    // 근거 칸이 곧 지울 칸이므로 숫자만 알리고 칸은 직접 찾게 한다.
    case 'HIDDEN_PAIR':
    case 'HIDDEN_TRIPLE': {
      const shown = { ...area, focusDigits: digits }
      return [
        hintPart(`${object(where)} 보세요`, REDUCE_FIRST, area),
        hintPart(
          `${digit}의 자리를 찾아보세요`,
          paragraph(
            `${where}에서 ${subject(digit)} 들어갈 수 있는 칸을 숫자마다 찾아보세요.`,
            '자리가 어떻게 겹치나요?',
          ),
          shown,
        ),
        hintPart(
          `같은 ${count} 칸에만 들어가는 숫자`,
          paragraph(
            `${where}에서 ${subject(digit)} 들어갈 수 있는 칸은 모두 합쳐 ${count} 칸뿐입니다.`,
            `이 ${count} 칸은 ${count} 숫자의 자리로 정해집니다.`,
            `${count} 칸을 찾았다면 그 안에서 무엇을 지울 수 있을까요?`,
          ),
          shown,
        ),
      ]
    }

    case 'X_WING':
    case 'SWORDFISH': {
      const { bases, covers, baseKind, coverKind, size } = fishNames(step)
      const base = { units: units.slice(0, units.length / 2) }
      const shown = { focusCells: cells, focusDigits: digits }
      return [
        hintPart(`${object(bases)} 보세요`, REDUCE_FIRST, base),
        hintPart(
          `${digit}의 자리를 살펴보세요`,
          paragraph(
            `${size} ${baseKind}에서 ${subject(digit)} 들어갈 수 있는 칸을 표시했습니다.`,
            '표시한 칸의 위치를 이어 보면 무엇이 보이나요?',
          ),
          { ...shown, ...base },
        ),
        hintPart(
          `${size} ${coverKind}에 모인 ${digit}`,
          paragraph(
            `${bases}의 ${topic(digit)} 모두 ${covers}에만 들어갈 수 있습니다.`,
            `${size} ${baseKind}의 ${subject(digit)} ${size} ${object(coverKind)} 하나씩 차지합니다.`,
            `${covers}의 다른 칸에서는 무엇을 지울 수 있을까요?`,
          ),
          { ...shown, units, links: fishLinks(step, state) },
        ),
      ]
    }

    case 'XY_WING': {
      const [pivot, a, b] = step.cells as [number, number, number]
      const { x, y, z, xy } = wingDigits(step, state)
      const box = 18 + boxOf(pivot)
      const links = [a, b].map(to => ({ from: pivot, to, strong: false }))
      return [
        hintPart(
          `${object(unitName(box))} 보세요`,
          '후보가 두 개뿐인 칸에서 시작하는 단서가 있습니다.',
          { units: [box] },
        ),
        hintPart(
          '후보가 둘인 세 칸을 이어 보세요',
          paragraph(
            '표시한 세 칸은 후보가 두 개씩입니다.',
            '이어진 칸끼리 어떤 숫자를 함께 갖고 있나요?',
          ),
          { focusCells: cells, links },
        ),
        hintPart(
          `어느 쪽이든 하나는 ${z}`,
          paragraph(
            `${cellName(pivot)}의 후보는 ${xy}입니다.`,
            `${x}이면 ${subject(cellName(a))} ${z},`,
            `${y}이면 ${subject(cellName(b))} ${subject(z)} 됩니다.`,
            '두 칸을 모두 보는 칸에서는 무엇을 지울 수 있을까요?',
          ),
          { focusCells: cells, focusDigits: digits, links },
        ),
      ]
    }

    case 'SIMPLE_COLORING': {
      const boxes = cells.map(cell => 18 + boxOf(cell))
      const often = (box: number): number => boxes.filter(each => each === box).length
      const box = boxes.reduce((best, each) => (often(each) > often(best) ? each : best))
      const shown = { focusCells: cells, focusDigits: digits, links: strongLinks(step, state) }
      return [
        hintPart(
          `${unitName(box)}와 그 주변을 보세요`,
          '한 숫자의 자리가 여러 줄로 이어지는 단서가 있습니다.',
          { units: [box] },
        ),
        hintPart(
          `${digit}의 자리를 따라가 보세요`,
          paragraph(
            `이어진 두 칸은 한 줄이나 박스에 둘만 남은 ${digit}의 자리입니다.`,
            `둘 중 하나는 반드시 ${digit}입니다. 연결을 따라가면 어떤 규칙이 보이나요?`,
          ),
          shown,
        ),
        hintPart(
          '두 색으로 나누어 보세요',
          paragraph(
            '이어진 칸을 번갈아 두 색으로 칠하면',
            `한 색은 모두 ${digit}이고 다른 색은 모두 아닙니다.`,
            '같은 색끼리 한 줄이나 박스에서 만나는 곳, 또는 두 색을 모두 보는 칸이 있나요?',
            '거기에서 무엇을 지울 수 있을까요?',
          ),
          shown,
        ),
      ]
    }

    // 지울 칸이 케이지 안에 있으므로 케이지만 보이고 칸과 숫자는 말하지 않는다.
    case 'CAGE_SUM': {
      const index = cageOf(step, state)
      const { sum, cells: inside } = state.rules.cages[index]!
      const shown = { cages: [index] }
      return [
        hintPart(
          `${object(cageName(state.rules, index))} 보세요`,
          paragraph(
            `${unitName(18 + boxOf(Math.min(...inside)))}에서 시작하는 케이지입니다.`,
            '후보를 줄일 단서가 여기에 있습니다.',
          ),
          shown,
        ),
        hintPart(
          '합을 만드는 조합을 세어 보세요',
          paragraph(
            `이 케이지는 ${COUNTS[inside.length]} 칸이고 같은 숫자를 두 번 쓸 수 없습니다.`,
            `합이 ${sum}인 조합을 모두 떠올려 보세요.`,
          ),
          shown,
        ),
        hintPart(
          '남은 칸에 조합을 맞춰 보세요',
          paragraph(
            '놓인 숫자와 남은 칸의 후보로 만들 수 있는 조합만 남겨 보세요.',
            '어느 조합에도 쓰이지 않는 후보는 무엇일까요?',
          ),
          shown,
        ),
      ]
    }

    // 케이지는 알리고 숫자는 숨긴다.
    case 'CAGE_45': {
      const region = unitList(units)
      const total = units.length * 45
      return [
        hintPart(
          `${object(region)} 보세요`,
          '케이지의 합을 견주면 숫자 하나를 확정할 수 있습니다.',
          { units },
        ),
        hintPart(
          '케이지의 합을 모두 더해 보세요',
          paragraph(
            `${region}에 들어가는 숫자를 모두 더하면 언제나 합이 ${total}입니다.`,
            '여기에 걸친 케이지의 합과 견주어 보세요.',
          ),
          { units },
        ),
        hintPart(
          '경계에 걸친 케이지를 보세요',
          paragraph(
            `합이 ${total}인 구역에서 다른 케이지의 몫을 빼면,`,
            '표시한 케이지가 안쪽에서 차지하는 합을 알 수 있습니다.',
            '안쪽과 바깥쪽 가운데 빈칸이 하나인 쪽에는 어떤 숫자가 들어갈까요?',
          ),
          { units, cages: [cageOf(step, state)] },
        ),
      ]
    }
  }
}
