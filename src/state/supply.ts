import type { Weighed } from '../engine/generateNear.ts'
import type { Generated } from '../engine/generator.ts'
import { PuzzleSupply } from './puzzleSupply.ts'
import { repository } from './stores.ts'
import { WorkerClient } from './workerClient.ts'

const client = new WorkerClient(
  () => new Worker(new URL('../engine/generator.worker.ts', import.meta.url), { type: 'module' }),
)

export const supply = new PuzzleSupply({
  repository,
  generate: seed => client.call<Generated>('generate', seed),
  generateNear: (seeds, wanted) =>
    client.call<Weighed | null>('generateNear', seeds, wanted),
  stop: () => client.terminate(),
  newNonce: () => {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    return Array.from(bytes, byte => (byte % 36).toString(36)).join('')
  },
  isHidden: () => document.hidden,
})
