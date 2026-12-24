import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { rich } from '../../i18n/rich.tsx'
import type { GameInfo } from '../../state/gameTypes.ts'
import { conesFrom } from '../../storage/growth.ts'
import { localDateOf } from '../../storage/stats.ts'
import { useNav } from '../../state/nav.ts'
import { restartSame } from '../../state/startGame.ts'
import { repository, useGameStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'
import { useReducedMotion } from '../../state/useReducedMotion.ts'
import type { Knot } from '../../storage/types.ts'
import { cellName, dayText, durationText, gameTitle, GRADE } from '../common/text.ts'
import { DamagedAsk } from '../common/DamagedAsk.tsx'
import { useStarter } from '../home/useStarter.ts'
import { WaitingBox } from '../home/WaitingBox.tsx'
import { achievementName } from '../records/achievementText.ts'
import { ResultRing } from '../rings/ResultRing.tsx'
import { findNextStep, type NextStep, plainNextStep } from './nextStep.ts'
import { ConeGain } from './ConeGain.tsx'
import { paceGap, Seals } from './Seals.tsx'
import '../../styles/result.css'

/** 나이테를 이미 다 그려 보인 판. 복기에서 돌아오면 다시 그리지 않는다. */
let drawnGame = ''

/** 초급 한 판, 오늘의 도전 상급, X-윙 관문 */
function whatText(info: GameInfo): string {
  const { mode, difficulty, dailyDate } = info
  if (mode === 'daily' && dailyDate) {
    const grade = GRADE[difficulty].name
    return dailyDate === localDateOf(new Date())
      ? t('result.game.today', { grade })
      : t('result.game.pastDay', { day: dayText(dailyDate), grade })
  }
  if (mode === 'weekly' || mode === 'monthly') return gameTitle(info, localDateOf(new Date()))
  if (mode === 'trail') return gameTitle(info)
  return mode === 'custom'
    ? t('result.game.custom')
    : t('result.game.free', { game: gameTitle(info) })
}

interface Extras {
  next: NextStep
  paceGapMs: number
  /** 이 판으로 얻은 업적의 이름 */
  unlocked: string[]
  /** 이 판까지 모은 솔방울과 이 판으로 늘어난 수. 기록을 읽지 못했으면 없다 */
  cones?: { total: number; gained: number }
}

/** 완주를 저장한 뒤에만 이 화면이 나오므로, 읽은 기록에는 언제나 이 판이 들어 있다. */
async function loadExtras(info: GameInfo, elapsedMs: number): Promise<Extras> {
  const [next, recent, achievements, rings] = await Promise.all([
    findNextStep(info),
    repository.getRecentResults(info.mode, info.difficulty, 6),
    repository.getAchievements(),
    repository.getRings({ from: '0000', to: '9999' }),
  ])
  const { total, last } = conesFrom(rings)
  return {
    next,
    cones: { total, gained: last?.gameId === info.id ? last.gained : 0 },
    paceGapMs: paceGap(info.id, elapsedMs, recent),
    unlocked: achievements
      .filter(({ gameId }) => gameId === info.id)
      .map(({ code }) => achievementName(code)),
  }
}

export function ResultView() {
  const { info, board, result, paceSamples, mistakes, hintsUsed, elapsed, leave } = useGameStore()
  const go = useNav(state => state.go)
  const reduced = useReducedMotion()
  const starter = useStarter()
  const [skipped, setSkipped] = useState(() => info?.id === drawnGame)
  const [extras, setExtras] = useState<Extras | null>(null)
  const [reason, setReason] = useState<string>()
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (!info) return
    drawnGame = info.id
    heading.current?.focus()
    // 저장 공간이 부족해도 브라우저가 기록을 먼저 지우지 않도록 요청한다. 거절돼도 플레이에는 영향이 없다.
    navigator.storage?.persist?.().catch(() => {})
    let live = true
    loadExtras(info, elapsed()).then(
      found => live && setExtras(found),
      () => live && setExtras({ next: plainNextStep(info), paceGapMs: 0, unlocked: [] }),
    )
    return () => {
      live = false
    }
  }, [info, elapsed])

  // 단추는 기다리지 않고 내놓고, 고른 이유는 판이 준비되면 같은 자리에 채운다.
  const explain = extras?.next.explain
  useEffect(() => {
    if (!explain) return
    let live = true
    void explain().then(text => live && setReason(text))
    return () => {
      live = false
    }
  }, [explain])

  // 그리는 동안 누르거나 키를 누르면 바로 완성한다. 누른 단추는 그대로 동작한다.
  useEffect(() => {
    const skip = (): void => setSkipped(true)
    window.addEventListener('pointerdown', skip)
    window.addEventListener('keydown', skip)
    return () => {
      window.removeEventListener('pointerdown', skip)
      window.removeEventListener('keydown', skip)
    }
  }, [])

  if (!info || !result) return null
  const { ring, knots, seals } = result
  const { waiting, failure, run, cancel } = starter
  const next = extras?.next
  const time = durationText(elapsed()).replaceAll(' ', '\u00a0')

  return (
    <main className={skipped || reduced ? 'forest result drawn' : 'forest result'}>
      <div className="face">
        <ResultRing shape={ring} knots={knots} />
        <div className="solved" role="img" aria-label={t('result.board')}>
          {board.values.map((value, cell) => {
            const knot = knots.find(one => one.cell === cell)
            const names = [
              info.givens[cell] && 'given',
              knot && (knot.assisted ? 'key assisted' : 'key'),
            ]
            return (
              <span key={cell} className={names.filter(Boolean).join(' ') || undefined}>
                {value}
              </span>
            )
          })}
        </div>
      </div>
      <div className="result-text">
        <h1 ref={heading} tabIndex={-1}>
          {t('result.title', { game: whatText(info), time })}
        </h1>
        <p className="lead">
          {t(knots.length ? 'result.leadKnots' : 'result.leadNoKnots')}
        </p>
        {knots.length > 0 && <KnotList knots={knots} />}
        <Seals
          seals={seals}
          progress={{ hintsUsed, mistakes }}
          paceSamples={paceSamples}
          paceGapMs={extras?.paceGapMs ?? null}
        />
        {!!extras?.unlocked.length && (
          <p className="unlocked">
            {t('result.unlocked', { names: extras.unlocked.join(t('list.separator')) })}
          </p>
        )}
        {(!extras || extras.cones) && (
          <div className="cone-gain">
            {extras?.cones && <ConeGain {...extras.cones} penalized={info.checked ? mistakes : 0} />}
          </div>
        )}
        <div className="next">
          {next?.reason && <p>{reason ?? next.reason}</p>}
          {next && (
            <button
              className="button main"
              aria-disabled={waiting !== null}
              onClick={() => !waiting && void run('next', next.run)}
            >
              {next.label}
            </button>
          )}
          {waiting?.key === 'next' && (
            <WaitingBox
              waiting={waiting}
              onBundled={next?.replaceable && (() => supply.useBundled())}
              onCancel={cancel}
            />
          )}
          {failure?.damaged && <DamagedAsk id={failure.damaged} />}
          {failure && !failure.damaged && (
            <p className="ask" role="alert">
              {t('result.next.failed')}
            </p>
          )}
        </div>
        <div className="result-more">
          <button onClick={() => go({ name: 'replay', gameId: info.id })}>
            {t('result.more.replay')}
          </button>
          <button onClick={() => void run('same', () => restartSame(info))}>
            {t('result.more.same')}
          </button>
          {info.seed && <CopySeed seed={info.seed} />}
          {next && !next.home && (
            <button onClick={() => void leave()}>{t('result.more.home')}</button>
          )}
        </div>
      </div>
    </main>
  )
}

