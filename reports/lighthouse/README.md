# Lighthouse mobile, T-1187 (1 Jan 2027)

`before-*` = https://clientpilot.dev, `after-*` = preview https://t1187--clientpilot-app.netlify.app. Pages: home (the product page, incl. pricing), blog post `/blog/freelance-platform-fees-compared`, blog index. Public Firebase key redacted.

| Page | Perf | A11y | Best pr. | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| home before | 77 | 96 | 100 | 100 | 1.2 s | 1090 ms | 0 |
| home after | 76 | 96 | 100 | 100 | 1.4 s | 1120 ms | 0 |
| blog before | 74 | 95 | 100 | 100 | 1.4 s | 1480 ms | 0 |
| blog after | 88 | 95 | 100 | 100 | 1.5 s | 470 ms | 0 |
| blog index before | 94 | 100 | 100 | 100 | 1.2 s | 290 ms | 0 |
| blog index after | 88 | 100 | 100 | 100 | 1.4 s | 460 ms | 0 |

Performance scores swing with the laptop's load (other jobs were running). Home, 3 runs in turn: live 88 / 94 / 95, preview 72 / 94 / 92; page weight 608 vs 609 KiB. None of the changes affects a first visit, so the differences are noise, not gains or losses.

## Findings
| Finding | Action |
|---|---|
| `/assets/*` (hashed names) sent with `max-age=0`: re-checked on every visit | Fixed: cached 1 year, `immutable` |
| TBT: mostly Google Analytics `gtag.js` (~185 KiB, 76 KiB unused) | Left: already loaded after `load`; delaying more loses visits in analytics |
| Google sign-in iframe (~130 KiB) on public pages | Left: removing Firebase's preload can make Safari/phone block the sign-in popup |
| Every blog page downloads the text of all posts (58 KiB gzipped) | Follow-up: load posts one by one (changes hydration) |
| Icon font swaps late (345 ms, icons only, not LCP); CSS render-blocking 130 ms; 18 KiB unused CSS | Left: small gain |
| Buttons in brand purple: contrast 4.46 (needs 4.5) | Follow-up: colour change, not performance |
| Images | No content images on public pages: nothing to resize |

Note: Netlify also puts the 1-year header on a missing `/assets/` file (404). It only matters if that exact file name comes back (a rollback) after a browser asked for it while it was gone.
