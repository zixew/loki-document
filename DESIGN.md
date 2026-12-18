# FolioPress Design System

Brand: FolioPress (Native macOS Document Studio)
Aesthetic: Editorial Print Studio (warm paper and ink, vermilion corner-fold accent, print-room precision)
Antislop Dials: ENERGY 2, RHYTHM 2, MOTION 3

## Visual Decision Rationale

- **Palette**: Warm paper surfaces and deep ink typography mirror physical print proofs, reducing eye fatigue during long document sessions while avoiding generic dark-tech SaaS defaults.
- **Accent**: Vermilion red references traditional editorial proof marks and corner folds, giving primary actions and active states unmistakable hierarchy without neon saturation.
- **Typography**: Newsreader provides editorial authority for document titles and headings, Plus Jakarta Sans keeps dense studio controls legible at small sizes, and JetBrains Mono aligns page counts, DPI figures, and file metrics cleanly.
- **Layout**: A disciplined macOS workbench grid separates the tactile 3D document stage from precision conversion controls, collapsing cleanly into a single vertical stack on narrow viewports with zero horizontal overflow.
- **Spacing**: A 4px base grid (4, 8, 12, 16, 24, 32, 48px) maintains rhythmic density across toolbars, inspectors, and page rails while preserving 44px minimum tap targets on touch and narrow screens.
- **Radius**: Crisp 4px, 8px, and 12px corners echo cut paper stock and print-room frames instead of overly rounded pill containers.
- **Elevation**: Hairline borders define primary structural boundaries, reserving subtle directional shadows strictly for floating sheets, modals, and the 3D paper stack.
- **2D and 3D Motion**: Pointer-reactive 3D paper-stack depth, format-driven sheet fanning, folio folding, and an OCR scanline sweep communicate real document transformations while honoring reduced-motion preferences and a manual pause toggle.

## Verified WCAG AA Color Tokens

### Light Mode (`:root`)

| Token | Value | Role |
| --- | --- | --- |
| `--bg-canvas` | `#F6F2EA` | Warm archival paper workbench background |
| `--bg-surface` | `#FDFBF7` | Primary paper panel and control surface |
| `--bg-elevated` | `#EFE9DC` | Recessed well, dropzone surface, and secondary controls |
| `--ink-primary` | `#1A1816` | High-contrast carbon ink for headings and body text |
| `--ink-secondary` | `#544E46` | Muted graphite ink for descriptions and captions |
| `--border-hairline` | `#D6CEC0` | Crisp 1px structural divider |
| `--border-strong` | `#9B9183` | Active input borders and tactile control outlines |
| `--accent-vermilion` | `#B83B24` | Primary action fill, active tab indicator, corner fold |
| `--accent-vermilion-hover` | `#9E301C` | Hover state for primary vermilion controls |
| `--accent-ink` | `#FFFFFF` | Foreground ink on vermilion surfaces |
| `--status-sage` | `#2F5D46` | Completed state text and confirmation mark |
| `--status-sage-bg` | `#E7F0EB` | Subtle tint for completed feedback banners |
| `--status-error` | `#A62B20` | Error state text and alert icon |
| `--status-error-bg` | `#F9E8E6` | Subtle tint for error feedback banners |

### Dark Mode (`[data-theme="dark"]`)

| Token | Value | Role |
| --- | --- | --- |
| `--bg-canvas` | `#141312` | Deep darkroom press background |
| `--bg-surface` | `#1D1B19` | Primary elevated studio surface |
| `--bg-elevated` | `#272421` | Recessed well and secondary control surface |
| `--ink-primary` | `#F2EDE4` | Warm off-white ink for headings and body text |
| `--ink-secondary` | `#B5ACA0` | Secondary warm stone ink for metadata and help text |
| `--border-hairline` | `#38332E` | Subtle 1px darkroom divider |
| `--border-strong` | `#5E564E` | Tactile borders for interactive inputs and active frames |
| `--accent-vermilion` | `#E45D44` | High-contrast vermilion accent tuned for dark surfaces |
| `--accent-vermilion-hover` | `#EE725B` | Hover state for dark-mode primary controls |
| `--accent-ink` | `#141312` | Dark ink on bright vermilion buttons for AA contrast |
| `--status-sage` | `#68A886` | Completed state text and confirmation mark |
| `--status-sage-bg` | `#1E2E26` | Subtle dark sage tint for completed states |
| `--status-error` | `#F07368` | Error state text and alert icon |
| `--status-error-bg` | `#311B19` | Subtle dark crimson tint for error states |

## Typography Scale

- Display font (`--font-display`): `'Newsreader', Georgia, serif` for workspace titles and document preview headings.
- UI font (`--font-sans`): `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif` for labels, buttons, menus, and body copy.
- Mono font (`--font-mono`): `'JetBrains Mono', ui-monospace, monospace` for file sizes, DPI settings, page numbers, percentages, and technical metrics.

## Workspace Architecture

1. **Konversi & OCR**: Interactive 3D paper-stack stage paired with drag-and-drop input, sample document loader, format/DPI controls, Apple Vision offline OCR controls, and a stepped 4-stage conversion pipeline (Membaca, Pindai OCR, Transformasi, Ekspor).
2. **Editor PDF**: Three-pane print studio with a page thumbnail rail (select, rotate, reorder, delete, add blank page), live interactive annotation canvas (select, add text, highlight, signature, zoom, undo, clear), and tool property inspector with PDF export.
3. **Gabung & Pisah**: Dual-mode queue for reordering and merging multiple PDFs with live 3D folio preview, or splitting a PDF by custom page ranges into separate output files.

## Motion and Accessibility Contract

- Animate only composited properties (`transform`, `opacity`, `clip-path`, `stroke-dashoffset`).
- Never use `transition: all` or animate layout geometry (`width`, `height`, `top`, `left`).
- Provide instant `:focus-visible` outlines (`2px solid var(--accent-vermilion)`, `outline-offset: 2px`) on every focusable control.
- Respect `prefers-reduced-motion: reduce` globally and expose an explicit "Jeda Gerak" button in the top bar to halt 3D tilt and continuous motion on demand.
- Announce conversion progress and status transitions via `aria-live="polite"`.
