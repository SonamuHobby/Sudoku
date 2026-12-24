import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

export const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim()

/** 앞의 두 자리는 package.json에서 정하고, 마지막 번호는 커밋 순번이다. */
export function buildVersion(): string {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    throw new Error('커밋을 일부만 받은 저장소라 순번을 셀 수 없습니다. git fetch --unshallow 뒤에 다시 만드세요.')
  }
  return version.replace(/\d+$/, git('rev-list', '--count', 'HEAD'))
}
