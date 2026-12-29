# How Drift designs a customer's website

Read this before changing `renderer.ts`, `theme.ts` or `prompt.ts`. `tests/intelligence/craft.test.ts` checks most of it.

## The clean look

Every site without a named style (casual, professional, simple, bold) shares the look of Drift's own site. `composition.ts` draws it.

- **The page is nearly white or nearly black**, with a hint of the palette. Grey text and hairlines do the rest.
- **One rounded panel of colour opens the page and one closes it.** Everything between is quiet: no bands, outlines or shadows.
- **To stress something, make it bigger.** Don't add a box or a colour.
- **The first screen fits the business**: a shelf of products, a price board, arches, a list of services, a wall of work, or one drawing. Drift works this out from the draft, so the AI's instructions stay short.
- **The same drawing never appears twice in one opening.** Fewer pictures mean fewer frames, and photos never sit beside drawings.
- **Headings use Gabarito**, carried inside the page (16 KB). It is the only font the safety check lets through. Headings with letters it lacks keep the reader's own font.

## From Figma's own website kit

Source: [Simple Design System](https://github.com/figma/sds) (MIT), read in December 2026. Rules only; no code or artwork was copied.

- **Type sits on one ladder**, in `rem`: .875, 1, 1.25, 1.5, 2, 2.5, 3, 4, 4.5. We add 6 for the loudest headlines. `rem` follows the reader's own text size.
- **Space sits on one ladder**: 4, 8, 12, 16, 24, 32, 48, 64, 96, 160.
- **Page width is 1200.** Cards have 24 inside and 24 between.
- **Cards in the named styles are separated by a thin see-through edge**, not a heavy border or a colour bar.
- **One price option stands out**, on the dark band colour. Drift highlights it only if the owner labelled exactly one of three or more. It never picks for them.

## From Emil Kowalski's skills

Source: [emilkowalski/skills](https://github.com/emilkowalski/skills) (MIT).

- Everything you can press answers with `scale(.97)` in 160ms (`emil-design-eng`).
- Big text gets tighter letter spacing, body text gets none (`apple-design`).
- The headline and its sentence arrive as one move, the button follows, pictures only fade. Never the same delay on every item (`choreograph`).
- Questions open in 200ms, and nothing waits for a scroll to appear.
- Movement, see-through bars and faint edges give way when a visitor asks for less motion, less transparency or more contrast.
- Every look is checked with long names, long emails, one-word names and big prices, not just tidy samples (`break-ui`).
