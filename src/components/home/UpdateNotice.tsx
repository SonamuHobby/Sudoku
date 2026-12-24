import { useEffect, useId, useState } from 'react'
import { language, t } from '../../i18n/index.ts'
import { isDesktop } from '../../platform/desktop.ts'
import { notesIn } from '../../state/createUpdate.ts'
import { startUpdate, useUpdate } from '../../state/update.ts'

/** 새 버전이 준비되었거나 방금 업데이트한 것을 첫 화면에서만 알린다. 웹에서는 나오지 않는다. */
export function UpdateNotice() {
  const { step, next, updated, version, problem, updateNow } = useUpdate()
  const [open, setOpen] = useState(false)
  const id = useId()
  useEffect(startUpdate, [])
  if (!isDesktop()) return null
  if (step === 'installing') {
    return (
      <p className="ask" role="status">
        {t('update.installing')}
      </p>
    )
  }
  if (step === 'ready' && next) {
    return (
      <section className="ask" role="status">
        <p>{t('update.ready')}</p>
        {problem && <p className="ask-detail">{t(`update.problem.${problem}`)}</p>}
        <button className="button sub" onClick={() => void updateNow()}>
          {t('update.now')}
        </button>
        <button
          className="button sub"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {t('update.notes')}
        </button>
        <p id={id} className="update-notes" hidden={!open}>
          {notesIn(language(), next.notes)}
        </p>
      </section>
    )
  }
  if (!updated) return null
  return (
    <p className="ask" role="status">
      {t('update.done', { version })}
    </p>
  )
}
