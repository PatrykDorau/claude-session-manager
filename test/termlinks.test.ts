import { describe, it, expect } from 'vitest'
import { findUrls, isOpenableUrl } from '../src/renderer/src/dashboard/terminal/termlinks'

describe('findUrls', () => {
  it('finds http and https links with their column', () => {
    expect(
      findUrls('see https://drm-gitlab.redlabs.pl/a/-/merge_requests/12 and http://x.io')
    ).toEqual([
      { url: 'https://drm-gitlab.redlabs.pl/a/-/merge_requests/12', start: 4 },
      { url: 'http://x.io', start: 60 }
    ])
  })
  it('drops punctuation that ends the sentence', () => {
    expect(findUrls('Open https://x.io/a.').map((m) => m.url)).toEqual(['https://x.io/a'])
    expect(findUrls('(https://x.io/a)').map((m) => m.url)).toEqual(['https://x.io/a'])
  })
  it('keeps a closing parenthesis that belongs to the link', () => {
    expect(findUrls('https://en.wikipedia.org/wiki/Foo_(bar)').map((m) => m.url)).toEqual([
      'https://en.wikipedia.org/wiki/Foo_(bar)'
    ])
  })
  it('finds nothing in plain text', () => {
    expect(findUrls('no links here')).toEqual([])
  })
})

describe('isOpenableUrl', () => {
  it('opens only web links', () => {
    expect(isOpenableUrl('https://x.io')).toBe(true)
    expect(isOpenableUrl('file:///c:/x')).toBe(false)
    expect(isOpenableUrl('javascript:alert(1)')).toBe(false)
  })
})
