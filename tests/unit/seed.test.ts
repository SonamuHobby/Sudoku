import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { formatGrid, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { generateFromSeed } from '../../src/engine/generateFromSeed.ts'
import { createRandom, shuffle } from '../../src/engine/prng.ts'
import {
  challengeMode,
  dailyDifficulty,
  dailySeed,
  freeSeed,
  parseSeed,
  periodEnd,
  periodStart,
  TRACKS,
} from '../../src/engine/seed.ts'

const MAIN = 'v1:daily:classic:2026-12-23:standard:hard'

/** 배포한 뒤에는 바꾸지 않는다. 값이 달라지면 생성 버전을 올려야 한다. [시드, 초기값, 해답, 옹이 수] */
const FIXED: readonly (readonly [string, string, string, number])[] = [
  [
    MAIN,
    '010009600000506084040380009000030900100000002004050000500073010230405000001600020',
    '812749635397526184645381279726834951153967842984152367569273418238415796471698523',
    1,
  ],
  [
    'v1:daily:classic:2026-12-23:easy:easy',
    '070050641451070008020314000000000063800503009310000000000632050200040716546090030',
    '973258641451976328628314597795481263864523179312769485187632954239845716546197832',
    0,
  ],
  [
    'v1:daily:classic:2026-12-20:week:expert',
    '900100500060000800400008002800605000020907010000203009600800005009000020007002003',
    '978126534265374891431598762893615247526947318714283659642839175389751426157462983',
    3,
  ],
  [
    'v1:daily:classic:2026-12-01:month:master',
    '010200000000040078004100290200003014001000700580700002078001400150030000000008060',
    '715289346692345178834167295267593814341826759589714632978651423156432987423978561',
    2,
  ],
  [
    'v1:daily:classic:2026-12-28:standard:medium',
    '370000000600037000019208070000750096001000400960043000020306750000820001000000029',
    '375914862682537914419268573843752196251689437967143285124396758796825341538471629',
    0,
  ],
  [
    'v1:daily:classic:2026-12-26:standard:expert',
    '602000089100800000080000400008093201040000060209780300003000050000009004420000803',
    '632574189194862537785931426568493271347215968219786345973148652856329714421657893',
    2,
  ],
  [
    'v1:daily:classic:2027-01-01:standard:hard',
    '800001500054006020903000401000003600040000030002500000208000104030100850001800002',
    '827341596154986723963257481789423615645719238312568947298635174436172859571894362',
    1,
  ],
  [
    'v1:daily:classic:2028-02-29:standard:medium',
    '008905002000000060000120709070590010004301900050048020702019000090000000800207600',
    '618975432927483165435126789376592814284361957159748326762819543591634278843257691',
    0,
  ],
  [
    'v1:free:classic:easy:pine1',
    '070025840008060905060000071009530060850000019030089500580000090704050100093470050',
    '971325846248761935365894271419532768852647319637189524586213497724956183193478652',
    0,
  ],
  [
    'v1:free:classic:medium:pine1',
    '029340100478600000031007009000034000006000200000160000200400970000003625005078310',
    '629345187478691532531827469182534796356789241794162853213456978847913625965278314',
    0,
  ],
  [
    'v1:free:classic:expert:pine1',
    '900040803000002090070850100000000470600701008029000000003078010060200000807030009',
    '915647823486312795372859146138965472654721938729483561293578614561294387847136259',
    2,
  ],
  [
    'v1:free:classic:master:pine1',
    '009000000800030501002008903040000005005106700600000090106800300304050008000000100',
    '539217486867439521412568973743982615985146732621375894176824359394751268258693147',
    2,
  ],
]

/** 다른 스레드에서 같은 시드를 times번 만들어 초기값을 모은다 */
const again = (times: number): Promise<string[]> =>
  new Promise((resolve, reject) => {
    const code = `
      const { parentPort, workerData } = require('node:worker_threads')
      import(workerData.module).then(({ generateFromSeed }) => {
        const make = () => generateFromSeed(workerData.seed).puzzle.givens
        parentPort.postMessage(Array.from({ length: workerData.times }, make))
      })`
    const module = new URL('../../src/engine/generateFromSeed.ts', import.meta.url).href
    const worker = new Worker(code, { eval: true, workerData: { module, seed: MAIN, times } })
    worker.once('message', resolve)
    worker.once('error', reject)
  })

describe('TC-UNIT-06 시드 회귀', () => {
  it.each(FIXED)('%s', { timeout: 30_000 }, (seed, givens, solution, knots) => {
    const { puzzle } = generateFromSeed(seed)
    expect(puzzle).toMatchObject({ id: seed, seed, version: 'v1', givens, knots })
    const exact = solveExact(parseGrid(puzzle!.givens)!)
    expect(exact.status === 'unique' && formatGrid(exact.solution)).toBe(solution)
  })

  it('대표 시드를 100번 만들어도 같다', { timeout: 60_000 }, async () => {
    const made = (await Promise.all([25, 25, 25, 25].map(again))).flat()
    expect(made).toHaveLength(100)
    expect([...new Set(made)]).toEqual([FIXED[0]![1]])
  })

  it('난수와 섞기의 결과가 고정돼 있다', () => {
    const random = createRandom(MAIN)
    expect([random(), random(), random()]).toEqual([
      0.863356284564361, 0.9235908254049718, 0.6967730505857617,
    ])
    expect(shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], createRandom(MAIN))).toEqual([
      3, 6, 2, 1, 7, 4, 5, 9, 8,
    ])
  })
})

