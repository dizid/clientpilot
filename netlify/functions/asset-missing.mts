// A request for a build file that does not exist (e.g. an old chunk after a deploy).
// netlify.toml caches /assets/* for a year, and Netlify puts that header on its own 404
// too, so a missing file would stay "missing" in the browser. This function only runs
// when there is no static file (preferStatic) and answers with a 404 that is not cached.
export default async () =>
  new Response('Not found', {
    status: 404,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
  })

export const config = { path: '/assets/*', preferStatic: true }
