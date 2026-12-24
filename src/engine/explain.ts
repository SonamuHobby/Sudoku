import { listText, t } from '../i18n/index.ts'
import { digitsFromMask, digitToBit, popcount9 } from './bitmask.ts'
import type { HintLink, HintView } from './coachTypes.ts'
import type { LogicState } from './techniques/index.ts'
import { boxOf, colOf, rowOf, type Rules } from './topology.ts'
import type { Elimination, SolveStep } from './types.ts'

type UnitKind = 'row' | 'column' | 'box' | 'diagonal'
const kindOf = (unit: number): UnitKind =>
  unit < 9 ? 'row' : unit < 18 ? 'column' : unit < 27 ? 'box' : 'diagonal'
/** Rules.units 인덱스의 이름. 3행, 5열, 2번 박스 */
export function unitName(unit: number): string {
  const kind = kindOf(unit)
  return kind === 'diagonal'
    ? t(unit === 27 ? 'unit.diagonalDown' : 'unit.diagonalUp')
    : t(`unit.${kind}`, { number: (unit % 9) + 1 })
}
const kindName = (unit: number): string => t(`unit.kind.${kindOf(unit)}`)

export const cellName = (cell: number): string =>
  t('unit.cell', { row: rowOf(cell) + 1, column: colOf(cell) + 1 })

const digitList = (mask: number): string => listText(digitsFromMask(mask))
const unitList = (units: readonly number[]): string => listText(units.map(unitName))
const cellList = (cells: readonly number[]): string => listText(cells.map(cellName))

export const cageName = (rules: Rules, cage: number): string =>
  t('unit.cage', { sum: rules.cages[cage]!.sum })

const ascending = (cells: readonly number[]): number[] => [...cells].sort((a, b) => a - b)

/** 두 칸이 함께 속한 유닛. 케이지로만 이어졌으면 없다. */
export const sharedUnit = (rules: Rules, a: number, b: number): number | undefined =>
  rules.unitsOf[a]!.find(unit => rules.units[unit]!.includes(b))

