# Illustration source decision

Verified 2026-11-26 from the publishers' own sites with Firecrawl. Check the license for each asset at download time and record its original URL, author, download date, and local file path before shipping it.

| Source | Fit for Mentrily | Usage terms and SVG access |
| --- | --- | --- |
| [unDraw](https://undraw.co/illustrations) | Calm editorial scenes for learning, onboarding, and empty states | [License](https://undraw.co/license) allows commercial use, modification, and use without attribution. It forbids repackaging as a competing asset collection and AI training. The license is **not MIT**. |
| [Storyset](https://storyset.com/) | Strongest option for customizable course, classroom, and hiring scenes; layer control and authored motion | [FAQ](https://storyset.com/faqs) confirms editable SVG, color/background/layer controls, and HTML inline SVG/CSS animation export. Free usage requires attribution to Storyset; a premium Flaticon license removes that requirement. |
| [Blush](https://blush.design/) | Artist-made character compositions for onboarding and success states | [License](https://blush.design/license) allows commercial end products and modifications without required attribution, but prohibits standalone redistribution. [Plans](https://blush.design/plans) say vector SVG downloads require Pro; the page showed $12/month billed annually when checked. |
| [DrawKit](https://www.drawkit.com/) | Polished coherent packs for product marketing and specific learning categories | [License](https://www.drawkit.com/license) allows commercial modification without attribution, but forbids standalone redistribution, use in design template creators, and AI training. Some packs have a fee. |
| [ManyPixels](https://www.manypixels.co/gallery) | Broad free gallery for secondary empty states | Its [gallery license](https://www.manypixels.co/gallery) states commercial use and modification without attribution. Keep a record for each asset selected. |
| [Open Peeps](https://www.openpeeps.com/) and [Open Doodles](https://www.opendoodles.com/) | Flexible hand-drawn characters and playful states | The official sites identify their work as CC0 and provide SVG downloads. Their visual styles are less aligned with the current Mentrily editorial scenes. |

## Verified Bundled Asset Provenance (`undraw-editorial.json`)

- **Source Gallery:** [unDraw Illustrations](https://undraw.co/illustrations) by Katerina Limpitsouni
- **License Terms:** [unDraw License](https://undraw.co/license) — permits commercial use, adaptation, and recoloring without required attribution; prohibits competing gallery redistribution or AI/ML training (not MIT).
- **Extracted Mirror Revision:** `balazser/undraw-svg-collection` commit `9c02f9893198f7bce6e514be2de2b6c544775ab1`, inspected & imported `2026-11-26` into [`apps/web/src/components/illustrations/undraw-editorial.json`](file:///home/xisense/Desktop/Mentrily/mentrily-gem/apps/web/src/components/illustrations/undraw-editorial.json).
- **15 Bundled Scenes (recolored to Mentori CSS tokens with transparent outer canvas):**
  `bookshelves`, `business-analytics`, `code-review`, `collaboration`, `designer-mindset`, `education`, `educator`, `group-video`, `hire`, `learning`, `online-test`, `pair-programming`, `secure-login`, `server-cluster`, `video-call`.
- **Token Harmonization:** `#3f3d56` / `#2f2e41` -> `var(--foreground)`, `#fff` -> `var(--surface)`, `#f2f2f2` / `#f0f0f0` -> `var(--surface-muted)`, `#e6e6e6` -> `color-mix(in oklch, var(--foreground) 9%, transparent)`, `#ccc` -> `color-mix(in oklch, var(--foreground) 18%, transparent)`, and primary strokes -> `var(--illo-accent, var(--primary))`.

## Decision for the current rebuild

1. Keep one coherent illustration family per product surface (`undraw-editorial.json` rendered transparently via [`EditorialIllustration.tsx`](file:///home/xisense/Desktop/Mentrily/mentrily-gem/apps/web/src/components/illustrations/EditorialIllustration.tsx) directly on card paper or pastel surfaces with zero mismatched background tiles), `@phosphor-icons/react` Duotone for UI controls, and service logos solely where integrations appear.
2. Use Storyset selectively only where animated multi-layer character poses materially add pedagogical clarity (requiring attribution or a paid Flaticon commercial license).
3. Avoid importing full vendor monoliths into client bundles; keep legacy zip archives and unreferenced PNG packs excluded from runtime imports until reviewed cleanly under MEN-14.

These terms concern use of art in Mentrily's interface. They do not authorize making the assets available as a downloadable library, stock pack, template builder, or model training set.
