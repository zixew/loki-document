# LokiDocument Design System

Brand: LokiDocument (Local-First Document Studio)
Design Reference: NoUploadPDF design system (`https://designmd.ai/laxmimerit/nouploadpdf`)
Aesthetic: Clean Modern Utility Studio (warm-neutral flat tonal surfaces, deep ink typography, trust emerald accents, zero classic serifs)
Antislop Dials: ENERGY 2, RHYTHM 2, MOTION 3

## Visual Decision Rationale

- **Palette**: Warm-neutral canvas (`#F7F6F3`) paired with pure white flat surfaces (`#FFFFFF`) in Light Mode, and deep graphite (`#111113` / `#1A1A1E`) in Dark Mode. Flat tonal layering replaces muddy drop shadows with crisp `1px` hairlines (`#E4E2DC` / `#2A2A30`).
- **Accent**: Deep Trust Emerald (`#007D50`) signals local-first privacy, completed conversions, and primary download CTAs, while high-contrast ink (`#17171A` light / `#EDEDEA` dark) anchors standard primary action buttons. On dark surfaces, `--accent-text` (`#5FD49E`) guarantees over `9:1` legibility for accent text, icons, and active borders.
- **Typography**: `Instrument Sans` (weights 400, 500, 600, 700) provides sharp, contemporary geometric-humanist clarity across hero display titles, workspace headings, and dense tool controls with zero classic serif ornamentation. `JetBrains Mono` (weights 400, 500) aligns file sizes, compression savings, DPI values, page counts, and queue statuses using tabular figures.
- **Flat Tonal Hierarchy**: Cards sit flat on `#FFFFFF` / `#1A1A1E` with `1px solid var(--border-hairline)`. Hover shifts border color to `var(--ink-primary)` with a crisp `translateY(-2px)` lift over `150ms`. Dropzones use `1.5px dashed var(--border-strong)` transitioning to `var(--accent-soft-bg)` and `var(--accent-vermilion)` on dragover.
- **Spacing**: A 4px base grid (4, 8, 12, 16, 20, 24, 28, 32, 48px) maintains consistent rhythm across toolbars, compression presets, YouTube bulk queues, and inspectors while preserving `44px` minimum tap targets on touch viewports.
- **Radius**: Crisp `4px`, `8px`, and `12px` corners echo trimmed paper sheets and precision utility frames.
- **2D and 3D Motion**: Pointer-reactive 3D paper-stack depth, format-driven sheet fanning, folio folding, and an OCR scanline sweep communicate real local processing while honoring `prefers-reduced-motion` and a manual pause toggle.

## Verified WCAG AA Color Tokens

Every foreground/background pair below is verified with `antislop-human/contrast-check.py` (WCAG AA normal text `>= 4.5:1`).

### Light Mode (`:root`)

| Token | Value | Role | Verified Contrast |
| --- | --- | --- | --- |
| `--bg-canvas` | `#F7F6F3` | Warm-neutral studio canvas background | Base |
| `--bg-surface` | `#FFFFFF` | Flat card, topbar, and primary panel surface | Base |
| `--bg-elevated` | `#FBFAF8` | Subtle tonal well, dropzone, and inspector surface | Base |
| `--bg-chip` | `#F1EFEA` | Tag pills, counts, progress tracks, and chips | Base |
| `--ink-primary` | `#17171A` | Primary headings, body text, and card hover border | `16.55:1` on canvas / `17.89:1` on surface |
| `--ink-secondary` | `#55544F` | Descriptions, metadata, and helper copy | `7.02:1` on canvas / `7.59:1` on surface |
| `--border-hairline` | `#E4E2DC` | Crisp 1px flat tonal divider | Structural |
| `--border-strong` | `#D6D3CB` | Dashed dropzones, inputs, and secondary buttons | Structural |
| `--accent-vermilion` | `#007D50` | Trust emerald fill for downloads, success CTAs, and progress fills | `5.19:1` with `#FFFFFF` |
| `--accent-vermilion-hover` | `#00673F` | Hover fill for trust emerald CTAs | `6.97:1` with `#FFFFFF` |
| `--accent-text` | `#007D50` | Emerald text, icons, and focus outlines on light surfaces | `5.19:1` on surface / `4.80:1` on canvas |
| `--accent-ink` | `#FFFFFF` | Foreground ink on trust emerald buttons | `5.19:1` on `#007D50` |
| `--accent-soft-bg` | `#E1F8EB` | Active selection and dragover emerald tint | `4.65:1` with `#007D50` |
| `--accent-container` | `#DEF5E8` | Emerald container fill for confirmation accents | `6.09:1` with `#00673F` |
| `--cta-primary-bg` | `#17171A` | Primary action button ink fill | `16.55:1` with `#F7F6F3` |
| `--cta-primary-hover` | `#2C2C32` | Primary action button hover fill | `12.84:1` with `#F7F6F3` |
| `--cta-primary-ink` | `#F7F6F3` | Foreground text on primary action buttons | `16.55:1` on `#17171A` |
| `--status-sage` | `#00673F` | Completed state text and confirmation badge | `6.09:1` on `#DEF5E8` |
| `--status-sage-bg` | `#DEF5E8` | Completed state banner and badge background | Base |
| `--status-error` | `#B42318` | Error state text and alert border | `6.05:1` on `#FEF3F2` |
| `--status-error-bg` | `#FEF3F2` | Error state banner background | Base |

