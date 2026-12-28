import { Fragment, type ReactNode } from 'react'
import { blocks, MARK } from './markdown.ts'

function inline(text: string): ReactNode {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(MARK)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    out.push(m[1] ? <code>{m[1]}</code> : m[2] ?? m[3] ? <strong>{inline(m[2] ?? m[3])}</strong> : m[4] ? <em>{m[4]}</em> : `${m[5]} (${m[6]})`)
    at = m.index + m[0].length
  }
  if (at < text.length) out.push(text.slice(at))
  return out.map((x, n) => <Fragment key={n}>{x}</Fragment>)
}

export default function Rich({ text }: { text: string }) {
  return <div className="dchat-rich">{blocks(text).map((b, n) => {
    if (b.kind === 'p') return <p key={n}>{inline(b.text)}</p>
    if (b.kind === 'h') return <h3 key={n}>{inline(b.text)}</h3>
    if (b.kind === 'code') return <pre key={n} tabIndex={0}><code>{b.text}</code></pre>
    if (b.kind === 'table') return <div key={n} className="dchat-table" tabIndex={0} role="group" aria-label="Table"><table><thead><tr>{b.head.map((c, k) => <th key={k} scope="col">{inline(c)}</th>)}</tr></thead><tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>
    const items = b.items.map((i, k) => <li key={k} data-deep={i.deep || undefined}>{inline(i.text)}</li>)
    return b.ordered ? <ol key={n} start={b.start}>{items}</ol> : <ul key={n}>{items}</ul>
  })}</div>
}
