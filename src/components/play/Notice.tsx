import { type ReactNode, useEffect, useRef } from 'react'
import { t } from '../../i18n/index.ts'
import { SWEEP_MAX } from '../../state/createGameStore.ts'
import { useGameStore } from '../../state/stores.ts'
import { useSync } from '../../state/sync.ts'
import { Icon } from '../common/Icon.tsx'
import { CageHelper } from './CageHelper.tsx'
import { Checkpoints } from './Checkpoints.tsx'
import { ExplainCard, HintCard, WandCard } from './HintCard.tsx'
import { RestartCard } from './RestartCard.tsx'

interface Props {
  /** 메모 채우기를 확인받는 중 */
  asking: boolean
  onAnswer(replace: boolean): void
  /** 보관한 보드 목록을 연 상태 */
  keeping: boolean
  onKept(): void
  onGuide(): void
  /** 다시 시작할지 묻는 중 */
  restarting: boolean
  onRestart(): void
  onRestarted(): void
}

/** 보드를 가리지 않는 안내 자리. 가장 급한 것 하나만 보여 준다. */
export function Notice(props: Props) {
  const { asking, onAnswer, keeping, onKept, onGuide, restarting, onRestart, onRestarted } = props
  const game = useGameStore()
  const { save, board, phase, note } = game
  const { continued, acknowledge } = useSync()
  if (save === 'conflict') {
    return (
      <Card
        alert
        title={t('play.notice.conflictTitle')}
        actions={
          <button className="primary" onClick={() => void game.reload()}>
            {t('play.notice.reload')}
          </button>
        }
      >
        <p>{t('play.notice.conflictText')}</p>
      </Card>
    )
  }
  if (save === 'failed') {
    return (
      <Card
        alert
        title={t('play.notice.saveFailedTitle')}
        actions={
          <button className="primary" onClick={game.retrySave}>
            {t('play.notice.saveAgain')}
          </button>
        }
      >
        <p>{t('play.notice.saveFailedText')}</p>
      </Card>
    )
  }
  if (phase !== 'playing') return null
  if (continued?.open && continued.id === game.info?.id) {
    return (
      <Card title={t('play.notice.continuedTitle')} onClose={acknowledge}>
        <p>{t('play.notice.continuedText')}</p>
      </Card>
    )
  }
  if (restarting) return <RestartCard onClose={onRestarted} />
  if (asking) {
    return (
      <Card
        title={t('play.notice.fillTitle')}
        actions={
          <>
            <button className="primary" onClick={() => onAnswer(true)}>
              {t('play.notice.fillReplace')}
            </button>
            <button onClick={() => onAnswer(false)}>{t('play.notice.fillKeep')}</button>
          </>
        }
      >
        <p>{t('play.notice.fillText')}</p>
      </Card>
    )
  }
  if (keeping) return <Checkpoints onClose={onKept} />
  if (game.explain) return <ExplainCard explain={game.explain} />
  if (game.hint) return <HintCard hint={game.hint} onGuide={onGuide} />
  if (game.wand) return <WandCard wand={game.wand} onGuide={onGuide} />
  if (note) {
    return (
      <Card title={t('play.notice.helpTitle')} silent onClose={game.closeHint}>
        <p>{note}</p>
      </Card>
    )
  }
  const left = board.values.filter(value => !value).length
  if (!left) {
    return (
      <Card
        title={t('play.notice.wrongTitle')}
        actions={
          <>
            <button className="primary" onClick={() => void game.requestHint()}>
              {t('play.notice.wrongHint')}
            </button>
            <button onClick={onRestart}>{t('play.notice.wrongRestart')}</button>
          </>
        }
      >
        <p>{t('play.notice.wrongText')}</p>
      </Card>
    )
  }
  return (
    <>
      {/* 보드가 맞는지와 관계없이 같은 조건에서 나온다. */}
      {left <= SWEEP_MAX && (
        <button className="sweep" onClick={game.finishSweep}>
          {t('play.notice.sweep', { count: left })}
        </button>
      )}
      <CageHelper />
      {/* 첫 숫자를 넣기 전에만 보인다. */}
      {!board.undo.length && !board.redo.length && (
        <p className="tip">{t('play.notice.rightClickTip')}</p>
      )}
    </>
  )
}

interface CardProps {
  title: string
  alert?: boolean
  /** 같은 내용을 이미 알림 영역에서 읽어 주면 켠다 */
  silent?: boolean
  /** 본문이 길어도 항상 보이는 단추들 */
  actions?: ReactNode
  onClose?(): void
  children: ReactNode
}

export function Card({ title, alert, silent, actions, onClose, children }: CardProps) {
  const element = useRef<HTMLElement>(null)
  useEffect(() => {
    // 최신 Chromium에서는 scrollIntoView가 Promise를 돌려준다. 정리 함수로 넘어가지 않게 버린다.
    void element.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <section
      ref={element}
      className="notice"
      role={alert ? 'alert' : silent ? 'region' : 'status'}
      aria-label={silent ? title : undefined}
    >
      <header>
        <h2>{title}</h2>
        {onClose && (
          <button className="notice-close" aria-label={t('play.notice.close')} onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </header>
      <div className="notice-body">{children}</div>
      {actions && <div className="notice-actions">{actions}</div>}
    </section>
  )
}
