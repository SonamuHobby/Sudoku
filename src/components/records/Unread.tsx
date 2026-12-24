import { t } from '../../i18n/index.ts'

/** 저장소를 읽지 못했다. 빈 기록으로 보이지 않게 한다. */
export const Unread = ({ onRetry }: { onRetry(): void }) => (
  <div className="ask" role="alert">
    <p>{t('records.unread.message')}</p>
    <button className="button sub" onClick={onRetry}>
      {t('records.unread.retry')}
    </button>
  </div>
)
