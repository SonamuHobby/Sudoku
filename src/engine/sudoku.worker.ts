import type { CoachApi } from './coachTypes.ts'
import { serveWorker } from './serveWorker.ts'

serveWorker(async () => {
  const { Coach } = await import('./coach.ts')
  const coach = new Coach()
  return {
    open: coach.open.bind(coach),
    show: coach.show.bind(coach),
    attempt: coach.attempt.bind(coach),
    apply: coach.apply.bind(coach),
    explain: coach.explain.bind(coach),
  } satisfies CoachApi
})
