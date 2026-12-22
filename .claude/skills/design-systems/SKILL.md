---
name: design-systems
description: "Design tokens, component architecture, and cross-project design consistency. Use when building or maintaining a shared visual language across multiple pages or products."
---

# Design Systems

## Design Tokens (CSS Custom Properties)
Define tokens in one file, consume everywhere:
```css
:root {
  /* Color */
  --color-primary:        oklch(0.55 0.2 260);
  --color-primary-light:  oklch(0.65 0.18 260);
  --color-surface:        oklch(0.15 0.02 260);
  --color-text:           oklch(0.92 0.01 260);
  --color-text-muted:     oklch(0.65 0.02 260);

  /* Type scale (rem, 1.25 ratio) */
  --font-xs:   0.8rem;
  --font-sm:   0.9rem;
  --font-md:   1rem;
  --font-lg:   1.25rem;
  --font-xl:   1.563rem;
  --font-2xl:  1.953rem;
  --font-3xl:  2.441rem;

  /* Spacing (4px base) */
  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 1rem;
  --space-4: 1.5rem;
  --space-5: 2rem;
  --space-6: 3rem;
  --space-8: 4rem;

  /* Radius */
  --radius-sm: 0.25rem;
  --radius-md: 0.5rem;
  --radius-lg: 1rem;

  /* Motion */
  --ease-out:    cubic-bezier(0.2, 0.8, 0.2, 1);
  --duration-150: 150ms;
  --duration-300: 300ms;
}
```

## Component Architecture
- Atomic: `Button`, `Input`, `Card` (atoms) → `FormField`, `ListItem` (molecules) → `Form`, `CardGrid` (organisms).
- Each component owns its own styles; no global element selectors.
- Props follow a clear interface; document the component with a short JSDoc comment at top of file.

## Dark Mode
- Use `oklch` lightness: swap a `--color-*` set under `[data-theme="dark"]`.
- Never hard-code hex in components — use tokens.

## Cross-Project Consistency
- Copy `tokens.css` to each project root.
- Add a `DesignSystem` component that renders a style guide page (colors, type, buttons, spacing) for internal reference.

## Verification
- Grep for hardcoded hex/rgb values in component files: zero should appear outside `tokens.css`.
- Check token usage: `--color-`, `--font-`, `--space-` prefixes are the only color/size sources.
