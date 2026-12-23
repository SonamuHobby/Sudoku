export const TAU = Math.PI * 2

/** 각도(12시에서 시계 방향)마다 반지름을 정해 SVG 경로로 만든다. */
export function ringPath(
  radius: (angle: number) => number,
  points = 240,
  from = 0,
  to = TAU,
): string {
  let d = ''
  for (let i = 0; i <= points; i++) {
    const angle = from + ((to - from) * i) / points
    const r = radius(angle)
    d += `${i ? 'L' : 'M'}${(r * Math.sin(angle)).toFixed(1)} ${(-r * Math.cos(angle)).toFixed(1)}`
  }
  return d
}

/** 굴곡값 사이를 부드럽게 잇는다. 처음과 끝도 이어진다. */
export function shapeAt(shape: readonly number[], angle: number): number {
  const n = shape.length
  if (!n) return 0
  const x = ((((angle / TAU) % 1) + 1) % 1) * n
  const i = Math.floor(x)
  const t = x - i
  const s = t * t * (3 - 2 * t)
  return shape[i % n]! * (1 - s) + shape[(i + 1) % n]! * s
}

/** 이웃한 값을 평균 내 size개로 줄인다. 작은 그림에서 결이 톱니처럼 보이지 않게 한다. */
export function coarsen(shape: readonly number[], size: number): number[] {
  if (shape.length <= size) return [...shape]
  return Array.from({ length: size }, (_, i) => {
    const part = shape.slice(
      Math.floor((i * shape.length) / size),
      Math.floor(((i + 1) * shape.length) / size),
    )
    return part.reduce((sum, x) => sum + x, 0) / part.length
  })
}
