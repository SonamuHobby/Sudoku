import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from '@playwright/test'

/**
 * 홈페이지에 넣는 게임 사진을 언어마다 찍는다. 개발 서버와 홈페이지를 켜 둔 채로 부른다.
 * node scripts/siteShots.ts http://localhost:5173 http://127.0.0.1:8787 en ja
 */
const [game, site, ...languages] = process.argv.slice(2) as [string, string, ...string[]]
type Stores = typeof import('../src/state/stores.ts')
type Start = typeof import('../src/state/startGame.ts')
type Solver = typeof import('../src/engine/logicalSolver.ts')
type Exact = typeof import('../src/engine/exactSolver.ts')
type Board = typeof import('../src/engine/board.ts')

const browser = await chromium.launch()

/** 화면을 그 형식의 사진으로 바꾼다. 브라우저가 찍는 형식은 png와 jpeg뿐이다. */
async function save(page: Page, path: string, height: number): Promise<void> {
  const { width } = page.viewportSize()!
  const png = await page.screenshot({ clip: { x: 0, y: 0, width, height } })
  const data = await page.evaluate(async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', 0.86)
  }, `data:image/png;base64,${png.toString('base64')}`)
  writeFileSync(path, Buffer.from(data.split(',')[1]!, 'base64'))
}

for (const language of languages) {
  const folder = `site/assets/img/${language}`
  mkdirSync(folder, { recursive: true })
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1.25 })
  await context.addInitScript(id => localStorage.setItem('language', id), language)
  const page = await context.newPage()
  await page.clock.install()
  await page.goto(game)
  await page.locator('h1').first().waitFor()

  /** 쉬운 수부터 놓는다. 후보를 지워야 하는 곳마다 minutes분씩 머물고, leave칸은 남긴다. */
  const solve = async (difficulty: 'medium' | 'expert', minutes: number, leave: number): Promise<void> => {
    const answers = await page.evaluate(async level => {
      const start = (await import(/* @vite-ignore */ '/src/state/startGame.ts' as string)) as Start
      const { useGameStore } = (await import(/* @vite-ignore */ '/src/state/stores.ts' as string)) as Stores
      const { createState, nextStep } = (await import(/* @vite-ignore */ '/src/engine/logicalSolver.ts' as string)) as Solver
      const { solveExact } = (await import(/* @vite-ignore */ '/src/engine/exactSolver.ts' as string)) as Exact
      const { legalCandidates } = (await import(/* @vite-ignore */ '/src/engine/board.ts' as string)) as Board
      // 앞에서 찍은 판이 있으면 그 판을 대신한다.
      await start.startClassic(level, useGameStore.getState().info?.id)
      const givens = [...useGameStore.getState().board.values]
      const exact = solveExact(givens)
      if (exact.status !== 'unique') throw new Error('유일해가 아닙니다')
      const state = createState(givens)
      const found: { cell: number; digit: number; stuck: boolean }[] = []
      while (state.values.includes(0)) {
        const place = nextStep(state)!.place
        const cell = place?.cell ?? state.values.indexOf(0)
        state.values[cell] = exact.solution[cell]!
        state.cands = legalCandidates(state.values)
        found.push({ cell, digit: exact.solution[cell]!, stuck: !place })
      }
      return found
    }, difficulty)
    let waits = 0
    for (const { cell, digit, stuck } of leave ? answers.slice(0, -leave) : answers) {
      await page.clock.runFor(stuck && waits++ < 2 ? minutes * 60_000 : 4000)
      await page.evaluate(
        async ([at, value]) => {
          const { useGameStore } = (await import(/* @vite-ignore */ '/src/state/stores.ts' as string)) as Stores
          useGameStore.getState().putDigit(at!, value!)
          useGameStore.getState().setCursor(at!)
        },
        [cell, digit],
      )
    }
  }

  await solve('medium', 0, 36)
  await page.evaluate(async () => {
    const { useGameStore } = (await import(/* @vite-ignore */ '/src/state/stores.ts' as string)) as Stores
    useGameStore.getState().fillNotes()
    await useGameStore.getState().requestHint()
    await useGameStore.getState().requestHint()
  })
  await page.clock.runFor(3000)
  await save(page, `${folder}/hint.webp`, 860)

  await solve('expert', 2, 0)
  // 나이테가 자라는 움직임은 멈춰 둔 시계가 아니라 실제 시간으로 흐른다.
  for (let i = 0; i < 12; i++) {
    await page.clock.runFor(1000)
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  await save(page, `${folder}/result.webp`, 696)
  await context.close()

  // 링크를 나눌 때 보이는 그림은 그 언어의 홈페이지 첫 화면이다.
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
  await card.goto(`${site}/${language}/`)
  await card.addStyleTag({ content: '.bar, .grow, .hero .button { display: none !important } .hero-text { padding-top: 56px !important }' })
  await card.waitForTimeout(500)
  await card.screenshot({ path: `${folder}/og.jpg`, type: 'jpeg', quality: 86 })
  await card.close()
}
await browser.close()
