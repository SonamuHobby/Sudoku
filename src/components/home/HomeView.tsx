import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { boxOf } from '../../engine/topology.ts'
import {
  challengeMode,
  dailyDifficulty,
  DAY_TRACKS,
  periodStart,
  TRACKS,
} from '../../engine/seed.ts'
import { t } from '../../i18n/index.ts'
import { isDesktop } from '../../platform/index.ts'
import { useNav } from '../../state/nav.ts'
import { startDaily } from '../../state/startGame.ts'
import { repository, useGameStore, useSettingsStore } from '../../state/stores.ts'
import { conesFrom } from '../../storage/growth.ts'
import { supply } from '../../state/supply.ts'
import { useSync } from '../../state/sync.ts'
import type {
  DailyRecord,
  RingRecord,
  SessionSummary,
  Track,
  TrailRecord,
} from '../../storage/types.ts'
import { DamagedAsk } from '../common/DamagedAsk.tsx'
import { Icon } from '../common/Icon.tsx'
import { CHALLENGE_NAME, daysLeftText, durationText, gameTitle, GRADE } from '../common/text.ts'
import { fullDayText, useToday } from '../records/dates.ts'
import { AccountSection } from '../settings/AccountSection.tsx'
import { BackupSection } from '../settings/BackupSection.tsx'
import { LicenseSection } from '../settings/LicenseSection.tsx'
import { SettingsDialog } from '../settings/SettingsDialog.tsx'
import { UpdateSection } from '../settings/UpdateSection.tsx'
import { AccountButton } from './AccountButton.tsx'
import { AccountNotice } from './AccountNotice.tsx'
import { NewGame } from './NewGame.tsx'
import { TreeLog } from './TreeLog.tsx'
import { trailProgress } from './trailProgress.ts'
import { UpdateNotice } from './UpdateNotice.tsx'
import { type Starter, useStarter } from './useStarter.ts'
import { WaitingBox } from './WaitingBox.tsx'
import '../../styles/home.css'

interface HomeData {
  /** 진행 중인 판을 최근에 풀던 것부터 */
  sessions: SessionSummary[]
  rings: RingRecord[]
  /** 오늘, 이번 주, 이번 달 도전의 기록 */
  dailies: DailyRecord[]
  trail: TrailRecord[]
  /** 지금까지 모은 솔방울 */
  cones: number
}

async function loadHome(today: string): Promise<HomeData> {
  const year = new Date().getFullYear()
  // 이번 주가 지난달에 시작했을 수 있다.
  const months = new Set(TRACKS.map(track => periodStart(today, track).slice(0, 7)))
  const [from, to] = [0, 1].map(more => new Date(year + more, 0, 1).toISOString()) as [string, string]
  const [sessions, rings, dailies, trail] = await Promise.all([
    repository.listActiveSessions(),
    // 나무는 올해 것만 그리지만 솔방울은 처음부터 센다. 판이 많으면 느려지므로 한 번만 읽는다.
    repository.getRings({ from: '0000', to: '9999' }),
    Promise.all([...months].map(month => repository.getDailyMonthRecords(month))),
    repository.getTrail(),
  ])
  return {
    sessions: sessions.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    rings: rings.filter(({ endedAt }) => endedAt >= from && endedAt < to),
    dailies: dailies.flat().filter(({ date, track }) => date === periodStart(today, track)),
    trail,
    cones: conesFrom(rings).total,
  }
}

const leftOf = ({ values }: SessionSummary): number =>
  Array.from(values).filter(value => value === '0').length

const playingText = (session: SessionSummary): string =>
  t('home.line.playing', { time: durationText(session.elapsedMs), count: leftOf(session) })

