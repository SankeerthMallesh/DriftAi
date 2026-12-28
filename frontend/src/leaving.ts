/**
 * Did attention really leave an open menu? Safari does not focus a button you click. It focuses the
 * nearest box around it, before the click lands. A menu that closed on that lost the click.
 */
export function left(to: EventTarget | null, ...inside: Array<Element | null | undefined>): boolean {
  if (!(to instanceof Node)) return false
  return !inside.some(el => el && (el.contains(to) || to.contains(el)))
}
