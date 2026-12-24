import { language, t } from '../i18n/index.ts'

/** 화면 밖에 보이는 이름과 설명을 언어에 맞춘다. 한자의 모양도 html의 lang을 따른다. */
export function dressPage(): void {
  const lang = language()
  document.documentElement.lang = lang
  document.title = t('app.name')
  document.querySelector('meta[name=description]')!.setAttribute('content', t('app.description'))
  if (lang !== 'ko') {
    const href = `${import.meta.env.BASE_URL}manifest.${lang}.webmanifest`
    document.querySelector('link[rel=manifest]')!.setAttribute('href', href)
  }
}
