import { type FormEvent, useRef } from 'react'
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
    <Card title="지금 보드 보관하기" silent onClose={onClose}>
      <p>갈림길에서 보관해 두면 그대로 돌아올 수 있습니다. 시간과 도움 기록은 이어집니다.</p>
      <form onSubmit={submit}>
        <input
          ref={input}
          aria-label="보관할 이름"
          maxLength={30}
          placeholder={`갈림길 ${checkpoints.length + 1}`}
        />
        <button className="primary">보관</button>
      </form>
      {checkpoints.length > 0 && (
        <ul className="kept" aria-label="보관한 보드">
          {[...checkpoints].reverse().map(({ id, name, at, values }) => (
            <li key={id}>
              <span>
                {name}
                <small className="tnum">
                  {clockText(at)}, {values.filter(value => !value).length}칸 남음
                </small>
              </span>
              <button
                aria-label={`${name} 보드로 돌아가기`}
                onClick={() => {
                  restore(id)
                  onClose()
                }}
              >
                돌아가기
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
