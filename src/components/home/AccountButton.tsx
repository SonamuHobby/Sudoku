import type { SyncProblem } from '../../state/createSync.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { useSync } from '../../state/sync.ts'
import { Icon } from '../common/Icon.tsx'

const stateText = (problem: SyncProblem | null, syncedAt: string | null): string => {
  if (problem === 'signedOut') return '로그인 풀림'
  if (problem === 'offline') return '연결 안 됨'
  if (problem) return '저장 안 됨'
  return syncedAt ? '저장됨' : '가져오는 중'
}

/** 첫 화면 오른쪽 위의 로그인. 로그인한 뒤에는 누구인지와 계정에 저장되었는지 보인다 */
export function AccountButton({ onOpen }: { onOpen(): void }) {
  const { link, login, ask, problem, syncedAt, signIn } = useSync()
  const name = useSettingsStore(state => state.settings.playerName)
  if (!link) {
    const busy = !!login || !!ask
    return (
      <button
        className="sign-in"
        aria-disabled={busy}
        onClick={event => {
          // 브라우저에 다녀오면 WebView가 초점 테두리를 그린다. 마우스로 눌렀으면 초점을 남기지 않는다.
          if (event.detail) event.currentTarget.blur()
          void signIn()
        }}
      >
        구글로 로그인
      </button>
    )
  }
  const who = name || link.account.split('@')[0]
  const state = stateText(problem, syncedAt)
  return (
    <button className="account" aria-label={`내 계정 ${who} ${state}`} onClick={onOpen}>
      <Icon name="user" />
      <span>
        <strong>{who}</strong> <small>{state}</small>
      </span>
    </button>
  )
}
