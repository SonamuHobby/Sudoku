import '../../styles/guide.css'
import '../../styles/trail.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { guideOf } from '../../data/techniques.ts'
import { TRAIL } from '../../data/trail.ts'
import { useNav } from '../../state/nav.ts'
import { startTrail } from '../../state/startGame.ts'
import { repository, useGameStore } from '../../state/stores.ts'
import type { SessionSummary, TrailRecord, TrailStep } from '../../storage/types.ts'
import { DamagedAsk } from '../common/DamagedAsk.tsx'
import { Icon } from '../common/Icon.tsx'
import { gameTitle, GRADE } from '../common/text.ts'
import { PageTop } from '../common/PageTop.tsx'
import { Ask } from './Ask.tsx'
import {
  currentIndex,
  nextStepOf,
  type Station,
  type StepId,
  stationsOf,
  STEPS,
} from './stations.ts'
import { TrailMap } from './TrailMap.tsx'

interface TrailData {
  records: TrailRecord[]
  /** 풀던 숲길 판 */
  active: SessionSummary | null
}

type Notice = 'openFailed' | 'startFailed'
const NOTICES: Record<Notice, string> = {
  openFailed: '풀던 판을 읽지 못했습니다. 기록은 그대로 있으니 다시 눌러 주세요.',
  startFailed: '판을 준비하지 못했습니다. 다시 눌러 주세요.',
}

async function loadTrail(): Promise<TrailData> {
  // 방금 두던 판이 열려 있으면 마지막 입력까지 저장된 뒤에 읽는다.
  await useGameStore.getState().settle()
  const [records, sessions] = await Promise.all([
    repository.getTrail(),
    repository.listActiveSessions(),
  ])
  return { records, active: sessions.find(({ mode }) => mode === 'trail') ?? null }
}

export function TrailView() {
  const wanted = useNav(({ screen }) => (screen.name === 'trail' ? screen.technique : undefined))
  const go = useNav(state => state.go)
  const [data, setData] = useState<TrailData | 'loading' | 'failed'>('loading')
  const [picked, setPicked] = useState(() =>
    TRAIL.findIndex(({ technique }) => technique === wanted),
  )
  const spot = useRef<HTMLElement>(null)

  const refresh = useCallback(async () => {
    try {
      setData(await loadTrail())
    } catch {
      setData('failed')
    }
  }, [])
  useEffect(() => void refresh(), [refresh])

  if (data === 'loading') return <main className="forest sheet trail" aria-busy="true" />
  if (data === 'failed') {
    return (
      <main className="forest recovery">
        <h1>숲길 기록을 읽지 못했습니다</h1>
        <p>지나온 길은 그대로 있습니다. 다시 시도해 주세요.</p>
        <button className="button main" onClick={() => void refresh()}>
          다시 시도
        </button>
      </main>
    )
  }

  const { records, active } = data
  const stations = stationsOf(records)
  const current = currentIndex(stations)
  // 고른 곳이 없으면 풀던 판이 있는 정거장, 지금 서 있는 곳, 마지막 정거장 순으로 보여 준다.
  const playing = stations.findIndex(({ technique }) => technique === active?.technique)
  const selected = [picked, playing, current].find(index => index >= 0) ?? stations.length - 1
  const passed = stations.filter(({ done }) => done.gate).length
  const select = (index: number): void => {
    setPicked(index)
    // 좁은 화면에서는 고른 정거장의 내용이 목록 위에 있다.
    const top = spot.current?.getBoundingClientRect().top ?? 0
    if (top < 0) spot.current?.scrollIntoView()
  }

  return (
    <main className="forest sheet trail">
      <PageTop
        title="숲길"
        note={
          passed === stations.length
            ? '관문 열한 곳을 모두 지났습니다'
            : `관문 ${stations.length}곳 중 ${passed}곳 통과`
        }
      >
        <button className="button quiet" onClick={() => go({ name: 'guide' })}>
          기법 도감
        </button>
      </PageTop>
      <TrailMap stations={stations} current={current} selected={selected} onSelect={select} />
      <Spot
        key={stations[selected]!.technique}
        ref={spot}
        station={stations[selected]!}
        active={active}
        onAhead={current >= 0 && current !== selected ? () => select(current) : null}
        onRefresh={refresh}
      />
    </main>
  )
}

interface SpotProps {
  ref: React.Ref<HTMLElement>
  station: Station
  active: SessionSummary | null
  /** 지금 서 있는 정거장으로 옮긴다. 이미 그곳이거나 모두 지났으면 null */
  onAhead: (() => void) | null
  onRefresh(): Promise<void>
}

