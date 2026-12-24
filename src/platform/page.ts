import { language, t } from '../i18n/index.ts'
import { isDesktop } from './desktop.ts'

/** 화면 밖에 보이는 이름과 설명을 언어에 맞춘다. 한자의 모양도 html의 lang을 따른다. */
export function dressPage(): void {
  const lang = language()
  document.documentElement.lang = lang
  // 언어를 바꾸면 같은 창에서 화면만 다시 열리므로 창 제목은 늘 다시 적는다. 바꾸지 못해도 게임은 그대로 할 수 있다.
  if (isDesktop()) {
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(t('app.name')))
      .catch(() => undefined)
  }
  // 나머지는 index.html에 한국어로 적혀 있다.
  if (lang !== 'ko') {
    document.title = t('app.name')
    document.querySelector('meta[name=description]')!.setAttribute('content', t('app.description'))
    const href = `${import.meta.env.BASE_URL}manifest.${lang}.webmanifest`
    document.querySelector('link[rel=manifest]')!.setAttribute('href', href)
  }
}
