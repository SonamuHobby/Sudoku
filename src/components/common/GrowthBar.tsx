import '../../styles/growth.css'

interface Props {
  /** 0~1 */
  progress: number
  /** 앞으로 채워질 만큼까지 옅게 그린다(0~1) */
  ahead?: number
  /** 이 값에서 자라는 움직임을 보인다. 없으면 움직이지 않는다 */
  from?: number
  /** 움직임을 시작하기 전에 기다리는 시간 */
  delayMs?: number
}

const percent = (value: number): string => `${(value * 100).toFixed(1)}%`

/** 다음 칭호까지 온 만큼의 막대. 같은 내용을 옆의 글이 전달하므로 스크린리더에는 숨긴다. */
export const GrowthBar = ({ progress, ahead, from, delayMs }: Props) => (
  <span className={from === undefined ? 'growth-bar' : 'growth-bar grows'} aria-hidden="true">
    {ahead !== undefined && <i className="ahead" style={{ width: percent(ahead) }} />}
    <i
      style={
        {
          width: percent(progress),
          ...(from !== undefined && {
            '--from': percent(from),
            animationDelay: `${delayMs ?? 0}ms`,
          }),
        } as object
      }
    />
  </span>
)
