import { create } from 'zustand'
import type { TechniqueCode } from '../engine/types.ts'

/**
 * 게임 화면(플레이, 완주)이 아닌 화면. 'game'이면 열린 판이 있을 때 플레이나 완주를, 없으면 홈을 보여 준다.
 * 다른 화면으로 가도 열린 판은 닫히지 않는다. 풀던 판은 멈춰 있다가 돌아오면 이어진다.
 */
export type Screen =
  | { name: 'game' }
  | { name: 'trail'; technique?: TechniqueCode }
  | { name: 'records'; tab?: 'rings' | 'daily' | 'stats' | 'achievements' }
  | { name: 'guide'; technique?: TechniqueCode }
  | { name: 'practice'; technique: TechniqueCode; /** 숲길의 한 수 배우기 */ lesson?: boolean }
  | { name: 'replay'; gameId: string }
  | { name: 'custom' }

interface NavState {
  screen: Screen
  /** 뒤로 돌아갈 화면들 */
  back: Screen[]
  go(screen: Screen): void
  /** 바로 전 화면으로. 없으면 game */
  goBack(): void
  /** 새 판을 열 때처럼 지나온 화면을 잊고 game으로 */
  reset(): void
}

export const useNav = create<NavState>()((set, get) => ({
  screen: { name: 'game' },
  back: [],
  go: screen => set({ screen, back: [...get().back, get().screen] }),
  goBack: () => set({ screen: get().back.at(-1) ?? { name: 'game' }, back: get().back.slice(0, -1) }),
  reset: () => set({ screen: { name: 'game' }, back: [] }),
}))
