// 첫 화면의 나무. 게임의 나이테(src/components/rings)와 같은 방식으로 한 판을 한 줄로 그린다. 판의 모양은 예시다.
const TAU = Math.PI * 2
const POINTS = 240
const CORE = 14
const MAX_RADIUS = 430
const NS = 'http://www.w3.org/2000/svg'

let seed = 20261224
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const games = Array.from({ length: 80 }, () => ({
  width: 4.6 + random() * 3.8,
  hinted: random() < 0.3,
  shape: Array.from({ length: 14 }, () => random() * 0.9),
}))

const bendAt = (shape, angle) => {
  const x = (angle / TAU) * shape.length
  const i = Math.floor(x)
  const t = x - i
  const s = t * t * (3 - 2 * t)
  return shape[i % shape.length] * (1 - s) + shape[(i + 1) % shape.length] * s
}

const pathOf = radii => {
  let d = ''
  for (let k = 0; k <= POINTS; k++) {
    const a = (k / POINTS) * TAU
    d += `${k ? 'L' : 'M'}${(radii[k] * Math.sin(a)).toFixed(1)} ${(-radii[k] * Math.cos(a)).toFixed(1)}`
  }
  return d
}

function add(svg, attributes) {
  const path = document.createElementNS(NS, 'path')
  for (const [name, value] of Object.entries(attributes)) path.setAttribute(name, value)
  svg.append(path)
}

function draw(svg, count) {
  const shown = games.slice(0, count)
  const total = shown.reduce((sum, game) => sum + game.width, 0)
  const scale = Math.min(2.4, (MAX_RADIUS - CORE) / total)
  const edge = new Array(POINTS + 1).fill(CORE)
  const lines = shown.map(({ width, shape }) => {
    for (let k = 0; k <= POINTS; k++) {
      const angle = (k / POINTS) * TAU
      edge[k] += width * scale * (1 + 0.42 * bendAt(shape, angle) + 0.12 * Math.sin(angle + 1))
    }
    return [...edge]
  })
  const shrink = Math.min(1, MAX_RADIUS / Math.max(...edge))
  const last = edge.map(radius => radius * shrink)
  const rough = Math.min(1, (Math.max(...last) / MAX_RADIUS) * 2)
  const bark = last.map((radius, k) => {
    const a = (k / POINTS) * TAU
    const bumps = 2.2 * Math.sin(a * 9 + 1) + 1.6 * Math.sin(a * 17) + Math.sin(a * 37)
    return radius + 9 + 6 * rough + rough * bumps
  })
  svg.replaceChildren()
  add(svg, { d: pathOf(bark), fill: 'var(--bark)' })
  add(svg, { d: pathOf(last.map(radius => radius + 4)), fill: 'var(--wood)' })
  lines.forEach((line, i) =>
    add(svg, {
      d: pathOf(line.map(radius => radius * shrink)),
      stroke: 'var(--grain)',
      'stroke-width': shown[i].hinted ? 1.1 : 2.1,
      'stroke-opacity': shown[i].hinted ? 0.42 : 0.88,
    }),
  )
}

const still = matchMedia('(prefers-reduced-motion: reduce)').matches

const box = document.querySelector('.tree')
if (box) {
  const input = document.querySelector('#games')
  const count = document.querySelector('#count')
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '-450 -450 900 900')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('aria-hidden', 'true')
  const show = value => {
    draw(svg, value)
    count.textContent = value
    input.value = value
  }
  const goal = Number(input.value)
  let touched = false
  input.addEventListener('input', () => {
    touched = true
    show(Number(input.value))
  })
  show(still ? goal : 12)
  box.replaceChildren(svg)
  if (!still) {
    const from = performance.now()
    const step = now => {
      if (touched) return
      const t = Math.min(1, (now - from) / 1800)
      const value = Math.round(12 + (goal - 12) * (1 - (1 - t) ** 3))
      if (value !== Number(input.value)) show(value)
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
}

const seen = new IntersectionObserver(
  entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('in')
      seen.unobserve(entry.target)
    }
  },
  { rootMargin: '0px 0px -8% 0px' },
)
document.querySelectorAll('.rise').forEach(element => seen.observe(element))
