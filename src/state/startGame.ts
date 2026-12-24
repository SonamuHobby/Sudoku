import { TRAIL } from '../data/trail.ts'
import { challengeMode, periodStart, type Track } from '../engine/seed.ts'
import type { Difficulty, Puzzle, TechniqueCode, VariantPayload } from '../engine/types.ts'
import type { GameMode, TrailStep } from '../storage/types.ts'
import { loadFitPlan } from './fit.ts'
import type { GameInfo, StartOptions } from './gameTypes.ts'
import { useNav } from './nav.ts'
import { repository, useGameStore, useSettingsStore } from './stores.ts'
import { supply } from './supply.ts'
import { CancelledError } from './workerClient.ts'

/*
 * 새 판을 여는 함수들. 첫 입력 전에는 저장하지 않으므로, 진행 중이던 판(replaceId)은 그때까지 남아 있다.
 * 기다리는 동안 다른 문제를 요청하면 CancelledError로 끝난다. 실패가 아니므로 화면은 조용히 넘긴다.
 */

function play(puzzle: Puzzle, options: StartOptions): void {
  useGameStore.getState().startNew(puzzle, options)
  useNav.getState().reset()
}

export async function startClassic(
  difficulty: Difficulty,
  replaceId?: string,
): Promise<void> {
  play(await supply.next(difficulty), { mode: 'classic', replaceId })
  void supply.prepare(difficulty)
}

/** 지금까지의 기록에 맞는 클래식 새 판. 기록을 읽지 못하면 마지막 등급으로 연다. */
export async function startFit(replaceId?: string): Promise<void> {
  const next = await supply.nextFit(loadFitPlan).catch((error: unknown) => {
    if (error instanceof CancelledError) throw error
    return null
  })
  const { settings, update } = useSettingsStore.getState()
  if (!next) return startClassic(settings.lastDifficulty, replaceId)
  const { puzzle, plan } = next
  // 홈의 칭호와 맞춤을 끈 뒤의 등급이 이 값을 따른다.
  if (settings.lastDifficulty !== plan.difficulty) void update({ lastDifficulty: plan.difficulty })
  play(puzzle, { mode: 'classic', replaceId })
  void supply.prepareFit(plan)
}

/** 저장된 판의 기록이 서로 맞지 않아 이어서 열 수 없다. restartSame으로 같은 문제를 새로 시작할 수 있다. */
export class DamagedGameError extends Error {
  constructor(readonly gameId: string) {
    super('저장된 판의 기록이 서로 맞지 않습니다')
  }
}

/** 그 날짜가 들어 있는 도전을 연다. 같은 도전이 진행 중이면 새로 만들지 않고 그 판을 연다. */
export async function startDaily(date: string, track: Track): Promise<void> {
  const mode = challengeMode(track)
  const dailyDate = periodStart(date, track)
  const isSame = (game: { mode: GameMode; dailyDate?: string; track?: Track }): boolean =>
    game.mode === mode && game.dailyDate === dailyDate && game.track === track
  const { info, phase, open } = useGameStore.getState()
  if (info && isSame(info) && phase !== 'completed') return useNav.getState().reset()
  const active = (await repository.listActiveSessions()).find(isSame)
  const result = active ? await open(active.id) : 'missing'
  if (result === 'damaged') throw new DamagedGameError(active!.id)
  if (result === 'opened') return useNav.getState().reset()
  play(await supply.daily(dailyDate, track), { mode, dailyDate, track })
}

export function startTrail(technique: TechniqueCode, step: TrailStep, replaceId?: string): void {
  const station = TRAIL.find(one => one.technique === technique)!
  play(station[step], { mode: 'trail', technique, trailStep: step, replaceId })
}

export async function startVariant(
  kind: VariantPayload['kind'],
  difficulty: Difficulty,
  replaceId?: string,
): Promise<void> {
  play(await supply.variant(kind, difficulty), { mode: kind, replaceId })
}

export function startCustom(puzzle: Puzzle, replaceId?: string): void {
  play(puzzle, { mode: 'custom', replaceId })
}

/** 도전과 숲길, 가져온 문제는 문제가 정해져 있어 다른 문제로 바꿀 수 없다. */
export const canSwapPuzzle = ({ mode }: Pick<GameInfo, 'mode'>): boolean =>
  mode === 'classic' || mode === 'diagonal' || mode === 'killer'

/** 풀던 판을 그만두고 같은 종류와 등급의 새 문제를 연다. */
export async function startAnother({ mode, difficulty }: GameInfo): Promise<void> {
  await useGameStore.getState().settle()
  // 첫 입력 전인 판은 저장되어 있지 않으므로, 그 자리에 저장된 판을 찾아 대신한다.
  const saved = (await repository.listActiveSessions()).find(game => game.mode === mode)
  if (mode === 'diagonal' || mode === 'killer') return startVariant(mode, difficulty, saved?.id)
  return startClassic(difficulty, saved?.id)
}

/**
 * 같은 문제를 새 시도로 연다. 진행 중인 판이면 그 판을 대신하고,
 * 끝난 판이면 같은 슬롯에서 진행 중인 판을 replaceId로 받는다.
 */
export async function restartSame({ id }: Pick<GameInfo, 'id'>, replaceId?: string): Promise<void> {
  await useGameStore.getState().settle()
  const game = (await repository.loadSession(id))?.game
  // 첫 입력 전이라 저장한 적이 없는 판은 이미 처음 그대로다.
  if (!game) return useNav.getState().reset()
  const { mode, dailyDate, track, technique, trailStep, difficulty, givens, seed, variant } = game
  play(
    {
      id: game.puzzleId,
      version: game.generatorVersion,
      difficulty,
      givens,
      knots: game.rating.knots,
      ...(seed ? { seed } : {}),
      ...(variant ? { variant } : {}),
    },
    {
      mode,
      replaceId: game.status === 'active' ? id : replaceId,
      ...(dailyDate ? { dailyDate, track } : {}),
      ...(technique ? { technique, trailStep } : {}),
    },
  )
}
