import { TRAIL } from '../../data/trail.ts'
import { nextPlay } from '../../engine/gameAnalysis.ts'
import {
  challengeMode,
  dailyDifficulty,
  DAY_TRACKS,
  isChallenge,
  periodStart,
  type Track,
  TRACKS,
} from '../../engine/seed.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import { weightOf } from '../../engine/weight.ts'
import { loadFitPlan } from '../../state/fit.ts'
import type { GameInfo } from '../../state/gameTypes.ts'
import { localDateOf } from '../../storage/stats.ts'
import { useNav } from '../../state/nav.ts'
import { startClassic, startDaily, startFit, startTrail, startVariant } from '../../state/startGame.ts'
import { repository, useGameStore, useSettingsStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'
import type { TrailStep } from '../../storage/types.ts'
import { comparedText, PICK_LATER, PICKING } from '../common/fitText.ts'
import { CHALLENGE_NAME, dayText, gameTitle, GRADE } from '../common/text.ts'
import { levelsOf } from '../home/kinds.ts'

/** 완주한 뒤에 권하는 한 가지 */
export interface NextStep {
  label: string
  /** 왜 이 판을 권하는지 */
  reason?: string
  /** 판을 준비해야 알 수 있는 이유. 나오면 reason을 대신하고, 실패하지 않는다 */
  explain?: () => Promise<string>
  run(): Promise<unknown> | void
  /** 오래 걸리면 준비된 문제로 바꿀 수 있다 */
  replaceable?: true
  home?: true
}

const goHome: NextStep = {
  label: '홈으로',
  run: () => useGameStore.getState().leave(),
  home: true,
}

/** 다음 맞춤 판을 준비해 이번 판과 견준다. */
async function fitReason({ rating }: GameInfo): Promise<string> {
  try {
    const plan = await loadFitPlan()
    await supply.prepareFit(plan)
    const found = await supply.peekFit(plan)
    if (!found) return PICK_LATER
    return comparedText(found.puzzle.difficulty, found.weight, weightOf(rating.path))
  } catch {
    return PICK_LATER
  }
}

const picksNext = ({ mode }: GameInfo): boolean =>
  mode === 'classic' && useSettingsStore.getState().settings.pickForMe

const fitStep = (info: GameInfo): NextStep => ({
  label: '맞춤 한 판 더',
  reason: PICKING,
  explain: () => fitReason(info),
  run: () => startFit(),
  replaceable: true,
})

/** 등급을 고르는 판(클래식, 대각선, 킬러). 근거가 충분할 때만 한 등급 위를 권한다. */
async function freeStep(info: GameInfo): Promise<NextStep> {
  const { mode, difficulty } = info
  const kind = mode === 'diagonal' || mode === 'killer' ? mode : 'classic'
  const recent = await repository.getRecentResults(kind, difficulty, 10)
  const next = nextPlay(difficulty, recent)
  const up = next.up && levelsOf(kind).includes(next.difficulty)
  const target = up ? next.difficulty : difficulty
  const { hit, total } = next.recentPure
  const name = gameTitle({ mode: kind, difficulty: target })
  return {
    label: up ? `${name}에 도전` : `${name} 한 판 더`,
    ...(up && { reason: `최근 ${total}판 가운데 ${hit}판을 힌트 없이 풀었습니다.` }),
    run: () => (kind === 'classic' ? startClassic(target) : startVariant(kind, target)),
    replaceable: true,
  }
}

/** 아직 풀지 않은 도전을 오늘, 이번 주, 이번 달 순으로 권한다. 다 풀었으면 홈 */
async function challengeStep({ mode, dailyDate }: GameInfo): Promise<NextStep> {
  const today = localDateOf(new Date())
  const records = await repository.listDailyRecords()
  // 지난 날짜의 오늘의 도전을 풀었으면 그 날짜의 다른 트랙을 먼저 권한다.
  const dateOf = (track: Track): string =>
    periodStart(mode === 'daily' && DAY_TRACKS.includes(track) ? dailyDate! : today, track)
  const track = TRACKS.find(
    one => !records.some(record => record.track === one && record.date === dateOf(one)),
  )
  if (!track) return goHome
  const date = dateOf(track)
  const past = DAY_TRACKS.includes(track) && date !== today
  const name = past ? `${dayText(date)}의 판` : CHALLENGE_NAME[challengeMode(track)]
  return {
    label: `${name} ${GRADE[dailyDifficulty(date, track)].name} 풀기`,
    run: () => startDaily(date, track),
  }
}

/** 숲길은 이 정거장에 남은 판, 관문, 다음 정거장 순 */
async function trailStep({ technique, trailStep: done }: GameInfo): Promise<NextStep> {
  const record = (await repository.getTrail()).find(one => one.technique === technique)
  const left: TrailStep | undefined = !record?.boards[0]
    ? 'board1'
    : !record.boards[1]
      ? 'board2'
      : !record.gate
        ? 'gate'
        : undefined
  const name = techniqueOf(technique!).name
  if (done === 'gate' && !record?.gate) {
    return {
      label: '관문에 다시 도전',
      reason: '관문은 힌트 없이 풀면 지나갑니다.',
      run: () => startTrail(technique!, 'gate'),
    }
  }
  if (left && done !== 'gate') {
    return {
      label: left === 'gate' ? `${name} 관문에 도전` : left === 'board1' ? '첫째 판 풀기' : '둘째 판 풀기',
      ...(left === 'gate' && { reason: '관문은 힌트 없이 풀면 지나갑니다.' }),
      run: () => startTrail(technique!, left),
    }
  }
  const after = TRAIL[TRAIL.findIndex(one => one.technique === technique) + 1]?.technique
  return {
    label: after ? `다음 길, ${techniqueOf(after).name}` : '숲길로',
    run: async () => {
      if (!(await useGameStore.getState().leave())) return
      useNav.getState().go({ name: 'trail', technique: after ?? technique })
    },
  }
}

export function findNextStep(info: GameInfo): Promise<NextStep> {
  if (isChallenge(info.mode)) return challengeStep(info)
  if (info.mode === 'trail') return trailStep(info)
  if (info.mode === 'custom') {
    return Promise.resolve({
      label: '다른 문제 가져오기',
      run: async () => {
        if (await useGameStore.getState().leave()) useNav.getState().go({ name: 'custom' })
      },
    })
  }
  return picksNext(info) ? Promise.resolve(fitStep(info)) : freeStep(info)
}

/** 기록을 읽지 못했을 때도 다음 판은 고를 수 있어야 한다. */
export function plainNextStep(info: GameInfo): NextStep {
  if (picksNext(info)) return fitStep(info)
  if (info.mode !== 'classic') return goHome
  return {
    label: `${GRADE[info.difficulty].name} 한 판 더`,
    run: () => startClassic(info.difficulty),
    replaceable: true,
  }
}
