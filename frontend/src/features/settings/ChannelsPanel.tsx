import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, ExternalLink, Mail, MessageCircle, Send } from 'lucide-react'
import { Switch } from '@/components/ui/Switch'
import { SettingRow } from './SettingRow'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Checkbox } from '@/components/ui/Checkbox'
import { useTestChannel, useWhatsAppOptIn, type NotifPrefs, type TestChannel } from './api'
import { Num } from '@/components/ui/Num'

/**
 * The three channels, each with its master switch and its «اختبار» button — NOTIFICATION-CHANNELS-001.
 *
 * Owner: «كل شيء يكون إشعارات على الإيميل + النظام + لاحقًا على الواتساب». Short labels only; the
 * cards are a fixed height so a result line or an opt-in step never moves the page. WhatsApp is a
 * «قريبًا» chip until the server says a provider is configured. On Meta's number (WHATSAPP-AGENT-001) it is «اربط واتساب»:
 * consent, then a code the person sends from their own WhatsApp through one button; elsewhere a number with a consent
 * checkbox and a code — never a switch for a channel that could not send.
 */
const RESULT_AR: Record<string, string> = {
  sent: 'تم الإرسال',
  sandbox: 'تجريبي، لم يصل لأحد',
  queued: 'في الانتظار',
  accepted: 'قبلها المزوّد',
  awaiting_credentials: 'البريد غير مربوط',
  suppressed_by_preference: 'القناة مغلقة لديك',
  address_not_proven: 'عنوانك غير مؤكد',
  whatsapp_not_available: 'واتساب غير متاح بعد',
  whatsapp_no_opt_in: 'لا موافقة على واتساب',
  failed: 'تعذّر الإرسال',
}
const RESULT_EN: Record<string, string> = {
  sent: 'Sent',
  sandbox: 'Test mode, reached nobody',
  queued: 'Queued',
  accepted: 'Accepted by the provider',
  awaiting_credentials: 'Email is not connected',
  suppressed_by_preference: 'This channel is off for you',
  address_not_proven: 'Your address is not verified',
  whatsapp_not_available: 'WhatsApp is not available yet',
  whatsapp_no_opt_in: 'No WhatsApp opt-in',
  failed: 'Could not be sent',
}

function codeOf(e: unknown): string {
  const body = (e as { response?: { data?: { errors?: { code?: string } } } })?.response?.data
  return body?.errors?.code ?? 'failed'
}

interface Props { p: NotifPrefs; setP: (next: NotifPrefs) => void; ar: boolean }

