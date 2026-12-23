import type { AchievementCode } from '../../storage/types.ts'

/** 이름과 조건은 docs/06 4장. 보여 주는 순서도 같다. */
export const ACHIEVEMENTS: readonly { code: AchievementCode; name: string; how: string }[] = [
  { code: 'FIRST_STEP', name: '첫 번째 한 판', how: '난이도와 상관없이 처음으로 한 판을 완주합니다.' },
  {
    code: 'PURE_MIND_HARD',
    name: '순수 논리의 힘',
    how: '상급 이상의 판을 힌트와 실수 없이 완주합니다.',
  },
  {
    code: 'MENTAL_MATH',
    name: '머릿속의 격자',
    how: '중급 이상의 판을 메모를 한 번도 쓰지 않고 완주합니다.',
  },
  {
    code: 'SPEED_BREEZE',
    name: '바람 같은 손끝',
    how: '초급 판을 실수 없이 3분 안에 완주합니다.',
  },
  {
    code: 'WING_TAMER',
    name: '날개를 읽는 눈',
    how: 'X-윙이나 XY-윙이 들어 있는 전문가 판을 힌트 없이 완주합니다.',
  },
  { code: 'MASTER_SUMMIT', name: '마스터의 경지', how: '마스터 판을 처음으로 완주합니다.' },
  { code: 'DAILY_STREAK_7', name: '일주일의 루틴', how: '오늘의 도전을 7일 이어서 완주합니다.' },
  {
    code: 'DAILY_MONTH_15',
    name: '보름달 스탬프',
    how: '한 달에 15일 이상 오늘의 도전을 완주합니다.',
  },
  { code: 'TRAIL_HALF', name: '숲의 한가운데', how: '숲길의 관문 여섯 곳을 지납니다.' },
  { code: 'TRAIL_END', name: '숲을 지난 사람', how: '숲길의 관문 열한 곳을 모두 지납니다.' },
]

export const achievementName = (code: AchievementCode): string =>
  ACHIEVEMENTS.find(one => one.code === code)!.name
