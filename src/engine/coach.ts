import { t } from '../i18n/index.ts'
import { digitsFromMask, digitToBit } from './bitmask.ts'
import { conflictCells } from './board.ts'
import type {
  ApplyReply,
  AttemptReply,
  CoachApi,
  CoachBoard,
  ExplainReply,
  HintStage,
  HintView,
  OpenReply,
} from './coachTypes.ts'
import { NODE_LIMIT, solveExact } from './exactSolver.ts'
import {
  cageName,
  cellName,
  explainStep,
  type HintPart,
  hintPart,
  hintParts,
  sharedUnit,
  unitName,
} from './explain.ts'
import { findSameStep, logicalCandidates, nextStep } from './logicalSolver.ts'
import { createRandom } from './prng.ts'
import type { LogicState } from './techniques/index.ts'
import { boxOf, type Rules, rulesFor } from './topology.ts'
import type { Cage, Elimination, SolveStep, Values } from './types.ts'

/** 힌트가 가리키는 것. 화면에는 HintView만 나가고 이 값은 Worker 밖으로 나가지 않는다. */
type Finding = { kind: 'step'; step: SolveStep } | { kind: 'fix'; cell: number }

interface Opened {
  hintId: string
  sessionId: string
  revision: number
  finding: Finding
  views: Record<HintStage, HintView>
}

interface Prepared {
  key: string
  rules: Rules
  /** 유일해. 유일해를 확인하지 못한 문제면 null이고, 겹치는 숫자만 고친다 */
  solution: Values | null
}

const stateOf = ({ values, proofs }: CoachBoard, rules: Rules): LogicState => ({
  values: [...values],
  cands: logicalCandidates(values, proofs, rules).cands,
  rules,
})

const stepKey = ({ technique, cells, digits, units, place, eliminations }: SolveStep): unknown => [
  technique,
  cells,
  digits,
  units,
  place && [place.cell, place.digit],
  eliminations.map(({ cell, mask }) => [cell, mask]),
]

/** 같은 보드의 같은 근거에서 언제나 같은 값이 나오는 짧은 해시 */
function idOf({ values, proofs }: CoachBoard, finding: Finding): string {
  const target = finding.kind === 'fix' ? finding.cell : stepKey(finding.step)
  const random = createRandom(JSON.stringify([values, proofs.map(stepKey), finding.kind, target]))
  return `h${Math.floor(random() * 2 ** 32).toString(36)}`
}

/** 케이지의 남은 칸에 후보를 하나씩 놓아 합을 맞출 수 있는지. cell에는 digit을 놓아 본다. */
function cageFits(cage: Cage, state: LogicState, cell: number, digit: number): boolean {
  const blanks = cage.cells.filter(other => other !== cell && !state.values[other])
  const fill = (at: number, used: number, left: number): boolean =>
    at === blanks.length
      ? left === 0
      : digitsFromMask(state.cands[blanks[at]!]! & ~used).some(
          d => d <= left && fill(at + 1, used | digitToBit(d), left - d),
        )
  const placed = cage.cells.reduce((sum, other) => sum + state.values[other]!, digit)
  return fill(0, digitToBit(digit), cage.sum - placed)
}

/** 같은 숫자가 겹친 곳. 유닛을 먼저 찾고, 케이지에서만 겹치면 unit이 없다. */
function clashOf(cell: number, digit: number, values: Values, rules: Rules) {
  const same = rules.peers[cell]!.filter(peer => values[peer] === digit)
  if (!same.length) return null
  const inUnit = rules.unitsOf[cell]!.flatMap(unit =>
    same.filter(peer => sharedUnit(rules, cell, peer) === unit).map(peer => ({ peer, unit })),
  )[0]
  return inUnit ?? { peer: same[0]!, unit: undefined }
}