export function ChannelsPanel({ p, setP, ar }: Props) {
  const test = useTestChannel()
  const optIn = useWhatsAppOptIn()
  const [result, setResult] = useState<Partial<Record<TestChannel, string>>>({})
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [verification, setVerification] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const wa = p.whatsapp ?? { provider_configured: false, link_available: false, opted_in: false, opted_out: false, number_hint: null }
  const words = ar ? RESULT_AR : RESULT_EN
  const qc = useQueryClient()
  // WHATSAPP-AGENT-001 — the code the person sends from their own WhatsApp. The panel reads its state again every few seconds
  // until the number is linked or the code expires, so the card turns into the linked number without a reload.
  const [link, setLink] = useState<{ code: string; url: string; until: number } | null>(null)
  useEffect(() => {
    if (link === null || wa.opted_in) return
    const poll = window.setInterval(() => { void qc.invalidateQueries({ queryKey: ['settings', 'notifications'] }) }, 4000)
    const end = window.setTimeout(() => setLink(null), Math.max(0, link.until - Date.now()))
    return () => { window.clearInterval(poll); window.clearTimeout(end) }
  }, [link, wa.opted_in, qc])
  useEffect(() => { if (wa.opted_in) setLink(null) }, [wa.opted_in])

  const run = async (channel: TestChannel) => {
    setResult((r) => ({ ...r, [channel]: '…' }))
    try {
      const res = await test.mutateAsync(channel)
      setResult((r) => ({ ...r, [channel]: words[res.state] ?? res.state }))
    } catch (e) {
      const c = codeOf(e)
      setResult((r) => ({ ...r, [channel]: words[c] ?? words.failed }))
    }
  }

  const testButton = (channel: TestChannel, disabled = false) => (
    <>
      <span data-testid={`test-result-${channel}`} aria-live="polite" className="max-w-[10rem] truncate text-xs text-text-muted">{result[channel] ?? ''}</span>
      <button
        type="button" disabled={disabled || test.isPending}
        data-testid={`test-${channel}`}
        aria-label={`${ar ? 'اختبار' : 'Test'} — ${channel === 'in_app' ? (ar ? 'داخل النظام' : 'in-app') : channel === 'email' ? (ar ? 'البريد' : 'email') : (ar ? 'واتساب' : 'WhatsApp')}`}
        onClick={() => void run(channel)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Send size={13} aria-hidden /> {ar ? 'اختبار' : 'Test'}
      </button>
    </>
  )

  return (
    <div data-testid="channels-panel">
      <SettingRow icon={<Bell size={16} />} title={ar ? 'داخل النظام' : 'In-app'}>
        {testButton('in_app')}
        <Switch ariaLabel={ar ? 'إشعارات داخل النظام' : 'In-app notifications'} checked={p.channels.in_app} onCheckedChange={(v) => setP({ ...p, channels: { ...p.channels, in_app: v } })} />
      </SettingRow>

      <SettingRow icon={<Mail size={16} />} title={ar ? 'البريد الإلكتروني' : 'Email'}>
        {testButton('email')}
        <Switch ariaLabel={ar ? 'البريد الإلكتروني' : 'Email'} checked={p.channels.email} onCheckedChange={(v) => setP({ ...p, channels: { ...p.channels, email: v } })} />
      </SettingRow>

      <SettingRow
        testId="whatsapp-card"
        icon={<MessageCircle size={16} />}
        title={
          <span className="inline-flex items-center gap-2">
            {ar ? 'واتساب' : 'WhatsApp'}
            {!wa.provider_configured && (
              <span data-testid="whatsapp-soon" className="inline-flex h-5 items-center rounded-full bg-surface-secondary px-2 text-xs font-semibold text-text-muted">
                {ar ? 'قريبًا' : 'Soon'}
              </span>
            )}
          </span>
        }
      >
        {wa.provider_configured && wa.opted_in ? (
          <>
            <span dir="ltr" className="font-mono text-xs text-text-secondary" data-testid="whatsapp-number">{wa.number_hint}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => optIn.withdraw.mutate()} data-testid="whatsapp-withdraw">
              {wa.link_available ? (ar ? 'فك الربط' : 'Unlink') : (ar ? 'إيقاف' : 'Turn off')}
            </Button>
          </>
        ) : wa.link_available && link !== null ? (
          <>
            <Num className="rounded-md bg-surface-secondary px-2 py-1 font-mono text-xs font-semibold tracking-widest text-text-primary" data-testid="whatsapp-link-code">{link.code}</Num>
            <a
              href={link.url} target="_blank" rel="noopener noreferrer" data-testid="whatsapp-link-open"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <ExternalLink size={13} aria-hidden /> {ar ? 'افتح واتساب' : 'Open WhatsApp'}
            </a>
          </>
        ) : wa.link_available ? (
          <>
            <Checkbox id="wa-link-consent" label={ar ? 'أوافق' : 'I agree'} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <Button
              type="button" size="sm" disabled={!consent || optIn.link.isPending} data-testid="whatsapp-link"
              onClick={async () => {
                const r = await optIn.link.mutateAsync({ consent })
                if (r.code && r.url) setLink({ code: r.code, url: r.url, until: r.expires_at ? Date.parse(r.expires_at) : Date.now() + 600_000 })
              }}
            >
              {ar ? 'اربط واتساب' : 'Link WhatsApp'}
            </Button>
          </>
        ) : wa.provider_configured && verification === null ? (
          <>
            <Input dir="ltr" inputMode="tel" placeholder="05XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label={ar ? 'رقم واتساب' : 'WhatsApp number'} className="!min-h-0 h-8 w-36 !py-0 text-sm" />
            <Checkbox id="wa-consent" label={ar ? 'أوافق' : 'I agree'} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <Button
              type="button" size="sm" disabled={!consent || phone.trim() === ''} data-testid="whatsapp-start"
              onClick={async () => { const r = await optIn.start.mutateAsync({ phone, consent }); setVerification(r.verification_id) }}
            >
              {ar ? 'أرسل الرمز' : 'Send code'}
            </Button>
          </>
        ) : wa.provider_configured ? (
          <>
            <Input dir="ltr" inputMode="numeric" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value)} aria-label={ar ? 'رمز التأكيد' : 'Confirmation code'} className="!min-h-0 h-8 w-28 !py-0 text-sm" />
            <Button
              type="button" size="sm" disabled={code.length !== 6} data-testid="whatsapp-confirm"
              onClick={async () => { await optIn.confirm.mutateAsync({ verification_id: verification ?? '', code, consent }); setVerification(null); setCode('') }}
            >
              {ar ? 'تأكيد' : 'Confirm'}
            </Button>
          </>
        ) : null}
        {testButton('whatsapp', !wa.provider_configured || !wa.opted_in)}
      </SettingRow>
    </div>
  )
}
