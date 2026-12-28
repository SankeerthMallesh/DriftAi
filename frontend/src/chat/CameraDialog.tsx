import { RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { shrink, type Photo } from './attach.ts'

/** Live camera preview. The picture stays on the device until the person sends their message. */
export default function CameraDialog({ onPhoto, onClose, onUseApp }: { onPhoto: (p: Photo) => void; onClose: () => void; onUseApp: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), video = useRef<HTMLVideoElement>(null)
  const [side, setSide] = useState<'environment' | 'user'>('environment')
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  useEffect(() => {
    let stream: MediaStream | null = null
    let over = false
    setReady(false)
    setProblem('')
    navigator.mediaDevices.getUserMedia({ video: { facingMode: side, width: { ideal: 1920 } } }).then(s => {
      if (over) return s.getTracks().forEach(t => t.stop())
      stream = s
      if (video.current) {
        video.current.srcObject = s
        void video.current.play().catch(() => {})
      }
    }, (e: { name?: string }) => {
      if (!over) setProblem(e?.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in your browser’s settings.' : e?.name === 'NotFoundError' ? 'No camera was found on this device.' : 'The camera couldn’t start.')
    })
    return () => {
      over = true
      stream?.getTracks().forEach(t => t.stop())
    }
  }, [side])
  async function take() {
    const v = video.current
    if (!v) return
    try { onPhoto(await shrink(v, v.videoWidth, v.videoHeight, 'Camera photo')) } catch { setProblem('That photo didn’t work. Try again.') }
  }
  return (
    <dialog ref={dialog} className="dcam" aria-label="Take a photo" onCancel={e => { e.preventDefault(); onClose() }}>
      <video ref={video} muted playsInline onLoadedData={() => setReady(true)} data-mirror={side === 'user'} />
      {problem && <div className="dcam-problem" role="alert"><p>{problem}</p><button type="button" className="dchat-main" onClick={onUseApp}>Choose a photo instead</button></div>}
      <div className="dcam-row">
        <button type="button" aria-label="Close camera" onClick={onClose}><X size={24} aria-hidden /></button>
        <button type="button" className="dcam-take" aria-label="Take photo" disabled={!ready} onClick={() => void take()} />
        <button type="button" aria-label="Switch camera" onClick={() => setSide(s => (s === 'user' ? 'environment' : 'user'))}><RefreshCw size={22} aria-hidden /></button>
      </div>
    </dialog>
  )
}
