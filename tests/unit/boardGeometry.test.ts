import { describe, expect, it } from 'vitest'
import {
  boardGeometry,
  candidateAt,
  cellAt,
  noteCenter,
} from '../../src/components/play/boardGeometry.ts'

const KINDS = ['classic', 'diagonal', 'killer'] as const
const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9]

describe('보드 좌표', () => {
  it.each(KINDS)('%s: 메모의 가운데를 누르면 바로 그 숫자다', kind => {
    for (const [width, dpr] of [
      [370, 3],
      [382, 1.5],
      [768, 1],
      [1100, 2],
    ] as const) {
      const geometry = boardGeometry(width, 16, dpr)
      for (let cell = 0; cell < 81; cell++) {
        for (const digit of DIGITS) {
          const point = noteCenter(geometry, kind, cell, digit)
          expect(cellAt(geometry, ...point)).toBe(cell)
          expect(candidateAt(geometry, kind, cell, ...point)).toBe(digit)
        }
      }
    }
  })

  it('메모 바깥을 눌러도 1~9 가운데 가장 가까운 숫자다', () => {
    const geometry = boardGeometry(768, 16, 1)
    const start = geometry.starts[0]!
    expect(candidateAt(geometry, 'killer', 0, start, start)).toBe(1)
    const end = start + geometry.cell
    expect(candidateAt(geometry, 'killer', 0, end, end)).toBe(9)
  })
})
