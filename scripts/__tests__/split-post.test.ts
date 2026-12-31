// Position of the mid-post ClientPilot box (src/content/split-post.ts, T-1092)
import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LONG_POST_WORDS, splitPostHtml } from '@/content/split-post'

const postsDir = new URL('../../src/content/posts/', import.meta.url)
const slugs = readdirSync(postsDir)
  .filter((file) => !['index.ts', 'types.ts'].includes(file))
  .map((file) => file.replace(/\.ts$/, ''))

describe('splitPostHtml', () => {
  it('leaves a short post whole', () => {
    const html = '<h2>One</h2><p>text</p><h2>Two</h2><p>text</p>'
    expect(splitPostHtml(html)).toEqual([html])
  })

  it('leaves a long post without a second heading whole', () => {
    const html = `<h2>One</h2><p>${'word '.repeat(LONG_POST_WORDS)}</p>`
    expect(splitPostHtml(html)).toEqual([html])
  })

  it.each(slugs)('%s: nothing lost, no list or table cut open, box near the middle', async (slug) => {
    const { default: post } = await import(`../../src/content/posts/${slug}.ts`)
    const parts = splitPostHtml(post.html)
    expect(parts.join('')).toBe(post.html)
    if (parts.length === 1) return
    for (const tag of ['p', 'ul', 'ol', 'li', 'table', 'blockquote']) {
      const opened = parts[0].match(new RegExp(`<${tag}[\\s>]`, 'g'))?.length ?? 0
      const closed = parts[0].match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0
      expect(opened, `<${tag}>`).toBe(closed)
    }
    const share = parts[0].length / post.html.length
    expect(share).toBeGreaterThan(0.25)
    expect(share).toBeLessThan(0.75)
  })
})
