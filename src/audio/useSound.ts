import { useEffect } from 'react'
import { useGameStore, useSettingsStore } from '../state/stores.ts'
import { soundEngine } from './soundEngine.ts'

const inBoard = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[role=grid]') !== null

/** 동작의 소리는 effect에서, 커서 이동음은 키와 누르기에서 낸다. App에서 한 번만 부른다. */
export function useSound(): void {
  useEffect(() => {
    const applySettings = (): void => {
      const { muted, volume } = useSettingsStore.getState().settings
      soundEngine.setVolume(volume)
      soundEngine.setMuted(muted)
    }
    applySettings()
    const stopSettings = useSettingsStore.subscribe(applySettings)

    const stopGame = useGameStore.subscribe((state, previous) => {
      const left = state.info?.id !== previous.info?.id
      if (left || (state.phase === 'paused' && previous.phase !== 'paused')) soundEngine.cancelAll()
      if (!left && state.effect && state.effect !== previous.effect) {
        soundEngine.play(state.effect.sound, state.effect.units.length)
      }
    })

    // 입력 하나가 끝난 뒤 앞뒤를 비교해, 커서만 옮겨 갔을 때 이동음을 낸다.
    // 숫자를 놓은 동작은 effect가 바뀌므로 소리가 겹치지 않는다.
    let before = useGameStore.getState()
    const compare = (): void => {
      const from = before
      setTimeout(() => {
        const now = useGameStore.getState()
        const moved = now.cursor !== from.cursor && now.info?.id === from.info?.id
        if (moved && now.effect === from.effect && now.phase === 'playing') soundEngine.play('move')
      })
    }
    const onKeyDown = (): void => {
      soundEngine.unlock()
      before = useGameStore.getState()
      compare()
    }
    let pressed = false
    const onPointerDown = (event: PointerEvent): void => {
      soundEngine.unlock()
      if (!inBoard(event.target)) return
      before = useGameStore.getState()
      // 숫자를 고정했으면 손을 뗄 때 숫자가 놓이므로 그때까지 기다린다.
      pressed = !!before.pin
      if (!pressed) compare()
    }
    const onPointerUp = (): void => {
      // 손가락으로 누르면 뗄 때부터 소리를 낼 수 있다.
      soundEngine.unlock()
      if (pressed) compare()
      pressed = false
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerUp, true)
      stopSettings()
      stopGame()
      soundEngine.cancelAll()
    }
  }, [])
}
