/**
 * 게임에 들어가는 글꼴과 라이브러리의 라이선스를 모아 src/licenses.txt를 만든다. 설정에서 보여 준다.
 * 홈페이지에 쓰는 글꼴의 라이선스는 site/assets/fonts/LICENSE.txt에 둔다.
 * node scripts/notices.ts          새로 만든다. 라이브러리를 더하거나 올린 뒤에 부른다
 * node scripts/notices.ts --check  지금 파일이 낡았으면 실패한다. 배포할 때 부른다
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const TARGET = 'x86_64-pc-windows-msvc'

interface Part {
  name: string
  license: string
  url: string
  texts: string[]
}

const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').trim()
const cargo = (...args: string[]): string =>
  execFileSync('cargo', args, { cwd: 'src-tauri', encoding: 'utf8', maxBuffer: 1 << 28 })

/** 여러 라이선스 가운데 고르는 것이면 MIT를 고르고, 함께 지켜야 하는 것이면 모두 싣는다. */
function textsIn(folder: string, license: string): string[] {
  const files = readdirSync(folder, { withFileTypes: true })
    .filter(file => file.isFile() && /^(un)?licen[cs]e|^copying|^notice/i.test(file.name))
    .map(({ name }) => name)
  const mit = files.filter(name => /mit/i.test(name))
  const chosen = !/ AND /.test(license) && /\bMIT\b/.test(license) && mit.length ? mit : files
  return chosen.map(name => read(join(folder, name)))
}

/** 마루 부리에서 글자를 추린 글꼴. MaruBuri는 고친 글꼴에 쓸 수 없는 이름이라 다른 이름을 붙였다. */
function numerals(pretendard: Part): Part {
  const body = pretendard.texts[0]!.slice(pretendard.texts[0]!.indexOf('This Font Software is licensed'))
  return {
    name: 'Sonamu Numerals, digits and the product name made from MaruBuri 2.000',
    license: 'OFL-1.1',
    url: 'https://hangeul.naver.com/font',
    texts: [`${read('scripts/licenses/naver-fonts.txt')}\n\n${body}`],
  }
}

function npmParts(): Part[] {
  const parts = new Map<string, Part>()
  const visit = (name: string, from: string): void => {
    if (parts.has(name)) return
    const link = createRequire(from)
      .resolve.paths(name)!
      .map(path => join(path, name))
      .find(path => existsSync(join(path, 'package.json')))
    if (!link) throw new Error(`${name}을 찾지 못했습니다. pnpm install을 먼저 하세요.`)
    // pnpm은 실제 폴더 옆에 그 꾸러미가 쓰는 것을 둔다.
    const folder = realpathSync(link)
    const info = JSON.parse(read(join(folder, 'package.json')))
    parts.set(name, {
      name: `${name} ${info.version}`,
      license: info.license,
      url: `https://www.npmjs.com/package/${name}/v/${info.version}`,
      texts: textsIn(name === 'pretendard' ? join(folder, 'dist') : folder, info.license),
    })
    for (const next of Object.keys(info.dependencies ?? {})) visit(next, join(folder, 'package.json'))
  }
  const root = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
  // 글꼴을 맨 앞에 둔다.
  for (const name of ['pretendard', ...Object.keys(root.dependencies)]) visit(name, join(process.cwd(), 'package.json'))
  return [...parts.values()]
}

/** 라이선스 파일을 빠뜨리고 올라온 것. 같은 저장소의 다른 꾸러미나 저장소에서 옮긴 글을 쓴다. */
const MISSING: Record<string, { same: string } | { file: string }> = {
  'alloc-stdlib': { same: 'alloc-no-stdlib' },
  selectors: { same: 'cssparser' },
  'webview2-com': { file: 'webview2-rs.txt' },
  'webview2-com-macros': { file: 'webview2-rs.txt' },
  'webview2-com-sys': { file: 'webview2-rs.txt' },
}

