import { describe, expect, it } from 'vitest'
import { LANDING_GUIDES } from '../../src/content/landing-guides'
import { findPost } from '../../src/content/posts'

describe('landing page guide links', () => {
  it('point to existing posts and use their titles', () => {
    for (const guide of LANDING_GUIDES) {
      expect(findPost(guide.slug)?.title, guide.slug).toBe(guide.title)
    }
  })
})
