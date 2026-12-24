import '../../styles/backup.css'
import { useId, useState } from 'react'
import { language, t } from '../../i18n/index.ts'
import { isDesktop } from '../../platform/desktop.ts'
import { notesIn } from '../../state/createUpdate.ts'
import { useUpdate } from '../../state/update.ts'

/** 설정의 업데이트. Windows 앱에만 있다. */
export function UpdateSection() {
  const { version, step, next, auto, check, setAuto } = useUpdate()
  const [open, setOpen] = useState(false)
  const id = useId()
  if (!isDesktop()) return null
  const ready = step === 'ready' && next
  const busy = step !== 'idle'
  return (
    <fieldset className="backup">
      <legend>{t('update.title')}</legend>
      <dl>
        <dt>{t('update.current')}</dt>
        <dd className="tnum">{version}</dd>
      </dl>
      <div role="status">
        <Status />
      </div>
      <div className="backup-actions">
        {ready ? (
          <>
            <UpdateNow />
            <button aria-expanded={open} aria-controls={`${id}-notes`} onClick={() => setOpen(!open)}>
              {t('update.notes')}
            </button>
          </>
        ) : (
          <button aria-disabled={busy} onClick={() => !busy && void check()}>
            {t('update.check')}
          </button>
        )}
      </div>
      {ready && (
        <p id={`${id}-notes`} className="update-notes" hidden={!open}>
          {notesIn(language(), next.notes)}
        </p>
      )}
      <div className="setting">
        <input
          type="checkbox"
          id={`${id}-auto`}
          aria-describedby={`${id}-help`}
          checked={auto}
          onChange={event => setAuto(event.target.checked)}
        />
        <label htmlFor={`${id}-auto`}>{t('update.auto')}</label>
        <p id={`${id}-help`}>{t('update.autoHelp')}</p>
      </div>
    </fieldset>
  )
}

/** 받아 둔 것이 없으면 확인해서 받은 뒤 업데이트하는 단추. 다른 PC가 더 새로운 버전을 쓴다는 안내에도 붙인다. */
export function UpdateNow() {
  const { step, updateNow } = useUpdate()
  const busy = step !== 'idle' && step !== 'ready'
  return (
    <button className="primary" aria-disabled={busy} onClick={() => !busy && void updateNow()}>
      {t('update.now')}
    </button>
  )
}

function Status() {
  const { step, next, result, problem } = useUpdate()
  if (step === 'checking') return <p>{t('update.checking')}</p>
  if (step === 'downloading') return <p>{t('update.downloading', { version: next!.version })}</p>
  if (step === 'installing') return <p>{t('update.installing')}</p>
  if (problem) return <p>{t(`update.problem.${problem}`)}</p>
  if (step === 'ready') return <p>{t('update.readyVersion', { version: next!.version })}</p>
  return result && <p>{t(`update.result.${result}`)}</p>
}
