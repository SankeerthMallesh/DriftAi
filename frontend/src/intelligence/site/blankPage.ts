import { LIMITS } from '../contracts.ts'
import { hasBadChars } from '../json.ts'
import { allText, parseDocument, semanticIssues, type Section, type SiteDocument, type Theme } from './document.ts'
import { guessArt, renderSite } from './renderer.ts'

export type ColorChoice = 'violet' | 'blue' | 'light' | ''
export type SectionInput = { heading: string; body: string; layout: 'editorial' | 'centered' | 'split' }
type PageInput = {
  name: string
  headline: string
  intro: string
  layout: 'centered' | 'split'
  sections: SectionInput[]
  color: ColorChoice
}

export const colors: Record<ColorChoice, Pick<Theme, 'palette' | 'accent'>> = {
  '': { palette: 'midnight' },
  violet: { palette: 'midnight', accent: '#bd9aff' },
  blue: { palette: 'ocean', accent: '#3368bd' },
  light: { palette: 'ink' },
}

function text(value: string, label: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Enter ${label}.`)
  if (value.trim().length > max) throw new Error(`Shorten ${label} to ${max} characters or fewer.`)
  if (hasBadChars(value)) throw new Error(`Remove hidden control characters from ${label}.`)
  return value.trim()
}

/** Apply the same document checks to direct edits and new pages. Never repair or drop user text. */
export function renderChecked(doc: SiteDocument): string {
  const issues: string[] = []
  const checked = parseDocument(doc, issues)
  if (issues.some(i => i.includes('markup'))) throw new Error('Use plain text only. Remove links, markup and code from the page.')
  if (!checked || issues.length) throw new Error('Check the page fields and layout. ' + issues[0])
  if (allText(checked).some(hasBadChars)) throw new Error('Remove hidden control characters from the page.')
  const problems = semanticIssues(checked)
  if (problems.length) throw new Error('Check the page structure. ' + problems[0])
  try {
    // renderSite runs staticArtifactIssues on the final bytes and rejects any violation.
    return renderSite(checked)
  } catch {
    throw new Error('This page couldn’t be rendered safely. Remove links, code or embedded content and try again.')
  }
}

/** Every word of page content comes directly from the author, including the metadata. */
export function composePage(input: PageInput): { doc: SiteDocument; html: string } {
  const name = text(input.name, 'a site name', LIMITS.maxName)
  const headline = text(input.headline, 'a headline', LIMITS.maxHeading)
  const intro = text(input.intro, 'an introduction', LIMITS.maxBody)
  if (!Object.hasOwn(colors, input.color)) throw new Error('Choose a listed color palette.')
  const min = LIMITS.minSections - 1, max = LIMITS.maxSections - 1
  if (!Array.isArray(input.sections) || input.sections.length < min || input.sections.length > max) {
    throw new Error(`Include ${min}–${max} sections after the introduction.`)
  }

  const hero: Section = { id: 'hero', kind: 'hero', heading: headline, body: intro, layout: input.layout }
  // Split layouts need a visual even when no subject matches the built-in illustrations.
  if (input.layout === 'split') hero.artwork = 'geometry'
  const sections = input.sections.map((section, index): Section => {
    const n = index + 1
    const heading = text(section?.heading, `a heading for section ${n}`, LIMITS.maxHeading)
    const body = text(section.body, `the text for section ${n}`, LIMITS.maxBody)
    const block: Section = { id: 'section-' + n, kind: 'text', heading, body, layout: section.layout }
    if (section.layout === 'split') block.art = guessArt(heading + ' ' + body) ?? guessArt(name + ' ' + headline) ?? 'sparkle'
    return block
  })
  const doc: SiteDocument = {
    schemaVersion: 1, name, purpose: headline,
    theme: { ...colors[input.color], display: 'sans', density: 'airy', corners: 'soft' },
    page: {
      id: 'home', title: name, description: intro.length <= LIMITS.maxDescription ? intro : headline,
      sections: [hero, ...sections],
    },
  }
  return { doc, html: renderChecked(doc) }
}
