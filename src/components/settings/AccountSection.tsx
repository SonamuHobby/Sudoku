import '../../styles/backup.css'
import { useEffect, useRef, useState } from 'react'
import type { SyncProblem } from '../../state/createSync.ts'
import { useSync } from '../../state/sync.ts'
import { momentText } from '../common/text.ts'

const PROBLEMS: Record<Exclude<SyncProblem, 'offline'>, string> = {
  signedOut: '구글 로그인이 풀렸습니다. 다시 로그인하면 이어서 저장합니다.',
  full: '구글 계정의 저장 공간이 가득 차 저장하지 못했습니다. 공간을 비우면 저절로 다시 저장합니다.',
  failed: '계정에 저장하지 못했습니다. 잠시 뒤 저절로 다시 시도합니다.',
  newer: '다른 PC에서 더 새로운 버전의 앱을 씁니다. 이 PC의 앱도 업데이트해 주세요.',
  damaged: '계정에 읽을 수 없는 기록이 있어 건너뛰었습니다. 나머지는 모두 가져왔습니다.',
}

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
        <legend>내 계정</legend>
        <p>로그인하면 통계와 칭호, 풀던 판이 구글 계정에 저장되어 어느 PC에서나 이어집니다.</p>
        <p className="backup-note">
          구글 드라이브의 이 게임 전용 공간만 씁니다. 드라이브의 다른 파일은 볼 수 없습니다.
        </p>
        <div className="backup-actions">
          <button className="primary" onClick={start}>
            구글로 로그인
          </button>
        </div>
      </fieldset>
    )
  }
  return (
    <fieldset className="backup">
      <legend>내 계정</legend>
      <dl>
        <dt>구글 계정</dt>
        <dd className="path">{link.account}</dd>
        <dt>저장한 시각</dt>
        <dd>
          <span role="status">{working ? '저장 중' : syncedAt ? momentText(syncedAt) : '아직 없음'}</span>
        </dd>
      </dl>
      <p className="backup-note">
        {problem === 'offline'
          ? '인터넷에 연결되지 않아 이 PC에 모아 두고 있습니다. 연결되면 저절로 저장합니다.'
          : '푸는 대로 저절로 저장합니다. 다른 PC에서 로그인하면 여기서부터 이어집니다.'}
      </p>
      {problem && problem !== 'offline' && (
        <p className="settings-error" role="alert">
          {PROBLEMS[problem]}
        </p>
      )}
      {leaving ? (
        <SignOut onCancel={() => setLeaving(false)} onDone={onClose} />
      ) : (
        <div className="backup-actions">
          {problem === 'signedOut' ? (
            <button className="primary" onClick={start}>
              다시 로그인
            </button>
          ) : (
            <button aria-disabled={working} onClick={() => !working && void sync()}>
              지금 저장
            </button>
          )}
          <button onClick={() => setLeaving(true)}>로그아웃</button>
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
      <h3 id="sign-out">로그아웃할까요?</h3>
      <p>이 PC에서는 기록이 보이지 않게 됩니다. 계정에 저장되어 있어 다시 로그인하면 그대로 돌아옵니다.</p>
      <div role="status">
        {state === 'leaving' && <p>마지막 기록까지 저장하고 있습니다.</p>}
        {state === 'unsaved' && (
          <p className="settings-error">
            아직 계정에 저장하지 못한 기록이 있어 로그아웃하지 않았습니다. 인터넷에 연결한 뒤 다시 눌러
            주세요. 지금 로그아웃하려면 기록을 이 PC에 남겨야 합니다.
          </p>
        )}
        {state === 'failed' && (
          <p className="settings-error">로그아웃하지 못했습니다. 다시 눌러 주세요.</p>
        )}
      </div>
      <div className="backup-actions">
        <button ref={cancel} onClick={onCancel}>
          취소
        </button>
        {state === 'unsaved' && (
          <button onClick={() => void leave(true)}>이 PC에 남기고 로그아웃</button>
        )}
        <button className="primary" aria-disabled={state === 'leaving'} onClick={() => void leave(false)}>
          로그아웃
        </button>
      </div>
    </div>
  )
}