export function HomeView() {
  const today = useToday()
  const [data, setData] = useState<HomeData | 'loading' | 'failed'>('loading')
  const [notice, setNotice] = useState<{ damaged: string } | 'openFailed' | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const starter = useStarter()
  const go = useNav(state => state.go)
  const version = useSync(state => state.version)

  const refresh = useCallback(async () => {
    try {
      setData(await loadHome(today))
    } catch {
      setData('failed')
    }
  }, [today])
  useEffect(() => {
    void refresh()
    for (const track of TRACKS) void supply.prepareDaily(today, track)
  }, [refresh, today, version])

  const resume = async (id: string): Promise<void> => {
    starter.cancel()
    setNotice(null)
    try {
      const result = await useGameStore.getState().open(id)
      if (result === 'damaged') setNotice({ damaged: id })
      if (result === 'missing') await refresh()
    } catch {
      setNotice('openFailed')
    }
  }

  const ready = typeof data === 'object' ? data : null
  return (
    <main className="forest home" aria-busy={data === 'loading'}>
      {ready ? <TreeLog rings={ready.rings} cones={ready.cones} /> : <div className="log" />}
      <div className="side">
        <header className="home-top">
          <h1 className="brand">{t('app.name')}</h1>
          <nav aria-label={t('home.top.label')}>
            <button onClick={() => go({ name: 'records' })}>{t('home.top.records')}</button>
            <button onClick={() => setSettingsOpen(true)}>
              <Icon name="settings" />
              {t('home.top.settings')}
            </button>
            {isDesktop() && <AccountButton onOpen={() => setSettingsOpen(true)} />}
          </nav>
        </header>
        <div className="home-body">
          <NightOffer />
          <UpdateNotice />
          <AccountNotice onSettings={() => setSettingsOpen(true)} />
          {data === 'failed' && (
            <section className="ask" role="alert">
              <h2>{t('home.readFailed.title')}</h2>
              <p>{t('home.readFailed.text')}</p>
              <button className="button main" onClick={() => void refresh()}>
                {t('common.retry')}
              </button>
            </section>
          )}
          {notice === 'openFailed' && (
            <p className="ask" role="alert">
              {t('home.openFailed')}
            </p>
          )}
          {notice && notice !== 'openFailed' && <DamagedAsk id={notice.damaged} />}
          {ready && <Choices data={ready} today={today} starter={starter} onResume={resume} />}
        </div>
      </div>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        account={isDesktop() && settingsOpen && <AccountSection onClose={() => setSettingsOpen(false)} />}
      >
        <BackupSection />
        <UpdateSection />
        <LicenseSection />
      </SettingsDialog>
    </main>
  )
}

interface ChoicesProps {
  data: HomeData
  today: string
  starter: Starter
  onResume(id: string): Promise<void>
}

