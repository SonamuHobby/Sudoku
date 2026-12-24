import { type FormEvent, useRef } from 'react'
import { t } from '../../i18n/index.ts'
import { useGameStore } from '../../state/stores.ts'
import { clockText } from '../common/text.ts'
import { Card } from './Notice.tsx'

/** 지금 보드에 이름을 붙여 보관하고, 보관한 보드로 돌아간다. */
export function Checkpoints({ onClose }: { onClose(): void }) {
  const checkpoints = useGameStore(state => state.board.checkpoints)
  const save = useGameStore(state => state.saveCheckpoint)
  const restore = useGameStore(state => state.restoreCheckpoint)
  const input = useRef<HTMLInputElement>(null)

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const field = input.current!
    save(field.value || field.placeholder)
    field.value = ''
    onClose()
  }
  return (
    <Card title={t('play.checkpoints.title')} silent onClose={onClose}>
      <p>{t('play.checkpoints.text')}</p>
      <form onSubmit={submit}>
        <input
          ref={input}
          aria-label={t('play.checkpoints.nameLabel')}
          maxLength={30}
          placeholder={t('play.checkpoints.defaultName', { number: checkpoints.length + 1 })}
        />
        <button className="primary">{t('play.checkpoints.save')}</button>
      </form>
      {checkpoints.length > 0 && (
        <ul className="kept" aria-label={t('play.checkpoints.listLabel')}>
          {[...checkpoints].reverse().map(({ id, name, at, values }) => (
            <li key={id}>
              <span>
                {name}
                <small className="tnum">
                  {t('play.checkpoints.detail', {
                    time: clockText(at),
                    count: values.filter(value => !value).length,
                  })}
                </small>
              </span>
              <button
                aria-label={t('play.checkpoints.restoreLabel', { name })}
                onClick={() => {
                  restore(id)
                  onClose()
                }}
              >
                {t('play.checkpoints.restore')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
