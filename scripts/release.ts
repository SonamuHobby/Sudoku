/**
 * 새 버전을 배포할 준비를 한다. `pnpm release`
 *
 * 검사를 모두 돌리고 서명한 설치 파일과 업데이트 정보를 site에 놓고, 소개 페이지의 내려받기 단추를
 * 그 파일로 바꾼다. 인터넷에 올리지는 않는다.
 * 달라진 점은 release-notes/next.json에 네 언어로 적어 둔다. 끝나면 이름을 그 버전으로 바꾼다.
 *
 *   --dry-run     준비가 되었는지만 보고, 아무것도 만들지 않는다
 *   --skip-tests  방금 모두 통과한 커밋을 다시 만들 때
 */
import { execFileSync, execSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { LANGUAGES } from '../src/i18n/index.ts'
import { isNewer } from '../src/state/createUpdate.ts'
import { buildVersion, git } from './version.ts'

const SITE = 'https://sudoku.sonamudev.com'
const LATEST = 'site/update/latest.json'
const DOWNLOAD = 'site/download'
const NOTES = 'release-notes'
const BUNDLE = 'src-tauri/target/release/bundle/nsis'
const KEY = process.env.SUDOKU_UPDATE_KEY ?? 'D:/DATA/sudoku/sonamu_sudoku_updater.key'

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T
function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

const fileOf = (version: string): string => `SonamuSudoku_${version}_x64-setup.exe`
const versionOf = (file: string): string | undefined => /^SonamuSudoku_(.+)_x64-setup\.exe$/.exec(file)?.[1]

/** 네 언어로 적은 달라진 점과 그 파일 */
function readNotes(version: string): { path: string; notes: Record<string, string> } {
  const path = [`${NOTES}/${version}.json`, `${NOTES}/next.json`].find(file => existsSync(file))
  need(path, `달라진 점이 없습니다. ${NOTES}/next.json에 네 언어로 적어 주세요.`)
  const notes = readJson<Record<string, string>>(path)
  const missing = LANGUAGES.filter(({ id }) => !notes[id]?.trim()).map(({ name }) => name)
  need(!missing.length, `${path}에 빠진 언어가 있습니다: ${missing.join(', ')}`)
  return { path, notes }
}

/** 서명 키의 비밀번호. 화면에 내보내지 않는다. */
function password(): string {
  const given = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  if (given !== undefined) return given
  need(existsSync(`${KEY}.password`), `서명 키의 비밀번호가 없습니다: ${KEY}.password`)
  return readFileSync(`${KEY}.password`, 'utf8').trim()
}

const lines = (base64: string): string[] => Buffer.from(base64, 'base64').toString('utf8').split('\n')
/** 키마다 다른 번호. 공개 키와 서명의 둘째 줄에 같은 자리로 들어 있다. */
const keyId = (base64: string): string => Buffer.from(lines(base64)[1]!, 'base64').toString('hex', 2, 10)

/** 앱에 든 공개 키와 짝이 아닌 키로 서명하면 아무도 업데이트할 수 없다. */
function checkSignature(signature: string, version: string): void {
  const { plugins } = readJson<{ plugins: { updater: { pubkey: string } } }>('src-tauri/tauri.conf.json')
  need(keyId(signature) === keyId(plugins.updater.pubkey), '앱에 든 공개 키와 다른 키로 서명했습니다.')
  need(lines(signature)[2]?.split('\t').includes(`version:${version}`), '서명에 적힌 버전이 다릅니다.')
}

/**
 * 소개 페이지의 내려받기 단추 두 개가 file을 가리키게 한다. 처음 배포할 때는 준비 중이라는 글을
 * 단추로 바꾸고, 단추에 쓸 말은 그 위의 주석에서 가져온다.
 */
function linkDownload(html: string, file: string): string {
  const label = /<a class="button" href="[^"]*">([^<]+)<\/a>.*?-->/.exec(html)?.[1]
  const linked = label
    ? html
        .replace(/^ *<!--.*<a class="button" .*-->\r?\n/m, '')
        .replace(
          /<span class="button soon([^"]*)"([^>]*)>[^<]*<\/span>/g,
          `<a class="button$1"$2 href="/download/${file}">${label}</a>`,
        )
    : html.replace(/href="\/download\/[^"]+"/g, `href="/download/${file}"`)
  need(linked.split(`href="/download/${file}"`).length === 3, '소개 페이지에서 내려받기 단추 두 개를 찾지 못했습니다.')
  return linked
}

