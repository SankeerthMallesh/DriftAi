/**
 * Preview of validated bytes in a sandboxed iframe. The sandbox allows scripts ONLY, so the draft's
 * one built-in calculator can run (the draft's own CSP allows just that script, by hash). There is
 * no same-origin access (opaque origin), no forms, popups, top navigation or downloads.
 *
 * Uses a data: URL. Tested in Chrome with an empty sandbox:
 *  - blob: URL → the opaque-origin frame cannot follow its own #section links;
 *  - srcdoc   → "#section" resolves against the APP's URL, so a click loads the app in the frame;
 *  - data:    → #section links scroll within the draft, as they will in the downloaded file.
 * The app never navigates to generated HTML; the frame cannot reach the parent, cookies or storage.
 */
const MAX_DATA_URL = 1_900_000

export function previewSource(html: string): string | null {
  const src = 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
  return src.length > MAX_DATA_URL ? null : src
}

export default function SitePreview({ html, title, width }: { html: string; title: string; width: 'mobile' | 'desktop' }) {
  const src = previewSource(html)
  if (!src) return <p className="rounded-2xl border border-line p-4 text-sm text-soft">This draft is too large to preview here. Download it to view.</p>
  return (
    <div className="flex h-full min-h-[420px] justify-center overflow-hidden rounded-2xl border border-line bg-surface-2">
      <iframe
        src={src}
        title={`Preview of ${title}`}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className={`h-full min-h-[420px] border-0 bg-white ${width === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'}`}
      />
    </div>
  )
}

export function downloadHtml(html: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
