import app from '../locales/ko/app.json' with { type: 'json' }
import engine from '../locales/ko/engine.json' with { type: 'json' }
import play from '../locales/ko/play.json' with { type: 'json' }
import records from '../locales/ko/records.json' with { type: 'json' }
import settings from '../locales/ko/settings.json' with { type: 'json' }
import shell from '../locales/ko/shell.json' with { type: 'json' }
import update from '../locales/ko/update.json' with { type: 'json' }

/** 옮기는 동안만 나누어 둔다. 끝나면 ko.json 하나로 합친다. */
export const ko = { ...app, ...shell, ...settings, ...play, ...records, ...engine, ...update }
