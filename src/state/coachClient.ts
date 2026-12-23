import type { CoachApi } from '../engine/coachTypes.ts'
import { WorkerClient } from './workerClient.ts'

const client = new WorkerClient(
  () => new Worker(new URL('../engine/sudoku.worker.ts', import.meta.url), { type: 'module' }),
)

/** 힌트와 설명을 대화형 Worker에 묻는다. 증명은 Worker 안에만 있다. */
export const coach: CoachApi = {
  open: board => client.call('open', board),
  show: (hintId, stage) => client.call('show', hintId, stage),
  attempt: (hintId, board, targets) => client.call('attempt', hintId, board, targets),
  apply: (hintId, board) => client.call('apply', hintId, board),
  explain: (board, cell, digit) => client.call('explain', board, cell, digit),
}
