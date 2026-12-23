import { describe, expect, it } from 'vitest'
import { DRILLS } from '../../src/data/drills.ts'
import { TECHNIQUE_GUIDES, guideOf } from '../../src/data/techniques.ts'
import { TRAIL } from '../../src/data/trail.ts'
import { digitToBit, popcount9 } from '../../src/engine/bitmask.ts'
import { legalCandidates } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { nextStep } from '../../src/engine/logicalSolver.ts'
import { type Drill, drillState, judgeDrill } from '../../src/engine/practice.ts'
import { TECHNIQUES, techniqueOf } from '../../src/engine/techniques/index.ts'
import type { TechniqueCode } from '../../src/engine/types.ts'

const LESSONS = TRAIL.map(({ technique, lesson }) => ({ technique, lesson }))
const ALL: readonly Drill[] = [...DRILLS, ...LESSONS.map(({ lesson }) => lesson)]
const of = (code: TechniqueCode) => DRILLS.filter(drill => drill.technique === code)
const stepsOf = (drill: Drill) => [...techniqueOf(drill.technique).find(drillState(drill))]

describe('연습 문제', () => {
  it('기법 15개에 여섯 개 이상씩 있고, 번호와 보드가 겹치지 않는다', () => {
    for (const { code } of TECHNIQUES) expect(of(code).length, code).toBeGreaterThanOrEqual(6)
    const known = TECHNIQUES.map(({ code }) => code)
    expect(DRILLS.filter(({ technique }) => !known.includes(technique))).toEqual([])
    expect(new Set(ALL.map(({ id }) => id)).size).toBe(ALL.length)
    expect(new Set(ALL.map(({ values }) => values)).size).toBe(ALL.length)
    for (const { technique, lesson } of LESSONS) {
      expect(lesson).toMatchObject({ id: `t1:${technique}:lesson`, technique })
    }
  })

  it.each(ALL)('$id: 해가 하나이고, 기법이 성립하며, 정답을 지우지 않는다', drill => {
    const { values, cands } = drillState(drill)
    const exact = solveExact(values)
    if (exact.status !== 'unique') throw new Error(exact.status)
    const legal = legalCandidates(values)
    cands.forEach((mask, cell) => {
      // 규칙으로 불가능한 후보가 남아 있거나 정답이 이미 지워져 있으면 안 된다.
      expect(mask & ~legal[cell]!).toBe(0)
      if (!values[cell]) expect(mask & digitToBit(exact.solution[cell]!)).toBeTruthy()
    })

    const steps = stepsOf(drill)
    expect(steps.length).toBeGreaterThan(0)
    for (const { place, eliminations } of steps) {
      expect(place || eliminations.length).toBeTruthy()
      if (place) expect(exact.solution[place.cell]).toBe(place.digit)
      for (const { cell, mask } of eliminations) {
        expect(mask & digitToBit(exact.solution[cell]!)).toBe(0)
      }
    }
  })

  it('답이 하나뿐이고, 더 쉬운 기법으로는 아무것도 할 수 없는 상태다', () => {
    for (const drill of ALL) {
      expect(stepsOf(drill), drill.id).toHaveLength(1)
      expect(nextStep(drillState(drill))!.technique, drill.id).toBe(drill.technique)
    }
  })

  it('근거의 내용을 그대로 답하면 정답으로 채점된다', () => {
    for (const drill of ALL) {
      const [step] = stepsOf(drill)
      expect(judgeDrill(drill, step!.place ?? step!.eliminations).status, drill.id).toBe('correct')
    }
  })

  it('기법마다 모양과 숫자가 섞여 있다', () => {
    for (const { code } of TECHNIQUES) {
      const steps = of(code).map(drill => stepsOf(drill)[0]!)
      const digits = steps.reduce((mask, step) => mask | step.digits, 0)
      expect(popcount9(digits), code).toBeGreaterThanOrEqual(6)
      const kinds = new Set(steps.map(({ units }) => units.map(u => Math.floor(u / 9)).join('')))
      // 박스 한 종류뿐이거나 유닛이 근거가 아닌 기법은 뺀다.
      const single: TechniqueCode[] = [
        'HIDDEN_SINGLE_BOX',
        'NAKED_SINGLE',
        'XY_WING',
        'SIMPLE_COLORING',
      ]
      if (!single.includes(code)) expect(kinds.size, code).toBeGreaterThanOrEqual(2)
    }
  })

  it('숲길과 연습 데이터는 합쳐서 200KB를 넘지 않는다', () => {
    const size = JSON.stringify([DRILLS, TRAIL]).length
    expect(size).toBeLessThan(200_000)
  })
})

describe('기법 도감', () => {
  it('기법 17개가 쉬운 것부터 있고, 이름과 등급이 검출기와 같다', () => {
    const killer: TechniqueCode[] = ['CAGE_SUM', 'CAGE_45']
    expect(TECHNIQUE_GUIDES.map(({ code }) => code)).toEqual([
      ...TECHNIQUES.map(({ code }) => code),
      ...killer,
    ])
    for (const guide of TECHNIQUE_GUIDES) {
      const { name, tier } = techniqueOf(guide.code)
      expect(guide).toMatchObject({ name, tier })
      expect(guideOf(guide.code)).toBe(guide)
      expect(guide.example.technique).toBe(guide.code)
      expect(!!guide.example.variant).toBe(killer.includes(guide.code))
    }
  })

  it('킬러 기법의 예시는 내장 문제에서 그 기법이 처음 필요한 순간이고 답과 맞는다', () => {
    for (const code of ['CAGE_SUM', 'CAGE_45'] as const) {
      const { example } = guideOf(code)
      const state = drillState(example)
      const answer = solveExact(state.values, undefined, state.rules)
      if (answer.status !== 'unique') throw new Error(`${code}: 해가 하나가 아니다`)
      const step = nextStep(state)!
      expect(step.technique).toBe(code)
      if (step.place) expect(answer.solution[step.place.cell]).toBe(step.place.digit)
      for (const { cell, mask } of step.eliminations) {
        expect(mask & digitToBit(answer.solution[cell]!), `${code} ${cell}`).toBe(0)
      }
    }
  })

  it('요약은 한 문장, 원리는 두 문장에서 네 문장, 요령은 하나에서 세 개다', () => {
    const sentences = (text: string): number => text.split(/(?<=다\.)\s*/).filter(Boolean).length
    for (const { code, summary, how, lookFor } of TECHNIQUE_GUIDES) {
      expect(sentences(summary), code).toBe(1)
      expect(sentences(how), code).toBeGreaterThanOrEqual(2)
      expect(sentences(how), code).toBeLessThanOrEqual(4)
      expect(lookFor.length, code).toBeGreaterThanOrEqual(1)
      expect(lookFor.length, code).toBeLessThanOrEqual(3)
      for (const text of [summary, how, ...lookFor]) expect(text, code).toMatch(/다\.$/)
    }
  })
})
