import { useLayoutEffect, useSyncExternalStore } from 'react'
import { useSettingsStore } from './stores.ts'

const QUERY = '(prefers-reduced-motion: reduce)'

const subscribe = (listener: () => void): (() => void) => {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

export const useSystemReducedMotion = (): boolean =>
  useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches)

/** 시스템 설정과 앱 설정 중 하나라도 켜져 있으면 움직임을 줄인다. CSS는 data-motion을 본다. */
export function useReducedMotion(): boolean {
  const system = useSystemReducedMotion()
  const chosen = useSettingsStore(state => state.settings.reduceMotion)
  const reduced = system || chosen
  useLayoutEffect(() => {
    const { dataset } = document.documentElement
    if (reduced) dataset.motion = 'reduced'
    else delete dataset.motion
  }, [reduced])
  return reduced
}
