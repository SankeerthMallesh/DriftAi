/**
 * Drift's plans: names, prices and what each one adds. The page, the server and the Stripe setup all read this
 * file, and the server refuses to open a checkout whose Stripe price is different from the one written here.
 *
 * `onSale` is the switch for real money. A plan can only be sold for real once everything it promises works,
 * so a plan with a feature marked "soon" may not be on sale (tests/intelligence/billing.test.ts checks this).
 * Test mode ignores the switch, because no money moves there.
 */
export type PlanId = 'go' | 'plus' | 'pro' | 'premium' | 'ultra'
export interface Feature { text: string; soon?: true }
export interface Plan { id: PlanId; name: string; cents: number; agreed: boolean; onSale: boolean; line: string; adds: Feature[] }
const soon = (text: string): Feature => ({ text, soon: true })

/** US dollars a month. `agreed: false` marks a suggested price that both partners still have to choose. */
export const PLANS: Plan[] = [
  { id: 'go', name: 'Go', cents: 100, agreed: true, onSale: false, line: 'For trying Drift on your first business.', adds: [
    soon('1.5 times the free usage'), soon('Up to 5 connectors'), { text: 'More accessories and colors for your advisors' }, soon('More than 3 photos at a time'), soon('Drift Lens'), soon('Think Deeper')] },
  { id: 'plus', name: 'Plus', cents: 500, agreed: true, onSale: false, line: 'For a business that is up and running.', adds: [
    soon('2 times the usage of Go'), soon('Up to 10 connectors'), { text: 'Every advisor look' }, { text: 'Logo Generator' }, soon('More voices'), soon('Special web icon colors'), soon('Drift Future, for hiring and first steps'), soon('Drift Code')] },
  { id: 'pro', name: 'Pro', cents: 1500, agreed: false, onSale: false, line: 'For using Drift every day.', adds: [
    soon('3 times the usage of Plus'), soon('No 5-hour limit'), soon('Unlimited Drift Future'), soon('The widest choice of AI models'), soon('1.5 times the Drift Code usage')] },
  { id: 'premium', name: 'Premium', cents: 3900, agreed: false, onSale: false, line: 'For getting work done, not only advice.', adds: [
    soon('Unlimited usage on every model outside Drift Code'), soon('10 new advisors that do work for you'), soon('2 times the Drift Code usage of Pro')] },
  { id: 'ultra', name: 'Ultra', cents: 9900, agreed: false, onSale: false, line: 'For teams and very heavy use.', adds: [
    soon('Unlimited usage on everything'), soon('Unlimited connectors'), soon('Over 20 AI models'), soon('Persistent Thinking'), soon('The fastest thinking models')] },
]
export const planOf = (id: unknown): Plan | undefined => PLANS.find(p => p.id === id)
/** The name Stripe finds each price by. */
export const lookupKey = (id: PlanId) => `drift_${id}_monthly`
export const dollars = (cents: number) => '$' + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100)
