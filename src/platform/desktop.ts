/** Windows 앱 안인지. 화면을 불러오기 전에도 물을 수 있게 따로 둔다. */
export const isDesktop = (): boolean => 'isTauri' in globalThis
