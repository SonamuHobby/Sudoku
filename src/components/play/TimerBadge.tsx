import { useEffect, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { useGameStore } from '../../state/stores.ts'
import { clockText } from '../common/text.ts'

/** 경과 시간만 따로 갱신해 보드를 매초 다시 그리지 않는다. */
export function TimerBadge() {
  const elapsed = useGameStore(state => state.elapsed)
  const phase = useGameStore(state => state.phase)
  const [text, setText] = useState(() => clockText(elapsed()))
  useEffect(() => {
    const tick = (): void => setText(clockText(elapsed()))
    tick()
    if (phase !== 'playing') return
    const timer = setInterval(tick, 200)
    return () => clearInterval(timer)
  }, [elapsed, phase])
  return (
    <div className="time tnum" role="timer" aria-label={t('play.status.time')}>
      {text}
    </div>
  )
}
