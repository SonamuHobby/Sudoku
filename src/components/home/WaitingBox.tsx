import { useState } from 'react'
import { t } from '../../i18n/index.ts'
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
      <p>{t(patient ? 'home.waiting.text' : 'home.waiting.slow')}</p>
      {!patient && (
        <>
          <button className="button main" onClick={onBundled}>
            {t('home.waiting.useReady')}
          </button>
          <button className="button sub" onClick={() => setPatient(true)}>
            {t('home.waiting.wait')}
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
          {t('common.stop')}
        </button>
      )}
    </div>
  )
}
