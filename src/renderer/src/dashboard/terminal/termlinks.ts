import type { ILink, Terminal } from '@xterm/xterm'

export interface UrlMatch {
  url: string
  start: number
}

const URL_PATTERN = /https?:\/\/[^\s"'<>`]+/g
const TRAILING_PUNCTUATION = /[.,;:!?)\]}]+$/

const trimUrl = (raw: string): string => {
  const trimmed = raw.replace(TRAILING_PUNCTUATION, '')
  const opens = (trimmed.match(/\(/g) ?? []).length
  const closes = (trimmed.match(/\)/g) ?? []).length
  return opens > closes && raw.length > trimmed.length && raw[trimmed.length] === ')'
    ? `${trimmed})`
    : trimmed
}

export const findUrls = (text: string): UrlMatch[] => {
  const toMatch = (m: RegExpMatchArray): UrlMatch => ({ url: trimUrl(m[0]), start: m.index ?? 0 })
  return [...text.matchAll(URL_PATTERN)].map(toMatch)
}

export const isOpenableUrl = (uri: string): boolean => /^https?:\/\//i.test(uri)

export const openUrl = (uri: string): void => {
  if (isOpenableUrl(uri)) window.open(uri, '_blank')
}

const activateLink = (_e: MouseEvent, uri: string): void => openUrl(uri)

export const attachLinks = (term: Terminal): void => {
  term.options.linkHandler = { activate: activateLink }
  const provideLinks = (y: number, callback: (links: ILink[] | undefined) => void): void => {
    const line = term.buffer.active.getLine(y - 1)
    const text = line?.translateToString(true) ?? ''
    const toLink = (m: UrlMatch): ILink => ({
      range: { start: { x: m.start + 1, y }, end: { x: m.start + m.url.length, y } },
      text: m.url,
      activate: activateLink
    })
    const links = findUrls(text).map(toLink)
    callback(links.length ? links : undefined)
  }
  term.registerLinkProvider({ provideLinks })
}
