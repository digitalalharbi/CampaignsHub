import { useRef, useState } from 'react'
import { Film, ImageIcon, UploadCloud, X } from 'lucide-react'
import { toApiError } from '@/lib/api/client'
import { uploadLaunchFile, type LaunchUpload } from './api'

/** What the launcher keeps of a dropped file: the server's id and kind, and a still the page can show. */
export type Dropped = { id: string; kind: LaunchUpload['kind']; name: string; still: string | null }

const TYPES: Record<string, 'image' | 'video'> = { 'image/jpeg': 'image', 'image/png': 'image', 'video/mp4': 'video', 'video/quicktime': 'video' }
const MAX = { image: 30 * 1024 * 1024, video: 250 * 1024 * 1024 }

/** A video's first second as a JPEG, taken in the browser: Meta needs a cover for a video ad, and TikTok uses it too. */
async function frameOf(file: File): Promise<Blob | null> {
  // A browser that cannot decode the video (some MOV files) never answers; the upload goes on without a cover after 5 s.
  return Promise.race([grab(file), new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))])
}

async function grab(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file)
  try {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.src = url
    await new Promise<void>((resolve, reject) => { video.onloadeddata = () => resolve(); video.onerror = () => reject(new Error('unreadable')) })
    video.currentTime = Math.min(1, (video.duration || 2) / 2)
    await new Promise<void>((resolve) => { video.onseeked = () => resolve() })
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * LAUNCH-UPLOAD-001 (Owner 2026-12-25 «رفع المحتوى ضروري جدا ويفضل يكون سحب وافلات») — drop an image or a video, or press to
 * choose one. It is sent in pieces with its progress shown, checked by the server, and offered to every platform that takes it.
 */
export function UploadDrop({ ar, projectId, value, onUploaded, onClear }: {
  ar: boolean
  projectId: string
  value: Dropped | null
  onUploaded: (d: Dropped) => void
  onClear: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const take = async (file: File | undefined) => {
    if (!file) return
    const kind = TYPES[file.type]
    if (!kind) { setError(ar ? 'ارفع صورة JPG أو PNG، أو فيديو MP4 أو MOV.' : 'Upload a JPG or PNG image, or an MP4 or MOV video.'); return }
    if (file.size > MAX[kind]) { setError(kind === 'video' ? (ar ? 'الفيديو حتى 250 ميجابايت.' : 'A video can be up to 250 MB.') : (ar ? 'الصورة حتى 30 ميجابايت.' : 'An image can be up to 30 MB.')); return }
    setError(null)
    setProgress(0)
    try {
      const poster = kind === 'video' ? await frameOf(file) : null
      const done = await uploadLaunchFile(projectId, file, poster, setProgress)
      onUploaded({ id: done.id, kind: done.kind, name: done.name, still: URL.createObjectURL(poster ?? file) })
    } catch (e) {
      setError(toApiError(e).message || (ar ? 'تعذّر رفع الملف.' : 'The file could not be uploaded.'))
    } finally {
      setProgress(null)
    }
  }

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-brand-500 bg-brand-500/10 p-2" data-testid="launch-upload-ready">
        {value.still ? <img src={value.still} alt="" className="h-16 w-12 shrink-0 rounded-lg object-cover" /> : <span className="h-16 w-12 shrink-0 rounded-lg bg-surface-secondary" />}
        <span className="min-w-0 flex-1">
          <bdi className="block truncate text-sm font-semibold text-text-primary">{value.name}</bdi>
          <span className="flex items-center gap-1 text-[11px] text-text-muted">{value.kind === 'video' ? <Film size={12} aria-hidden /> : <ImageIcon size={12} aria-hidden />}{value.kind === 'video' ? (ar ? 'فيديو' : 'Video') : (ar ? 'صورة' : 'Image')}</span>
        </span>
        <button type="button" onClick={onClear} data-testid="launch-upload-remove" className="rounded-lg p-1.5 text-text-muted hover:bg-surface-hover hover:text-text-primary" aria-label={ar ? 'إزالة الملف' : 'Remove the file'}><X size={16} /></button>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      <button type="button" data-testid="launch-upload-drop"
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]) }}
        disabled={progress !== null}
        className={`flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-3 py-4 text-center transition-colors ${over ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
        <UploadCloud size={22} className="text-brand-600" aria-hidden />
        <span className="text-sm font-semibold text-text-primary">{ar ? 'اسحب صورة أو فيديو هنا، أو اضغط للاختيار' : 'Drag an image or a video here, or press to choose'}</span>
        <span className="text-[11px] text-text-muted">{ar ? 'JPG أو PNG حتى 30 م.ب · MP4 أو MOV حتى 250 م.ب' : 'JPG or PNG up to 30 MB · MP4 or MOV up to 250 MB'}</span>
        {progress !== null && (
          <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary" data-testid="launch-upload-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <span className="block h-full bg-brand-500 transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </span>
        )}
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime" className="hidden" data-testid="launch-upload-input"
        onChange={(e) => { void take(e.target.files?.[0]); e.target.value = '' }} />
      {error && <p className="text-xs text-danger" role="alert" data-testid="launch-upload-error">{error}</p>}
    </div>
  )
}