/** 지울 후보를 '3행 1열에서 2와 6을, 3행 7열에서 2를'로 적는다. 뒷말은 기법마다의 문장에 있다. */
function removalText(eliminations: readonly Elimination[]): string {
  const groups = new Map<number, number[]>()
  for (const { cell, mask } of eliminations) groups.set(mask, [...(groups.get(mask) ?? []), cell])
  return [...groups]
    .map(([mask, cells]) =>
      t('explain.removal', { cells: cellList(ascending(cells)), digits: digitList(mask) }),
    )
    .join(t('explain.removalSeparator'))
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
    names: listText([...units.map(unitName), ...cages.map(index => cageName(rules, index))]),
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

/** 물고기의 기준 줄과 교차 줄. units는 기준 줄부터 절반씩이고, 행과 열은 문장을 따로 둔다. */
function fishLines({ units }: SolveStep) {
  const half = units.length / 2
  return {
    base: units[0]! < 9 ? ('row' as const) : ('column' as const),
    bases: unitList(units.slice(0, half)),
    covers: unitList(units.slice(half)),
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
  const removals = removalText(step.eliminations)
  const targets = step.eliminations.map(({ cell }) => cell)
  if (!step.cells.includes(targets[0]!)) {
    return t('explain.SIMPLE_COLORING.seesBoth', { digit, removals })
  }
  const a = targets.find(cell => targets.some(other => rules.sees(cell, other)))!
  const b = targets.find(other => rules.sees(a, other))!
  const unit = sharedUnit(rules, a, b)
  const cells = cellList([a, b])
  return unit === undefined
    ? t('explain.SIMPLE_COLORING.meetsInCage', { digit, cells, removals })
    : t('explain.SIMPLE_COLORING.meets', { digit, cells, where: unitName(unit), removals })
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
  const shown = {
    places: unitList(step.units),
    total: step.units.length * 45,
    cage: cageName(rules, index),
    cell: cellName(cell),
    digit,
  }
  return inside(cell)
    ? t('explain.CAGE_45.inside', { ...shown, inside: share })
    : t('explain.CAGE_45.outside', { ...shown, inside: cage.sum - share, outside: share })
}

/**
 * 근거와 결과를 모두 말하는 설명. 4단계로 적용한 뒤와 복기에서 쓴다.
 * state는 이 단계를 적용하기 직전의 상태다.
 */
export function explainStep(step: SolveStep, state: LogicState): string {
  const { technique, units, place } = step
  const where = units.length ? unitName(units[0]!) : ''
  const other = units.length > 1 ? unitName(units[1]!) : ''
  const digit = digitList(step.digits)
  const cell = place ? cellName(place.cell) : ''
  const removals = removalText(step.eliminations)

  switch (technique) {
    case 'FULL_HOUSE':
      return t('explain.FULL_HOUSE', { where, cell, digit })
    case 'HIDDEN_SINGLE_BOX':
    case 'HIDDEN_SINGLE_LINE':
      return t('explain.HIDDEN_SINGLE', { where, cell, digit })
    case 'NAKED_SINGLE': {
      const { names: places, proven } = narrowing(place!.cell, state)
      return t(proven ? 'explain.NAKED_SINGLE.seenAndErased' : 'explain.NAKED_SINGLE.seen', {
        places,
        cell,
        digit,
      })
    }
    case 'POINTING_PAIR':
      return t('explain.POINTING_PAIR', { box: where, line: other, digit, removals })
    case 'BOX_LINE_REDUCTION':
      return t('explain.BOX_LINE_REDUCTION', { line: where, box: other, digit, removals })
    case 'NAKED_PAIR':
    case 'NAKED_TRIPLE':
    case 'NAKED_QUAD':
    case 'HIDDEN_PAIR':
    case 'HIDDEN_TRIPLE':
      return t(`explain.${technique}`, {
        where,
        cells: cellList(step.cells),
        digits: digit,
        removals,
      })
    case 'X_WING':
    case 'SWORDFISH': {
      const { base, bases, covers } = fishLines(step)
      return t(`explain.${technique}.${base}`, { bases, covers, digit, removals })
    }
    case 'XY_WING': {
      const [pivot, a, b] = step.cells.map(cellName) as [string, string, string]
      return t('explain.XY_WING', { pivot, a, b, ...wingDigits(step, state), removals })
    }
    case 'SIMPLE_COLORING':
      return coloringText(step, state)
    case 'CAGE_SUM':
      return t('explain.CAGE_SUM', { cage: cageName(state.rules, cageOf(step, state)), removals })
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
  const area = { units: units.slice(0, 1) }
  const lookAt = (place: string): string => t('hint.lookAt', { where: place })

  switch (technique) {
    case 'FULL_HOUSE': {
      const shown = { ...area, focusCells: cells }
      return [
        hintPart(lookAt(where), t('hint.placeFirst'), area),
        hintPart(
          t('hint.FULL_HOUSE.second.title'),
          t('hint.FULL_HOUSE.second.message', { where }),
          shown,
        ),
        hintPart(
          t('hint.FULL_HOUSE.third.title'),
          t('hint.FULL_HOUSE.third.message', { where }),
          shown,
        ),
      ]
    }

    // 자리를 찾는 문제이므로 숫자는 알리고 칸은 숨긴다.
    case 'HIDDEN_SINGLE_BOX':
    case 'HIDDEN_SINGLE_LINE': {
      const { cells: focusCells, proven } = blockers(step, state)
      const lines = t(
        state.rules.cages.length
          ? 'hint.HIDDEN_SINGLE.third.linesWithCage'
          : 'hint.HIDDEN_SINGLE.third.lines',
      )
      const shown = { ...area, focusCells, focusDigits: digits }
      return [
        hintPart(lookAt(where), t('hint.placeFirst'), area),
        hintPart(
          t('hint.findDigit', { digit }),
          focusCells.length
            ? t('hint.HIDDEN_SINGLE.second.shown', { where, digit, kind: kindName(units[0]!) })
            : t('hint.HIDDEN_SINGLE.second.erased', { where, digit }),
          shown,
        ),
        hintPart(
          t('hint.HIDDEN_SINGLE.third.title', { digit }),
          focusCells.length
            ? t(
                proven
                  ? 'hint.HIDDEN_SINGLE.third.shownAndErased'
                  : 'hint.HIDDEN_SINGLE.third.shown',
                { where, digit, lines },
              )
            : t('hint.HIDDEN_SINGLE.third.erased', { where, digit }),
          shown,
        ),
      ]
    }

    // 숫자를 찾는 문제이므로 칸은 알리고 숫자는 숨긴다.
    case 'NAKED_SINGLE': {
      const { cell } = step.place!
      const { units: seen, cages, names: places, proven } = narrowing(cell, state)
      const first = seen[0] ?? 18 + boxOf(cell)
      const shown = { units: seen, cages, focusCells: [cell] }
      return [
        hintPart(lookAt(unitName(first)), t('hint.placeFirst'), { units: [first] }),
        hintPart(lookAt(cellName(cell)), t('hint.NAKED_SINGLE.second', { places }), shown),
        hintPart(
          t('hint.NAKED_SINGLE.third.title'),
          t(proven ? 'hint.NAKED_SINGLE.third.seenAndErased' : 'hint.NAKED_SINGLE.third.seen', {
            places,
          }),
          shown,
        ),
      ]
    }

    case 'POINTING_PAIR':
    case 'BOX_LINE_REDUCTION': {
      const shown = { focusCells: cells, focusDigits: digits }
      const [box, line] = technique === 'POINTING_PAIR' ? [where, other] : [other, where]
      return [
        hintPart(lookAt(where), t('hint.removeFirst'), area),
        hintPart(
          t('hint.watchDigit', { digit }),
          t(`hint.${technique}.second`, { box, line, digit }),
          { ...shown, ...area },
        ),
        hintPart(
          t(`hint.${technique}.third.title`, { box, line, digit }),
          t(`hint.${technique}.third.message`, { box, line, digit, kind: kindName(units[1]!) }),
          { ...shown, units },
        ),
      ]
    }

    case 'NAKED_PAIR':
    case 'NAKED_TRIPLE':
    case 'NAKED_QUAD':
      return [
        hintPart(lookAt(where), t('hint.removeFirst'), area),
        hintPart(
          t(`hint.${technique}.second.title`),
          t(`hint.${technique}.second.message`, { where }),
          { ...area, focusCells: cells },
        ),
        hintPart(
          t(`hint.${technique}.third.title`),
          t(`hint.${technique}.third.message`, { where, digits: digit }),
          { ...area, focusCells: cells, focusDigits: digits },
        ),
      ]

    // 근거 칸이 곧 지울 칸이므로 숫자만 알리고 칸은 직접 찾게 한다.
    case 'HIDDEN_PAIR':
    case 'HIDDEN_TRIPLE': {
      const shown = { ...area, focusDigits: digits }
      return [
        hintPart(lookAt(where), t('hint.removeFirst'), area),
        hintPart(
          t('hint.findDigit', { digit }),
          t('hint.HIDDEN_SUBSET.second', { where, digits: digit }),
          shown,
        ),
        hintPart(
          t(`hint.${technique}.third.title`),
          t(`hint.${technique}.third.message`, { where, digits: digit }),
          shown,
        ),
      ]
    }

    case 'X_WING':
    case 'SWORDFISH': {
      const { base, bases, covers } = fishLines(step)
      const lines = { units: units.slice(0, units.length / 2) }
      const shown = { focusCells: cells, focusDigits: digits }
      return [
        hintPart(lookAt(bases), t('hint.removeFirst'), lines),
        hintPart(
          t('hint.watchDigit', { digit }),
          t(`hint.${technique}.${base}.second`, { digit }),
          { ...shown, ...lines },
        ),
        hintPart(
          t(`hint.${technique}.${base}.third.title`, { digit }),
          t(`hint.${technique}.${base}.third.message`, { bases, covers, digit }),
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
        hintPart(lookAt(unitName(box)), t('hint.XY_WING.first'), { units: [box] }),
        hintPart(t('hint.XY_WING.second.title'), t('hint.XY_WING.second.message'), {
          focusCells: cells,
          links,
        }),
        hintPart(
          t('hint.XY_WING.third.title', { z }),
          t('hint.XY_WING.third.message', {
            pivot: cellName(pivot),
            a: cellName(a),
            b: cellName(b),
            x,
            y,
            z,
            xy,
          }),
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
          t('hint.SIMPLE_COLORING.first.title', { box: unitName(box) }),
          t('hint.SIMPLE_COLORING.first.message'),
          { units: [box] },
        ),
        hintPart(
          t('hint.SIMPLE_COLORING.second.title', { digit }),
          t('hint.SIMPLE_COLORING.second.message', { digit }),
          shown,
        ),
        hintPart(
          t('hint.SIMPLE_COLORING.third.title'),
          t('hint.SIMPLE_COLORING.third.message', { digit }),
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
          lookAt(cageName(state.rules, index)),
          t('hint.CAGE_SUM.first', { box: unitName(18 + boxOf(Math.min(...inside))) }),
          shown,
        ),
        hintPart(
          t('hint.CAGE_SUM.second.title'),
          t('hint.CAGE_SUM.second.message', { count: inside.length, sum }),
          shown,
        ),
        hintPart(t('hint.CAGE_SUM.third.title'), t('hint.CAGE_SUM.third.message'), shown),
      ]
    }

    // 케이지는 알리고 숫자는 숨긴다.
    case 'CAGE_45': {
      const places = unitList(units)
      const total = units.length * 45
      return [
        hintPart(lookAt(places), t('hint.CAGE_45.first'), { units }),
        hintPart(
          t('hint.CAGE_45.second.title'),
          t('hint.CAGE_45.second.message', { places, total }),
          { units },
        ),
        hintPart(
          t('hint.CAGE_45.third.title'),
          t('hint.CAGE_45.third.message', { total }),
          { units, cages: [cageOf(step, state)] },
        ),
      ]
    }
  }
}
