import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { useGameStore, useSettingsStore } from '../../state/stores.ts'
import { Icon } from '../common/Icon.tsx'
import { gameTitle } from '../common/text.ts'
import { LiveRing } from '../rings/LiveRing.tsx'
import { SettingsDialog } from '../settings/SettingsDialog.tsx'
import type { BoardGeometry } from './boardGeometry.ts'
import { NumberPad, Tools } from './Controls.tsx'
import { GrowthLine } from './GrowthLine.tsx'
import { Notice } from './Notice.tsx'
import { BoxLines, SudokuBoard } from './SudokuBoard.tsx'
import { TimerBadge } from './TimerBadge.tsx'
import { useBoardSize } from './useBoardSize.ts'
import { usePlayKeys } from './usePlayKeys.ts'

const HEARTBEAT_MS = 10_000

export function PlayView() {
  const game = useGameStore()
  const settings = useSettingsStore(state => state.settings)
  const update = useSettingsStore(state => state.update)
  const { digitSize, largeNotes, focusMode, muted, showTimer } = settings
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const [keeping, setKeeping] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  /** 다시 시작할지 묻고 있는 판. 새 판이 열리면 저절로 닫힌다 */
  const [restarting, setRestarting] = useState<string | null>(null)
  const desk = useRef<HTMLDivElement>(null)
  const { geometry, canZoom } = useBoardSize(desk, largeNotes, zoomed)
  usePlayKeys()
  useAutoPause()
  // 도감이나 복기를 보고 돌아왔으면 이어서 푼다.
  useEffect(() => {
    const { pauseReason, resume } = useGameStore.getState()
    if (pauseReason === 'dialog') resume()
  }, [])

  const { info, board, phase, multi, mistakes, message } = game
  if (!info) return null
  const { knots } = info.rating
  const leftText = t('play.status.left', { count: board.values.filter(value => !value).length })
  const blanks = info.givens.filter(value => !value).length

  const fillNotes = (): void => {
    if (board.notes.some(Boolean)) setAskedAt(board.revision)
    else game.fillNotes()
  }
  const openGuide = (): void => {
    const technique = (game.hint?.view ?? game.wand?.found?.view)?.technique
    game.pause('dialog')
    useNav.getState().go({ name: 'guide', technique })
  }
  const openSettings = (): void => {
    game.pause('dialog')
    setSettingsOpen(true)
  }
  const askRestart = (): void => {
    if (phase === 'paused') game.resume()
    setRestarting(info.id)
  }
  const closeSettings = (): void => {
    setSettingsOpen(false)
    if (useGameStore.getState().pauseReason === 'dialog') game.resume()
  }

  return (
    <main className="play">
      <header className="bar">
        {focusMode ? (
          <button onClick={() => void update({ focusMode: false })}>
            <Icon name="focus" />
            {t('play.bar.focusOff')}
          </button>
        ) : (
          <button onClick={() => void game.leave()}>
            <Icon name="back" />
            {t('play.bar.home')}
          </button>
        )}
        <div>
          {!focusMode && (
            <>
              <button onClick={() => void update({ muted: !muted })} aria-pressed={!muted}>
                <Icon name={muted ? 'muted' : 'sound'} />
                <span>{t('play.bar.sound')}</span>
              </button>
              <button className="focus-on" onClick={() => void update({ focusMode: true })}>
                <Icon name="focus" />
                <span>{t('play.bar.focus')}</span>
              </button>
              <button onClick={openSettings}>
                <Icon name="settings" />
                {t('play.bar.settings')}
              </button>
              <button
                onClick={askRestart}
                disabled={phase === 'finishing' || phase === 'completed'}
              >
                <Icon name="restart" />
                {t('play.bar.restart')}
              </button>
            </>
          )}
          <button onClick={() => game.pause('user')} disabled={phase !== 'playing'}>
            <Icon name="pause" />
            {t('play.bar.pause')}
          </button>
        </div>
      </header>

      <div
        className={largeNotes ? 'desk large-notes' : 'desk'}
        data-digits={digitSize}
        ref={desk}
      >
        <div className="board-slot">
          {phase === 'paused' ? (
            <PausedBoard geometry={geometry} dialog={settingsOpen} onResume={game.resume} />
          ) : (
            <SudokuBoard geometry={geometry} scrolls={canZoom && zoomed} />
          )}
        </div>

        {/* 마우스로 도구를 눌러도 보드의 포커스를 유지해 키보드 입력이 이어지게 한다. */}
        <div
          className="panel"
          onMouseDown={event => {
            if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
          }}
        >
          <div className="stat">
            <div>
              <h1>
                {knots
                  ? t('play.status.heading', { game: gameTitle(info), count: knots })
                  : t('play.status.headingNoKnots', { game: gameTitle(info) })}
              </h1>
              {showTimer && !focusMode && <TimerBadge />}
              <p>
                {multi.length
                  ? t('play.status.selected', { count: multi.length })
                  : info.checked
                    ? t('play.status.leftAndMistakes', {
                        left: leftText,
                        mistakes: t('play.status.mistakes', { count: mistakes }),
                      })
                    : leftText}
              </p>
            </div>
            {!focusMode && <LiveRing placedAt={board.placedAt} blanks={blanks} />}
          </div>
          <Tools
            onFillNotes={fillNotes}
            keeping={keeping}
            onKeep={() => setKeeping(!keeping)}
          />
          <NumberPad />
          {canZoom && (
            <button className="zoom" onClick={() => setZoomed(!zoomed)} aria-pressed={zoomed}>
              {t('play.pad.zoom')}
            </button>
          )}
          {!focusMode && <GrowthLine />}
          <div className="coach">
            <Notice
              asking={askedAt === board.revision}
              onAnswer={replace => {
                setAskedAt(null)
                if (replace) game.fillNotes()
              }}
              keeping={keeping}
              onKept={() => setKeeping(false)}
              onGuide={openGuide}
              restarting={restarting === info.id}
              onRestart={askRestart}
              onRestarted={() => setRestarting(null)}
            />
          </div>
        </div>
      </div>

      <p className="sr-only" role="status" key={message.id}>
        {message.text}
      </p>
      <SettingsDialog open={settingsOpen} onClose={closeSettings} />
    </main>
  )
}

