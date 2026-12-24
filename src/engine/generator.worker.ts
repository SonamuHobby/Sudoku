import { generateFromSeed } from './generateFromSeed.ts'
import { generateNear } from './generateNear.ts'
import { serveWorker } from './serveWorker.ts'

serveWorker({ generate: generateFromSeed, generateNear })
