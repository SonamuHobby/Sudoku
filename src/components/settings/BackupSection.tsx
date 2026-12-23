import '../../styles/backup.css'
import { useEffect, useRef, useState } from 'react'
import { repository, useGameStore } from '../../state/stores.ts'
import { useSync } from '../../state/sync.ts'
import { BackupError, checkBackup, MAX_BYTES, otherNameOf } from '../../storage/backup.ts'
import { mergeBackups, type MergePreview, previewMerge } from '../../storage/merge.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { SudokuBackupBundleV1 } from '../../storage/types.ts'
import { dayText } from '../common/text.ts'

type State =
  | { step: 'idle' | 'saving' | 'saveFailed' | 'reading' }
  /** 내려받기를 브라우저에 넘겼다. 끝까지 저장됐는지는 앱이 알 수 없다. */
  | { step: 'saved'; name: string }
  /** 만들었지만 손상된 판이 있어 다시 가져올 수 없는 파일 */
  | { step: 'savedDamaged'; reason: string }
  | Asked
  | { step: 'failed'; reason: string }

interface Asked {
  step: 'asking' | 'merging' | 'replacing'
  /** 검사를 통과한 백업 */
  bundle: SudokuBackupBundleV1
  incoming: string
  present: string
  /** 백업에 적힌 이름이 지금 이름과 다르면 그 이름 */
  otherName: string | null
  /** 합치면 지금 설정을 그대로 쓴다. 저장한 설정이 없으면 백업의 설정을 쓴다 */
  keepsSettings: boolean
  /** 지금 기록이 손상되어 합칠 수 없으면 null */
  preview: MergePreview | null
  /** 지금 기록을 내려받아도 다시 가져올 수 없는 이유 */
  damaged: string | null
}

/** 안내를 먼저 그린 뒤 화면을 붙잡는 검사를 시작하게 한다. */
const painted = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 50))

