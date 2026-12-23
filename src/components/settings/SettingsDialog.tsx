import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { soundEngine } from '../../audio/soundEngine.ts'
import { isDesktop } from '../../platform/index.ts'
import { useOffline } from '../../platform/offline.ts'
import { PRESETS, presetOf } from '../../state/presets.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { useSystemReducedMotion } from '../../state/useReducedMotion.ts'
import { NAME_MAX } from '../../storage/backup.ts'
import type { DigitSize, PersistedSettings, ThemeId } from '../../storage/types.ts'
import { Icon } from '../common/Icon.tsx'

type Toggle = {
  [K in keyof PersistedSettings]: PersistedSettings[K] extends boolean ? K : never
}[keyof PersistedSettings]

interface Item {
  key: Toggle
  label: string
  help?: string
}

interface Group {
  title: string
  items: Item[]
}

const THEMES: { id: ThemeId; name: string }[] = [
  { id: 'pine', name: '솔' },
  { id: 'paper', name: '종이' },
  { id: 'clean', name: '맑음' },
  { id: 'sunset', name: '노을' },
  { id: 'sea', name: '바다' },
  { id: 'blossom', name: '벚꽃' },
  { id: 'night', name: '밤' },
  { id: 'contrast', name: '고대비' },
]

const COLUMNS: Group[][] = [
  [
    {
      title: '화면',
      items: [
        { key: 'showTimer', label: '시간 표시' },
        {
          key: 'focusMode',
          label: '집중 모드',
          help: '위쪽 메뉴와 작은 나이테, 시간을 접습니다.',
        },
        {
          key: 'reduceMotion',
          label: '움직임 줄이기',
          help: '물결이나 흔들림 대신 잠깐 밝아지기만 합니다.',
        },
      ],
    },
    {
      title: '알림',
      items: [
        { key: 'showConflicts', label: '규칙 충돌 표시' },
        {
          key: 'checkAnswers',
          label: '정답과 다른 숫자 알리기',
          help: '새로 시작하는 판부터 적용합니다. 켜면 실수할 때마다 솔방울이 줄어듭니다.',
        },
      ],
    },
  ],
  [
    {
      title: '강조',
      items: [
        { key: 'highlightSameDigit', label: '같은 숫자 강조' },
        { key: 'highlightPeers', label: '행·열·박스 강조' },
        { key: 'highlightNotes', label: '메모에서 같은 숫자 강조' },
        {
          key: 'shadeBlocked',
          label: '놓을 수 없는 칸 음영',
          help: '고른 숫자가 들어갈 수 없는 칸을 어둡게 합니다.',
        },
      ],
    },
    {
      title: '메모',
      items: [
        {
          key: 'autoClearNotes',
          label: '숫자를 놓으면 메모 지우기',
          help: '같은 행·열·박스의 메모에서 그 숫자를 함께 지웁니다.',
        },
        { key: 'largeNotes', label: '큰 메모' },
      ],
    },
  ],
]

interface Props {
  open: boolean
  onClose(): void
  /** 맨 위에 둘 내 계정 */
  account?: ReactNode
  /** 맨 아래에 붙일 항목. 백업이 들어간다 */
  children?: ReactNode
}