/** 잘못 놓은 숫자의 1~3단계. 점검 안내, 관련 구역, 해당 칸 순서다. 맞는 숫자는 말하지 않는다. */
function fixParts(
  cell: number,
  { values }: CoachBoard,
  rules: Rules,
): [HintPart, HintPart, HintPart] {
  const digit = values[cell]!
  const clash = clashOf(cell, digit, values, rules)
  const cage = rules.cageOf[cell]!
  const unit = clash ? clash.unit : 18 + boxOf(cell)
  const where = unit === undefined ? cageName(rules, cage) : unitName(unit)
  const area = unit === undefined ? { cages: [cage] } : { units: [unit] }
  const peer = clash && cellName(clash.peer)
  return [
    hintPart(t('coach.fix.first.title'), t('coach.fix.first.message')),
    hintPart(
      t('coach.fix.second.title', { where }),
      t(clash ? 'coach.fix.second.clash' : 'coach.fix.second.wrong', { where }),
      area,
    ),
    hintPart(
      t('coach.fix.third.title', { cell: cellName(cell) }),
      peer
        ? t('coach.fix.third.clash', { digit, peer, where })
        : t('coach.fix.third.wrong', { digit }),
      { ...area, focusCells: [cell] },
    ),
  ]
}

export class Coach implements CoachApi {
  private prepared: Prepared | null = null
  private opened: Opened | null = null

  async open(board: CoachBoard): Promise<OpenReply> {
    const { rules } = this.prepare(board)
    this.opened = null
    if (this.errorsIn(board).length === 0 && !board.values.includes(0)) {
      return { status: 'none', message: t('coach.complete') }
    }
    const state = stateOf(board, rules)
    const finding = this.find(board, state)
    if (!finding) {
      return { status: 'none', message: t('coach.stuck') }
    }

    const { sessionId, revision } = board
    const hintId = idOf(board, finding)
    const [kind, technique, parts] =
      finding.kind === 'fix'
        ? (['fix', undefined, fixParts(finding.cell, board, rules)] as const)
        : ([
            finding.step.place ? 'place' : 'eliminate',
            finding.step.technique,
            hintParts(finding.step, state),
          ] as const)
    const view = (stage: HintStage): HintView => ({
      sessionId,
      revision,
      hintId,
      stage,
      kind,
      ...parts[stage - 1]!,
      ...(technique && stage > 1 && { technique }),
      ...(kind === 'eliminate' && stage === 3 && { cands: state.cands }),
    })
    const views = { 1: view(1), 2: view(2), 3: view(3) }
    this.opened = { hintId, sessionId, revision, finding, views }
    return { status: 'ok', view: views[1] }
  }

  async show(hintId: string, stage: HintStage): Promise<HintView | null> {
    return this.opened?.hintId === hintId ? this.opened.views[stage] : null
  }

  async attempt(hintId: string, board: CoachBoard, targets: Elimination[]): Promise<AttemptReply> {
    const proof = this.confirm(hintId, board)
    if (proof?.kind !== 'step' || proof.step.place) return { status: 'stale' }
    const { step, state } = proof
    const picked = new Map<number, number>()
    for (const { cell, mask } of targets) picked.set(cell, (picked.get(cell) ?? 0) | mask)
    const answer = new Map(step.eliminations.map(({ cell, mask }) => [cell, mask]))

    if ([...picked].some(([cell, mask]) => mask & ~(answer.get(cell) ?? 0))) {
      return { status: 'wrong', message: t('coach.attempt.wrong') }
    }
    if ([...answer].some(([cell, mask]) => mask & ~(picked.get(cell) ?? 0))) {
      return {
        status: 'partial',
        message: t(picked.size ? 'coach.attempt.partial' : 'coach.attempt.empty'),
      }
    }
    return {
      status: 'correct',
      action: { kind: 'ELIMINATE_NOTES', targets: step.eliminations, proof: step },
      message: explainStep(step, state),
    }
  }

  async apply(hintId: string, board: CoachBoard): Promise<ApplyReply> {
    const proof = this.confirm(hintId, board)
    if (!proof) return { status: 'stale' }
    if (proof.kind === 'fix') {
      const { cell: at } = proof
      const digit = board.values[at]!
      const clash = clashOf(at, digit, board.values, this.prepare(board).rules)
      const cell = cellName(at)
      return {
        status: 'ok',
        action: { kind: 'FIX_ERROR', cell: at },
        message: clash
          ? t('coach.fix.done.clash', { cell, digit, peer: cellName(clash.peer) })
          : t('coach.fix.done.wrong', { cell, digit }),
      }
    }
    const { step, state } = proof
    return {
      status: 'ok',
      action: step.place
        ? { kind: 'PLACE_DIGIT', ...step.place }
        : { kind: 'ELIMINATE_NOTES', targets: step.eliminations, proof: step },
      message: explainStep(step, state),
    }
  }

