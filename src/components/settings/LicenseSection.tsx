import '../../styles/backup.css'
import '../../styles/licenses.css'
import { useId, useState } from 'react'
import { t } from '../../i18n/index.ts'

/** 게임에 든 글꼴과 소프트웨어의 라이선스. 글은 scripts/notices.ts가 만든다. */
export function LicenseSection() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const id = useId()
  const toggle = async (): Promise<void> => {
    setOpen(!open)
    if (open || text !== null) return
    setFailed(false)
    try {
      // 200KB가 넘어 열 때만 읽는다.
      setText((await import('../../licenses.txt?raw')).default)
    } catch {
      setFailed(true)
    }
  }
  return (
    <fieldset className="backup">
      <legend>{t('licenses.title')}</legend>
      <p>{t('licenses.intro')}</p>
      <div className="backup-actions">
        <button aria-expanded={open} aria-controls={id} onClick={() => void toggle()}>
          {t('licenses.show')}
        </button>
      </div>
      <div id={id} hidden={!open}>
        {failed && <p role="alert">{t('licenses.failed')}</p>}
        {text !== null && (
          <pre className="licenses" lang="en" tabIndex={0} role="region" aria-label={t('licenses.title')}>
            {text}
          </pre>
        )}
      </div>
    </fieldset>
  )
}
