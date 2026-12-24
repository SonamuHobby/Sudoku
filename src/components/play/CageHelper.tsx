import { digitsFromMask, digitToBit } from '../../engine/bitmask.ts'
import { cageCombos } from '../../engine/killer.ts'
import { t } from '../../i18n/index.ts'
import { useGameStore } from '../../state/stores.ts'

/**
 * 고른 케이지의 합을 만드는 숫자 조합. 지금 놓은 숫자와 합만 보고 계산하며
 * 놓은 숫자가 맞는지는 알려 주지 않는다. 규칙표이므로 도움으로 세지 않는다.
 */
export function CageHelper() {
  const rules = useGameStore(state => state.info!.rules)
  const values = useGameStore(state => state.board.values)
  const cursor = useGameStore(state => state.cursor)
  const cage = rules.cages[rules.cageOf[cursor]!]
  if (!cage) return null
  const { sum, cells } = cage
  const placed = cells.flatMap(cell => values[cell] || [])
  const used = placed.reduce((mask, digit) => mask | digitToBit(digit), 0)
  const combos = new Set(placed).size < placed.length ? [] : cageCombos(cells.length, sum, used)
  return (
    <section className="cage-helper" aria-label={t('play.cage.label')}>
      <h2 className="tnum">{t('board.cageSum', { count: cells.length, sum })}</h2>
      {combos.length ? (
        <ul className="tnum">
          {combos.map(combo => (
            <li key={combo}>
              {digitsFromMask(combo).map(digit => (
                <span key={digit} className={used & digitToBit(digit) ? 'used' : undefined}>
                  {digit}
                </span>
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('play.cage.impossible')}</p>
      )}
    </section>
  )
}
