import { serveWorker } from '../engine/serveWorker.ts'
import { IndexedDbRepository } from './indexedDbRepository.ts'
import { SyncRecords } from './syncRecords.ts'

const records = new SyncRecords(new IndexedDbRepository())
serveWorker({
  pack: records.pack.bind(records),
  preview: records.preview.bind(records),
  merge: records.merge.bind(records),
})
