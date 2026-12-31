// Strict check of public/sitemap.xml (T-1077). scripts/prerender.mjs runs it during
// `npm run build`, so a malformed sitemap stops the build instead of shipping.
// Dec 2026: two <url> blocks had lost their </url><url> lines, which left two <loc>
// in one block: Search Console flagged 4 warnings and skipped those URLs.
//
// The sitemap is hand-written in one fixed shape, so this reads exactly that shape:
// the XML declaration, one <urlset>, then only <url> blocks holding plain-text
// <loc> (required), <lastmod>, <changefreq> and <priority>, each at most once.
// Anything else (a missing close tag, a stray element or text, a doubled field)
// fails with the line number, which also covers XML well-formedness for this file.

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>'
const URLSET_OPEN = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
const URLSET_CLOSE = '</urlset>'
const URL_BLOCK = /\s*<url>([\s\S]*?)<\/url>\s*/y
const FIELD = /\s*<(loc|lastmod|changefreq|priority)>([^<]*)<\/\1>\s*/y
const CHANGEFREQS = new Set(['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'])
// A bare "&" is invalid XML; only the five predefined entities may appear in text.
const BARE_AMPERSAND = /&(?!(amp|lt|gt|quot|apos);)/

/** 1-based line number of a character offset in the file. */
function lineAt(xml, offset) {
  return xml.slice(0, offset).split('\n').length
}

/** Throws if one field's text is not valid for its element. */
function checkField(name, value, siteUrl, where) {
  if (BARE_AMPERSAND.test(value)) throw new Error(`${where}: <${name}> has a bare "&" (write &amp;)`)
  if (name === 'loc' && !value.startsWith(`${siteUrl}/`)) {
    throw new Error(`${where}: <loc> ${value} is not on ${siteUrl}/`)
  }
  if (name === 'lastmod' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${where}: <lastmod> "${value}" is not YYYY-MM-DD`)
  }
  if (name === 'changefreq' && !CHANGEFREQS.has(value)) {
    throw new Error(`${where}: <changefreq> "${value}" is not a sitemap value`)
  }
  if (name === 'priority' && !(/^(0(\.\d)?|1(\.0)?)$/.test(value))) {
    throw new Error(`${where}: <priority> "${value}" is not 0.0-1.0`)
  }
}

/**
 * Checks the sitemap text and returns its <loc> URLs in file order.
 * Throws an Error naming the line of the first problem.
 * @param {string} xml - contents of public/sitemap.xml
 * @param {string} siteUrl - e.g. "https://clientpilot.dev" (no trailing slash)
 * @returns {string[]}
 */
export function checkSitemap(xml, siteUrl) {
  const text = xml.trim()
  if (!text.startsWith(XML_DECLARATION)) throw new Error(`sitemap.xml: must start with ${XML_DECLARATION}`)
  const openAt = text.indexOf(URLSET_OPEN)
  if (openAt === -1 || text.slice(XML_DECLARATION.length, openAt).trim() !== '') {
    throw new Error(`sitemap.xml: ${URLSET_OPEN} must follow the XML declaration`)
  }
  if (!text.endsWith(URLSET_CLOSE)) throw new Error(`sitemap.xml: must end with ${URLSET_CLOSE}`)

  const bodyStart = openAt + URLSET_OPEN.length
  const bodyEnd = text.length - URLSET_CLOSE.length
  const urls = []
  const seen = new Set()
  let pos = bodyStart

  while (pos < bodyEnd) {
    URL_BLOCK.lastIndex = pos
    const block = URL_BLOCK.exec(text)
    if (!block || block.index + block[0].length > bodyEnd) {
      throw new Error(`sitemap.xml line ${lineAt(text, pos)}: expected a complete <url>...</url> block`)
    }
    const where = `sitemap.xml line ${lineAt(text, block.index + block[0].indexOf('<url>'))}`
    const inner = block[1]
    if (inner.includes('<url>')) throw new Error(`${where}: <url> opened again before </url>`)

    // Read the block's fields one by one; anything that isn't a known field fails.
    const fields = new Map()
    let fieldPos = 0
    while (fieldPos < inner.length) {
      FIELD.lastIndex = fieldPos
      const field = FIELD.exec(inner)
      if (!field) {
        if (inner.slice(fieldPos).trim() === '') break
        throw new Error(`${where}: unexpected content in <url>: "${inner.slice(fieldPos).trim().slice(0, 60)}"`)
      }
      const [, name, value] = field
      if (fields.has(name)) throw new Error(`${where}: <url> has more than one <${name}> (a missing </url><url>?)`)
      checkField(name, value, siteUrl, where)
      fields.set(name, value)
      fieldPos = FIELD.lastIndex
    }

    const loc = fields.get('loc')
    if (!loc) throw new Error(`${where}: <url> has no <loc>`)
    if (seen.has(loc)) throw new Error(`${where}: ${loc} is listed twice`)
    seen.add(loc)
    urls.push(loc)
    pos = URL_BLOCK.lastIndex
  }

  if (urls.length === 0) throw new Error('sitemap.xml: has no <url> entries')
  return urls
}
