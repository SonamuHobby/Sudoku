import { type FitPlan, fitPlan } from '../engine/fit.ts'
import { repository } from './stores.ts'

/** 지금까지의 기록에 맞는 다음 판. 결과를 저장하지 않고 부를 때마다 다시 계산한다. */
export const loadFitPlan = async (): Promise<FitPlan> => fitPlan(await repository.getFitGames())
