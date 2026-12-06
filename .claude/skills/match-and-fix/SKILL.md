---
name: match-and-fix
description: Rebuild a screen, page or flow to match a reference (screenshot, live URL, or a client's current tool) and keep fixing until a measured match score passes. Use whenever Sam says "make it look like this", "match this screenshot", "copy how X works", "rebuild their current tool", or hands over a reference image or URL for a hub, site or app screen, even if he never says "match and fix".
---

# Match and fix

Build something, then prove it matches the reference before calling it done. "Looks close" is not done; a score and a list of remaining differences is.

## When it fits (and when it doesn't)

- Fits: a client screen that should look/behave like their current tool, a design Sam likes, a mockup image, a page from one of his own sites to reproduce elsewhere.
- Skip it for quick internal tools or when there's no reference. It costs extra time and tokens per screen.
- Don't copy someone else's brand. Match layout, flow and feel; swap in the client's own name, logo, colors and copy unless the reference is the client's own product or open source with a license that allows it. If the reference is a closed-source product's exact branding, say so and use the client's brand instead.

## Setup (once per repo)

```bash
npm i -D playwright pixelmatch pngjs
npx playwright install chromium
```

Copy `scripts/compare.mjs` from this skill into the repo (e.g. `tools/compare.mjs`) and add `.match/` to `.gitignore`.

## The loop

1. **Study.** Look at the reference closely before writing code. Write a short checklist into `.match/notes.md`: layout grid and widths, fonts and sizes, colors (hex if you can read them), spacing, every visible element, and for behavior, what each control does. This checklist is what you check against later, so be specific ("3 cards per row, 24px gap", not "cards").
2. **Build.** Write the screen in the repo's existing stack and style. Use real structure (components, CSS variables), not absolute-positioned pixel hacks, because the result has to be maintainable for the client.
3. **Check.** Start the dev server, then run:
   - Against an image: `node tools/compare.mjs --url http://localhost:PORT/path --ref path/to/ref.png`
   - Against a live page: `node tools/compare.mjs --url http://localhost:PORT/path --ref-url https://... --width 1280 --height 800`
   - Phone layout: add `--width 390 --height 844` (and use a phone-sized reference).
   - Behavior: add `--steps steps.json` with the same clicks/typing on both, and `{"shot":"name"}` wherever states should match. Needs `--ref-url`.
   Then open `.match/*-build.png`, `*-ref.png` and `*-diff.png` with the Read tool and look at them. Red in the diff is where they differ. Use your eyes as well as the number: list the top differences in plain words.
4. **Fix and repeat.** Fix the biggest visible differences first (layout and sizes before colors before 1px nudges). Re-run. Keep a one-line log per round in `.match/notes.md` (`round 3: 88.4% → 93.1%, fixed header height + card gap`).

## When to stop

- Pass: overall score ≥ 95% (or the bar Sam sets) **and** no remaining difference you'd notice at a glance.
- Stop early and report if two rounds in a row gain less than 1 point, or after 8 rounds. Pixel scores plateau on things that don't matter (font rendering, a photo you swapped for the client's own, live data). Say which differences are left and whether they're intentional.
- Intentional differences (client branding, real data instead of sample data) are fine. Note them so the score isn't misread.

## What it can't see

The loop only checks what renders. Hidden logic (payments, double-booking rules, permissions, emails sent) isn't in a screenshot. If the reference tool does something important behind the scenes, ask Sam how it should work instead of guessing.

## Report back

End with: final score, number of rounds, the build/ref/diff images for the main screen, remaining differences (intentional vs. not), and anything that needs Sam's decision. Then follow the repo's normal ship rules.
