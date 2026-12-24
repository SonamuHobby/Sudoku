import { useEffect, useRef, useState } from 'react'
import type { PuzzleKind } from '../../engine/seed.ts'
import type { Difficulty } from '../../engine/types.ts'
import { startClassic, startFit, startVariant } from '../../state/startGame.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'
import type { SessionSummary } from '../../storage/types.ts'
import { knotText, PICK_LATER, pickedText, PICKING } from '../common/fitText.ts'
import { DIFFICULTIES, gameTitle, GRADE } from '../common/text.ts'
import { KINDS, levelsOf } from './kinds.ts'
import { type FitPick, useFitPick, useNextKnots } from './useNextPuzzle.ts'
import type { Starter } from './useStarter.ts'
import { WaitingBox } from './WaitingBox.tsx'

/** 고른 등급이 이 종류에 없으면 그보다 쉬운 것 가운데 가장 가까운 등급으로 연다. */
function fitLevel(kind: PuzzleKind, chosen: Difficulty): Difficulty {
  const levels = levelsOf(kind)
  const limit = DIFFICULTIES.indexOf(chosen)
  return levels.findLast(level => DIFFICULTIES.indexOf(level) <= limit) ?? levels[0]!
}

function fitText(pick: FitPick | null): string {
  if (!pick?.plan) return pick?.settled ? PICK_LATER : PICKING
  return pick.settled || pick.plan.first ? pickedText(pick.plan, pick.knots) : PICKING
}

interface Props {
  sessions: readonly SessionSummary[]
  /** 이어서 풀기나 오늘의 도전이 큰 단추가 아니면 여기의 시작이 큰 단추가 된다 */
  main: boolean
  starter: Starter
}

export function NewGame({ sessions, main, starter }: Props) {
  const chosen = useSettingsStore(state => state.settings.lastDifficulty)
  const pickForMe = useSettingsStore(state => state.settings.pickForMe)
  const checked = useSettingsStore(state => state.settings.checkAnswers)
  const update = useSettingsStore(state => state.update)
  const [kind, setKind] = useState<PuzzleKind>('classic')
  const [asking, setAsking] = useState(false)
  const startButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)

  const classic = kind === 'classic'
  const picking = classic && pickForMe
  // 홈이 기록을 다시 읽을 때마다 sessions가 새 배열이 된다.
  const pick = useFitPick(picking, sessions)
  const difficulty = fitLevel(kind, chosen)
  const knots = useNextKnots(difficulty, classic && !picking)
  const playing = sessions.find(session => session.mode === kind)
  const { waiting, failure, run, cancel } = starter
  const busy = waiting?.key === 'new'

  useEffect(() => {
    if (asking) confirmButton.current?.focus()
  }, [asking])

  const start = (replaceId?: string): void => {
    if (busy) return
    setAsking(false)
    startButton.current?.focus()
    void run('new', () =>
      picking
        ? startFit(replaceId)
        : kind === 'classic'
          ? startClassic(difficulty, replaceId)
          : startVariant(kind, difficulty, replaceId),
    )
  }
  const { description } = KINDS[kind]
  const picked = picking ? pick?.plan?.difficulty : difficulty
  const newName = `${classic ? '' : `${KINDS[kind].name} `}${picked ? GRADE[picked].name : '맞춤'}`

  return (
    <section className="new-game" aria-labelledby="new-game-title">
      <div className="new-game-head">
        <h2 id="new-game-title">새 판</h2>
        <div className="kinds" role="group" aria-label="종류">
          {(Object.keys(KINDS) as PuzzleKind[]).map(one => (
            <button
              key={one}
              aria-pressed={one === kind}
              onClick={() => {
                setKind(one)
                setAsking(false)
              }}
            >
              {KINDS[one].name}
            </button>
          ))}
        </div>
      </div>
      <button
        ref={startButton}
        className={`button ${main ? 'main' : 'sub'}`}
        aria-expanded={playing ? asking : undefined}
        aria-disabled={busy}
        onClick={() => (playing ? setAsking(true) : start())}
      >
        시작
      </button>
      <p className="new-game-text">
        {picking ? fitText(pick) : (description ?? GRADE[difficulty].description + knotText(knots))}
      </p>
      <div className="grades" role="group" aria-label="난이도">
        {classic && (
          <button aria-pressed={picking} onClick={() => void update({ pickForMe: true })}>
            맞춤
          </button>
        )}
        {levelsOf(kind).map(grade => (
          <button
            key={grade}
            aria-pressed={!picking && grade === difficulty}
            // 대각선과 킬러에는 맞춤이 없으므로, 거기서 고른 등급이 클래식의 맞춤을 끄지 않는다.
            onClick={() =>
              void update({ lastDifficulty: grade, ...(classic && { pickForMe: false }) })
            }
          >
            {GRADE[grade].name}
          </button>
        ))}
      </div>
      <div className="way">
        <h3 id="way-title">틀린 숫자</h3>
        <div className="grades" role="group" aria-labelledby="way-title">
          <button aria-pressed={!checked} onClick={() => void update({ checkAnswers: false })}>
            스스로 찾기
          </button>
          <button aria-pressed={checked} onClick={() => void update({ checkAnswers: true })}>
            바로 알려 주기
          </button>
        </div>
        <p>
          {checked
            ? '틀릴 때마다 솔방울을 10%씩, 많아도 절반까지 깎습니다.'
            : '틀려도 알리지 않고, 솔방울도 깎지 않습니다.'}{' '}
          도전과 숲길도 같습니다.
        </p>
      </div>
      {failure?.key === 'new' && (
        <p className="ask" role="alert">
          새 판을 준비하지 못했습니다. 시작을 다시 눌러 주세요.
        </p>
      )}
      {busy && (
        <WaitingBox waiting={waiting} onBundled={() => supply.useBundled()} onCancel={cancel} />
      )}
      {playing && asking && !busy && (
        <div className="ask" role="group" aria-labelledby="confirm-text">
          <p id="confirm-text">
            풀던 {gameTitle(playing)} 판을 그만두고 {newName} 판을 새로 시작할까요? 새 판에 첫 숫자를
            넣기 전까지는 풀던 판이 그대로 남아 있습니다.
          </p>
          <button ref={confirmButton} className="button main" onClick={() => start(playing.id)}>
            새로 시작
          </button>
          <button
            className="button sub"
            onClick={() => {
              setAsking(false)
              startButton.current?.focus()
            }}
          >
            그대로 두기
          </button>
        </div>
      )}
    </section>
  )
}
