// Reading a web page a user typed in: same text as before, and no page can hang the function (T-1198)
import { describe, expect, it } from 'vitest'
import { extractMeta, findSubpages, formatPageSection, htmlToText, isPrivateIp, normalizeUrl } from '../functions/lib/web-fetch.mts'

describe('page text', () => {
  it('keeps the text, drops scripts, styles, comments and tags', () => {
    const html = '<!-- x --><h1>Hi &amp; <b>welcome</b></h1><style>a{}</style><p>One</p><SCRIPT>if (a < b) {}</SCRIPT>Two<br/>Three'
    expect(htmlToText(html)).toBe('Hi & welcome \n One\n Two\nThree')
  })

  it('keeps the text after an unclosed comment, script or tag', () => {
    expect(htmlToText('a <!-- b <i>c</i>')).toContain('c')
    expect(htmlToText('a <script> b')).toBe('a b')
    expect(htmlToText('5 < 6')).toBe('5 < 6')
  })

  it('reads title, description and JSON-LD', () => {
    const meta = extractMeta('<title>Jo&#39;s site</title><meta name="description" content="Dev"><script type="application/ld+json">{"a":1}</script>')
    expect(meta).toBe("Title: Jo's site\ndescription: Dev\nJSON-LD: {\"a\":1}")
  })

  it('follows only same-site subpages', () => {
    const html = '<a class="x" href="/about">A</a><a href="https://evil.test/about">E</a><a name="n">N</a><a href="/work?x=1">W</a>'
    expect(findSubpages(html, new URL('https://site.test/'), /\/(about|work)(\/|$)/, 3).map(String))
      .toEqual(['https://site.test/about', 'https://site.test/work'])
  })
})

describe('hostile pages', () => {
  const PAGE_BYTES = 1_500_000 // MAX_HTML_BYTES
  it.each(['<', '<!--', '<script ', '<svg>', '<br ', '<a ', '<a href="', '<meta ', '<title>', '</p', '<script type="application/ld+json">', '&#1', '\n '])(
    'a page full of %j is read within 2 seconds', (piece) => {
      const html = piece.repeat(Math.ceil(PAGE_BYTES / piece.length))
      const startedAt = performance.now()
      formatPageSection('https://site.test/', html)
      findSubpages(html, new URL('https://site.test/'), /\/about/, 3)
      expect(performance.now() - startedAt).toBeLessThan(2000)
    })
})

describe('internal addresses', () => {
  it.each(['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])(
    '%s is blocked', (ip) => expect(isPrivateIp(ip)).toBe(true))

  it.each(['ftp://a.com', 'http://localhost', 'http://a.com:8080', 'http://u:p@a.com', 'http://[::1]/'])(
    '%s is refused', (url) => expect(normalizeUrl(url)).toBeNull())

  it.each(['http://2130706433.', 'http://0x7f.1', 'http://127.1'])('%s resolves to a blocked IP', (url) => {
    const parsed = normalizeUrl(url)
    expect(parsed === null || isPrivateIp(parsed.hostname)).toBe(true)
  })
})
