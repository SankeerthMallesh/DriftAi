# How Drift designs a customer's website

Read this before changing `renderer.ts`, `theme.ts` or `prompt.ts`. `tests/intelligence/craft.test.ts` checks most of it.

## From Figma's own website kit

Source: [Simple Design System](https://github.com/figma/sds) (MIT), read in December 2026. Rules only; no code or artwork was copied.

- **Type sits on one ladder**, in `rem`: .875, 1, 1.25, 1.5, 2, 2.5, 3, 4, 4.5. We add 6 for the loudest headlines. `rem` follows the reader's own text size.
- **Space sits on one ladder**: 4, 8, 12, 16, 24, 32, 48, 64, 96, 160.
- **Page width is 1200.** Cards have 24 inside and 24 between.
- **Cards are separated by a thin see-through edge**, not a heavy border or a colour bar.
- **One price option stands out**, on the dark band colour. Drift highlights it only if the owner labelled exactly one of three or more. It never picks for them.

## From Emil Kowalski's skills

Source: [emilkowalski/skills](https://github.com/emilkowalski/skills) (MIT).

- Everything you can press answers with `scale(.97)` in 160ms (`emil-design-eng`).
- Big text gets tighter letter spacing, body text gets none (`apple-design`).
- The headline and its sentence arrive as one move, the button follows, pictures only fade. Never the same delay on every item (`choreograph`).
- Questions open in 200ms, and nothing waits for a scroll to appear.
- Movement, see-through bars and faint edges give way when a visitor asks for less motion, less transparency or more contrast.
- Every look is checked with long names, long emails, one-word names and big prices, not just tidy samples (`break-ui`).