describe('오늘의 도전 시드', () => {
  it('요일마다 난이도가 정해져 있고, 초급 트랙은 언제나 초급이다', () => {
    // 2026-12-21은 월요일
    const week = Array.from({ length: 7 }, (_, i) => `2026-12-${21 + i}`)
    expect(week.map(date => dailyDifficulty(date, 'standard'))).toEqual([
      'medium',
      'medium',
      'hard',
      'hard',
      'hard',
      'expert',
      'expert',
    ])
    for (const date of week) expect(dailyDifficulty(date, 'easy')).toBe('easy')
    expect(dailySeed('2026-12-23', 'standard')).toBe(MAIN)
  })

  it('월말, 연말, 윤일의 요일을 시간대와 상관없이 계산한다', () => {
    expect(dailyDifficulty('2026-12-31', 'standard')).toBe('hard')
    expect(dailyDifficulty('2027-01-31', 'standard')).toBe('expert')
    expect(dailyDifficulty('2027-02-01', 'standard')).toBe('medium')
    expect(dailyDifficulty('2028-02-29', 'standard')).toBe('medium')
  })
})

describe('주간과 월간 도전', () => {
  it('주는 일요일부터 토요일까지다', () => {
    // 2026-12-20은 일요일
    for (const date of ['2026-12-20', '2026-12-21', '2026-12-23', '2026-12-26']) {
      expect(periodStart(date, 'week'), date).toBe('2026-12-20')
      expect(periodEnd(date, 'week'), date).toBe('2026-12-26')
    }
    expect(periodStart('2026-12-27', 'week')).toBe('2026-12-27')
  })

  it('해와 달이 바뀌는 주, 윤년의 2월도 바르게 셈한다', () => {
    expect(periodStart('2027-01-01', 'week')).toBe('2026-12-27')
    expect(periodEnd('2026-12-31', 'week')).toBe('2027-01-02')
    expect(periodStart('2028-03-01', 'week')).toBe('2028-02-27')
    expect(periodEnd('2028-02-29', 'week')).toBe('2028-03-04')
    expect(periodEnd('2028-02-10', 'month')).toBe('2028-02-29')
    expect(periodEnd('2027-02-28', 'month')).toBe('2027-02-28')
    expect(periodStart('2026-12-31', 'month')).toBe('2026-12-01')
    expect(periodEnd('2026-12-01', 'month')).toBe('2026-12-31')
  })

  it('하루짜리 도전의 기간은 그날뿐이다', () => {
    for (const track of ['standard', 'easy'] as const) {
      expect(periodStart('2026-12-23', track)).toBe('2026-12-23')
      expect(periodEnd('2026-12-23', track)).toBe('2026-12-23')
    }
  })

  it('기간 안의 어느 날이든 같은 시드이고, 등급은 전문가와 마스터다', () => {
    const week = 'v1:daily:classic:2026-12-20:week:expert'
    const month = 'v1:daily:classic:2026-12-01:month:master'
    expect(dailySeed('2026-12-20', 'week')).toBe(week)
    expect(dailySeed('2026-12-26', 'week')).toBe(week)
    expect(dailySeed('2026-12-31', 'month')).toBe(month)
    expect(TRACKS.map(challengeMode)).toEqual(['daily', 'daily', 'weekly', 'monthly'])
  })

  it('두 시드로 등급에 맞는 문제를 만든다', { timeout: 30_000 }, () => {
    for (const track of ['week', 'month'] as const) {
      const seed = dailySeed('2026-12-23', track)
      const { puzzle } = generateFromSeed(seed)
      expect(puzzle).toMatchObject({ id: seed, difficulty: dailyDifficulty('2026-12-23', track) })
      expect(solveExact(parseGrid(puzzle!.givens)!).status).toBe('unique')
    }
  })
})

describe('공유 코드 해석', () => {
  it('앱이 만든 시드를 되읽는다', () => {
    expect(parseSeed(freeSeed('killer', 'expert', 'k3'))).toEqual({
      status: 'ok',
      seed: { type: 'free', kind: 'killer', difficulty: 'expert', nonce: 'k3' },
    })
    expect(parseSeed(`  ${MAIN}\n`)).toEqual({
      status: 'ok',
      seed: {
        type: 'daily',
        kind: 'classic',
        date: '2026-12-23',
        track: 'standard',
        difficulty: 'hard',
      },
    })
    expect(parseSeed('v1:daily:classic:2026-12-20:week:expert')).toMatchObject({
      status: 'ok',
      seed: { date: '2026-12-20', track: 'week', difficulty: 'expert' },
    })
  })

  it('지원하지 않는 버전과 잘못된 코드를 구별한다', () => {
    expect(parseSeed('v2:free:classic:hard:abc')).toEqual({ status: 'unsupported', version: 'v2' })
    for (const text of [
      '',
      'hello',
      'v1:free:classic:hard',
      'v1:free:classic:insane:abc',
      'v1:free:classic:hard:ABC',
      'v1:free:classic:hard:abc:def',
      'v1:free:samurai:hard:abc',
      'v1:daily:classic:2026-12-23:standard:easy',
      'v1:daily:classic:2026-13-01:standard:hard',
      'v1:daily:classic:2026-02-30:standard:medium',
      'v1:daily:classic:2026-04-31:standard:hard',
      'v1:daily:diagonal:2026-12-23:standard:hard',
      // 기간의 첫날이 아니거나 등급이 다르다.
      'v1:daily:classic:2026-12-21:week:expert',
      'v1:daily:classic:2026-12-20:week:master',
      'v1:daily:classic:2026-12-02:month:master',
      'v1:daily:classic:2026-12-20:year:expert',
    ]) {
      expect(parseSeed(text), text).toEqual({ status: 'invalid' })
    }
  })
})
