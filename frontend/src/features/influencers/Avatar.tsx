import { Play } from 'lucide-react'
import { PlatformMark, hasPlatformMark } from '@/components/brand/PlatformMark'
import { markOf } from './labels'

const TINTS = ['from-brand-500 to-info', 'from-info to-success', 'from-warning to-danger', 'from-success to-brand-500', 'from-danger to-brand-500']

const SIZES = { sm: 'h-10 w-10 text-base', md: 'h-14 w-14 text-xl', lg: 'h-28 w-28 text-4xl' }

/** A creator as a face: the initial on its own colour, ringed, wearing the mark of where they publish. */
export function Avatar({ name, platform, size = 'md' }: { name: string; platform: string | null; size?: keyof typeof SIZES }) {
  return (
    <span className="relative inline-block shrink-0">
      <span aria-hidden className={`grid place-items-center rounded-full bg-gradient-to-br font-heading font-extrabold text-white ring-4 ring-surface ${SIZES[size]} ${TINTS[name.length % TINTS.length]}`}>
        {name.trim().slice(0, 1)}
      </span>
      {platform && (
        <span title={platform} data-platform={platform} className="absolute -bottom-1 -end-1 grid h-6 w-6 place-items-center rounded-full border border-border bg-surface text-text-primary">
          {hasPlatformMark(markOf(platform)) ? <PlatformMark platform={markOf(platform)} size={14} /> : <Play size={12} aria-hidden />}
          <span className="sr-only">{platform}</span>
        </span>
      )}
    </span>
  )
}
