# How Drift designs a customer's website

Read this before changing `renderer.ts`, `theme.ts` or `prompt.ts`. `tests/intelligence/craft.test.ts` checks most of it.

## The clean look

Every site without a named style (casual, professional, simple, bold) shares the look of Drift's own site. `composition.ts` draws it.

- **The page is nearly white or nearly black**, with a hint of the palette. Grey text and hairlines do the rest.
- **One rounded panel of colour opens the page and one closes it.** Everything between is quiet: no bands, outlines or shadows.
- **To stress something, make it bigger.** Don't add a box or a colour.
- **The first screen fits the business**: a big picture that turns into each product, a price board, arches, a list of services, a wall of work, or one drawing. Drift works this out from the draft, so the AI's instructions stay short.
- **The same drawing never appears twice in one opening.** Fewer pictures mean fewer frames, and photos never sit beside drawings.
- **Headings use Gabarito** (16 KB), or **Young Serif** (14 KB) on serif sites, carried inside the page. They are the only fonts the safety check lets through. Headings with letters it lacks keep the reader's own font.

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

## The 3D finish

`finish.ts` holds it, and the example sites (`src/siteTemplates.ts`) use the same code.

- **Big letters have thickness**: a side in a darker shade of their own colour, and a soft shadow on the floor below. So do the flat backup drawings.
- **A card shows a big 3D drawing only when every item gets a different one.** Otherwise the cards stay plain words. A drawing must fit the item: whole words are matched, so "current" never becomes a house for rent.
- **The page closes on a colour panel, then the business name** in 3D, as wide as the page. A name with letters our fonts lack, or a very long one, is left out rather than squeezed.
- **Light on colour panels fades in steps** so no edge shows.
- **Prices use full-height numerals.** Young Serif's old-style ones made "$11" look like "$II".

What we took from other skills, as rules only: Impeccable (no small label above a heading, shadows that fall one way, letter spacing no tighter than -.04em), taste-skill (one subject leads, the scale changes down the page, the name appears large once), Vercel's web interface guidelines (`color-scheme`, `touch-action`, heading order, visible focus).

## Real 3D objects

A shadow behind a flat drawing is not 3D. Every drawing also has a real object, and that is what people see.

- **`solids.ts` holds the objects**, one line of text each, made by hand from four shapes: rounded boxes and balls, things turned on a wheel, bent rods, and outlines with depth. `SCENES` holds the bigger sets for the example sites.
- **`solids/` draws them** (`core.js` makes the shapes, light and shadow, `engine.js` shows one object, `film.js` a whole scene) inside the page (WebGL2, no library, nothing downloaded). It takes the site's own colours, lights them from the upper left, and casts a soft shadow. After changing it, run `npm run build:solids`; a test fails if you forget.
- **It moves only for a reason.** The opening object arrives apart and closes up once. It turns a little with the pointer and the scroll, goes round when dragged, and comes apart when pressed. At rest nothing is redrawn. With reduced motion it is a still picture.
- **The flat drawing is the backup.** It stays in the page, and shows if the browser can't do 3D.
- **Slow devices get a lighter picture while something moves**, then a sharp one when it stops.
- **The script is fixed.** A page may carry it once, byte for byte, allowed by its fingerprint. Anything else is refused, as before.
- **Named styles have it too**: the object stands on the offer card. Casual and bold also have two by the closing call.

## The film

- **What it is.** On a tall section, a camera goes round the things for sale as the visitor scrolls: it stops at each one, pulls focus to it, and ends on the business's name with everything in view. Scrolling back plays it backwards. Nothing plays by itself.
- **What it may say.** Only names and prices already on the page. It is hidden from screen readers, because the list right after it says the same.
- **When there is none.** Fewer than two things for sale, the owner's own photos, reduced motion, no 3D, printing, or a device that is too slow (it times one small frame first). The section then takes no room.
- **The opening shot** starts close and pulls back. The camera moves in again as the page scrolls away. Later objects arrive in pieces and close as they rise.
- **Around it, in CSS only:** the headline rises out of its line, a thin line under the header fills as you read, and the closing panel grows to full size. Scrolling may move or grow something; it never decides whether it can be seen.
- **Left out on purpose:** loading screens (they make people wait), custom cursors (they get in the way of real pointers) and page transitions (these are one-page sites).
- Drift's homepage uses the same `film.js` in `src/landing/Film.tsx`. Without the film it shows a grid of cards.

## Flat, apart, and turning

- **The logo and the opening drawing come apart.** They arrive in pieces and close up once. Pointing at them, or pressing on a phone, opens them again. This is CSS only.
- **The opening picture turns into the next thing for sale** (`SPIN_SCRIPT`). The visitor picks a row; the picture, the panel colour and the closing panel change together, while the drawing is edge-on. It never runs by itself.
- It is used for food, and for a shop whose items have at least two different drawings.
- Pieces carry no labels. Drift doesn't know what the parts of someone's product are.
- Without the script, or with less motion asked for, the first picture and every price still show.

## So it doesn't look generated

The owner's checklist, and where each point lives.

1. Line everything up: one 1200 page width and the spacing ladder.
2. Title and preview: `og:` tags and `theme-color` in every page. A preview picture needs a public address, so it waits until a site is online.
3. Smooth movement, or none: all of it is off for people who ask.
4. One kind of grey: `--muted` and `--hair` are mixed from the site's own ink.
5. A button stays on one line. Only a label over 20 letters may take two.
6. Soft colour: the light on panels is an eased fade, with no loud gradients.
7. Slashed zeros in the price calculator.
8. Things that belong together fade together.
9. Readable text: checked for contrast in every palette.
10. The site's own colours on selected text and controls.
11. The focus outline is always there.
12. No sideways scroll: checked from 320 to 1440.
13. Nothing under 14px in a customer's site (12px in Drift itself), and no thin weights.
14. Error messages say what happened and what to do.
15. The page doesn't jump: room is kept for the scroll bar, and full screens use `svh`.
16. Shadows take the page's hue, never plain black.
17. Opening quote marks hang outside the text.
