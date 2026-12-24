import { t } from '../i18n/index.ts'
import type { PersistedSettings } from '../storage/types.ts'

export type PresetId = 'relaxed' | 'training' | 'challenge'

type PresetSettings = Pick<
  PersistedSettings,
  'showTimer' | 'showConflicts' | 'checkAnswers' | 'highlightSameDigit' | 'autoClearNotes'
>

export interface Preset {
  id: PresetId
  name: string
  description: string
  settings: PresetSettings
}

/** 값은 docs/04 4.3. 여기에 없는 설정은 프리셋을 바꿔도 그대로 둔다. */
export const PRESETS: readonly Preset[] = [
  {
    id: 'relaxed',
    name: t('preset.relaxed.name'),
    description: t('preset.relaxed.description'),
    settings: {
      showTimer: false,
      showConflicts: true,
      checkAnswers: true,
      highlightSameDigit: true,
      autoClearNotes: true,
    },
  },
  {
    id: 'training',
    name: t('preset.training.name'),
    description: t('preset.training.description'),
    settings: {
      showTimer: true,
      showConflicts: true,
      checkAnswers: false,
      highlightSameDigit: true,
      autoClearNotes: true,
    },
  },
  {
    id: 'challenge',
    name: t('preset.challenge.name'),
    description: t('preset.challenge.description'),
    settings: {
      showTimer: true,
      showConflicts: true,
      checkAnswers: false,
      highlightSameDigit: false,
      autoClearNotes: false,
    },
  },
]

/** 지금 설정과 값이 모두 같은 프리셋. 하나라도 다르면 사용자 설정이다. */
export const presetOf = (settings: PersistedSettings): PresetId | 'custom' =>
  PRESETS.find(preset =>
    (Object.keys(preset.settings) as (keyof PresetSettings)[]).every(
      key => preset.settings[key] === settings[key],
    ),
  )?.id ?? 'custom'