/** 고른 정거장의 기법과 네 단계 */
function Spot({ ref, station, active, onAhead, onRefresh }: SpotProps) {
  const { technique, open, done } = station
  const { name, summary } = guideOf(technique)
  const puzzles = TRAIL.find(one => one.technique === technique)!
  const [asking, setAsking] = useState<TrailStep | null>(null)
  const [notice, setNotice] = useState<Notice | { damaged: string } | null>(null)
  const hintedGate = useHintedGate(technique)
  const mine = active?.technique === technique ? active : null
  const next: StepId | null = mine ? mine.trailStep! : nextStepOf(station)

  const resume = async (id: string): Promise<void> => {
    setNotice(null)
    try {
      const result = await useGameStore.getState().open(id)
      if (result === 'opened') useNav.getState().reset()
      if (result === 'damaged') setNotice({ damaged: id })
      if (result === 'missing') await onRefresh()
    } catch {
      setNotice('openFailed')
    }
  }
  const play = (step: TrailStep, replaceId?: string): void => {
    try {
      startTrail(technique, step, replaceId)
    } catch {
      setNotice('startFailed')
    }
  }
  const begin = (step: StepId): void => {
    if (step === 'lesson') {
      // 배우기에서 돌아왔을 때 이 정거장이 그대로 보이게 한다.
      useNav.setState({ screen: { name: 'trail', technique } })
      useNav.getState().go({ name: 'practice', technique, lesson: true })
    } else if (mine?.trailStep === step) {
      void resume(mine.id)
    } else if (active) {
      setAsking(step)
    } else {
      play(step)
    }
  }

  const valueOf = (step: StepId): string => {
    if (mine?.trailStep === step) {
      const left = Array.from(mine.values).filter(value => value === '0').length
      return `푸는 중, ${left}칸 남음`
    }
    if (done[step]) return step === 'lesson' ? '마침' : step === 'gate' ? '통과' : '완주'
    if (!open && step !== 'gate') return '열리지 않음'
    if (step === 'lesson') return '한 문제'
    const { difficulty, knots } = puzzles[step]
    return `${GRADE[difficulty].name}, ${knots ? `옹이 ${knots}개` : '옹이 없음'}`
  }
  const titleOf = (step: TrailStep): string =>
    gameTitle({ mode: 'trail', difficulty: puzzles[step].difficulty, technique, trailStep: step })
  const mainLabel = (): string => {
    if (mine) return '이어서 풀기'
    if (next === 'lesson') return '한 수 배우기'
    if (next === 'gate') return open ? '관문에 도전' : '관문부터 도전'
    return next === 'board1' ? '첫째 판 시작' : '둘째 판 시작'
  }

  return (
    <section className="spot" ref={ref} aria-labelledby="spot-title">
      <h2 id="spot-title" aria-live="polite">
        {name}
      </h2>
      <p>{summary}</p>
      <button
        className="text-link"
        onClick={() => {
          useNav.setState({ screen: { name: 'trail', technique } })
          useNav.getState().go({ name: 'guide', technique })
        }}
      >
        도감에서 자세히 보기
      </button>
      <ol className="spot-steps">
        {STEPS.map(({ id, name: title }) => {
          const row = (
            <>
              <span className="step-mark">{done[id] && <Icon name="check" />}</span>
              <span>{title}</span>
              <span className="step-value">{valueOf(id)}</span>
            </>
          )
          const enabled = open || id === 'gate'
          return (
            <li key={id} className={id === next ? 'upcoming' : undefined}>
              {enabled ? <button onClick={() => begin(id)}>{row}</button> : <div>{row}</div>}
            </li>
          )
        })}
      </ol>
      <p className="spot-note">
        {!open &&
          '앞 정거장의 판 하나를 완주하면 배우기와 판이 열립니다. 아는 기법이면 관문부터 도전할 수 있습니다. '}
        {done.gate
          ? '관문을 통과했습니다. 지나온 판은 언제든 다시 풀 수 있습니다.'
          : hintedGate
            ? '관문을 힌트와 함께 완주했습니다. 힌트 없이 완주하면 통과로 남고, 언제든 다시 도전할 수 있습니다.'
            : '관문은 이 기법 없이는 풀리지 않습니다. 힌트를 쓰지 않고 완주하면 통과합니다.'}
      </p>
      {typeof notice === 'string' && (
        <p className="spot-notice" role="alert">
          {NOTICES[notice]}
        </p>
      )}
      {notice && typeof notice === 'object' && <DamagedAsk id={notice.damaged} />}
      {asking && active ? (
        <Ask
          text={`풀던 ${gameTitle(active)}을 그만두고 ${titleOf(asking)}을 새로 시작할까요? 새 판에 첫 숫자를 넣기 전까지는 풀던 판이 그대로 남아 있습니다.`}
          onStart={() => play(asking, active.id)}
          onCancel={() => setAsking(null)}
        />
      ) : (
        <div className="spot-actions">
          {next && (
            <button className="button main" onClick={() => begin(next)}>
              {mainLabel()}
            </button>
          )}
          {!next && onAhead && (
            <button className="button main" onClick={onAhead}>
              지금 정거장으로
            </button>
          )}
          {active && !mine && (
            <button className="button sub" onClick={() => void resume(active.id)}>
              풀던 {gameTitle(active)} 이어서 풀기
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/** 방금 힌트를 쓰며 이 정거장의 관문을 완주하고 돌아왔는지. 완주한 판은 다른 판을 열 때까지 남아 있다. */
const useHintedGate = (technique: Station['technique']): boolean =>
  useGameStore(
    ({ info, phase, hintsUsed }) =>
      phase === 'completed' &&
      hintsUsed > 0 &&
      info?.trailStep === 'gate' &&
      info.technique === technique,
  )
