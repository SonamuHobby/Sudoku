/** 저장소를 읽지 못했다. 빈 기록으로 보이지 않게 한다. */
export const Unread = ({ onRetry }: { onRetry(): void }) => (
  <div className="ask" role="alert">
    <p>기록을 읽지 못했습니다. 저장된 기록은 그대로 있습니다.</p>
    <button className="button sub" onClick={onRetry}>
      다시 읽기
    </button>
  </div>
)
