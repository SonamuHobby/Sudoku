import { useState } from 'react'
import type { Waiting } from './useStarter.ts'

interface Props {
  waiting: Waiting | null
  /** 준비된 문제로 바꿀 수 있을 때만 */
  onBundled?: () => void
  onCancel(): void
}

/** 문제를 만드는 데 1.5초가 넘으면 기다릴지 준비된 문제로 시작할지 묻는다. */
export function WaitingBox({ waiting, onBundled, onCancel }: Props) {
  return (
    <div className="waiting" aria-live="polite">
      {waiting?.slow && (
        <WaitingChoice key={waiting.key} onBundled={onBundled} onCancel={onCancel} />
      )}
    </div>
  )
}

function WaitingChoice({ onBundled, onCancel }: Pick<Props, 'onBundled' | 'onCancel'>) {
  const [patient, setPatient] = useState(!onBundled)
  const [opener] = useState(() => document.activeElement)
  return (
    <div className="ask">
      <p>
        {patient
          ? '새 문제를 만들고 있습니다. 나오는 대로 시작합니다.'
          : '새 문제를 만드는 데 조금 더 걸립니다. 기다리거나, 미리 준비된 문제로 바로 시작할 수 있습니다.'}
      </p>
      {!patient && (
        <>
          <button className="button main" onClick={onBundled}>
            준비된 문제로 시작
          </button>
          <button className="button sub" onClick={() => setPatient(true)}>
            기다리기
          </button>
        </>
      )}
      {patient && (
        <button
          // 누른 기다리기 단추가 사라져도 포커스를 잃지 않게 한다.
          autoFocus={!!onBundled}
          className="button sub"
          onClick={() => {
            onCancel()
            if (opener instanceof HTMLElement) opener.focus()
          }}
        >
          그만두기
        </button>
      )}
    </div>
  )
}
