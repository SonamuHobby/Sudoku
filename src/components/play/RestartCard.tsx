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
        title="새 문제를 만들고 있습니다"
        actions={
          <>
            {info.mode === 'classic' && (
              <button className="primary" onClick={() => supply.useBundled()}>
                준비된 문제로 시작
              </button>
            )}
            <button onClick={cancel}>그만두기</button>
          </>
        }
      >
        <p>나오는 대로 시작합니다. 그동안 지금 판은 그대로 있습니다.</p>
      </Card>
    )
  }
  return (
    <Card
      title="이 판을 다시 시작할까요?"
      actions={
        <>
          <button
            className="primary"
            aria-disabled={waiting !== null}
            onClick={() => !waiting && start('same', () => restartSame(info))}
          >
            같은 문제 처음부터
          </button>
          {canSwapPuzzle(info) && (
            <button
              aria-disabled={waiting !== null}
              onClick={() => !waiting && start('another', () => startAnother(info))}
            >
              {GRADE[info.difficulty].name} 새 문제
            </button>
          )}
          <button onClick={onClose}>그대로 두기</button>
        </>
      }
    >
      <p>
        시간과 실수 횟수도 처음으로 돌아갑니다. 새로 연 판에 첫 숫자를 넣기 전까지는 지금 판이 남아
        있습니다.
      </p>
      {failure && <p className="feedback">판을 준비하지 못했습니다. 다시 눌러 주세요.</p>}
    </Card>
  )
}
