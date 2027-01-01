# ClientPilot

AI-powered freelance client acquisition platform — generates personalized outreach content based on freelancer profile and target client context.

## Deployment

- **Netlify site ID:** `bb78ccb7-9663-4b41-bcd8-b3c2d6a23029`
- **Netlify site name:** `clientpilot-app`
- **Production URL:** https://clientpilot.dev (the old https://clientpilot-app.netlify.app 301-redirects there via netlify.toml)
- **GitHub repo:** `dizid/clientpilot`
- **Neon project ID:** `flat-meadow-93593842`
- **Neon database:** `neondb`
- **Firebase project:** `clientpilot-dizid`
- **Production domain:** https://clientpilot.dev
- **Stripe price IDs (LIVE):** Pro monthly `price_1TJr2B8gBja0qkMx2ZfnugJ4`, Lifetime `price_1TJr2H8gBja0qkMxM6sic98C`
- **Stripe product IDs (LIVE):** Pro `prod_UIRvS6cB4lWbzM`, Lifetime `prod_UIRwCCNZUq3vx6`
- **Stripe webhook (LIVE):** `we_1TJr2K8gBja0qkMxLfDqp29A` → `https://clientpilot.dev/.netlify/functions/stripe-webhook`

## Prerendered landing page (since 2026-11-10, T-0179)
`npm run build` also builds `src/entry-server.ts` with `vite build --ssr` (into `dist-ssr/`, gitignored) and runs `scripts/prerender.mjs`: it saves the untouched SPA shell as `dist/app-shell.html` (homepage canonical removed) and writes the rendered landing page into `dist/index.html` with `data-ssg-route="/"`. `netlify.toml`'s SPA fallback serves `app-shell.html` only for the app routes it lists (/login, /onboarding, /workspace, /generate, /settings, /upgrade/*, /dashboard = Stripe's success_url, /content/*), so those never show the landing HTML. **A new app route needs its own line in netlify.toml**, or it gets a 404. Every other unknown path gets `dist/404.html` (the shell + noindex) with a real 404 status; the router then shows the homepage or "Post not found" as before. `/pricing` 301s to `/#pricing` (T-0636, Nov 21). `src/main.ts` hydrates (createSSRApp) only when `data-ssg-route` matches the path. The prerender fails the build if the landing page renders without an `<h1>`.
- Code that runs while rendering the landing page must not touch `window`/`localStorage` at render time (do it in `onMounted` or guard with `typeof window`); the router uses memory history in SSR.
- `App.vue` shows public routes without waiting for Firebase's login check (only `meta.requiresAuth` routes keep the spinner); before this the landing page was a spinner until Firebase answered.
- Landing FAQ lives in `src/content/landing-faqs.ts`: the page shows it (answers use `v-show`, so the prerendered HTML holds every answer) and the prerender turns it into the homepage's FAQPage JSON-LD. Landing, FAQ and `public/llms.txt` claims must match `netlify/functions/lib/prompts.mts` (7 posts, 6 templates, one 600-900 word article, 5-part platform profile, 6 pitch formats) and the plan rules (regenerating is Pro-only; cancelling is by email, no Settings button) (T-0636).

## Blog (since 2026-11-11, T-0352)
Posts live in code, no database: one file per post in `src/content/posts/<slug>.ts` (shape in `types.ts`; registry `index.ts` picks up every file). `/blog` and `/blog/<slug>` are prerendered to `dist/blog.html` and `dist/blog/<slug>.html` (no trailing-slash redirect on Netlify) with their own title, description, canonical and BlogPosting JSON-LD. `/blog` also has Blog JSON-LD listing every post; posts have `og:type` article + `article:published_time`/`modified_time`. Modified date = the later of `date` and `checked` (posts were checked Nov 11 but dated Nov 12-14; a modified date before the published date is invalid) (T-0636, Nov 24).
- To add a post: add the file, add its URL to `public/sitemap.xml` and a line to `public/llms.txt` as a Markdown link (`- [Title](https://clientpilot.dev/blog/<slug>): what it covers`; Lighthouse's llms-txt check fails on bare URLs), build. The prerender stops the build if the post uses a tag outside the allowed list, has style/class attributes, a description outside 120-170 characters, no https sources, or is missing from the sitemap. It also stops on a malformed `public/sitemap.xml` (`scripts/check-sitemap.mjs`: each `<url>` closed, one `<loc>` per block, no duplicates; T-1077, after a copy-paste dropped two `</url><url>` pairs and Search Console flagged it). Add a new post as its own complete `<url>...</url>` block.
- Every fee, number or rule in a post links to the page it came from (`sources`) and the post shows its `checked` date. No invented stats.
- IndexNow key file: `public/3a21ab3ea1ff0c44abe9a7620a6dd10f.txt`. After a post goes live: POST `https://api.indexnow.org/indexnow` with host `clientpilot.dev`, that key and the new URLs.
- Footer link "Blog" on the landing page; every post ends with a ClientPilot box (`src/components/BlogCta.vue`: "Start free" to `/login`, prices to `/#pricing`), and posts of 800+ words also get it at the section heading nearest the middle (`src/content/split-post.ts`). Clicks send `cta_click` with `source: blog_<slug>`, `placement` (mid/end) and `target` (start_free/pricing) (T-1092).
- "Related guides" box under each post (T-0636, Nov 21): a post's `related` field lists up to 3 hand-picked slugs (`relatedPostsFor()` in `src/content/posts/index.ts`; without it the newest other posts show). The prerender stops the build on an unknown slug, a duplicate, the post itself or more than 3. Give a new post a `related` list and add it to 1-2 older posts' lists, so no guide is left without links from other guides.

## Database Schema

All IDs are UUID (`gen_random_uuid()`). Tables:

- **users** — `id`, `firebase_uid` (unique), `email`, `name`, `avatar_url`, `stripe_customer_id`, `plan` (free/pro/lifetime), `plan_expires_at`, `generations_used`, `created_at`, `updated_at`
- **profiles** — `id`, `user_id` FK, `headline`, `bio`, `skills` TEXT[], `tech_stack` TEXT[], `experience_years` INT, `projects` JSONB, `social_links` JSONB, `target_market`, `pricing_model`, `availability`, `created_at`, `updated_at`
- **generations** — `id`, `user_id` FK, `type`, `content` JSONB, `target_id` FK (nullable), `created_at`
- **targets** — `id`, `user_id` FK, `name`, `niche`, `platform`, `pain_point`, `created_at`
- **pieces** — `id`, `user_id` FK, `generation_id` FK, `type`, `label`, `content` TEXT, `status` (draft/used/replied), `updated_at`, `created_at`
- **rate_limit_events** — `id` BIGSERIAL, `user_id` FK (cascade), `action`, `created_at` — durable per-user rate limits (`lib/rate-limit.mts`), rows older than 1 day pruned automatically

Indexes: `idx_pieces_user_type`, `idx_pieces_status`, `idx_targets_user`, `idx_rate_limit_user_action_time`

## Architecture

### Frontend (Vue 3 + Pinia)
- **Views:** Landing, Login, Onboarding (4-step with validation + auto-save), Workspace (content management), Generate (with target context modal), Settings
- **Stores:** `auth` (Firebase + plan), `profile` (user profile), `content` (pieces + stats + CRUD), `toast` (notifications)
- **Key components:** ContentCard (edit/copy/status/regenerate/delete per piece), WorkspaceSidebar (type tabs), StatsBar, TargetContextModal, DistributionGuide (per-type next steps)

### Backend (Netlify Functions)
- **Auth:** Firebase Admin SDK verifies ID tokens, upserts user in DB
- **AI:** Anthropic Claude API (`claude-sonnet-4-20250514`) generates content, responses parsed into individual pieces
- **Content types:** `linkedin_posts` (10), `outreach_templates` (9), `devto_article` (1), `platform_profile` (5), `portfolio_page` (7), `elevator_pitch` (6)
- **Piece lifecycle:** Generated → individual pieces stored → edit/regenerate/status track → stats aggregation
- **Import (no forms):** `import-profile` (portfolio URL / GitHub / pasted CV → draft profile) and `import-target` (prospect URL → niche/platform/pain point). Both return drafts only; URL fetching goes through `lib/web-fetch.mts` (SSRF guard runs inside the socket DNS lookup — keep using it for any user-supplied URL)
- **GitHub import (T-1229):** a GitHub username, github.com address or `owner/repo` in either import field goes to `lib/github.mts`. With GitHub as the only source the draft is built by rules from the public API + READMEs: no AI call, under a second, nothing invented. GitHub + website/CV still uses the AI, with the READMEs as extra source. Over GitHub's limit (60 calls/hour per server IP without `GITHUB_TOKEN`) it reads the public GitHub page with the AI instead. Repo data is only used when GitHub says `private: false` (a token can see its owner's private repos): keep that check
- **Ship-to-Post (T-1229):** `/workspace?tab=ship_post`, Pro and Lifetime (checked in `ship-post.mts`, a synchronous function). Commit / PR / release / any public page and/or a note → "LinkedIn update" + "Client update". Stored without a migration: `generations.type` has a CHECK on the six original types, so the run is saved as `linkedin_posts` with `content.kind = 'ship_post'` and `content.source`; its pieces have type `ship_post`. Status 'used' shows as "Posted"; the last 3 posted LinkedIn updates are the tone examples for the next one
- **Rate limits:** `checkRateLimit(userId, action)` on generate (30/h), regenerate (60/h), import_profile (10/h), import_target (20/h), ship_post (20/h)
- **Validation:** Shared `lib/validate.mts` (requireString, requireUUID, requireOneOf, optionalString) used by all mutating endpoints
- **Profile JSON (since 2026-11-21, T-0636):** save-profile checks `projects` / `social_links` / `tech_stack` with `checkProjects`, `checkSocialLinks`, `checkStringList` (limits in `PROFILE_LIMITS`) and stores the normalized 5-field projects, because `buildProfileContext` calls `p.tech.join` and every field ends up in each AI prompt. A new profile field needs a check there too
- **Payments:** Stripe Checkout for Pro ($9/mo subscription) and Lifetime ($69 one-time), webhook handles plan updates
- **Pricing buttons → checkout (since 2026-11-11, T-0427):** the landing page's 'Start Pro' / 'Get Lifetime Access' go to `/upgrade/pro` / `/upgrade/lifetime` (`src/views/UpgradeView.vue`): sign-in first if needed (`/login?redirect=`), then straight to Stripe Checkout for that plan; this route is allowed without a finished profile (router guard exception), already-Pro users go to `/workspace`. Other landing buttons still go login → onboarding. Price IDs are hard-coded in UpgradeView, SettingsView, GenerateView, `src/lib/checkout-tracking.ts` (also the amounts GA4 gets) and `netlify/functions/lib/plans.mts`: change them together.
- **Webhook and Lifetime (since 2026-11-11, T-0430):** `stripe-webhook.mts` subscription events (deleted, updated, invoice.payment_failed) only change users whose plan isn't 'lifetime' (`AND plan IS DISTINCT FROM 'lifetime'`), so an old Pro subscription's late events can't drop a $69 Lifetime buyer to Free.

### Key Patterns
- All functions: `export default async (req: Request) => { ... }` with `authenticateRequest(req)` guard; top-level catch returns `{ status: errorStatus(e) }` (401 for `AuthError`, else 500)
- Security headers + CSP live in `netlify.toml`; the CSP hash covers the inline gtag script in `index.html` — recompute if that script changes
- DB: `query(sql, params)` from shared pool, parameterized queries only
- Imports use `.mjs` extension in functions (esbuild resolves `.mts` → `.mjs`)
- Frontend API layer: Axios with Firebase token interceptor at `/.netlify/functions`
- Optimistic updates in content store with rollback on error
- Input validation via `validate()` helper at top of every mutating function, returns 400 on failure

### Phone + screen-reader rules (since 2026-11-22, T-0636)
- Every page has one `<h1>` and one `<main>` (nav and footer outside it); headings go h1 → h2 → h3 without skips. Where a page had no title, an existing line became the h1 with the same classes (Tailwind's reset gives h1 no own size/weight): Workspace tab title, Login "Sign in to start getting clients", import screen "Skip the forms" / "Here's what we found".
- Every field has a name: `<label for>` + `id` (ids `ob-*` in onboarding, `target-*` in the Generate modal, `import-*` in ProfileImport), or `aria-label` when there's no visible label. An icon box around an input is a `<label>`, so tapping anywhere in the box focuses the field.
- Tap targets ≥ 24 px without moving anything: padding + the same negative margin (`py-1 -my-1`, `p-2 -m-2`).
- User text (generated pieces, emails, names) gets `break-words` (plus `min-w-0` in a flex row), so a long URL or address can't make the page scroll sideways at 320 px.
- `src/style.css`: on touch screens, `input`/`textarea` with `text-xs`/`text-sm` and `select.text-sm` get 16 px text (iPhone Safari zooms the page in on smaller fields). The 12 px status pill (`select.text-xs` on content cards) is left as is on purpose.
- `src/style.css`: `prefers-reduced-motion: reduce` cuts all animations/transitions short.
- `src/lib/markdown.ts` (Dev.to article preview in the workspace) renders `#`/`##`/`###` as h2/h3/h4 with the old size classes, so an article title isn't a second h1 (Nov 24). Copy still copies the raw markdown.
- Keyboard (Nov 25): `html:has(nav.fixed)` has `scroll-padding-top: 4.5rem`, so Shift+Tab never parks focus under the fixed 64 px top bar; the landing's `#demo`/`#features`/`#pricing` sections carry `-scroll-mt-18` to cancel it (their links land where they always did). A new in-page anchor on the landing page needs `-scroll-mt-18` too. The app's phone menu (AppNav) closes on Escape (focus back to the Menu button) and when focus leaves the top bar. The Generate page's target dialog makes `#app` inert while open, focuses the dialog panel (not the URL field: no phone keyboard pop-up) and returns focus to the button that opened it. Its overlay is `flex overflow-y-auto overscroll-contain` with `m-auto` on the panel: centred when it fits, scrollable when it doesn't (a phone held sideways cut off Close and Skip before). A new dialog should do the same (it's teleported to `<body>`, outside `#app`).
- **Round 8 (T-0636, Dec 8 2026): phone Back in the setup.** The import screen, its review and the 4 form steps are one page (`/onboarding`), so the phone's Back button left sign-up from any of them (back to the sign-in page). Each screen now has its own address: `?step=1..4` (form), `?step=review` (import result), `?step=import` (import opened from the Projects step); `/onboarding` without a step is the screen the user started on (import for a new user, else step 1). `OnboardingView` `goTo()`: Next, step dots, import → form and import → review add a history step; the form's "Back" and the review's "Try another source" use the real Back when the history step before is that screen, else replace this step; "Fill in the form manually" / "Edit everything in detail" use the real Back when the import was opened from that form step, else add a step. So steps never pile up. A route watcher on `?step` shows the screen and focuses its title (`h2[data-step-title]` / the import `h1`, `tabindex=-1 outline-none`); the router's `scrollBehavior` starts each step at the top. `ProfileImport` stays mounted (`v-show`) once shown, so Back to it keeps the URL and the review and never re-runs the AI import; it emits `reviewed`/`startOver` and follows `showReview`. A reload on `?step=review` opens `/onboarding` (no result left to show). AppNav's phone menu closes on `popstate` (the page no longer changes between steps). The router guard cancels (`return false`) a profile-less user's top-bar link from inside the setup, so they stay on their step (before, the redirect to the same `/onboarding` did nothing either; now the address has a step, so it would have jumped to the start). Each step is now a GA page view (`/onboarding?step=2`, like the workspace tabs). A new setup screen needs a `?step` value in `screenOf()`. Sideways phones (667x375, 740x360, 568x320): nothing cut off, too wide or under the top bar, keyboard clean. Test scripts: `~/AI-COMPANY/output/T-0636-clientpilot8-scripts/` (`behave.cjs` Back/Forward/focus, `phone.cjs` with WxH sizes + CUT check, `menu.cjs`)

## E2E Tests

`e2e/new-user-journey.spec.ts` drives the full no-forms journey (landing URL → Google sign-in → auto import → first targeted outreach) against the local Vite dev server with real functions and real Claude calls.

- Login: Firebase **Auth emulator** (throwaway users, prod auth untouched) — `VITE_FIREBASE_AUTH_EMULATOR_HOST` is set only by `playwright.config.ts`
- Database: **must** be a Neon branch — `E2E_DATABASE_URL` is required, the config refuses to run without it
- Run: `NODE_OPTIONS=--network-family-autoselection-attempt-timeout=3000 E2E_DATABASE_URL=<branch url> npm run test:e2e` (the NODE_OPTIONS flag is needed on slow networks; Node's default 250ms per-address connect timeout fails against Neon)
- CSP is bypassed locally (it only allows the real Firebase auth domain); verify production CSP separately after deploy
