import { type Screen, useNav } from '../../state/nav.ts'
import { Achievements } from './Achievements.tsx'
import { DailyCalendar } from './DailyCalendar.tsx'
import { Page, Tabs } from './Page.tsx'
import { RingList } from './RingList.tsx'
import { StatsTables } from './StatsTables.tsx'

type Tab = NonNullable<Extract<Screen, { name: 'records' }>['tab']>

const TABS: readonly { id: Tab; name: string }[] = [
  { id: 'rings', name: '나이테' },
  { id: 'daily', name: '도전' },
  { id: 'stats', name: '통계' },
  { id: 'achievements', name: '칭호·업적' },
]
const VIEWS: Record<Tab, () => React.ReactNode> = {
  rings: RingList,
  daily: DailyCalendar,
  stats: StatsTables,
  achievements: Achievements,
}

export function RecordsView() {
  const tab = useNav(({ screen }) => (screen.name === 'records' && screen.tab) || 'rings')
  const View = VIEWS[tab]
  return (
    <Page title="기록">
      <Tabs
        label="기록 종류"
        tabs={TABS}
        current={tab}
        // 돌아가기를 누르면 탭이 아니라 앞 화면으로 가도록 지금 화면의 탭만 바꾼다.
        onChange={id => useNav.setState({ screen: { name: 'records', tab: id } })}
      >
        <View />
      </Tabs>
    </Page>
  )
}
