import { createHash } from 'node:crypto'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** 빌드 결과의 모든 파일 목록과 내용으로 정한 버전을 넣어 서비스 워커(sw.js)를 만든다. */
function offline(): Plugin {
  return {
    name: 'sonamu-offline',
    apply: 'build',
    // public 폴더에서 복사한 파일까지 모두 놓인 뒤에 센다.
    writeBundle({ dir }) {
      const files = globSync('**/*.*', { cwd: dir })
        .map(file => file.replaceAll('\\', '/'))
        .filter(file => file !== 'sw.js')
        .sort()
      const worker = readFileSync('src/platform/sw.js', 'utf8')
      const hash = createHash('sha256').update(worker)
      for (const file of files) hash.update(file).update(readFileSync(join(dir!, file)))
      // index.html을 다른 주소로 넘겨주는 호스트가 있어 폴더 주소로 받는다.
      const urls = files.map(file => (file === 'index.html' ? './' : file))
      writeFileSync(
        join(dir!, 'sw.js'),
        worker
          .replace('__VERSION__', hash.digest('hex').slice(0, 12))
          .replace("['__FILES__']", JSON.stringify(urls)),
      )
    },
  }
}

export default defineConfig({
  plugins: [react(), offline()],
  // 개발 서버를 켜 둔 채 E2E용 서버를 따로 띄울 수 있게 캐시와 잠금을 나눈다.
  cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
  // Rust 빌드가 잠근 파일을 감시하다 개발 서버가 멈추지 않게 한다.
  server: { watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'es2023' },
  // Worker도 고른 언어의 문구만 나중에 받는다.
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.ts'] },
})
