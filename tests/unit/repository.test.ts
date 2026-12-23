import { describe, it } from 'vitest'
import { MemoryRepository } from '../../src/storage/repository.ts'
import { type Harness, scenarios } from '../contract/repositoryContract.ts'

function memoryHarness(): Harness {
  let repository = new MemoryRepository()
  return {
    create: async () => (repository = new MemoryRepository()),
    reopen: async () => {
      await repository.init()
      return repository
    },
  }
}

describe('TC-UNIT-15 저장 계약: 메모리 구현', () => {
  for (const scenario of scenarios) it(scenario.name, () => scenario.run(memoryHarness()))
})
