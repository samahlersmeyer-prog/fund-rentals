## Skills (check these first)
This repo ships skills in `.claude/skills/` (brainstorming executing-plans hallmark ponytail ponytail-audit ponytail-review security-audit systematic-debugging verification-before-completion writing-plans ui-feel match-and-fix ). Before starting a task, check which apply, read that SKILL.md, and follow it.
- **ponytail** — every coding task: smallest change that fully works; reuse what's already here. `ponytail-review` / `ponytail-audit` to trim bloat.
- **brainstorming → writing-plans → executing-plans** — new features or anything bigger than a quick fix.
- **systematic-debugging** — any bug: find the root cause before changing code.
- **verification-before-completion** — test it before calling it done.
- **hallmark** — any new page, section or redesign (`hallmark audit` scores without editing). Prefer it over frontend-design.
- **security-audit** — before handing the app to anyone, before launches, and after adding logins, firestore.rules, Apps Script endpoints or anything storing people's data. This repo only.
- **match-and-fix** — rebuild a screen to match a screenshot or URL and keep fixing until the match score passes ("make it look like this").
- **ui-feel** — any screen, button, form, sheet or animation: how it responds and moves (tap feedback, loading/empty/error states, iPhone Safari quirks); hallmark owns how it looks.
- **Before calling UI work done:** run `npm run test:e2e` (opens every page at iPhone + iPad size) and click through the screen you changed in a real browser.

## Model routing
The main session runs on Sonnet (`.claude/settings.json`). Hand work to the subagents in `.claude/agents/`:
- Searching, reading, lookups → **scout** (Haiku)
- Building and fixing → **builder** (Sonnet)
- Design, mystery bugs, auth/payments/security → **architect** (Opus) first, then **builder**

## Rules for this repo
- **It's public**, and GitHub Pages serves every file. Never commit screenshots, exports or anything with owner numbers, tenant details or deal prices (`.gitignore` blocks root images). Private data lives only in the P&L and deals sheets, read through `owner-dashboard/Code.gs`.
- **Changed `Code.gs`?** Bump `CODE_VERSION` in `Code.gs` and `SERVER_VERSION` in `dashboard/dashboard.js` to the same value. The Growth tab's Connections check shows a red "Server code" line until the live Apps Script matches.
- **Finance math** (returns, pay-down order, reserves) lives in `dashboard/finance.js`; run `node tests/finance.test.js` after changing it. Tax package math lives in `dashboard/tax.js`; run `node tests/tax.test.js`. `npm test` runs every file in `tests/`; the commit hook and GitHub run it too.
- **Never send real texts while testing.** Tenant texting stays off until the A2P registration is approved and Sam and Jack both see a test text; the server refuses every send unless the `TEXTS_ON` script property is `yes`.
- **Record tabs** (tenants, rent, to-dos, notes, contacts, bills, text log, homes, projects) live in the all-years sheet via `pnl_()` / `RECORD_TABS` in `Code.gs`, not the yearly P&L.

## Writing for people (STE-lite)
Any words a person reads (screen labels, help text, empty states, error messages, texts and emails the app sends, the owner's guide) follow Simplified Technical English (ASD-STE100), softened:
- Instructions: 20 words or fewer, one action per sentence, start with the verb ("Tap **Save**.").
- Active voice. Condition first ("If the card fails, try again.").
- One name per thing. Use the exact label on the button; never a synonym.
- Plain verbs (use, start, get, check). No tech words (sync, deploy, API, token, Firestore) in anything a customer sees.
- Errors say what happened and what to do next ("We couldn't save that. Check your signal and tap **Try again**.").
- Warnings go before the step, labeled **Important:**.
- Cut filler: simply, just, please note, basically. A friendly tone is fine; clear beats strict.
