import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/state/createSettingsStore.ts'
import { PRESETS, presetOf } from '../../src/state/presets.ts'

describe('프리셋', () => {
  it('처음 설정은 실력 키우기다', () => {
    expect(presetOf(DEFAULT_SETTINGS)).toBe('training')
  })

  it('docs/04 4.3의 표와 같다', () => {
    const rows = PRESETS.map(({ name, settings: s }) => [
      name,
      s.showTimer,
      s.showConflicts,
      s.checkAnswers,
      s.highlightSameDigit,
      s.autoClearNotes,
    ])
    expect(rows).toEqual([
      ['편안하게', false, true, true, true, true],
      ['실력 키우기', true, true, false, true, true],
      ['실전 도전', true, true, false, false, false],
    ])
  })

  it.each(PRESETS)('$name을 고르면 그 프리셋으로 알아본다', preset => {
    expect(presetOf({ ...DEFAULT_SETTINGS, ...preset.settings })).toBe(preset.id)
  })

  it('프리셋에 든 항목을 하나라도 바꾸면 사용자 설정이다', () => {
    for (const preset of PRESETS) {
      for (const key of Object.keys(preset.settings) as (keyof typeof preset.settings)[]) {
        const changed = { ...DEFAULT_SETTINGS, ...preset.settings, [key]: !preset.settings[key] }
        expect(presetOf(changed)).not.toBe(preset.id)
      }
    }
    expect(presetOf({ ...DEFAULT_SETTINGS, showConflicts: false })).toBe('custom')
  })

  it('프리셋에 없는 항목은 결과에 영향을 주지 않는다', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      theme: 'night' as const,
      focusMode: true,
      largeNotes: true,
      muted: true,
    }
    expect(presetOf(settings)).toBe('training')
  })
})
