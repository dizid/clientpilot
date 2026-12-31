// Where the mid-post ClientPilot box goes (T-1092): long posts are cut in two at the
// section heading nearest the middle, so the box never lands inside a list or a table.

/** Posts shorter than this many words only get the box at the end. */
export const LONG_POST_WORDS = 800

const wordCount = (html: string) => html.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length

/** [first half, second half] of a long post, or [whole post] for a short one. */
export function splitPostHtml(html: string): [string] | [string, string] {
  const totalWords = wordCount(html)
  if (totalWords < LONG_POST_WORDS) return [html]

  // The first heading is skipped: a box above it would sit right under the intro
  const headingPositions = [...html.matchAll(/<h[23][\s>]/g)].map((match) => match.index).slice(1)
  if (!headingPositions.length) return [html]

  const distanceFromMiddle = (position: number) => Math.abs(wordCount(html.slice(0, position)) - totalWords / 2)
  const cut = headingPositions.reduce((best, position) =>
    distanceFromMiddle(position) < distanceFromMiddle(best) ? position : best,
  )
  return [html.slice(0, cut), html.slice(cut)]
}