  async explain(board: CoachBoard, cell: number, digit: number): Promise<ExplainReply> {
    const { rules } = this.prepare(board)
    const { sessionId, revision, givens, values, proofs } = board
    const reply = (
      excluded: boolean,
      message: string,
      units: readonly number[] = [],
      focusCells: readonly number[] = [],
    ): ExplainReply => ({
      sessionId,
      revision,
      cell,
      digit,
      excluded,
      message,
      units: [...units],
      focusCells: [...focusCells],
    })
    const here = cellName(cell)

    if (givens[cell]) {
      return reply(
        givens[cell] !== digit,
        t('coach.why.given', { cell: here, digit: givens[cell]! }),
      )
    }
    // 직접 놓은 숫자가 맞는지는 알리지 않는다.
    if (values[cell]) {
      return reply(false, t('coach.why.filled', { cell: here, digit: values[cell]! }))
    }

    const clash = clashOf(cell, digit, values, rules)
    if (clash) {
      const { peer, unit } = clash
      const where = unit === undefined ? cageName(rules, rules.cageOf[cell]!) : unitName(unit)
      return reply(
        true,
        t('coach.why.clash', { cell: here, digit, peer: cellName(peer), where }),
        unit === undefined ? [] : [unit],
        [peer],
      )
    }

    const bit = digitToBit(digit)
    const { cands, applied } = logicalCandidates(values, proofs, rules)
    if (!(cands[cell]! & bit)) {
      const at = applied.findIndex(({ eliminations }) =>
        eliminations.some(target => target.cell === cell && target.mask & bit),
      )
      // 증명한 뒤에 숫자를 더 놓았을 수 있으므로 지금 남은 대상으로 다시 설명한다.
      const before = stateOf({ ...board, proofs: applied.slice(0, at) }, rules)
      const step = findSameStep(before, applied[at]!)!
      return reply(
        true,
        t('coach.why.erased', {
          technique: t(`technique.${step.technique}`),
          reason: explainStep(step, before),
        }),
        step.units,
        step.cells,
      )
    }

    const cage = rules.cages[rules.cageOf[cell]!]
    if (cage && !cageFits(cage, { values: [...values], cands, rules }, cell, digit)) {
      return reply(
        true,
        t('coach.why.cageSum', { cell: here, digit, sum: cage.sum }),
        [],
        cage.cells,
      )
    }
    return reply(false, t('coach.why.possible'))
  }

  private prepare({ givens, variant }: CoachBoard): Prepared {
    const key = JSON.stringify([givens, variant])
    if (this.prepared?.key !== key) {
      const rules = rulesFor(variant)
      const exact = solveExact(givens, NODE_LIMIT, rules)
      this.prepared = { key, rules, solution: exact.status === 'unique' ? exact.solution : null }
    }
    return this.prepared
  }

  /** 잘못 놓은 칸을 칸 순서대로 모은다. */
  private errorsIn(board: CoachBoard): number[] {
    const { givens, values } = board
    const { rules, solution } = this.prepare(board)
    const placed = values.flatMap((value, cell) => (value && !givens[cell] ? [cell] : []))
    if (solution) return placed.filter(cell => values[cell] !== solution[cell])
    const conflicts = conflictCells(values, rules)
    return placed.filter(cell => conflicts.has(cell))
  }

  /**
   * 고칠 숫자가 먼저이고, 없으면 가장 쉬운 단계다.
   * 여기서 null이면 초기 보드의 표준 경로에도 지금 성립하는 단계가 없다. 경로를 다시 확인할 때도
   * 같은 상태에서 같은 검출기를 쓰므로 nextStep이 먼저 찾는다.
   */
  private find(board: CoachBoard, state: LogicState): Finding | null {
    const [cell] = this.errorsIn(board)
    if (cell !== undefined) return { kind: 'fix', cell }
    const step = nextStep(state)
    return step && { kind: 'step', step }
  }

  /** 열어 둔 힌트의 근거가 지금 보드에서도 성립하는지 확인한다. */
  private confirm(hintId: string, board: CoachBoard) {
    const { opened } = this
    if (
      opened?.hintId !== hintId ||
      opened.sessionId !== board.sessionId ||
      opened.revision !== board.revision
    ) {
      return null
    }
    const { finding } = opened
    if (finding.kind === 'fix') {
      return this.errorsIn(board).includes(finding.cell) ? finding : null
    }
    const state = stateOf(board, this.prepare(board).rules)
    const step = findSameStep(state, finding.step)
    return step && { kind: 'step' as const, step, state }
  }
}
