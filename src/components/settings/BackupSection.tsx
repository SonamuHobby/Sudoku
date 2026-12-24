import '../../styles/backup.css'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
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
const fullDay = (date: string): string =>
  t('backup.holdings.day', { year: Number(date.slice(0, 4)), day: dayText(date) })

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
    first && last && (first === last
      ? fullDay(first)
      : t('backup.holdings.period', { first: fullDay(first), last: fullDay(last) }))
  const active = games.filter(({ status }) => status === 'active').length
  const gates = trail.filter(({ gate }) => gate).length
  const parts = [
    period
      ? t('backup.holdings.completedDuring', { count: days.length, period })
      : t('backup.holdings.completed', { count: days.length }),
    active && t('backup.holdings.active', { count: active }),
    gates && t('backup.holdings.gates', { count: gates }),
    practice.length && t('backup.holdings.practice', { count: practice.length }),
  ]
  return parts.filter(Boolean).join(t('list.separator'))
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
      if (file.size > MAX_BYTES) throw new BackupError(t('backup.error.tooBig'))
      const text = await file.text()
      let bundle: SudokuBackupBundleV1
      try {
        bundle = JSON.parse(text)
      } catch {
        throw new BackupError(t('backup.error.notJson'))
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
      setState({ step: 'failed', reason: reasonOf(error, t('backup.error.readFailed')) })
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
      const fallback = t(merging ? 'backup.error.mergeFailed' : 'backup.error.replaceFailed')
      setState({ step: 'failed', reason: reasonOf(error, fallback) })
      return
    }
    // 설정과 열려 있던 화면까지 새 기록으로 처음부터 읽는다.
    window.location.reload()
  }

  return (
    <fieldset className="backup">
      <legend>{t('backup.title')}</legend>
      <p>{t('backup.intro')}</p>
      <div className="backup-actions">
        <button aria-disabled={busy} onClick={() => !busy && void save()}>
          {t('backup.export')}
        </button>
        <button aria-disabled={busy} onClick={() => !busy && picker.current?.click()}>
          {t('backup.import')}
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={t('backup.file')}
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
      return <p>{t('backup.status.saving')}</p>
    case 'saved':
      return <p>{t('backup.status.saved', { name: state.name })}</p>
    case 'savedDamaged':
      return (
        <p className="settings-error">
          {t('backup.status.savedDamaged', { reason: state.reason })}
        </p>
      )
    case 'saveFailed':
      return <p className="settings-error">{t('backup.status.saveFailed')}</p>
    case 'reading':
      return <p>{t('backup.status.reading')}</p>
    case 'merging':
      return <p>{t('backup.status.merging')}</p>
    case 'replacing':
      return <p>{t('backup.status.replacing')}</p>
    case 'failed':
      return <p className="settings-error">{t('backup.status.failed', { reason: state.reason })}</p>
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
      <h3 id="backup-ask">{t('backup.ask.title')}</h3>
      {otherName && <p>{t('backup.ask.otherName', { name: otherName })}</p>}
      <dl>
        <dt>{t('backup.ask.incoming')}</dt>
        <dd>{incoming}</dd>
        <dt>{t('backup.ask.present')}</dt>
        <dd>{present}</dd>
        {preview && (
          <>
            <dt>{t('backup.ask.merged')}</dt>
            <dd>{t('backup.holdings.completed', { count: preview.completed })}</dd>
          </>
        )}
      </dl>
      {preview && (
        <p>
          {t(keepsSettings ? 'backup.ask.mergeKeepsSettings' : 'backup.ask.mergeTakesSettings')}
        </p>
      )}
      {!!preview?.dropped && <p>{t('backup.ask.dropped', { count: preview.dropped })}</p>}
      <p>{t(preview ? 'backup.ask.replaceOrMerge' : 'backup.ask.replaceOnly')}</p>
      {linked && (
        <p>{t('backup.ask.signedIn')}</p>
      )}
      {damaged && (
        <p className="settings-error">
          {t('backup.ask.damaged', { reason: damaged })}
        </p>
      )}
      <div className="backup-actions">
        <button ref={cancel} onClick={onCancel}>{t('backup.ask.keep')}</button>
        {preview && (
          <button className="primary" onClick={onMerge}>{t('backup.ask.merge')}</button>
        )}
        <button onClick={onReplace}>{t('backup.ask.replace')}</button>
      </div>
    </div>
  )
}
