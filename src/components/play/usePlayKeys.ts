import { useEffect } from 'react'
import { useGameStore } from '../../state/stores.ts'

const MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  KeyW: [-1, 0],
  KeyS: [1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
}

function digitOf(event: KeyboardEvent): { digit: number; invert: boolean } | null {
  const match = /^(Digit|Numpad)([1-9])$/.exec(event.code)
  if (!match) return null
  const digit = Number(match[2])
  if (match[1] === 'Numpad' && event.key !== match[2] && event.key !== 'Process') {
    // Windows는 NumLock이 켜진 채 Shift를 누르면 shiftKey 없이 Home, ArrowUp 등을 보낸다.
    // NumLock이 꺼져 있으면 정말로 이동 키다.
    return event.getModifierState('NumLock') ? { digit, invert: true } : null
  }
  return { digit, invert: event.shiftKey }
}

const boardFocused = (target: EventTarget | null): boolean =>
  target === document.body || (target instanceof Element && target.closest('[role=grid]') !== null)

const typing = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('input, textarea, select') !== null

/** 처리한 키면 true. 한글 입력 상태에서도 같은 자리의 키로 동작하도록 code를 본다. */
function handle(event: KeyboardEvent): boolean {
  const game = useGameStore.getState()
  const { code, key, shiftKey, repeat } = event
  const command = event.ctrlKey || event.metaKey

  if (typing(event.target)) return false
  if (!command && (code === 'KeyP' || code === 'Escape')) {
    if (repeat) return true
    if (game.phase === 'paused') game.resume()
    else if (code === 'Escape' && (game.hint || game.explain || game.wand || game.note)) game.closeHint()
    else if (code === 'Escape' && game.multi.length) game.clearSelection()
    else if (code === 'Escape' && game.pin !== null) game.togglePin()
    else game.pause('user')
    return true
  }
  // 3단계에서 계속 눌러도 적용되지 않는다. 적용은 단추로만 한다.
  if (!command && code === 'KeyH' && game.phase === 'playing') {
    if (!repeat) void game.requestHint()
    return true
  }
  // 한 번 누르면 다음 수를 보여 주고, 한 번 더 누르면 둔다. F6은 이전 프로그램에서 쓰던 키다.
  if (!command && (code === 'KeyF' || code === 'F6') && game.phase === 'playing') {
    if (!repeat) void game.useWand()
    return true
  }
  if (game.phase !== 'playing' || !boardFocused(event.target)) return false

  if (command) {
    if (code === 'KeyZ') (shiftKey ? game.redo : game.undo)()
    else if (code === 'KeyY') game.redo()
    else return false
    return true
  }

  const digit = digitOf(event)
  if (digit) {
    if (!repeat) game.inputDigit(digit.digit, digit.invert)
    return true
  }
  const move = MOVES[key] ?? MOVES[code]
  if (move) {
    game.moveCursor(move[0], move[1], shiftKey)
    return true
  }
  if (code === 'KeyN' || code === 'KeyM' || code === 'Space') {
    if (!repeat) game.toggleMemo()
    return true
  }
  if (key === 'Backspace' || key === 'Delete' || code === 'Digit0' || key === '0') {
    if (!repeat) game.erase()
    return true
  }
  if (key === 'Enter') {
    if (repeat) return true
    if (game.hint?.picks) void game.submitChallenge()
    else if (game.wand) void game.useWand()
    else game.applyPin()
    return true
  }
  return false
}

export function usePlayKeys(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return
      if (document.querySelector('dialog[open]')) return
      if (handle(event)) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
