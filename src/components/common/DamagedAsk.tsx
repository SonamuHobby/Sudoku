import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { restartSame } from '../../state/startGame.ts'

/** 저장된 판의 기록이 서로 맞지 않아 열 수 없을 때. 새로 시작해 첫 숫자를 넣기 전까지는 그 판이 그대로 남는다. */
export function DamagedAsk({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="ask" role="alert">
      <p>
        {t(failed ? 'common.damaged.failed' : 'common.damaged.text')}
      </p>
      <button
        className="button sub"
        onClick={() => void restartSame({ id }).catch(() => setFailed(true))}
      >
        {t('common.damaged.restart')}
      </button>
    </div>
  )
}
