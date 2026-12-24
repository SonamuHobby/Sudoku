import { useEffect, useId, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { type BlockedClose, onCloseRequest } from '../../platform/index.ts'
import { useGameStore } from '../../state/stores.ts'
import { lastSync } from '../../state/sync.ts'

interface Asking {
  close: BlockedClose
  /** 이 안내 때문에 멈춘 판이면 그대로 둘 때 이어서 흐르게 한다 */
  paused: boolean
}

/** Windows에서 창을 닫을 때 마지막 입력을 저장하지 못했으면 어떻게 할지 묻는다. 웹에서는 나오지 않는다. */
export function CloseGuard() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [failedAgain, setFailedAgain] = useState(false)
  const id = useId()

  useEffect(() => {
    const listening = onCloseRequest(close => {
      // 이미 묻고 있을 때 닫기를 또 눌렀다.
      if (dialog.current?.open) return
      const { phase, pause } = useGameStore.getState()
      const paused = phase === 'playing'
      if (paused) pause('dialog')
      setFailedAgain(false)
      setAsking({ close, paused })
      dialog.current?.showModal()
    }, lastSync)
    return () => void listening.then(stop => stop())
  }, [])

  const stay = (): void => {
    setAsking(null)
    const { pauseReason, resume } = useGameStore.getState()
    if (asking?.paused && pauseReason === 'dialog') resume()
  }
  const retry = async (): Promise<void> => {
    setRetrying(true)
    setFailedAgain(false)
    setFailedAgain(!(await asking!.close.retry()))
    setRetrying(false)
  }

  return (
    <dialog
      ref={dialog}
      className="close-guard"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={stay}
      // 뒤에 있는 보드의 단축키가 이 안의 키 입력을 가로채지 않게 한다.
      onKeyDown={event => event.stopPropagation()}
    >
      <h2 id={`${id}-title`}>{t('closeGuard.title')}</h2>
      <p id={`${id}-text`}>{t('closeGuard.help')}</p>
      {failedAgain && (
        <p className="close-guard-error" role="alert">{t('closeGuard.failedAgain')}</p>
      )}
      <div className="close-guard-actions">
        <button className="primary" disabled={retrying} onClick={() => void retry()}>
          {t(retrying ? 'closeGuard.saving' : 'closeGuard.saveAndClose')}
        </button>
        <button onClick={() => void asking?.close.discard()}>{t('closeGuard.discard')}</button>
        <button onClick={() => dialog.current?.close()}>{t('closeGuard.stay')}</button>
      </div>
    </dialog>
  )
}
