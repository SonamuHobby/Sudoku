import { t } from '../../i18n/index.ts'

interface Props {
  /** 누를 수 있는 숫자인지 */
  enabled?(digit: number): boolean
  picked(digit: number): boolean
  onDigit(digit: number): void
}

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9]

export const DigitPad = ({ enabled = () => true, picked, onDigit }: Props) => (
  // 숫자를 눌러도 보드의 포커스를 유지해 방향키가 이어지게 한다.
  <div
    className="digit-pad"
    role="group"
    aria-label={t('practice.digits')}
    onMouseDown={event => event.preventDefault()}
  >
    {DIGITS.map(digit => (
      <button
        key={digit}
        disabled={!enabled(digit)}
        aria-pressed={picked(digit)}
        onClick={() => onDigit(digit)}
      >
        {digit}
      </button>
    ))}
  </div>
)
