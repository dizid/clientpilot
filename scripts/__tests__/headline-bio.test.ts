import { describe, expect, it } from 'vitest'
import { article, bios, headlines, HEADLINE_LIMIT, SHORT_BIO_LIMIT, type ProfileInput } from '../../src/lib/headline-bio'

const empty: ProfileInput = { role: '', skills: '', audience: '', outcome: '', years: '', tone: 'friendly' }
const full: ProfileInput = {
  role: 'React developer', skills: 'React, TypeScript, Node.js', audience: 'SaaS startups',
  outcome: 'ship features faster.', years: '5', tone: 'direct',
}

describe('headline and bio templates', () => {
  it('needs a role', () => {
    expect(headlines(empty)).toEqual([])
    expect(bios(empty)).toEqual([])
  })

  it('gives at least five unique headlines with only a role, without gaps', () => {
    for (const tone of ['friendly', 'direct', 'playful'] as const) {
      const list = headlines({ ...empty, role: 'designer', tone })
      expect(list.length).toBeGreaterThanOrEqual(5)
      expect(new Set(list).size).toBe(list.length)
      for (const line of list) expect(line).not.toMatch(/undefined| {2}|\| *$|\bfor *$/)
    }
  })

  it('keeps everything within the platform limits, also with maximum input', () => {
    const long: ProfileInput = {
      ...full, role: 'x'.repeat(60), skills: 'y'.repeat(120), audience: 'z'.repeat(60), outcome: 'w'.repeat(80),
    }
    for (const line of headlines(long)) expect(line.length).toBeLessThanOrEqual(HEADLINE_LIMIT)
    for (const bio of bios(long)) expect(bio.text.length).toBeLessThanOrEqual(bio.limit)
    expect(bios(full)[0]!.text.length).toBeLessThanOrEqual(SHORT_BIO_LIMIT)
  })

  it('tidies what people type', () => {
    const input = { ...full, role: 'a freelance developer', outcome: 'I help you to ship' }
    const text = [...headlines(input), ...bios(input).map((b) => b.text)].join('\n')
    expect(text).not.toMatch(/freelance freelance/i)
    expect(text).not.toMatch(/\ba a\b|help (you )?to to|I help you I help/i)
    expect(text).not.toContain('..')
  })

  it('does not repeat a skill that is already in the role', () => {
    expect(headlines(full).join('\n')).not.toMatch(/react react/i)
  })

  it('uses no numbers the visitor did not type', () => {
    const input = { ...full, years: '', skills: 'React' }
    const text = [...headlines(input), ...bios(input).map((b) => b.text)].join('\n')
    expect(text).not.toMatch(/\d/)
  })

  it('claims nothing the visitor did not type', () => {
    for (const tone of ['friendly', 'direct', 'playful'] as const) {
      const input = { ...empty, role: 'designer', tone }
      const text = [...headlines(input), ...bios(input).map((b) => b.text)].join('\n')
      expect(text).not.toMatch(/freelance|independent|available|open to|for hire|teams|shipped|results|updates|scope|how i work/i)
    }
  })

  it('picks a or an', () => {
    expect(article('Android developer')).toBe('an')
    expect(article('SEO consultant')).toBe('an')
    expect(article('UX designer')).toBe('a')
    expect(article('React developer')).toBe('a')
  })
})
