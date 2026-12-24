import '../../styles/guide.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { guideOf, TECHNIQUE_GUIDES, type TechniqueGuide } from '../../data/techniques.ts'
import { explainStep } from '../../engine/explain.ts'
import { type Drill, drillState } from '../../engine/practice.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { repository } from '../../state/stores.ts'
import type { PracticeSummary } from '../../storage/types.ts'
import { DIFFICULTIES, GRADE } from '../common/text.ts'
import { StepBoard } from './evidence.tsx'
import { PageTop } from '../common/PageTop.tsx'
import { RecommendLine } from './RecommendLine.tsx'

export function GuideView() {
  const technique = useNav(({ screen }) => (screen.name === 'guide' ? screen.technique : undefined))
  return technique ? <GuidePage key={technique} guide={guideOf(technique)} /> : <GuideList />
}

const GROUPS = [
  ...DIFFICULTIES.map((difficulty, i) => ({
    name: GRADE[difficulty].name,
    guides: TECHNIQUE_GUIDES.filter(({ tier, example }) => tier === i + 1 && !example.variant),
  })),
  { name: t('guide.killer'), guides: TECHNIQUE_GUIDES.filter(({ example }) => example.variant) },
]

function GuideList() {
  const go = useNav(state => state.go)
  const [practice, setPractice] = useState<PracticeSummary>([])
  useEffect(() => {
    // 연습 기록을 읽지 못해도 도감은 볼 수 있다.
    repository.getPracticeSummary().then(setPractice, () => {})
  }, [])

  return (
    <main className="forest sheet guide">
      <PageTop title={t('guide.title')} note={t('guide.note')} />
      <RecommendLine />
      <div className="guide-groups">
        {GROUPS.map(({ name, guides }, i) => (
          <section key={name} aria-labelledby={`guide-group-${i}`}>
            <h2 id={`guide-group-${i}`}>{name}</h2>
            <ul>
              {guides.map(({ code, name: title, summary }) => {
                const recent = practice.find(({ technique }) => technique === code)?.recent
                return (
                  <li key={code}>
                    <button onClick={() => go({ name: 'guide', technique: code })}>
                      <strong>{title}</strong>
                      {recent && (
                        <span className="guide-rate">
                          {t('guide.rate', { count: recent.total, hit: recent.hit })}
                        </span>
                      )}
                      <span className="guide-summary">{summary}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}

function GuidePage({ guide }: { guide: TechniqueGuide }) {
  const { code, name, english, tier, summary, how, lookFor, example } = guide
  const go = useNav(state => state.go)
  const back = useNav(state => state.back)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus({ preventScroll: true }), [])
  const fromList = back.at(-1)?.name === 'guide'
  const group = example.variant ? t('guide.killer') : GRADE[DIFFICULTIES[tier - 1]!].name

  return (
    <main className="forest sheet guide">
      <PageTop title={t('guide.title')}>
        {!fromList && (
          <button className="button quiet" onClick={() => go({ name: 'guide' })}>
            {t('guide.all')}
          </button>
        )}
      </PageTop>
      <article className="guide-page">
        <div className="guide-text">
          <p className="guide-tier">{english.toLowerCase() === name.toLowerCase()
              ? t('guide.kindOnly', { group })
              : t('guide.kind', { group, english })}</p>
          <h2 ref={title} tabIndex={-1}>
            {name}
          </h2>
          <p className="guide-lead">{summary}</p>
          <h3>{t('guide.why')}</h3>
          <p>{how}</p>
          <h3>{t('guide.lookFor')}</h3>
          <ul>
            {lookFor.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <Example name={name} drill={example} />
        {!example.variant && (
          <button
            className="button main"
            onClick={() => go({ name: 'practice', technique: code })}
          >
            {t('guide.practice')}
          </button>
        )}
      </article>
    </main>
  )
}

function Example({ name, drill }: { name: string; drill: Drill }) {
  const { state, step } = useMemo(() => {
    const state = drillState(drill)
    return { state, step: techniqueOf(drill.technique).find(state).next().value! }
  }, [drill])
  return (
    <figure className="guide-example">
      <StepBoard label={t('guide.example', { technique: name })} state={state} step={step} />
      <figcaption>{explainStep(step, state)}</figcaption>
    </figure>
  )
}
