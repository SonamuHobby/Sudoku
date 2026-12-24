import { Fragment, isValidElement, type ReactNode } from 'react'
import { fill, pieces, type TextKey } from './index.ts'

const textOf = (node: ReactNode): string =>
  isValidElement<{ children?: ReactNode }>(node)
    ? textOf(node.props.children)
    : Array.isArray(node)
      ? node.map(textOf).join('')
      : String(node)

/** 문장 안에 굵은 글씨처럼 꾸민 값을 넣는다. 조사는 꾸민 것 바로 뒤에 붙는다. */
export const rich = (key: TextKey, values: Readonly<Record<string, ReactNode>>): ReactNode =>
  pieces(key, values.count as number | undefined).map((part, index) => {
    if (typeof part === 'string') return part
    const value = values[part.name]
    if (!isValidElement(value)) return fill(part.name, part.form, value as string | number)
    const text = textOf(value)
    return (
      <Fragment key={index}>
        {value}
        {part.form && fill(part.name, part.form, text).slice(text.length)}
      </Fragment>
    )
  })
