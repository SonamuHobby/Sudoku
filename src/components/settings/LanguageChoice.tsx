import { useState } from 'react'
import { type Language, language, LANGUAGES, t } from '../../i18n/index.ts'
import { rememberLanguage } from '../../i18n/language.ts'
import { useGameStore } from '../../state/stores.ts'
import { Icon } from '../common/Icon.tsx'

/**
 * 화면의 언어. 문구는 켤 때 한 번 정하므로, 고르면 풀던 판을 저장하고 화면을 다시 연다.
 * 화살표로 지나가기만 해도 바뀌지 않도록 라디오가 아니라 단추로 둔다.
 */
export function LanguageChoice() {
  /** 고른 뒤 화면이 다시 열리기를 기다리는 언어 */
  const [next, setNext] = useState<Language | null>(null)
  const [problem, setProblem] = useState<'unsaved' | 'failed' | null>(null)
  const chosen = next ?? language()

  const choose = async (id: Language): Promise<void> => {
    if (next || id === language()) return
    setNext(id)
    setProblem(null)
    const saved = (await useGameStore.getState().settle()) !== 'failed'
    if (saved && rememberLanguage(id)) return window.location.reload()
    setNext(null)
    setProblem(saved ? 'failed' : 'unsaved')
  }

  return (
    <fieldset>
      <legend>{t('settings.language.title')}</legend>
      <div className="presets languages">
        {LANGUAGES.map(({ id, name: label }) => (
          <button
            key={id}
            type="button"
            className="preset"
            lang={id}
            aria-pressed={chosen === id}
            onClick={() => void choose(id)}
          >
            <span className="choice-name">
              {label}
              <Icon name="check" />
            </span>
          </button>
        ))}
      </div>
      {problem && (
        <p className="settings-error" role="alert">
          {t(`settings.language.${problem}`)}
        </p>
      )}
    </fieldset>
  )
}
