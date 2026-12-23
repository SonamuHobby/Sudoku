import { generateFromSeed } from './generateFromSeed.ts'
import { serveWorker } from './serveWorker.ts'

serveWorker({ generate: generateFromSeed })