/** 할 일. 큰 단추는 언제나 하나다. 이어서 풀기, 오늘의 도전, 새 판 순으로 정한다. */
function Choices({ data, today, starter, onResume }: ChoicesProps) {
  const go = useNav(state => state.go)
  const { sessions, dailies, trail } = data
  const [latest, ...others] = sessions
  const progress = trailProgress(trail)

  /** 오늘, 이번 주, 이번 달의 도전. 아래의 도전 줄에서 이어 푼다. */
  const isNow = ({ dailyDate, track }: SessionSummary): boolean =>
    !!track && dailyDate === periodStart(today, track)
  const recordOf = (track: Track): DailyRecord | undefined =>
    dailies.find(record => record.track === track)
  const heroTrack = latest ? undefined : DAY_TRACKS.find(track => !recordOf(track))
  // 큰 단추로 나온 오늘의 도전은 아래에서 되풀이하지 않는다.
  const tracks = TRACKS.filter(
    track => track !== heroTrack && !(latest && isNow(latest) && latest.track === track),
  )

  const daily = (track: Track): void => void starter.run(track, () => startDaily(today, track))
  const { waiting, failure, cancel } = starter

  return (
    <>
      {latest && (
        <ResumeButton session={latest} today={today} onClick={() => onResume(latest.id)} />
      )}
      {heroTrack && (
        <button
          className="resume"
          aria-disabled={waiting?.key === heroTrack}
          onClick={() => daily(heroTrack)}
        >
          <span>
            <strong>{CHALLENGE_NAME.daily}</strong>
            <span>
              {t('home.todayDetail', {
                day: fullDayText(today),
                grade: GRADE[dailyDifficulty(today, heroTrack)].name,
              })}
            </span>
          </span>
        </button>
      )}
      {others.some(session => !isNow(session)) && (
        <section aria-labelledby="others-title">
          <h2 id="others-title" className="lines-title">
            {t('home.others')}
          </h2>
          {others
            .filter(session => !isNow(session))
            .map(session => (
              <button key={session.id} className="line" onClick={() => void onResume(session.id)}>
                <strong>{gameTitle(session, today)}</strong>
                <span className="line-detail">
                  {playingText(session)}
                </span>
                <span className="line-go">{t('home.line.resume')}</span>
              </button>
            ))}
        </section>
      )}
      <section aria-labelledby="daily-title">
        <h2 id="daily-title" className="lines-title">
          {t('home.challenges')} {!heroTrack && <span>{fullDayText(today)}</span>}
        </h2>
        {tracks.map(track => {
          const active = sessions.find(session => isNow(session) && session.track === track)
          const record = recordOf(track)
          const challenge = CHALLENGE_NAME[challengeMode(track)]
          const grade = GRADE[dailyDifficulty(today, track)].name
          return (
            <button
              key={track}
              className="line"
              aria-disabled={waiting?.key === track}
              onClick={() => daily(track)}
            >
              <strong>{t('game.currentChallenge', { challenge, grade })}</strong>
              <span className="line-detail">
                {active
                  ? playingText(active)
                  : record
                    ? t('home.line.solved', { time: durationText(record.bestMs) })
                    : daysLeftText(today, track)}
              </span>
              <span className="line-go">
                {t(active ? 'home.line.resume' : record ? 'home.line.again' : 'home.line.start')}
              </span>
            </button>
          )
        })}
        {waiting && waiting.key !== 'new' && <WaitingBox waiting={waiting} onCancel={cancel} />}
        {failure?.damaged && <DamagedAsk id={failure.damaged} />}
        {failure && failure.key !== 'new' && !failure.damaged && (
          <p className="ask" role="alert">
            {t('home.challengeFailed')}
          </p>
        )}
      </section>
      <NewGame sessions={sessions} main={!latest && !heroTrack} starter={starter} />
      <section>
        <button className="line trail-line" onClick={() => go({ name: 'trail' })}>
          <strong>{t('home.trail.title')}</strong>
          <span className="line-detail">{progress.text}</span>
          <span className="line-go">
            {t(trail.length ? 'home.trail.continue' : 'home.trail.start')}
          </span>
          <span className="steps" aria-hidden="true">
            {progress.passed.map((passed, i) => (
              <i
                key={i}
                className={passed ? 'passed' : i === progress.passed.indexOf(false) ? 'here' : ''}
              />
            ))}
          </span>
        </button>
      </section>
      <nav className="home-more" aria-label={t('home.more.label')}>
        <button onClick={() => go({ name: 'guide' })}>{t('home.more.guide')}</button>
        <button onClick={() => go({ name: 'custom' })}>{t('home.more.custom')}</button>
      </nav>
    </>
  )
}

interface ResumeProps {
  session: SessionSummary
  today: string
  onClick(): void
}

function ResumeButton({ session, today, onClick }: ResumeProps) {
  const filled = Array<number>(9).fill(0)
  Array.from(session.values).forEach((value, cell) => {
    if (value !== '0') filled[boxOf(cell)]!++
  })
  return (
    <button className="resume" onClick={onClick}>
      <span>
        <strong>{t('home.resume.title')}</strong>
        <span className="tnum">
          {t('home.resume.detail', {
            game: gameTitle(session, today),
            time: durationText(session.elapsedMs),
            count: leftOf(session),
          })}
        </span>
      </span>
      <span className="mini" aria-hidden="true">
        {filled.map((count, box) => (
          <i key={box} style={{ '--filled': `${Math.round((count / 9) * 100)}%` } as object} />
        ))}
      </span>
    </button>
  )
}

const DARK = '(prefers-color-scheme: dark)'
const onScheme = (listener: () => void): (() => void) => {
  const query = window.matchMedia(DARK)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

/** 기기가 어두운 화면이면 밤 테마를 한 번만 권한다. 답하기 전에는 바꾸지 않는다. */
function NightOffer() {
  const { nightAsked, theme } = useSettingsStore(state => state.settings)
  const update = useSettingsStore(state => state.update)
  const dark = useSyncExternalStore(onScheme, () => window.matchMedia(DARK).matches)
  if (!dark || nightAsked || theme === 'night') return null
  return (
    <section className="ask" aria-label={t('home.night.label')}>
      <p>{t('home.night.text')}</p>
      <button
        className="button sub"
        onClick={() => void update({ theme: 'night', nightAsked: true })}
      >
        {t('home.night.accept')}
      </button>
      <button className="button sub" onClick={() => void update({ nightAsked: true })}>
        {t('home.night.decline')}
      </button>
    </section>
  )
}
