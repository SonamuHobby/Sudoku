import { t } from '../../i18n/index.ts'
import { repository } from '../../state/stores.ts'
import { conesFrom } from '../../storage/growth.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { AchievementRecord } from '../../storage/types.ts'
import { ACHIEVEMENTS } from './achievementText.ts'
import { yearDayText } from './dates.ts'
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
              {t('records.achievements.got')}{' '}
              <span>{t('records.achievements.total', { count: got.length })}</span>
            </h2>
            <ul>
              {got.map(({ code, name, how, at }) => (
                <li key={code}>
                  <strong>{name}</strong>
                  <span>{how}</span>
                  <span className="when">{yearDayText(localDateOf(at!))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {left.length > 0 && (
          <section className="left">
            <h2>
              {t('records.achievements.left')}{' '}
              <span>{t('records.achievements.total', { count: left.length })}</span>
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
