import { type ReactNode, useEffect, useRef } from 'react'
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
        title="다른 창에서 이 판을 이어서 풀었습니다"
        actions={
          <button className="primary" onClick={() => void game.reload()}>
            다시 불러오기
          </button>
        }
      >
        <p>이 창에서는 더 입력할 수 없습니다. 저장된 최신 상태를 불러와 이어서 풀 수 있습니다.</p>
      </Card>
    )
  }
  if (save === 'failed') {
    return (
      <Card
        alert
        title="저장하지 못했습니다"
        actions={
          <button className="primary" onClick={game.retrySave}>
            다시 저장
          </button>
        }
      >
        <p>입력한 내용은 이 창에 남아 있고, 잠시 뒤 자동으로 다시 저장합니다. 창을 닫지 마세요.</p>
      </Card>
    )
  }
  if (phase !== 'playing') return null
  if (continued?.open && continued.id === game.info?.id) {
    return (
      <Card title="다른 자리에서 푼 데까지 이어집니다" onClose={acknowledge}>
        <p>마지막으로 푼 보드로 바꿨습니다. 여기서 계속 풀면 됩니다.</p>
      </Card>
    )
  }
  if (restarting) return <RestartCard onClose={onRestarted} />
  if (asking) {
    return (
      <Card
        title="지금 쓴 메모를 모두 바꿀까요?"
        actions={
          <>
            <button className="primary" onClick={() => onAnswer(true)}>
              바꾸기
            </button>
            <button onClick={() => onAnswer(false)}>그대로 두기</button>
          </>
        }
      >
        <p>빈칸마다 규칙상 가능한 숫자를 모두 적습니다. 되돌리기 한 번으로 지금 메모가 돌아옵니다.</p>
      </Card>
    )
  }
  if (keeping) return <Checkpoints onClose={onKept} />
  if (game.explain) return <ExplainCard explain={game.explain} />
  if (game.hint) return <HintCard hint={game.hint} onGuide={onGuide} />
  if (game.wand) return <WandCard wand={game.wand} onGuide={onGuide} />
  if (note) {
    return (
      <Card title="풀이 도움" silent onClose={game.closeHint}>
        <p>{note}</p>
      </Card>
    )
  }
  const left = board.values.filter(value => !value).length
  if (!left) {
    return (
      <Card
        title="맞지 않는 칸이 있습니다"
        actions={
          <>
            <button className="primary" onClick={() => void game.requestHint()}>
              힌트로 찾기
            </button>
            <button onClick={onRestart}>다시 시작</button>
          </>
        }
      >
        <p>81칸을 모두 채웠지만 규칙에 맞지 않는 곳이 있습니다. 찾아서 고치면 완주입니다.</p>
      </Card>
    )
  }
  return (
    <>
      {/* 보드가 맞는지와 관계없이 같은 조건에서 나온다. */}
      {left <= SWEEP_MAX && (
        <button className="sweep" onClick={game.finishSweep}>
          남은 {left}칸 한 번에 마무리
        </button>
      )}
      <CageHelper />
      {/* 첫 숫자를 넣기 전에만 보인다. */}
      {!board.undo.length && !board.redo.length && (
        <p className="tip">칸을 오른쪽 클릭하면 숫자판이 그 자리에서 열립니다.</p>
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
          <button className="notice-close" aria-label="닫기" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </header>
      <div className="notice-body">{children}</div>
      {actions && <div className="notice-actions">{actions}</div>}
    </section>
  )
}
