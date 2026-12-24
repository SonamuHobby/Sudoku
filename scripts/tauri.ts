import cli from '@tauri-apps/cli'
import { buildVersion } from './version.ts'

/** `pnpm tauri …`를 그대로 넘기되, 빌드할 때는 버전의 마지막 번호를 커밋 순번으로 바꾼다. */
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
