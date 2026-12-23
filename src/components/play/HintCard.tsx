import { popcount9 } from '../../engine/bitmask.ts'
import type { HintStage } from '../../engine/coachTypes.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { ExplainState, HintState, WandState } from '../../state/gameTypes.ts'
import { useGameStore } from '../../state/stores.ts'
import { cellName } from '../common/text.ts'
import { Card } from './Notice.tsx'

const STAGES: readonly { stage: HintStage; name: string }[] = [
  { stage: 1, name: '구역' },
  { stage: 2, name: '근거' },
  { stage: 3, name: '설명' },
]

/** 1~3단계와 직접 도전. 적용은 3단계의 단추를 눌렀을 때만 한다. */
export function HintCard({ hint, onGuide }: { hint: HintState; onGuide(): void }) {
  const game = useGameStore()
  const { view, picks, feedback, busy } = hint
  if (!view) {
    return (
      <Card title="다음 한 수를 찾고 있습니다" silent>
        <p>가장 쉬운 근거부터 살펴봅니다.</p>
      </Card>
    )
  }
  if (picks) {
    const count = picks.reduce((sum, pick) => sum + popcount9(pick.mask), 0)
    return (
      <Card
        title="지울 후보를 모두 고르세요"
        silent
        actions={
          <>
            <button
              className="primary"
              disabled={!count || busy}
              onClick={() => void game.submitChallenge()}
            >
              {count ? `${count}개 확인` : '확인'}
            </button>
            <button onClick={game.closeHint}>그만두기</button>
          </>
        }
      >
        <p className={feedback ? 'feedback' : undefined}>
          {feedback ??
            '보드에 지금 가능한 숫자가 모두 보입니다. 후보를 직접 누르거나, 칸을 고른 뒤 숫자를 누르면 됩니다.'}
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
            {stage === 1 ? '근거 보기' : '설명 보기'}
          </button>
        ) : (
          <>
            {kind === 'eliminate' && (
              <button className="primary" disabled={busy} onClick={game.startChallenge}>
                직접 지워 보기
              </button>
            )}
            <button disabled={busy} onClick={() => void game.applyHint()}>
              {kind === 'eliminate' ? '대신 지우기' : kind === 'fix' ? '이 칸 지우기' : '대신 놓기'}
            </button>
          </>
        )
      }
    >
      <div className="stages" role="group" aria-label="힌트 단계">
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
            {techniqueOf(technique).name} 알아보기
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
      <Card title="다음 한 수를 찾고 있습니다" silent>
        <p>가장 쉬운 수부터 살펴봅니다.</p>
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
      ? [`${cellName(action.cell)}에 ${action.digit}`, '놓기']
      : action.kind === 'FIX_ERROR'
        ? [`${cellName(action.cell)}의 숫자가 맞지 않습니다`, '이 칸 지우기']
        : [`후보 ${count}개를 지울 수 있습니다`, '후보 지우기']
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
            {techniqueOf(view.technique).name} 알아보기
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
      title={reply ? `${cellName(cell)}의 ${reply.digit}` : `${cellName(cell)}에서 궁금한 숫자를 누르세요`}
      silent
      onClose={toggleExplain}
    >
      <p>
        {reply
          ? reply.message
          : '그 숫자가 이 칸에 들어갈 수 없는 이유가 지금 보드에 있으면 알려 드립니다. 물어본 것은 도움으로 기록됩니다.'}
      </p>
    </Card>
  )
}
