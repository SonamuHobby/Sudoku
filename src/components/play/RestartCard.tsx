import { t } from '../../i18n/index.ts'
import { canSwapPuzzle, restartSame, startAnother } from '../../state/startGame.ts'
import { useGameStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'
import { GRADE } from '../common/text.ts'
import { useStarter } from '../home/useStarter.ts'
import { Card } from './Notice.tsx'

/** 풀던 판을 그만두고 같은 문제나 새 문제로 다시 시작한다. */
export function RestartCard({ onClose }: { onClose(): void }) {
  const info = useGameStore(state => state.info)!
  const { waiting, failure, run, cancel } = useStarter()
  const start = (key: string, open: () => Promise<void>): void =>
    void run(key, async () => {
      await open()
      onClose()
    })

  if (waiting?.slow) {
    return (
      <Card
        title={t('play.restart.makingTitle')}
        actions={
          <>
            {info.mode === 'classic' && (
              <button className="primary" onClick={() => supply.useBundled()}>
                {t('play.restart.useReady')}
              </button>
            )}
            <button onClick={cancel}>{t('play.restart.cancel')}</button>
          </>
        }
      >
        <p>{t('play.restart.makingText')}</p>
      </Card>
    )
  }
  return (
    <Card
      title={t('play.restart.title')}
      actions={
        <>
          <button
            className="primary"
            aria-disabled={waiting !== null}
            onClick={() => !waiting && start('same', () => restartSame(info))}
          >
            {t('play.restart.same')}
          </button>
          {canSwapPuzzle(info) && (
            <button
              aria-disabled={waiting !== null}
              onClick={() => !waiting && start('another', () => startAnother(info))}
            >
              {t('play.restart.another', { grade: GRADE[info.difficulty].name })}
            </button>
          )}
          <button onClick={onClose}>{t('play.restart.keep')}</button>
        </>
      }
    >
      <p>{t('play.restart.text')}</p>
      {failure && <p className="feedback">{t('play.restart.failed')}</p>}
    </Card>
  )
}
