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
    name: '편안하게',
    description: '시간을 숨기고, 새로 시작하는 판에서 정답과 다른 숫자를 바로 알립니다.',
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
    name: '실력 키우기',
    description: '규칙에 어긋난 숫자만 알리고, 나머지는 스스로 찾습니다.',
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
    name: '실전 도전',
    description: '같은 숫자 강조와 메모 지우기 없이 풉니다.',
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