/** 창을 벗어나면 시간을 멈추고 저장한다. 풀고 있는 동안에는 경과 시간을 주기적으로 저장한다. */
function useAutoPause(): void {
  useEffect(() => {
    const away = (): void => useGameStore.getState().pause('away')
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') away()
    }
    window.addEventListener('blur', away)
    window.addEventListener('pagehide', away)
    document.addEventListener('visibilitychange', onVisibility)
    const timer = setInterval(() => useGameStore.getState().heartbeat(), HEARTBEAT_MS)
    return () => {
      window.removeEventListener('blur', away)
      window.removeEventListener('pagehide', away)
      document.removeEventListener('visibilitychange', onVisibility)
      clearInterval(timer)
    }
  }, [])
}

/** 일시정지 중에는 숫자를 가리는 것이 아니라 화면과 접근성 트리에서 아예 뺀다. */
function PausedBoard({
  geometry,
  dialog,
  onResume,
}: {
  geometry: BoardGeometry
  dialog: boolean
  onResume(): void
}) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!dialog) button.current?.focus({ preventScroll: true })
  }, [dialog])
  const box = geometry.starts[2]! + geometry.cell - geometry.starts[0]!
  return (
    <div className="board paused" style={{ width: geometry.size, height: geometry.size }}>
      <BoxLines geometry={geometry} box={box} />
      <div className="pause-card">
        <h2>{t('play.paused.title')}</h2>
        <p>{t('play.paused.text')}</p>
        <button ref={button} onClick={onResume}>
          {t('play.paused.resume')}
        </button>
      </div>
    </div>
  )
}