function main(): void {
  const { values } = parseArgs({
    options: { 'dry-run': { type: 'boolean' }, 'skip-tests': { type: 'boolean' } },
  })
  const version = buildVersion()
  const before = existsSync(LATEST) ? readJson<{ version: string }>(LATEST).version : null
  console.log(`${before ?? '첫 배포'} → ${version}`)

  need(git('branch', '--show-current') === 'main', 'main에서만 배포합니다.')
  need(!git('status', '--porcelain'), '커밋하지 않은 변경이 있습니다.')
  need(
    !before || isNewer(version, before),
    `지금 배포한 ${before}보다 높은 번호여야 업데이트를 받습니다. 커밋이 줄었으면 package.json의 버전을 올려 주세요.`,
  )
  const { path, notes } = readNotes(version)
  const pages = LANGUAGES.map(({ id }) => {
    const page = `site/${id}/index.html`
    return [page, linkDownload(readFileSync(page, 'utf8'), fileOf(version))] as const
  })
  need(existsSync(KEY), `서명 키가 없습니다: ${KEY}`)
  const secret = password()
  need(
    existsSync('src-tauri/google-client.json'),
    'src-tauri/google-client.json이 없습니다. 이대로 만들면 구글로 로그인할 수 없습니다.',
  )
  execFileSync(process.execPath, ['scripts/notices.ts', '--check'], { stdio: 'inherit' })
  if (values['dry-run']) return console.log('배포할 준비가 되었습니다. 아무것도 만들지 않았습니다.')

  if (!values['skip-tests']) {
    for (const check of ['typecheck', 'test:unit', 'test:e2e']) {
      execSync(`pnpm ${check}`, { stdio: 'inherit' })
    }
  }

  const config = JSON.stringify({ bundle: { createUpdaterArtifacts: true } })
  execFileSync(process.execPath, ['scripts/tauri.ts', 'build', '--config', config], {
    stdio: 'inherit',
    env: {
      ...process.env,
      TAURI_SIGNING_PRIVATE_KEY: KEY,
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: secret,
    },
  })
  const setup = `${BUNDLE}/Sonamu Sudoku_${version}_x64-setup.exe`
  const signature = readFileSync(`${setup}.sig`, 'utf8').trim()
  checkSignature(signature, version)

  mkdirSync(DOWNLOAD, { recursive: true })
  mkdirSync('site/update', { recursive: true })
  copyFileSync(setup, `${DOWNLOAD}/${fileOf(version)}`)
  const latest = {
    version,
    // 앱이 언어를 고를 수 있게 네 언어를 글 하나에 담는다.
    notes: JSON.stringify(notes),
    pub_date: new Date().toISOString(),
    platforms: {
      'windows-x86_64': { signature, url: `${SITE}/download/${fileOf(version)}` },
    },
  }
  writeFileSync(LATEST, `${JSON.stringify(latest, null, 2)}\n`)
  for (const [page, html] of pages) writeFileSync(page, html)
  // 옛 정보를 보고 내려받는 중인 사람이 있을 수 있어 바로 앞의 것만 남긴다.
  for (const file of readdirSync(DOWNLOAD)) {
    const old = versionOf(file)
    if (old && old !== version && old !== before) rmSync(`${DOWNLOAD}/${file}`)
  }
  // 다음 배포에 같은 글이 나가지 않게 한다.
  if (path !== `${NOTES}/${version}.json`) renameSync(path, `${NOTES}/${version}.json`)

  console.log(`
${version}을 올릴 준비가 되었습니다. 아직 아무 데도 올리지 않았습니다.

1. 설치 파일을 한 번 실행해 봅니다: ${DOWNLOAD}/${fileOf(version)}
2. 올립니다. 이때부터 업데이트가 나갑니다: npx wrangler deploy
3. 확인합니다: ${SITE}/update/latest.json
4. site와 ${NOTES}를 커밋합니다.`)
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
