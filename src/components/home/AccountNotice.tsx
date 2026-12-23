import { useEffect, useRef, useState } from 'react'
import type { LoginAsk, LoginProblem } from '../../state/createSync.ts'
import { useSync } from '../../state/sync.ts'
import type { Holdings } from '../../storage/syncRecords.ts'

const LOGIN_PROBLEMS: Record<LoginProblem, string> = {
  offline: '인터넷에 연결되지 않아 로그인하지 못했습니다. 연결한 뒤 다시 눌러 주세요.',
  denied: '구글에서 게임 기록을 저장하도록 허용하지 않아 로그인하지 못했습니다. 다시 로그인해서 허용해 주세요.',
  unregistered: '아직 구글에 등록하지 않은 앱이라 로그인할 수 없습니다.',
  apiOff:
    '구글에서 이 게임의 저장 기능(Google Drive API)이 꺼져 있어 로그인하지 못했습니다. 게임을 만든 쪽에서 켜야 합니다.',
  otherAccount: '지금 쓰는 계정과 다른 계정입니다. 계정을 바꾸려면 설정에서 먼저 로그아웃해 주세요.',
  failed: '로그인하지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
}

/** 로그인하는 과정과, 계정에 저장하지 못하거나 풀던 판이 달라진 것을 첫 화면에서 알린다. 한 번에 하나만 보인다. */
export function AccountNotice({ onSettings }: { onSettings(): void }) {
  const sync = useSync()
  const { link, login, loginProblem, loginDetail, ask, dropped, continued, problem } = sync
  if (login === 'browser') {
    return (
      <section className="ask" role="status">
        <p>열린 브라우저에서 구글 계정을 골라 주세요.</p>
        <button className="button sub" onClick={() => void sync.stopSignIn()}>
          그만두기
        </button>
      </section>
    )
  }
  if (login === 'reading') {
    return (
      <p className="ask" role="status">
        내 기록을 가져오고 있습니다.
      </p>
    )
  }
  if (ask) return <Ask ask={ask} />
  if (loginProblem) {
    return (
      <section className="ask" role="alert">
        <p>{LOGIN_PROBLEMS[loginProblem]}</p>
        {loginDetail && <p className="ask-detail">오류 내용: {loginDetail}</p>}
        <button className="button sub" onClick={sync.acknowledge}>
          확인
        </button>
      </section>
    )
  }
  const finished = continued && !continued.open
  if (dropped || finished) {
    return (
      <section className="ask" role="status">
        {finished && <p>열어 두었던 판은 다른 자리에서 이미 마쳤습니다.</p>}
        {!!dropped && (
          <p>
            다른 자리에서 더 나중에 푼 판을 이어 갑니다. 여기서 풀던 판 {dropped}개는 그만둔 판으로
            남겼습니다.
          </p>
        )}
        <button className="button sub" onClick={sync.acknowledge}>
          확인
        </button>
      </section>
    )
  }
  // 인터넷이 없어도 게임은 그대로 되고, 연결되면 저절로 저장한다. 계정 단추에만 표시한다.
  if (!link || !problem || problem === 'offline') return null
  return (
    <section className="ask" role="status">
      <p>
        {problem === 'signedOut'
          ? '구글 로그인이 풀렸습니다. 기록은 이 PC에 있고, 다시 로그인하면 계정에 저장합니다.'
          : '기록을 계정에 저장하지 못하고 있습니다. 기록은 이 PC에 그대로 있습니다.'}
      </p>
      {problem === 'signedOut' ? (
        <button className="button sub" onClick={() => void sync.signIn()}>
          다시 로그인
        </button>
      ) : (
        <button className="button sub" onClick={onSettings}>
          설정에서 보기
        </button>
      )}
    </section>
  )
}

const holdingsText = ({ completed, playing }: Holdings): string =>
  [completed && `완주한 판 ${completed}개`, playing && `풀던 판 ${playing}개`]
    .filter(Boolean)
    .join(', ') || '숲길과 연습 기록'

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
      <h2 id="login-ask">로그인하지 않고 푼 기록이 있습니다</h2>
      <p>{link.account} 계정에도 기록이 있습니다. 어떻게 할지 골라 주세요.</p>
      <dl>
        <dt>이 PC</dt>
        <dd>{holdingsText(preview.here)}</dd>
        <dt>내 계정</dt>
        <dd>{holdingsText(preview.account)}</dd>
      </dl>
      {!!preview.dropped && <p>합치면 풀던 판이 겹쳐, 더 나중에 푼 판만 이어서 풀 수 있습니다.</p>}
      <p>계정 기록만 쓰면 이 PC에 있던 기록은 지워집니다.</p>
      <button ref={first} className="button main" aria-disabled={busy} onClick={() => choose('merge')}>
        내 계정에 합치기
      </button>
      <button className="button sub" aria-disabled={busy} onClick={() => choose('discard')}>
        계정 기록만 쓰기
      </button>
      <button className="button sub" aria-disabled={busy} onClick={() => choose('cancel')}>
        로그인 취소
      </button>
    </section>
  )
}