function rustParts(): Part[] {
  const used = new Set(
    cargo('tree', '-e', 'normal', '--target', TARGET, '--prefix', 'none', '-f', '{p}')
      .split('\n')
      .map(line => line.replace(/ \(.*/, '').trim()),
  )
  const { packages } = JSON.parse(
    cargo('metadata', '--format-version', '1', '--filter-platform', TARGET),
  ) as { packages: { name: string; version: string; license: string; source: string | null; manifest_path: string }[] }
  const inside = packages.filter(({ name, version, source }) => source && used.has(`${name} v${version}`))
  const folderOf = (name: string): string => dirname(inside.find(part => part.name === name)!.manifest_path)
  return inside.map(({ name, version, license, manifest_path }) => {
    let texts = textsIn(dirname(manifest_path), license)
    const missing = MISSING[name]
    if (!texts.length && missing) {
      texts = 'same' in missing ? textsIn(folderOf(missing.same), license) : [read(`scripts/licenses/${missing.file}`)]
    }
    return { name: `${name} ${version}`, license, url: `https://crates.io/crates/${name}/${version}`, texts }
  })
}

/** 꾸러미로 받지 않지만 실행 파일에 들어가는 것 */
function otherParts(): Part[] {
  const rust = join(execFileSync('rustc', ['--print', 'sysroot'], { encoding: 'utf8' }).trim(), 'share/doc/rust/licenses')
  return [
    {
      name: 'Rust standard library',
      license: 'MIT OR Apache-2.0',
      url: 'https://github.com/rust-lang/rust',
      texts: [`Copyright (c) The Rust Project Contributors\n\n${read(join(rust, 'MIT.txt'))}`],
    },
    {
      name: 'Microsoft WebView2 Loader',
      license: 'BSD-3-Clause',
      url: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
      texts: [read('scripts/licenses/webview2-sdk.txt')],
    },
  ]
}

/** 글이 같은 것끼리 모은다. 줄을 나눈 자리만 다른 글도 같은 것으로 본다. */
function listing(parts: Part[]): string {
  const groups = new Map<string, { text: string; parts: Part[] }>()
  for (const part of parts) {
    for (const text of part.texts) {
      const key = text.replace(/\s+/g, ' ')
      const group = groups.get(key) ?? { text, parts: [] }
      if (!group.parts.includes(part)) group.parts.push(part)
      groups.set(key, group)
    }
  }
  const line = '-'.repeat(32)
  return [...groups.values()]
    .map(
      ({ text, parts }) =>
        `${line}\n${parts.map(({ name, license, url }) => `${name} (${license})\n  ${url}`).join('\n')}\n${line}\n\n${text}\n`,
    )
    .join('\n')
}

/** 만들 파일과 그 내용 */
function build(): Record<string, string> {
  const npm = npmParts()
  const pretendard = npm.find(({ name }) => name.startsWith('pretendard '))!
  const fonts = [numerals(pretendard), pretendard]
  const parts = [...fonts, ...npm.filter(part => part !== pretendard), ...otherParts(), ...rustParts()]
  const empty = parts.filter(({ texts }) => !texts.length).map(({ name }) => name)
  if (empty.length) throw new Error(`라이선스 글이 없습니다. MISSING에 더해 주세요: ${empty.join(', ')}`)
  return {
    'src/licenses.txt': `Sonamu Sudoku uses the fonts and software listed below. Each is the work of its own authors and is provided under its own license.

The components under the Mozilla Public License 2.0 are used without changes. Their source code is available at the addresses shown next to them.

${listing(parts)}`,
    'site/assets/fonts/LICENSE.txt': `This website uses the fonts listed below.

${listing(fonts)}`,
  }
}

for (const [path, text] of Object.entries(build())) {
  if (!process.argv.includes('--check')) {
    writeFileSync(path, text)
    console.log(`${path}: ${(text.length / 1024).toFixed(0)}KB`)
  } else if (!existsSync(path) || read(path) !== text.trim()) {
    console.error(`${path}가 낡았습니다. node scripts/notices.ts로 다시 만들고 커밋해 주세요.`)
    process.exitCode = 1
  }
}