/** 나이테의 옹이와 같은 번호로 적는다. */
const KnotList = ({ knots }: { knots: readonly Knot[] }) => (
  <ol className="knots">
    {knots.map(({ fromMs, toMs, cell, digit, assisted }, i) => (
      <li key={i}>
        <span className={assisted ? 'knot-badge assisted' : 'knot-badge'} aria-hidden="true">
          {i + 1}
        </span>
        <p>
          {rich(assisted ? 'result.knotAssisted' : 'result.knot', {
            time: <strong>{durationText(toMs - fromMs)}</strong>,
            cell: cellName(cell),
            digit,
          })}
        </p>
      </li>
    ))}
  </ol>
)

/** 시드를 클립보드에 복사한다. 복사할 수 없는 환경이면 시드를 보여 줘 직접 고르게 한다. */
function CopySeed({ seed }: { seed: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  useEffect(() => {
    if (state !== 'copied') return
    const timer = setTimeout(() => setState('idle'), 2400)
    return () => clearTimeout(timer)
  }, [state])
  const copy = (): void => {
    navigator.clipboard.writeText(seed).then(
      () => setState('copied'),
      () => setState('manual'),
    )
  }
  return (
    <>
      <button onClick={copy}>{t('result.more.copySeed')}</button>
      <span className="seed-status" role="status">
        {state === 'copied' && t('result.more.copied')}
        {state === 'manual' && rich('result.more.copyFailed', { seed: <code>{seed}</code> })}
      </span>
    </>
  )
}
