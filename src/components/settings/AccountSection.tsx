import '../../styles/backup.css'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { useSync } from '../../state/sync.ts'
import { momentText } from '../common/text.ts'
import { UpdateNow } from './UpdateSection.tsx'

/** 설정의 내 계정. Windows 앱에만 있다. 로그인하는 과정은 첫 화면에 보이므로 시작하면 설정을 닫는다 */
export function AccountSection({ onClose }: { onClose(): void }) {
  const { link, working, problem, syncedAt, sync, signIn } = useSync()
  const [leaving, setLeaving] = useState(false)
  const start = (): void => {
    onClose()
    void signIn()
  }
  if (!link) {
    return (
      <fieldset className="backup">
        <legend>{t('account.title')}</legend>
        <p>{t('account.intro')}</p>
        <p className="backup-note">{t('account.privacy')}</p>
        <div className="backup-actions">
          <button className="primary" onClick={start}>{t('account.signIn')}</button>
        </div>
      </fieldset>
    )
  }
  return (
    <fieldset className="backup">
      <legend>{t('account.title')}</legend>
      <dl>
        <dt>{t('account.google')}</dt>
        <dd className="path">{link.account}</dd>
        <dt>{t('account.savedAt')}</dt>
        <dd>
          <span role="status">
            {working
              ? t('account.saving')
              : syncedAt
                ? momentText(syncedAt)
                : t('account.neverSaved')}
          </span>
        </dd>
      </dl>
      <p className="backup-note">
        {t(problem === 'offline' ? 'account.offline' : 'account.autoSave')}
      </p>
      {problem && problem !== 'offline' && (
        <p className="settings-error" role="alert">
          {t(`account.problem.${problem}`)}
        </p>
      )}
      {leaving ? (
        <SignOut onCancel={() => setLeaving(false)} onDone={onClose} />
      ) : (
        <div className="backup-actions">
          {problem === 'signedOut' ? (
            <button className="primary" onClick={start}>{t('account.signInAgain')}</button>
          ) : (
            <button aria-disabled={working} onClick={() => !working && void sync()}>
              {t('account.saveNow')}
            </button>
          )}
          {problem === 'newer' && <UpdateNow />}
          <button onClick={() => setLeaving(true)}>{t('account.signOut')}</button>
        </div>
      )}
    </fieldset>
  )
}

function SignOut({ onCancel, onDone }: { onCancel(): void; onDone(): void }) {
  const signOut = useSync(state => state.signOut)
  const [state, setState] = useState<'idle' | 'leaving' | 'unsaved' | 'failed'>('idle')
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => cancel.current?.focus(), [])
  const leave = async (keep: boolean): Promise<void> => {
    if (state === 'leaving') return
    setState('leaving')
    try {
      if (await signOut(keep)) onDone()
      else setState('unsaved')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="backup-ask" role="group" aria-labelledby="sign-out">
      <h3 id="sign-out">{t('account.leave.title')}</h3>
      <p>{t('account.leave.help')}</p>
      <div role="status">
        {state === 'leaving' && <p>{t('account.leave.saving')}</p>}
        {state === 'unsaved' && (
          <p className="settings-error">{t('account.leave.unsaved')}</p>
        )}
        {state === 'failed' && (
          <p className="settings-error">{t('account.leave.failed')}</p>
        )}
      </div>
      <div className="backup-actions">
        <button ref={cancel} onClick={onCancel}>{t('account.leave.cancel')}</button>
        {state === 'unsaved' && (
          <button onClick={() => void leave(true)}>{t('account.leave.keepHere')}</button>
        )}
        <button className="primary" aria-disabled={state === 'leaving'} onClick={() => void leave(false)}>
          {t('account.signOut')}
        </button>
      </div>
    </div>
  )
}
