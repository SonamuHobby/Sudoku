import { useState } from 'react'
import { restartSame } from '../../state/startGame.ts'

/** 저장된 판의 기록이 서로 맞지 않아 열 수 없을 때. 새로 시작해 첫 숫자를 넣기 전까지는 그 판이 그대로 남는다. */
export function DamagedAsk({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="ask" role="alert">
      <p>
        {failed
          ? '판을 준비하지 못했습니다. 다시 눌러 주세요.'
          : '풀던 판의 기록이 서로 맞지 않아 이어서 열 수 없습니다. 같은 문제를 처음부터 풀 수 있습니다.'}
      </p>
      <button
        className="button sub"
        onClick={() => void restartSame({ id }).catch(() => setFailed(true))}
      >
        처음부터 풀기
      </button>
    </div>
  )
}
