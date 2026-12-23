// 빌드할 때 vite.config.ts가 버전과 파일 목록을 채워 dist/sw.js로 내보낸다.
const PREFIX = 'sonamu-'
const CACHE = PREFIX + '__VERSION__'
const FILES = ['__FILES__']
const PARALLEL = 4

const urlOf = file => new URL(file, self.registration.scope).href

/** 이름에 내용 해시가 있는 파일은 이전 버전이나 끊긴 설치에서 받아 둔 것을 그대로 쓴다. */
async function store(cache, file) {
  const hashed = file.startsWith('assets/')
  const url = urlOf(file)
  let response = hashed ? await caches.match(url, { ignoreVary: true }) : undefined
  if (!response) {
    response = await fetch(url, { cache: hashed ? 'default' : 'no-cache', priority: 'low' })
    // 없는 파일에 index.html을 돌려주는 호스트가 있어, 그 응답을 자원으로 저장하지 않는다.
    const page = response.headers.get('content-type')?.includes('text/html')
    if (!response.ok || (hashed && page)) throw new Error(`받지 못한 파일: ${file}`)
  }
  await cache.put(url, response)
}

/** 하나라도 받지 못하면 설치가 실패하고 이전 버전이 그대로 쓰인다. */
async function install() {
  const cache = await caches.open(CACHE)
  const waiting = [...FILES]
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (waiting.length) await store(cache, waiting.shift())
    }),
  )
}

async function activate() {
  const names = await caches.keys()
  const old = names.filter(name => name.startsWith(PREFIX) && name !== CACHE)
  await Promise.all(old.map(name => caches.delete(name)))
  // 처음 방문한 화면도 새로고침 없이 캐시를 쓰게 한다.
  await self.clients.claim()
}

async function answer(request) {
  const cache = await caches.open(CACHE)
  const key = request.mode === 'navigate' ? urlOf('./') : request.url
  return (await cache.match(key, { ignoreVary: true })) ?? fetch(request)
}

// skipWaiting을 부르지 않는다. 새 버전은 열린 창이 모두 닫힌 뒤 다음에 열 때 바뀐다.
self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil(activate()))
self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method === 'GET' && request.url.startsWith(self.registration.scope)) {
    event.respondWith(answer(request))
  }
})
