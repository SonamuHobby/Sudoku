import '../../styles/guide.css'
import '../../styles/practice.css'
import { useEffect, useRef, useState } from 'react'
import { DRILLS } from '../../data/drills.ts'
import { guideOf } from '../../data/techniques.ts'
import { TRAIL } from '../../data/trail.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { TechniqueCode } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { repository, useGameStore } from '../../state/stores.ts'
import type { PracticeAttempt } from '../../storage/types.ts'
import { PageTop } from '../common/PageTop.tsx'
import { RecommendLine } from '../guide/RecommendLine.tsx'
import { Question } from './Question.tsx'

const now = (): string => new Date().toISOString()

export function PracticeView() {
  const screen = useNav(state => state.screen)
  if (screen.name !== 'practice') return null
  const { technique, lesson } = screen
  return lesson ? (
    <Lesson key={technique} technique={technique} />
  ) : (
    <Practice key={technique} technique={technique} />
  )
}

/** 첫 시도의 결과를 저장한다. 실패한 것은 다음 문제를 저장할 때 다시 보낸다. */
function useAttempts(technique: TechniqueCode) {
  const waiting = useRef<PracticeAttempt[]>([])
  const [failed, setFailed] = useState(false)
  const save = async (drillId: string, firstTry: boolean, assisted: boolean): Promise<void> => {
    const id = crypto.randomUUID()
    waiting.current.push({ id, technique, drillId, firstTry, assisted, completedAt: now() })
    try {
      for (const attempt of [...waiting.current]) {
        await repository.recordPractice(attempt)
        waiting.current = waiting.current.filter(one => one.id !== attempt.id)
      }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return { save, failed }
}

/** 숲길의 한 수 배우기. 설명을 읽고 한 문제를 맞히면 마친다. */
function Lesson({ technique }: { technique: TechniqueCode }) {
  const { lesson } = TRAIL.find(one => one.technique === technique)!
  const goBack = useNav(state => state.goBack)
  const attempts = useAttempts(technique)
  const [failed, setFailed] = useState(false)
  const finish = async (): Promise<void> => {
    try {
      await repository.completeLesson(technique, now())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <main className="forest sheet practice">
      <PageTop title={t('practice.lesson')} />
      <Question
        drill={lesson}
        intro={guideOf(technique).how}
        mustSolve
        onFirstCheck={(firstTry, assisted) => void attempts.save(lesson.id, firstTry, assisted)}
        onCorrect={() => void finish()}
        next={{ label: t('practice.toTrail'), onClick: goBack }}
      />
      {failed && (
        <div className="practice-note" role="alert">
          <p>{t('practice.lessonUnsaved')}</p>
          <button className="button sub" onClick={() => void finish()}>
            {t('practice.saveAgain')}
          </button>
        </div>
      )}
    </main>
  )
}

/** 한 기법을 열 문제 이어서 푼다. 언제 그만두어도 그때까지의 결과는 남는다. */
function Practice({ technique }: { technique: TechniqueCode }) {
  const drills = DRILLS.filter(drill => drill.technique === technique)
  const attempts = useAttempts(technique)
  const [start, setStart] = useState<number | null>(null)
  const [index, setIndex] = useState(0)
  const [hits, setHits] = useState(0)

  useEffect(() => {
    // 지난번에 멈춘 다음 문제부터 이어 간다. 기록을 읽지 못하면 첫 문제부터 푼다.
    repository.getPracticeSummary().then(
      all => setStart(all.find(one => one.technique === technique)?.total ?? 0),
      () => setStart(0),
    )
  }, [technique])
  if (start === null) return <main className="forest sheet practice" aria-busy="true" />

  const drill = drills[(start + index) % drills.length]!
  const last = index === drills.length - 1
  if (index === drills.length) {
    return (
      <Finished
        technique={technique}
        total={drills.length}
        hits={hits}
        onAgain={() => {
          setIndex(0)
          setHits(0)
        }}
      />
    )
  }
  return (
    <main className="forest sheet practice">
      <PageTop
        title={t('practice.title')}
        note={t('practice.progress', { total: drills.length, n: index + 1 })}
      />
      <Question
        key={index}
        drill={drill}
        onFirstCheck={(firstTry, assisted) => {
          if (firstTry && !assisted) setHits(hits + 1)
          void attempts.save(drill.id, firstTry, assisted)
        }}
        onCorrect={() => {}}
        next={{
          label: t(last ? 'practice.finish' : 'practice.nextDrill'),
          onClick: () => setIndex(index + 1),
        }}
      />
      {attempts.failed && (
        <p className="practice-note" role="alert">
          {t('practice.unsaved')}
        </p>
      )}
    </main>
  )
}

interface FinishedProps {
  technique: TechniqueCode
  total: number
  hits: number
  onAgain(): void
}

function Finished({ technique, total, hits, onAgain }: FinishedProps) {
  const reset = useNav(state => state.reset)
  const playing = useGameStore(({ info, phase }) => info !== null && phase !== 'completed')
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <main className="forest sheet practice">
      <PageTop title={t('practice.title')} />
      <section className="practice-end">
        <h2 ref={title} tabIndex={-1}>
          {t('practice.finished', { technique: techniqueOf(technique).name, count: total })}
        </h2>
        <p>{hits ? t('practice.hits', { count: hits }) : t('practice.noHits')}</p>
        <RecommendLine current={technique} />
        <div className="bench-actions">
          {playing && (
            <button className="button main" onClick={reset}>
              {t('practice.resume')}
            </button>
          )}
          <button className={playing ? 'button sub' : 'button main'} onClick={onAgain}>
            {t('practice.again')}
          </button>
        </div>
      </section>
    </main>
  )
}
