import { repository } from '../../state/stores.ts'
import { conesFrom } from '../../storage/growth.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { AchievementRecord } from '../../storage/types.ts'
import { dayText } from '../common/text.ts'
import { ACHIEVEMENTS } from './achievementText.ts'
import { Titles } from './Titles.tsx'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

const loadAchievements = async (): Promise<{ records: AchievementRecord[]; cones: number }> => {
  const [records, rings] = await Promise.all([
    repository.getAchievements(),
    repository.getRings({ from: '0000', to: '9999' }),
  ])
  return { records, cones: conesFrom(rings).total }
}

export function Achievements() {
  const { data, failed, retry } = useRecord(loadAchievements)
  if (failed) return <Unread onRetry={retry} />
  if (!data) return null
  const dateOf = (iso: string): string => {
    const date = localDateOf(iso)
    return `${date.slice(0, 4)}년 ${dayText(date)}`
  }
  const list = ACHIEVEMENTS.map(one => ({
    ...one,
    at: data.records.find(record => record.code === one.code)?.unlockedAt,
  }))
  const got = list.filter(({ at }) => at)
  const left = list.filter(({ at }) => !at)
  return (
    <>
      <Titles cones={data.cones} />
      <div className="achievements">
        {got.length > 0 && (
          <section>
            <h2>
              얻은 업적 <span>{got.length}개</span>
            </h2>
            <ul>
              {got.map(({ code, name, how, at }) => (
                <li key={code}>
                  <strong>{name}</strong>
                  <span>{how}</span>
                  <span className="when">{dateOf(at!)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {left.length > 0 && (
          <section className="left">
            <h2>
              남은 업적 <span>{left.length}개</span>
            </h2>
            <ul>
              {left.map(({ code, name, how }) => (
                <li key={code}>
                  <strong>{name}</strong>
                  <span>{how}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  )
}
