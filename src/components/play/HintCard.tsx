import { popcount9 } from '../../engine/bitmask.ts'
import type { HintStage } from '../../engine/coachTypes.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import { t } from '../../i18n/index.ts'
import type { ExplainState, HintState, WandState } from '../../state/gameTypes.ts'
import { useGameStore } from '../../state/stores.ts'
import { cellName } from '../common/text.ts'
import { Card } from './Notice.tsx'

const STAGES: readonly { stage: HintStage; name: string }[] = [
  { stage: 1, name: t('play.hint.stageArea') },
  { stage: 2, name: t('play.hint.stageReason') },
  { stage: 3, name: t('play.hint.stageExplain') },
]

/** 1~3단계와 직접 도전. 적용은 3단계의 단추를 눌렀을 때만 한다. */
export function HintCard({ hint, onGuide }: { hint: HintState; onGuide(): void }) {
  const game = useGameStore()
  const { view, picks, feedback, busy } = hint
  if (!view) {
    return (
      <Card title={t('play.hint.searching')} silent>
        <p>{t('play.hint.searchingText')}</p>
      </Card>
    )
  }
  if (picks) {
    const count = picks.reduce((sum, pick) => sum + popcount9(pick.mask), 0)
    return (
      <Card
        title={t('play.hint.challengeTitle')}
        silent
        actions={
          <>
            <button
              className="primary"
              disabled={!count || busy}
              onClick={() => void game.submitChallenge()}
            >
              {count ? t('play.hint.checkCount', { count }) : t('play.hint.check')}
            </button>
            <button onClick={game.closeHint}>{t('play.hint.quit')}</button>
          </>
        }
      >
        <p className={feedback ? 'feedback' : undefined}>
          {feedback ?? t('play.hint.challengeText')}
        </p>
      </Card>
    )
  }
  const { stage, title, message, kind, technique } = view
  return (
    <Card
      title={title}
      silent
      onClose={game.closeHint}
      actions={
        stage < 3 ? (
          <button className="primary" disabled={busy} onClick={() => void game.requestHint()}>
            {t(stage === 1 ? 'play.hint.showReason' : 'play.hint.showExplain')}
          </button>
        ) : (
          <>
            {kind === 'eliminate' && (
              <button className="primary" disabled={busy} onClick={game.startChallenge}>
                {t('play.hint.challenge')}
              </button>
            )}
            <button disabled={busy} onClick={() => void game.applyHint()}>
              {t(
                kind === 'eliminate'
                  ? 'play.hint.applyEliminate'
                  : kind === 'fix'
                    ? 'play.hint.applyFix'
                    : 'play.hint.applyPlace',
              )}
            </button>
          </>
        )
      }
    >
      <div className="stages" role="group" aria-label={t('play.hint.stages')}>
        {STAGES.map(({ stage: at, name }) => (
          <button
            key={at}
            // 앞에서 본 단계로는 언제든 돌아가고, 아직 안 본 단계는 하나씩만 연다.
            disabled={busy || at > stage + 1}
            aria-pressed={at === stage}
            onClick={() => void game.showHintStage(at)}
          >
            {at} {name}
          </button>
        ))}
      </div>
      <p>
        {message}{' '}
        {technique && (
          <button className="inline" onClick={onGuide}>
            {t('play.hint.guide', { technique: techniqueOf(technique).name })}
          </button>
        )}
      </p>
    </Card>
  )
}

/** 마법봉이 찾은 다음 한 수. 보드에 답까지 미리 보이고, 한 번 더 누르면 그대로 둔다. */
export function WandCard({ wand: { found }, onGuide }: { wand: WandState; onGuide(): void }) {
  const { useWand, closeHint } = useGameStore()
  if (!found) {
    return (
      <Card title={t('play.wand.searching')} silent>
        <p>{t('play.wand.searchingText')}</p>
      </Card>
    )
  }
  const { view, action, message } = found
  const count =
    action.kind === 'ELIMINATE_NOTES'
      ? action.targets.reduce((sum, { mask }) => sum + popcount9(mask), 0)
      : 0
  const [title, label] =
    action.kind === 'PLACE_DIGIT'
      ? [
          t('play.wand.placeTitle', { cell: cellName(action.cell), digit: action.digit }),
          t('play.wand.place'),
        ]
      : action.kind === 'FIX_ERROR'
        ? [t('play.wand.fixTitle', { cell: cellName(action.cell) }), t('play.wand.fix')]
        : [t('play.wand.eliminateTitle', { count }), t('play.wand.eliminate')]
  return (
    <Card
      title={title}
      onClose={closeHint}
      actions={
        <button className="primary" onClick={() => void useWand()}>
          {label}
        </button>
      }
    >
      <p>
        {action.kind === 'FIX_ERROR' ? view.message : message}{' '}
        {view.technique && (
          <button className="inline" onClick={onGuide}>
            {t('play.hint.guide', { technique: techniqueOf(view.technique).name })}
          </button>
        )}
      </p>
    </Card>
  )
}

/** 이 후보가 불가능한 이유 */
export function ExplainCard({ explain: { cell, reply } }: { explain: ExplainState }) {
  const toggleExplain = useGameStore(state => state.toggleExplain)
  return (
    <Card
      title={
        reply
          ? t('play.explain.title', { cell: cellName(cell), digit: reply.digit })
          : t('play.explain.askTitle', { cell: cellName(cell) })
      }
      silent
      onClose={toggleExplain}
    >
      <p>{reply ? reply.message : t('play.explain.askText')}</p>
    </Card>
  )
}
