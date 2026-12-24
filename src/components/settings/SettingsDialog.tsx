import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { soundEngine } from '../../audio/soundEngine.ts'
import { t } from '../../i18n/index.ts'
import { isDesktop } from '../../platform/index.ts'
import { useOffline } from '../../platform/offline.ts'
import { PRESETS, presetOf } from '../../state/presets.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { useSystemReducedMotion } from '../../state/useReducedMotion.ts'
import { NAME_MAX } from '../../storage/backup.ts'
import type { DigitSize, PersistedSettings, ThemeId } from '../../storage/types.ts'
import { Icon } from '../common/Icon.tsx'
import { LanguageChoice } from './LanguageChoice.tsx'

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

const THEMES: readonly ThemeId[] = [
  'pine',
  'paper',
  'clean',
  'sunset',
  'sea',
  'blossom',
  'night',
  'contrast',
]

const COLUMNS: Group[][] = [
  [
    {
      title: t('settings.group.screen'),
      items: [
        { key: 'showTimer', label: t('settings.toggle.showTimer') },
        {
          key: 'focusMode',
          label: t('settings.toggle.focusMode'),
          help: t('settings.toggleHelp.focusMode'),
        },
        {
          key: 'reduceMotion',
          label: t('settings.toggle.reduceMotion'),
          help: t('settings.toggleHelp.reduceMotion'),
        },
      ],
    },
    {
      title: t('settings.group.alerts'),
      items: [
        { key: 'showConflicts', label: t('settings.toggle.showConflicts') },
        {
          key: 'checkAnswers',
          label: t('settings.toggle.checkAnswers'),
          help: t('settings.toggleHelp.checkAnswers'),
        },
      ],
    },
  ],
  [
    {
      title: t('settings.group.highlight'),
      items: [
        { key: 'highlightSameDigit', label: t('settings.toggle.highlightSameDigit') },
        { key: 'highlightPeers', label: t('settings.toggle.highlightPeers') },
        { key: 'highlightNotes', label: t('settings.toggle.highlightNotes') },
        {
          key: 'shadeBlocked',
          label: t('settings.toggle.shadeBlocked'),
          help: t('settings.toggleHelp.shadeBlocked'),
        },
      ],
    },
    {
      title: t('settings.group.notes'),
      items: [
        {
          key: 'autoClearNotes',
          label: t('settings.toggle.autoClearNotes'),
          help: t('settings.toggleHelp.autoClearNotes'),
        },
        { key: 'largeNotes', label: t('settings.toggle.largeNotes') },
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
      ? t('settings.toggleHelp.motionBySystem')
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
        <h2 id={`${id}-title`}>{t('settings.title')}</h2>
        <button className="settings-close" onClick={close}>{t('settings.close')}</button>
      </header>
      <div className="settings-body">
        {saveFailed && (
          <p className="settings-error" role="alert">{t('settings.saveFailed')}</p>
        )}
        <LanguageChoice />
        {account}
        <fieldset>
          <legend>{t('settings.theme.title')}</legend>
          <div className="themes">
            {THEMES.map(theme => (
              <label key={theme} className="theme">
                <input
                  type="radio"
                  name={`${id}-theme`}
                  checked={settings.theme === theme}
                  onChange={() => void update({ theme })}
                />
                <ThemeSample theme={theme} />
                <span className="choice-name">
                  {t(`settings.theme.${theme}`)}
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
          <p className="settings-note">{t('settings.offlineReady')}</p>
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

const DIGIT_SIZES: readonly DigitSize[] = ['small', 'normal', 'large']

/** 보드 숫자의 크기. 고른 크기를 견본 숫자로 바로 보여 준다. */
function DigitSizeChoice() {
  const { settings, update } = useSettingsStore()
  const name = useId()
  return (
    <fieldset>
      <legend>{t('settings.digitSize.title')}</legend>
      <div className="presets">
        {DIGIT_SIZES.map(size => (
          <label key={size} className="preset digit-size" data-digits={size}>
            <input
              type="radio"
              name={name}
              checked={settings.digitSize === size}
              onChange={() => void update({ digitSize: size })}
            />
            <span className="choice-name">
              {t(`settings.digitSize.${size}`)}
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
      <legend>{t('settings.playerName.title')}</legend>
      <input
        className="name-field"
        aria-label={t('settings.playerName.title')}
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
        {t(isDesktop() ? 'settings.playerName.helpDesktop' : 'settings.playerName.helpWeb')}
      </p>
    </fieldset>
  )
}

const CONTROLS: readonly [how: string, what: string][] = [
  [t('settings.controls.rightClickCell'), t('settings.controls.openPad')],
  [t('settings.controls.rightClickPad'), t('settings.controls.padNote')],
  ['1~9', t('settings.controls.enterDigit')],
  ['Shift + 1~9', t('settings.controls.enterOtherMode')],
  [t('settings.controls.memoKeys'), t('settings.controls.toggleMemo')],
  ['F', t('settings.controls.wand')],
  ['H', t('settings.controls.hint')],
  ['Ctrl + Z, Ctrl + Y', t('settings.controls.undoRedo')],
  ['Delete', t('settings.controls.erase')],
  [t('settings.controls.drag'), t('settings.controls.selectCells')],
  ['P', t('settings.controls.pause')],
]

const Controls = () => (
  <fieldset>
    <legend>{t('settings.controls.title')}</legend>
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
      <legend>{t('preset.title')}</legend>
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
        {t(current === 'custom' ? 'preset.isCustom' : 'preset.isPreset')}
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
      <legend>{t('sound.title')}</legend>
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
          <label htmlFor={`${id}-on`}>{t('sound.effects')}</label>
        </div>
        <div className="volume">
          <label htmlFor={`${id}-volume`}>{t('sound.volume')}</label>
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
          <p>{t('sound.failed')}</p>
          <button onClick={() => soundEngine.retry()}>{t('sound.retry')}</button>
        </div>
      )}
    </fieldset>
  )
}
