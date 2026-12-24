import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import type { LoginAsk } from '../../state/createSync.ts'
import { useSync } from '../../state/sync.ts'
import type { Holdings } from '../../storage/syncRecords.ts'

/** 로그인하는 과정과, 계정에 저장하지 못하거나 풀던 판이 달라진 것을 첫 화면에서 알린다. 한 번에 하나만 보인다. */
export function AccountNotice({ onSettings }: { onSettings(): void }) {
  const sync = useSync()
  const { link, login, loginProblem, loginDetail, ask, dropped, continued, problem } = sync
  if (login === 'browser') {
    return (
      <section className="ask" role="status">
        <p>{t('home.login.browser')}</p>
        <button className="button sub" onClick={() => void sync.stopSignIn()}>
          {t('common.stop')}
        </button>
      </section>
    )
  }
  if (login === 'reading') {
    return (
      <p className="ask" role="status">
        {t('home.login.reading')}
      </p>
    )
  }
  if (ask) return <Ask ask={ask} />
  if (loginProblem) {
    return (
      <section className="ask" role="alert">
        <p>{t(`home.login.problem.${loginProblem}`)}</p>
        {loginDetail && (
          <p className="ask-detail">{t('home.login.detail', { detail: loginDetail })}</p>
        )}
        <button className="button sub" onClick={sync.acknowledge}>
          {t('common.confirm')}
        </button>
      </section>
    )
  }
  const finished = continued && !continued.open
  if (dropped || finished) {
    return (
      <section className="ask" role="status">
        {finished && <p>{t('home.sync.finishedElsewhere')}</p>}
        {!!dropped && <p>{t('home.sync.dropped', { count: dropped })}</p>}
        <button className="button sub" onClick={sync.acknowledge}>
          {t('common.confirm')}
        </button>
      </section>
    )
  }
  // 인터넷이 없어도 게임은 그대로 되고, 연결되면 저절로 저장한다. 계정 단추에만 표시한다.
  if (!link || !problem || problem === 'offline') return null
  return (
    <section className="ask" role="status">
      <p>{t(problem === 'signedOut' ? 'home.sync.signedOut' : 'home.sync.failed')}</p>
      {problem === 'signedOut' ? (
        <button className="button sub" onClick={() => void sync.signIn()}>
          {t('home.sync.signInAgain')}
        </button>
      ) : (
        <button className="button sub" onClick={onSettings}>
          {t('home.sync.openSettings')}
        </button>
      )}
    </section>
  )
}

const holdingsText = ({ completed, playing }: Holdings): string =>
  [
    completed && t('home.merge.completed', { count: completed }),
    playing && t('home.merge.playing', { count: playing }),
  ]
    .filter(Boolean)
    .join(t('list.separator')) || t('home.merge.noGames')

/** 로그인하지 않고 푼 기록이 있을 때만 묻는다. */
function Ask({ ask: { link, preview } }: { ask: LoginAsk }) {
  const answer = useSync(state => state.answer)
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  const choose = (choice: Parameters<typeof answer>[0]): void => {
    if (busy) return
    setBusy(true)
    void answer(choice)
  }
  return (
    <section className="ask" aria-labelledby="login-ask">
      <h2 id="login-ask">{t('home.merge.title')}</h2>
      <p>{t('home.merge.text', { account: link.account })}</p>
      <dl>
        <dt>{t('home.merge.here')}</dt>
        <dd>{holdingsText(preview.here)}</dd>
        <dt>{t('home.merge.account')}</dt>
        <dd>{holdingsText(preview.account)}</dd>
      </dl>
      {!!preview.dropped && <p>{t('home.merge.overlap')}</p>}
      <p>{t('home.merge.warning')}</p>
      <button ref={first} className="button main" aria-disabled={busy} onClick={() => choose('merge')}>
        {t('home.merge.merge')}
      </button>
      <button className="button sub" aria-disabled={busy} onClick={() => choose('discard')}>
        {t('home.merge.discard')}
      </button>
      <button className="button sub" aria-disabled={busy} onClick={() => choose('cancel')}>
        {t('home.merge.cancel')}
      </button>
    </section>
  )
}