### Dark Mode (`[data-theme="dark"]`)

| Token | Value | Role | Verified Contrast |
| --- | --- | --- | --- |
| `--bg-canvas` | `#111113` | Deep dark studio canvas | Base |
| `--bg-surface` | `#1A1A1E` | Flat card, topbar, and primary panel surface | Base |
| `--bg-elevated` | `#161619` | Recessed well and secondary control surface | Base |
| `--bg-chip` | `#2A2A30` | Tag pills, counts, progress tracks, and chips | Base |
| `--ink-primary` | `#EDEDEA` | High-contrast off-white headings and body text | `16.08:1` on canvas / `14.79:1` on surface |
| `--ink-secondary` | `#B9B8B2` | Secondary neutral ink for metadata and help text | `9.49:1` on canvas / `8.73:1` on surface |
| `--border-hairline` | `#2A2A30` | Subtle 1px dark tonal divider | Structural |
| `--border-strong` | `#3B3B42` | Tactile borders for dropzones and interactive inputs | Structural |
| `--accent-vermilion` | `#007D50` | Trust emerald fill for downloads and success CTAs | `5.19:1` with `#FFFFFF` |
| `--accent-vermilion-hover` | `#008656` | Lifted emerald hover fill tuned for AA contrast with `#FFFFFF` | `4.62:1` with `#FFFFFF` |
| `--accent-text` | `#5FD49E` | High-contrast mint-emerald text, links, and active borders on dark | `10.24:1` on canvas / `9.42:1` on surface |
| `--accent-ink` | `#FFFFFF` | Foreground ink on trust emerald buttons | `5.19:1` on `#007D50` |
| `--accent-soft-bg` | `#0D2A1E` | Active selection and dragover emerald tint | `8.34:1` with `#5FD49E` |
| `--accent-container` | `#0F3B29` | Emerald container fill for confirmation accents | `6.79:1` with `#5FD49E` |
| `--cta-primary-bg` | `#EDEDEA` | Primary action button crisp light fill | `15.25:1` with `#17171A` |
| `--cta-primary-hover` | `#FFFFFF` | Primary action button hover fill | `17.89:1` with `#17171A` |
| `--cta-primary-ink` | `#17171A` | Foreground text on primary action buttons | `15.25:1` on `#EDEDEA` |
| `--status-sage` | `#5FD49E` | Completed state text and confirmation badge | `6.79:1` on `#0F3B29` |
| `--status-sage-bg` | `#0F3B29` | Completed state banner and badge background | Base |
| `--status-error` | `#F97066` | Error state text and alert border | `6.12:1` on `#2D1517` |
| `--status-error-bg` | `#2D1517` | Error state banner background | Base |

## Typography Scale

- Display font (`--font-display`): `'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` with tight editorial tracking (`-0.03em` on hero/page H1, `-0.02em` on section H2).
- UI font (`--font-sans`): `'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` for labels, buttons, menus, and body copy.
- Mono font (`--font-mono`): `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` for file sizes, compression ratios, DPI settings, page numbers, percentages, and technical metrics.

## Motion and Accessibility Contract

- Animate only composited properties (`transform`, `opacity`, `clip-path`, `stroke-dashoffset`).
- Never use `transition: all` or animate layout geometry (`width`, `height`, `top`, `left`).
- Provide instant `:focus-visible` outlines (`2px solid var(--accent-text)`, `outline-offset: 2px`) on every focusable control.
- Respect `prefers-reduced-motion: reduce` globally and expose an explicit "Jeda Gerak" button in the top bar to halt 3D tilt and continuous motion on demand.
- Announce conversion progress and status transitions via `aria-live="polite"`.
