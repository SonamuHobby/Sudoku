import { useLayoutEffect, useRef, useState } from 'react'
import { digitsFromMask } from '../../engine/bitmask.ts'
import { colOf, rowOf, type Rules } from '../../engine/topology.ts'
import type { Board } from '../../state/gameModel.ts'
import type { Effect } from '../../state/gameTypes.ts'
import { useReducedMotion } from '../../state/useReducedMotion.ts'
import type { BoardGeometry } from './boardGeometry.ts'

const UNIT_STEP = 32
const CLEAR_STEP = 28
const SWEEP_STEP = 60
const PULSE = 420
const FADE = 120
/** 메모 채우기처럼 한꺼번에 많이 바뀌면 하나씩 움직이지 않는다 */
const MAX_NOTES = 40

const NINE = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const ALL = Array.from({ length: 81 }, (_, cell) => cell)

const rowGap = (a: number, b: number): number => Math.abs(rowOf(a) - rowOf(b))
const colGap = (a: number, b: number): number => Math.abs(colOf(a) - colOf(b))
const distance = (a: number, b: number): number => Math.hypot(rowGap(a, b), colGap(a, b))

/** 물결이 칸마다 닿기까지 기다리는 시간(ms). 물결이 없는 동작이면 비어 있다. */
function waveOf(effect: Effect, rules: Rules): Map<number, number> {
  const { sound, cell: origin, units, swept } = effect
  if (sound === 'clear') {
    const start = swept.length * SWEEP_STEP
    return new Map(ALL.map(cell => [cell, Math.round(start + distance(cell, origin) * CLEAR_STEP)]))
  }
  const delays = new Map<number, number>()
  // 충돌한 동작에서는 다른 유닛이 완성됐어도 충돌만 알린다.
  if (sound !== 'unit') return delays
  for (const unit of units) {
    const cells = rules.units[unit]!
    for (const cell of cells) {
      // 행, 열, 대각선은 칸 수로, 박스는 맨해튼 거리로 잰다.
      const line = unit < 18 || unit > 26
      const [rows, cols] = [rowGap(cell, origin), colGap(cell, origin)]
      const delay = (line ? Math.max(rows, cols) : rows + cols) * UNIT_STEP
      delays.set(cell, Math.min(delay, delays.get(cell) ?? Infinity))
    }
  }
  return delays
}

/** 완주 연출이 끝나기까지 걸리는 시간(ms). 완주 화면으로 넘어가기 전에 기다릴 때 쓴다. */
export function clearDuration(effect: Effect, reduced: boolean): number {
  if (reduced) return FADE
  const farthest = Math.max(...ALL.map(cell => distance(cell, effect.cell)))
  return Math.round(effect.swept.length * SWEEP_STEP + farthest * CLEAR_STEP + PULSE)
}

interface Layer {
  id: number
  /** 늦게 시작하는 칸이 뒤에 온다 */
  wave: [cell: number, delay: number][]
  /** 방금 지운 메모. 사라지는 모습을 그린다 */
  ghosts: [cell: number, mask: number][]
}

interface Props {
  effect: Effect | null
  board: Board
  rules: Rules
  geometry: BoardGeometry
}

/**
 * 보드 위에 겹치는 연출. .board의 마지막 자식으로 그린다.
 * 물결은 덮개로 그리고, 숫자와 메모의 움직임은 이미 그려진 글자에 직접 준다.
 */
export function BoardEffects({ effect, board, rules, geometry }: Props) {
  const reduced = useReducedMotion()
  const overlay = useRef<HTMLDivElement>(null)
  // 일시정지에서 돌아오면 다시 만들어지므로, 처음 받은 effect는 이미 보여 준 것으로 친다.
  const seen = useRef(effect)
  const notes = useRef(board.notes)
  const [layers, setLayers] = useState<Layer[]>([])

  useLayoutEffect(() => {
    const before = notes.current
    notes.current = board.notes
    if (!effect || effect === seen.current) return
    seen.current = effect

    const grid = overlay.current!.parentElement!
    const spring = getComputedStyle(grid).getPropertyValue('--spring')
    const animate = (
      target: Element | null | undefined,
      frames: Keyframe[],
      options: KeyframeAnimationOptions,
    ): void => {
      if (reduced) target?.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: FADE })
      else target?.animate(frames, options)
    }
    const digitIn = (cell: number) => grid.querySelector(`[data-cell="${cell}"] .digit`)
    const { sound, cell, swept } = effect

    if (sound === 'conflict') {
      const frames = [0, -4, 4, -3, 3, 0].map(x => ({ transform: `translateX(${x}px)` }))
      animate(digitIn(cell), frames, { duration: 240, easing: 'ease-out' })
    }
    swept.forEach((target, i) =>
      animate(
        digitIn(target),
        [
          { transform: 'scale(0.76)', opacity: 0 },
          { opacity: 1, offset: 0.1 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 300, easing: spring, delay: i * SWEEP_STEP, fill: 'backwards' },
      ),
    )
    if (sound === 'place' || sound === 'unit') {
      // 이 숫자를 아홉 번째로 놓았을 때만 체크 아이콘이 있다.
      const key = `.pad button:nth-child(${board.values[cell]}) .icon`
      const check = grid.closest('.desk')?.querySelector(key)
      animate(check, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], {
        duration: 220,
        easing: spring,
      })
    }

    const ghosts: Layer['ghosts'] = []
    if (sound === 'note') {
      const added = ALL.flatMap(at =>
        digitsFromMask(board.notes[at]! & ~before[at]!).map(digit => [at, digit]),
      )
      const removed = ALL.flatMap((at): Layer['ghosts'] => {
        const mask = before[at]! & ~board.notes[at]!
        return mask ? [[at, mask]] : []
      })
      if (added.length + removed.length <= MAX_NOTES) {
        ghosts.push(...removed)
        for (const [at, digit] of added) {
          const mark = grid.querySelector(`[data-cell="${at}"] .notes > :nth-child(${digit})`)
          animate(mark, [{ transform: 'scale(0.6)' }, { transform: 'scale(1)' }], {
            duration: 110,
            easing: 'ease-out',
          })
        }
      }
    }
    const wave = [...waveOf(effect, rules)].sort((a, b) => a[1] - b[1])
    if (wave.length || ghosts.length) {
      setLayers(old => [...old, { id: effect.id, wave, ghosts }])
    }
  })

  const boxOf = (cell: number) => ({
    left: geometry.starts[colOf(cell)],
    top: geometry.starts[rowOf(cell)],
    width: geometry.cell,
    height: geometry.cell,
  })
  return (
    <div className="board-effects" ref={overlay} aria-hidden="true">
      {layers.map(({ id, wave, ghosts }) => (
        <div
          key={id}
          onAnimationEnd={event => {
            // 가장 늦게 시작한 마지막 칸이 끝나면 치운다. 다음 동작의 물결은 그대로 흐른다.
            if (event.target !== event.currentTarget.lastElementChild) return
            setLayers(old => old.filter(layer => layer.id !== id))
          }}
        >
          {ghosts.map(([cell, mask]) => (
            <div key={cell} className="note-ghost" style={boxOf(cell)}>
              <span className="notes">
                {NINE.map(digit => (
                  <span key={digit}>{digitsFromMask(mask).includes(digit) && digit}</span>
                ))}
              </span>
            </div>
          ))}
          {wave.map(([cell, delay]) => (
            <i
              key={cell}
              className="ripple"
              style={{ ...boxOf(cell), animationDelay: `${delay}ms` }}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
