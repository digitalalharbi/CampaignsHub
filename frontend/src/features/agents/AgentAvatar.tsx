import type { Persona } from './personas'

/**
 * OPS-V2-AGENTS-001 — an agent's face: a disc in the agent's token colour and a drawn figure (a ghutra and agal, or a hijab).
 * The figure's own colours are an illustration's (skin, cloth), never the brand's. `state` adds the presence dot.
 */
const CLOTH = '#f8fafc'
const GHUTRA = '#ffffff'
const AGAL = '#0d1526'

export function AgentAvatar({ persona, size = 48, state, label }: {
  persona: Persona
  size?: number
  state?: 'on' | 'idle' | 'off'
  label?: string
}) {
  const { look } = persona
  const dot = state === 'on' ? 'bg-success' : state === 'idle' ? 'bg-warning' : 'bg-text-muted'

  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className={`absolute inset-0 overflow-hidden rounded-full ${persona.disc}`}>
        <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false">
          {look.gender === 'm' ? (
            <>
              <path d="M8 64c2-13 12-20 24-20s22 7 24 20z" fill={CLOTH} />
              <path d="M17 33c0-11 6.5-19 15-19s15 8 15 19v15c-4-3-9-4-15-4s-11 1-15 4z" fill={GHUTRA} />
              <ellipse cx="32" cy="32" rx="8.5" ry="9.5" fill={look.skin} />
              <path d="M19 21.5c4-3.2 8.4-4.5 13-4.5s9 1.3 13 4.5" fill="none" stroke={AGAL} strokeWidth="2.6" strokeLinecap="round" />
              <path d="M20 25c3.8-2.6 7.8-3.6 12-3.6s8.2 1 12 3.6" fill="none" stroke={AGAL} strokeWidth="2.2" strokeLinecap="round" />
            </>
          ) : (
            <>
              <path d="M8 64c2-13 12-20 24-20s22 7 24 20z" fill={look.veil} />
              <path d="M32 13c-9.5 0-16 7.5-16 18 0 8 3.5 13.5 8 17h16c4.5-3.5 8-9 8-17 0-10.5-6.5-18-16-18z" fill={look.veil} />
              <ellipse cx="32" cy="32" rx="7.8" ry="9" fill={look.skin} />
            </>
          )}
        </svg>
      </span>
      {state && <span data-testid="agent-presence" data-state={state} className={`absolute bottom-0 start-0 rounded-full border-2 border-surface ${dot}`} style={{ width: Math.max(10, size / 4.5), height: Math.max(10, size / 4.5) }} />}
    </span>
  )
}
