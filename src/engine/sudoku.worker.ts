import { Coach } from './coach.ts'
import type { CoachApi } from './coachTypes.ts'
import { serveWorker } from './serveWorker.ts'

const coach = new Coach()
serveWorker({
  open: coach.open.bind(coach),
  show: coach.show.bind(coach),
  attempt: coach.attempt.bind(coach),
  apply: coach.apply.bind(coach),
  explain: coach.explain.bind(coach),
} satisfies CoachApi)
