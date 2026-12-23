import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import cli from '@tauri-apps/cli'

/**
 * `pnpm tauri …`를 그대로 넘기되, 빌드할 때는 버전의 마지막 번호를 커밋 순번으로 바꾼다.
 * 앞의 두 자리는 package.json에서 정한다.
 */
function buildVersion(): string {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
  const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim()
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    throw new Error('커밋을 일부만 받은 저장소라 순번을 셀 수 없습니다. git fetch --unshallow 뒤에 다시 만드세요.')
  }
  return version.replace(/\d+$/, git('rev-list', '--count', 'HEAD'))
}

const args = process.argv.slice(2)
try {
  if (args[0] === 'build') {
    const version = buildVersion()
    console.log(`버전 ${version}`)
    // 뒤에 덧붙은 설정이 있으면 그것이 이긴다.
    args.splice(1, 0, '--config', JSON.stringify({ version }))
  }
  await cli.run(args, 'pnpm tauri')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
