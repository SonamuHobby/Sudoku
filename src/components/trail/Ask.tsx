import { useEffect, useId, useRef } from 'react'
import { t } from '../../i18n/index.ts'

interface Props {
  text: string
  onStart(): void
  onCancel(): void
}

/** 풀던 판을 그만두고 새로 시작할지 묻는다. 홈의 새 판과 같은 방식이다. */
export function Ask({ text, onStart, onCancel }: Props) {
  const confirm = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => confirm.current?.focus(), [])
  return (
    <div className="replace-ask" role="group" aria-labelledby={id}>
      <p id={id}>{text}</p>
      <button ref={confirm} className="button main" onClick={onStart}>
        {t('common.startNew')}
      </button>
      <button className="button sub" onClick={onCancel}>
        {t('common.keepCurrent')}
      </button>
    </div>
  )
}
