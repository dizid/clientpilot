// T-1077: the build's sitemap check must reject the broken shape that went live in
// Dec 2026 (two <loc> in one <url>) and accept the real public/sitemap.xml.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { checkSitemap } from '../check-sitemap.mjs'

const SITE = 'https://clientpilot.dev'
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
const wrap = (body: string) => `${HEAD}\n${body}\n</urlset>\n`

describe('checkSitemap', () => {
  it('accepts the real public/sitemap.xml and lists every URL once', () => {
    const xml = readFileSync(join(__dirname, '..', '..', 'public', 'sitemap.xml'), 'utf8')
    const urls: string[] = checkSitemap(xml, SITE)
    expect(urls).toContain(`${SITE}/`)
    expect(urls).toContain(`${SITE}/blog/freelance-project-proposal-template`)
    expect(urls).toContain(`${SITE}/blog/freelance-developer-case-study`)
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('rejects two <loc> in one <url> (the Dec 2026 break)', () => {
    const xml = wrap(`  <url>
    <loc>${SITE}/blog/a</loc>
    <lastmod>2026-11-12</lastmod>
    <loc>${SITE}/blog/b</loc>
    <lastmod>2026-11-13</lastmod>
  </url>`)
    expect(() => checkSitemap(xml, SITE)).toThrow(/line 3: <url> has more than one <loc>/)
  })

  it('rejects a <url> that is never closed', () => {
    const xml = wrap(`  <url>\n    <loc>${SITE}/a</loc>\n  <url>\n    <loc>${SITE}/b</loc>\n  </url>`)
    expect(() => checkSitemap(xml, SITE)).toThrow(/opened again before <\/url>/)
  })

  it('rejects a missing </urlset>, stray text, a bare &, another host and duplicates', () => {
    const one = `  <url><loc>${SITE}/a</loc></url>`
    expect(() => checkSitemap(`${HEAD}\n${one}\n`, SITE)).toThrow(/must end with <\/urlset>/)
    expect(() => checkSitemap(wrap(`${one}\n  oops`), SITE)).toThrow(/expected a complete <url>/)
    expect(() => checkSitemap(wrap(`  <url><loc>${SITE}/a?x=1&y=2</loc></url>`), SITE)).toThrow(/bare "&"/)
    expect(() => checkSitemap(wrap('  <url><loc>https://example.com/a</loc></url>'), SITE)).toThrow(/is not on/)
    expect(() => checkSitemap(wrap(`${one}\n${one}`), SITE)).toThrow(/listed twice/)
  })
})