export function SettingsDialog({ open, onClose, account, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { settings, saveFailed, update } = useSettingsStore()
  const systemReduced = useSystemReducedMotion()
  const offlineReady = useOffline(state => state.offlineReady)
  const id = useId()

  useEffect(() => {
    const element = dialog.current!
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const close = (): void => dialog.current?.close()
  const helpOf = ({ key, help }: Item): string | undefined =>
    key === 'reduceMotion' && systemReduced
      ? '시스템 설정에 따라 이미 줄이고 있습니다. 이 항목을 꺼도 그대로입니다.'
      : help

  return (
    <dialog
      ref={dialog}
      className="settings"
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      // 뒤에 있는 보드의 단축키가 설정 안의 키 입력을 가로채지 않게 한다.
      onKeyDown={event => event.stopPropagation()}
      onClick={event => event.target === dialog.current && close()}
    >
      <header>
        <h2 id={`${id}-title`}>설정</h2>
        <button className="settings-close" onClick={close}>
          닫기
        </button>
      </header>
      <div className="settings-body">
        {saveFailed && (
          <p className="settings-error" role="alert">
            설정을 저장하지 못했습니다. 지금은 바뀐 대로 쓸 수 있고, 항목을 다시 바꾸면 저장을 다시
            시도합니다.
          </p>
        )}
        {account}
        <fieldset>
          <legend>테마</legend>
          <div className="themes">
            {THEMES.map(({ id: theme, name }) => (
              <label key={theme} className="theme">
                <input
                  type="radio"
                  name={`${id}-theme`}
                  checked={settings.theme === theme}
                  onChange={() => void update({ theme })}
                />
                <ThemeSample theme={theme} />
                <span className="choice-name">
                  {name}
                  <Icon name="check" />
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <PresetChoice />
        <DigitSizeChoice />
        <div className="settings-columns">
          {COLUMNS.map((groups, column) => (
            <div key={column}>
              {groups.map(group => (
                <fieldset key={group.title}>
                  <legend>{group.title}</legend>
                  {group.items.map(item => {
                    const { key, label } = item
                    const help = helpOf(item)
                    return (
                      <div className="setting" key={key}>
                        <input
                          type="checkbox"
                          id={`${id}-${key}`}
                          aria-describedby={help && `${id}-${key}-help`}
                          checked={settings[key]}
                          onChange={event => void update({ [key]: event.target.checked })}
                        />
                        <label htmlFor={`${id}-${key}`}>{label}</label>
                        {help && <p id={`${id}-${key}-help`}>{help}</p>}
                      </div>
                    )
                  })}
                </fieldset>
              ))}
            </div>
          ))}
        </div>
        <SoundChoice />
        <Controls />
        <NameField />
        {children}
        {/* Windows 앱은 언제나 인터넷 없이 열리므로 따로 알리지 않는다. */}
        {offlineReady && !isDesktop() && (
          <p className="settings-note">
            앱을 이 기기에 받아 두었습니다. 인터넷이 끊겨도 열어서 풀 수 있습니다.
          </p>
        )}
      </div>
    </dialog>
  )
}

/** 그 테마의 실제 색으로 그린 3x3 견본 */
const ThemeSample = ({ theme }: { theme: ThemeId }) => (
  <span className="theme-sample" data-theme={theme} aria-hidden="true">
    <span>
      <i />
      <b>7</b>
      <i />
      <b>2</b>
      <i className="picked">5</i>
      <i />
      <i />
      <i>9</i>
      <b>4</b>
    </span>
  </span>
)

const DIGIT_SIZES: readonly [DigitSize, string][] = [
  ['small', '작게'],
  ['normal', '보통'],
  ['large', '크게'],
]

/** 보드 숫자의 크기. 고른 크기를 견본 숫자로 바로 보여 준다. */
function DigitSizeChoice() {
  const { settings, update } = useSettingsStore()
  const name = useId()
  return (
    <fieldset>
      <legend>숫자 크기</legend>
      <div className="presets">
        {DIGIT_SIZES.map(([size, label]) => (
          <label key={size} className="preset digit-size" data-digits={size}>
            <input
              type="radio"
              name={name}
              checked={settings.digitSize === size}
              onChange={() => void update({ digitSize: size })}
            />
            <span className="choice-name">
              {label}
              <Icon name="check" />
            </span>
            <b aria-hidden="true">5</b>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function NameField() {
  const saved = useSettingsStore(state => state.settings.playerName)
  const update = useSettingsStore(state => state.update)
  const [name, setName] = useState(saved)
  const id = useId()
  return (
    <fieldset>
      <legend>내 이름</legend>
      <input
        className="name-field"
        aria-label="내 이름"
        aria-describedby={id}
        maxLength={NAME_MAX}
        // 적고 있는 이름의 끝 빈칸은 지키고, 다른 자리에서 바꾼 이름은 따른다.
        value={name.trim() === saved ? name : saved}
        onChange={event => {
          setName(event.target.value)
          void update({ playerName: event.target.value.trim() })
        }}
      />
      <p className="settings-note" id={id}>
        {isDesktop()
          ? '칭호 옆과 백업 파일에 적습니다. 로그인하면 계정에도 저장합니다.'
          : '칭호 옆과 백업 파일에 적습니다. 다른 곳으로 보내지 않습니다.'}
      </p>
    </fieldset>
  )
}

const CONTROLS: readonly [how: string, what: string][] = [
  ['칸을 오른쪽 클릭', '그 자리에서 숫자판 열기'],
  ['숫자판을 오른쪽 클릭', '모드와 관계없이 메모로 적기'],
  ['1~9', '숫자 넣기, 메모를 켰으면 메모'],
  ['Shift + 1~9', '한 번만 반대 모드로 넣기'],
  ['N 또는 M', '메모 켜고 끄기'],
  ['F', '마법봉, 한 번 더 누르면 그대로 놓기'],
  ['H', '힌트를 한 단계씩'],
  ['Ctrl + Z, Ctrl + Y', '되돌리기, 다시 실행'],
  ['Delete', '지우기'],
  ['드래그', '여러 칸을 골라 메모를 함께 바꾸기'],
  ['P', '일시정지'],
]

const Controls = () => (
  <fieldset>
    <legend>조작 방법</legend>
    <dl className="controls">
      {CONTROLS.map(([how, what]) => (
        <div key={how}>
          <dt>{how}</dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  </fieldset>
)

function PresetChoice() {
  const { settings, update } = useSettingsStore()
  const current = presetOf(settings)
  const name = useId()
  return (
    <fieldset>
      <legend>플레이 방식</legend>
      <div className="presets">
        {PRESETS.map(preset => (
          <label key={preset.id} className="preset">
            <input
              type="radio"
              name={name}
              aria-describedby={`${name}-${preset.id}`}
              checked={current === preset.id}
              onChange={() => void update(preset.settings)}
            />
            <span className="choice-name">
              {preset.name}
              <Icon name="check" />
            </span>
            <span className="preset-text" id={`${name}-${preset.id}`}>
              {preset.description}
            </span>
          </label>
        ))}
      </div>
      <p className="settings-note">
        {current === 'custom'
          ? '지금은 사용자 설정입니다. 하나를 고르면 아래 항목이 그 방식에 맞게 바뀝니다.'
          : '아래 항목을 하나씩 바꾸면 사용자 설정이 됩니다. 풀던 판은 그대로 있습니다.'}
      </p>
    </fieldset>
  )
}

function SoundChoice() {
  const { muted, volume } = useSettingsStore(state => state.settings)
  const update = useSettingsStore(state => state.update)
  const status = useSyncExternalStore(soundEngine.subscribe, () => soundEngine.status)
  const heard = useRef(volume)
  const id = useId()

  const percent = Math.round(volume * 100)
  /** 음량을 다 옮긴 뒤 한 번만 들려준다. */
  const sample = (): void => {
    if (heard.current === volume) return
    heard.current = volume
    soundEngine.play('place')
  }
  return (
    <fieldset>
      <legend>소리</legend>
      <div className="sound">
        <div className="setting">
          <input
            type="checkbox"
            id={`${id}-on`}
            checked={!muted}
            onChange={event => {
              void update({ muted: !event.target.checked })
              if (event.target.checked) soundEngine.play('place')
            }}
          />
          <label htmlFor={`${id}-on`}>효과음</label>
        </div>
        <div className="volume">
          <label htmlFor={`${id}-volume`}>음량</label>
          <input
            type="range"
            id={`${id}-volume`}
            style={{ ['--at' as string]: volume }}
            min={0}
            max={100}
            step={5}
            value={percent}
            aria-valuetext={`${percent}%`}
            disabled={muted}
            onChange={event => void update({ volume: Number(event.target.value) / 100 })}
            onPointerUp={sample}
            onKeyUp={sample}
          />
          <span className="tnum" aria-hidden="true">
            {percent}%
          </span>
        </div>
      </div>
      {status === 'failed' && !muted && (
        <div className="settings-error" role="alert">
          <p>
            소리를 시작하지 못했습니다. 게임은 그대로 할 수 있습니다. 스피커나 이어폰이 연결됐는지
            확인하고 다시 시도해 주세요.
          </p>
          <button onClick={() => soundEngine.retry()}>다시 시도</button>
        </div>
      )}
    </fieldset>
  )
}