function download(bundle: SudokuBackupBundleV1, name: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // 브라우저가 파일을 다 받기 전에 주소를 없애면 빈 파일이 남는다.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** 다시 가져올 수 없는 묶음이면 그 이유 */
function damageOf(bundle: SudokuBackupBundleV1): string | null {
  try {
    checkBackup(bundle)
    return null
  } catch (error) {
    if (error instanceof BackupError) return error.message
    throw error
  }
}

async function currentBundle(): Promise<SudokuBackupBundleV1> {
  if ((await useGameStore.getState().settle()) === 'failed') throw new Error('저장하지 못한 입력')
  return repository.exportBackupBundle(new Date().toISOString())
}

const today = (): string => localDateOf(new Date())
const fullDay = (date: string): string => `${Number(date.slice(0, 4))}년 ${dayText(date)}`

/** 완주한 판 132개(2026년 3월 2일부터 2026년 12월 20일까지), 풀던 판 2개, 연습 40회 */
function describe({
  games,
  practice,
  trail,
}: Pick<SudokuBackupBundleV1, 'games' | 'practice' | 'trail'>): string {
  const days = games
    .flatMap(({ status, endedAt }) =>
      status === 'completed' && endedAt ? [localDateOf(endedAt)] : [],
    )
    .sort()
  const [first, last] = [days[0], days.at(-1)]
  const period =
    first && last && (first === last ? fullDay(first) : `${fullDay(first)}부터 ${fullDay(last)}까지`)
  const active = games.filter(({ status }) => status === 'active').length
  const gates = trail.filter(({ gate }) => gate).length
  const parts = [
    `완주한 판 ${days.length}개${period ? `(${period})` : ''}`,
    active && `풀던 판 ${active}개`,
    gates && `숲길 관문 ${gates}곳`,
    practice.length && `연습 ${practice.length}회`,
  ]
  return parts.filter(Boolean).join(', ')
}

/** 설정의 기록 백업. 내보내기와 가져오기 */
export function BackupSection() {
  const [state, setState] = useState<State>({ step: 'idle' })
  const picker = useRef<HTMLInputElement>(null)
  const status = useRef<HTMLDivElement>(null)
  const busy = ['saving', 'reading', 'merging', 'replacing'].includes(state.step)
  // 설정 창의 맨 아래에 있어 안내가 창 밖에 나올 수 있다.
  useEffect(() => {
    if (status.current?.firstChild) status.current.scrollIntoView({ block: 'nearest' })
  }, [state])

  const save = async (): Promise<void> => {
    setState({ step: 'saving' })
    await painted()
    try {
      const bundle = await currentBundle()
      const name = `sonamu-sudoku-${today()}.json`
      download(bundle, name)
      const reason = damageOf(bundle)
      setState(reason ? { step: 'savedDamaged', reason } : { step: 'saved', name })
    } catch {
      setState({ step: 'saveFailed' })
    }
  }

  const read = async (file: File): Promise<void> => {
    setState({ step: 'reading' })
    await painted()
    try {
      if (file.size > MAX_BYTES) throw new BackupError('백업이라기에는 너무 큰 파일입니다.')
      const text = await file.text()
      let bundle: SudokuBackupBundleV1
      try {
        bundle = JSON.parse(text)
      } catch {
        throw new BackupError('백업 파일이 아니거나 내용이 잘린 파일입니다.')
      }
      checkBackup(bundle)
      const present = await currentBundle()
      const damaged = damageOf(present)
      setState({
        step: 'asking',
        bundle,
        incoming: describe(bundle),
        present: describe(present),
        otherName: otherNameOf(present.settings?.playerName, bundle),
        keepsSettings: present.settings !== null,
        preview: damaged ? null : previewMerge(present, bundle),
        damaged,
      })
    } catch (error) {
      setState({ step: 'failed', reason: reasonOf(error, '파일을 확인하지 못했습니다.') })
    }
  }

  const bringIn = async (asked: Asked, step: 'merging' | 'replacing'): Promise<void> => {
    setState({ ...asked, step })
    await painted()
    const merging = step === 'merging'
    try {
      // 바꾸는 사이에 예전 판이 저장되지 않게 먼저 닫는다.
      if (!(await useGameStore.getState().leave())) throw new Error('저장하지 못한 입력')
      // 닫으면서 저장한 것까지 담기도록 여기서 다시 읽는다.
      const present = await currentBundle()
      download(present, `sonamu-sudoku-${today()}-before-import.json`)
      await repository.importBackupBundle(
        merging ? mergeBackups(present, asked.bundle, new Date().toISOString()) : asked.bundle,
      )
    } catch (error) {
      const fallback = merging ? '기록을 합치지 못했습니다.' : '기록을 바꾸지 못했습니다.'
      setState({ step: 'failed', reason: reasonOf(error, fallback) })
      return
    }
    // 설정과 열려 있던 화면까지 새 기록으로 처음부터 읽는다.
    window.location.reload()
  }

  return (
    <fieldset className="backup">
      <legend>기록 백업</legend>
      <p>
        나이테와 풀던 판, 숲길, 연습, 설정을 파일 하나로 내려받고 다시 가져올 수 있습니다. 다른
        PC에서 내보낸 파일을 가져와 지금 기록과 합칠 수도 있습니다.
      </p>
      <div className="backup-actions">
        <button aria-disabled={busy} onClick={() => !busy && void save()}>
          내보내기
        </button>
        <button aria-disabled={busy} onClick={() => !busy && picker.current?.click()}>
          가져오기
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="백업 파일"
          onChange={event => {
            const file = event.target.files?.[0]
            // 같은 파일을 다시 골라도 알 수 있게 비운다.
            event.target.value = ''
            if (file) void read(file)
          }}
        />
      </div>
      <div ref={status} role="status">
        <Progress state={state} />
      </div>
      {state.step === 'asking' && (
        <Confirm
          asked={state}
          onMerge={() => void bringIn(state, 'merging')}
          onReplace={() => void bringIn(state, 'replacing')}
          onCancel={() => setState({ step: 'idle' })}
        />
      )}
    </fieldset>
  )
}

const reasonOf = (error: unknown, fallback: string): string =>
  error instanceof BackupError ? error.message : fallback

function Progress({ state }: { state: State }) {
  switch (state.step) {
    case 'saving':
      return <p>기록을 모으고 있습니다. 판이 많으면 몇 초 걸립니다.</p>
    case 'saved':
      return (
        <p>백업을 만들었습니다. 다운로드 폴더에 {state.name} 파일이 있는지 확인해 주세요.</p>
      )
    case 'savedDamaged':
      return (
        <p className="settings-error">
          백업을 만들었지만, 기록에 손상된 부분이 있어 이 앱에서 다시 가져올 수 없는 파일입니다.{' '}
          {state.reason}
        </p>
      )
    case 'saveFailed':
      return (
        <p className="settings-error">
          기록을 모두 읽지 못해 백업을 만들지 못했습니다. 다시 눌러 주세요.
        </p>
      )
    case 'reading':
      return <p>파일을 확인하고 있습니다. 판이 많으면 몇 초 걸립니다.</p>
    case 'merging':
      return <p>기록을 합치고 있습니다. 끝나면 화면이 다시 열립니다.</p>
    case 'replacing':
      return <p>기록을 바꾸고 있습니다. 끝나면 화면이 다시 열립니다.</p>
    case 'failed':
      return <p className="settings-error">{state.reason} 지금 기록은 그대로 있습니다.</p>
    default:
      return null
  }
}

interface ConfirmProps {
  asked: Asked
  onMerge(): void
  onReplace(): void
  onCancel(): void
}

function Confirm({ asked, onMerge, onReplace, onCancel }: ConfirmProps) {
  const { incoming, present, otherName, keepsSettings, preview, damaged } = asked
  const linked = useSync(state => state.link !== null)
  const cancel = useRef<HTMLButtonElement>(null)
  // 설정 창의 맨 아래에 나타나므로 포커스와 함께 화면 안으로 들여온다.
  useEffect(() => cancel.current?.focus(), [])
  return (
    <div className="backup-ask" role="group" aria-labelledby="backup-ask">
      <h3 id="backup-ask">이 파일의 기록을 어떻게 가져올까요?</h3>
      {otherName && <p>다른 이름({otherName})으로 쓰던 기록입니다.</p>}
      <dl>
        <dt>백업</dt>
        <dd>{incoming}</dd>
        <dt>지금</dt>
        <dd>{present}</dd>
        {preview && (
          <>
            <dt>합치면</dt>
            <dd>완주한 판 {preview.completed}개</dd>
          </>
        )}
      </dl>
      {preview && (
        <p>
          합치면 양쪽의 기록이 모두 남고, 같은 판은 한 번만 셉니다. 설정은{' '}
          {keepsSettings ? '지금 것을 그대로' : '백업에 있는 것을'} 씁니다.
        </p>
      )}
      {!!preview?.dropped && (
        <p>
          풀던 판이 양쪽에서 겹칩니다. 더 나중에 푼 판을 이어서 풀 수 있고, 다른 판{' '}
          {preview.dropped}개는 그만둔 판이 됩니다.
        </p>
      )}
      <p>
        백업으로 바꾸면 지금 기록과 설정은 지워지고 백업의 내용만 남습니다.{' '}
        {preview ? '합치거나 바꾸기 전에' : '바꾸기 전에'} 지금 기록을 파일로 먼저 내려받습니다.
      </p>
      {linked && (
        <p>
          로그인한 동안에는 바꾸어도 계정에 저장된 기록이 다시 합쳐집니다. 백업의 내용만 쓰려면 먼저
          로그아웃하세요.
        </p>
      )}
      {damaged && (
        <p className="settings-error">
          지금 기록에 손상된 부분이 있어 합칠 수 없습니다. 바꾸면 내려받은 파일로 되돌릴 수도
          없습니다. {damaged}
        </p>
      )}
      <div className="backup-actions">
        <button ref={cancel} onClick={onCancel}>
          그대로 두기
        </button>
        {preview && (
          <button className="primary" onClick={onMerge}>
            합치기
          </button>
        )}
        <button onClick={onReplace}>백업으로 바꾸기</button>
      </div>
    </div>
  )
}
