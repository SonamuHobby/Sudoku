import { useCallback, useEffect, useState } from 'react'

/** 저장된 기록을 한 번 읽는다. load는 렌더링마다 바뀌지 않는 함수여야 한다. */
export function useRecord<T>(load: () => Promise<T>): {
  data: T | null
  failed: boolean
  retry(): void
} {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({
    data: null,
    failed: false,
  })
  const read = useCallback(() => {
    let live = true
    load().then(
      data => live && setState({ data, failed: false }),
      () => live && setState({ data: null, failed: true }),
    )
    return () => {
      live = false
    }
  }, [load])
  useEffect(read, [read])
  return { ...state, retry: read }
}
