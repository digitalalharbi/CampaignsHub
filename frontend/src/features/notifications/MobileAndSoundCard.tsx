import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Play, Smartphone, Trash2, Volume2 } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { SettingRow } from '@/features/settings/SettingRow'
import { Switch } from '@/components/ui/Switch'
import { installAudioUnlock, playPing } from '@/lib/alertSound'
import { useUi } from '@/stores/ui'
import {
  enablePush, getAlertSettings, getPushConfig, pushBlock, removeDevice, saveAlertSettings, testDevice,
  type AlertSettings, type PushBlock, type PushType,
} from './push'
import { Num } from '@/components/ui/Num'

/**
 * NOTIF-PUSH-001 / NOTIF-SOUND-001 — «الصوت وإشعارات الجوال»: the person's own sound, mobile switch, push types and devices. Quiet hours live once, on «الجدولة» (NOTIF-ONE-PAGE-001).
 *
 * Nothing on this page asks the browser for permission by itself. The prompt appears only after «فعّل إشعارات الجوال» is pressed,
 * because a permission request nobody asked for gets refused, and a refusal is remembered by the browser for good.
 */
const PUSH_TYPES: ReadonlyArray<{ key: PushType; ar: string; en: string }> = [
  { key: 'critical', ar: 'تنبيه حرج', en: 'A critical alert' },
  { key: 'budget_90', ar: 'الميزانية 90%', en: 'Budget at 90%' },
  { key: 'budget_100', ar: 'الميزانية 100% أو أكثر', en: 'Budget at 100% or over' },
  { key: 'sync_failed', ar: 'فشل المزامنة', en: 'A sync failed' },
  { key: 'approval', ar: 'طلب موافقة', en: 'An approval request' },
]

const BLOCKED: Record<Exclude<PushBlock, null>, { ar: string; en: string }> = {
  not_configured: {
    ar: 'إشعارات الجوال غير مفعّلة على الخادم بعد. تحتاج مفاتيح VAPID من إعدادات الخادم.',
    en: 'Mobile notifications are not set up on the server yet. They need VAPID keys in the server settings.',
  },
  ios_install: {
    ar: 'على الآيفون تشتغل الإشعارات بعد تثبيت التطبيق على الشاشة الرئيسية (iOS 16.4 أو أحدث): مشاركة ← إضافة إلى الشاشة الرئيسية، ثم افتح التطبيق من هناك وفعّلها من هذي الصفحة.',
    en: 'On iPhone, notifications work after the app is installed to the Home Screen (iOS 16.4 or newer): Share → Add to Home Screen, then open the app from there and switch them on here.',
  },
  denied: {
    ar: 'المتصفح يمنع الإشعارات لهذا الموقع. غيّر الإذن من إعدادات الموقع في المتصفح ثم ارجع هنا.',
    en: 'The browser is blocking notifications for this site. Allow them in the site settings, then come back.',
  },
  unsupported: {
    ar: 'هذا المتصفح ما يدعم إشعارات الجوال. جرّب كروم أو سفاري أو فايرفوكس المحدّث.',
    en: 'This browser does not support mobile notifications. Try an up-to-date Chrome, Safari or Firefox.',
  },
}

function when(iso: string | null, ar: boolean): string {
  if (!iso) return ar ? 'لم يُستخدم بعد' : 'Not used yet'

  return new Date(iso).toLocaleString('en-CA', { dateStyle: 'short', timeStyle: 'short' })
}

export function MobileAndSoundCard() {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const settings = useQuery({ queryKey: ['notifications', 'alert-settings'], queryFn: getAlertSettings })
  const push = useQuery({ queryKey: ['push', 'config'], queryFn: getPushConfig })
  const [volume, setVolume] = useState<number | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)

  useEffect(() => { installAudioUnlock() }, [])

  const save = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (patch: Parameters<typeof saveAlertSettings>[0]) => saveAlertSettings(patch),
    onSuccess: (d) => qc.setQueryData(['notifications', 'alert-settings'], d),
  })
  const enable = useMutation({
    meta: { feedback: 'none' },
    mutationFn: () => enablePush(push.data?.public_key ?? ''),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['push'] })
      setMessage({ tone: 'ok', text: ar ? 'فعّلنا إشعارات الجوال على هذا الجهاز.' : 'Mobile notifications are on for this device.' })
    },
    onError: (e: unknown) => {
      const denied = (e as { code?: string }).code === 'permission_denied'
      setMessage({ tone: 'warn', text: denied ? BLOCKED.denied[ar ? 'ar' : 'en'] : (ar ? 'ما قدرنا نفعّل الإشعارات. حاول مرة ثانية.' : 'We could not switch notifications on. Try again.') })
      void qc.invalidateQueries({ queryKey: ['push'] })
    },
  })
  const revoke = useMutation({ meta: { feedback: 'none' }, mutationFn: (id: string) => removeDevice(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['push'] }) })
  const test = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (id: string) => testDevice(id),
    onSuccess: (r) => setMessage({
      tone: r.data.data.delivered ? 'ok' : 'warn',
      text: r.data.data.delivered ? (ar ? 'أرسلنا إشعار تجربة لهذا الجهاز.' : 'A test notification was sent to this device.') : (ar ? 'خدمة الإشعارات ما قبلت التجربة.' : 'The push service did not accept the test.'),
    }),
  })

  // The slider saves once the person stops moving it, not on every pixel.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commitVolume = (v: number) => {
    setVolume(v)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => save.mutate({ sound_volume: v }), 400)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const s: AlertSettings | undefined = settings.data
  const block = push.data ? pushBlock(push.data.configured) : null
  const shownVolume = volume ?? s?.sound_volume ?? 35

  const tryTheSound = () => {
    const played = playPing(shownVolume, { fromGesture: true })
    setMessage(played ? null : { tone: 'warn', text: shownVolume === 0 ? (ar ? 'الصوت على صفر.' : 'The volume is at zero.') : (ar ? 'المتصفح ما سمح بتشغيل الصوت. اضغط في الصفحة ثم جرّب مرة ثانية.' : 'The browser did not allow sound. Click the page, then try again.') })
  }

  return (
    <div data-testid="mobile-and-sound">
      {message && <div className="pb-2"><Alert severity={message.tone === 'ok' ? 'positive' : 'warning'} title={message.text} /></div>}

      <SettingRow icon={<Volume2 size={16} />} title={ar ? 'صوت التنبيه' : 'Alert sound'}>
        <input
          id="sound-volume"
          data-testid="sound-volume"
          aria-label={ar ? 'مستوى الصوت' : 'Volume'}
          type="range"
          min={0}
          max={100}
          step={5}
          value={shownVolume}
          disabled={!s || !(s?.sound_enabled ?? true)}
          onChange={(e) => commitVolume(Number(e.target.value))}
          className="w-32 accent-[var(--brand-600)] disabled:opacity-40"
        />
        <button type="button" data-testid="sound-try" onClick={tryTheSound} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
          <Play size={13} aria-hidden /> {ar ? 'جرّب' : 'Try'}
        </button>
        <Switch testId="sound-enabled" ariaLabel={ar ? 'شغّل الصوت' : 'Play the sound'} checked={s?.sound_enabled ?? true} disabled={!s} onCheckedChange={(v) => save.mutate({ sound_enabled: v })} />
      </SettingRow>

      <SettingRow icon={<Smartphone size={16} />} title={ar ? 'إشعارات الجوال' : 'Mobile notifications'} hint={block && block !== 'denied' ? BLOCKED[block][ar ? 'ar' : 'en'] : undefined}>
        {block && block !== 'denied' ? (
          <span className="max-w-[22rem] text-xs text-text-muted">{BLOCKED[block][ar ? 'ar' : 'en']}</span>
        ) : (
          <>
            {block === 'denied' && <span className="max-w-[18rem] text-xs text-warning">{BLOCKED.denied[ar ? 'ar' : 'en']}</span>}
            <Button size="sm" data-testid="enable-push" disabled={!push.data || block === 'denied' || enable.isPending} onClick={() => enable.mutate()}>
              <BellRing size={14} /> {ar ? 'فعّل على هذا الجهاز' : 'Turn on for this device'}
            </Button>
          </>
        )}
      </SettingRow>

      {push.data && push.data.configured && (
        <SettingRow icon={<BellRing size={16} />} title={ar ? 'ما يصل الجوال' : 'What reaches your phone'}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5" data-testid="push-types">
            {PUSH_TYPES.map((t) => (
              <label key={t.key} className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  data-testid={`push-type-${t.key}`}
                  className="h-4 w-4"
                  checked={s?.push_types[t.key] ?? true}
                  disabled={!s}
                  onChange={(e) => save.mutate({ push_types: { [t.key]: e.target.checked } })}
                />
                {ar ? t.ar : t.en}
              </label>
            ))}
          </div>
        </SettingRow>
      )}

      {push.data && push.data.devices.length > 0 && (
        <div data-testid="push-devices">
          {push.data.devices.map((d) => (
            <SettingRow key={d.id} testId={`push-device-${d.id}`} icon={<Smartphone size={16} />} title={d.label || (ar ? 'جهاز' : 'Device')}>
              <span className="text-xs text-text-muted">
                <Num className="tnum">{when(d.last_used_at, ar)}</Num>
                {d.failing ? (ar ? ' — لا يصله الإرسال' : ' — sends not arriving') : ''}
              </span>
              <Button size="sm" variant="secondary" onClick={() => test.mutate(d.id)} disabled={test.isPending}>{ar ? 'جرّب' : 'Test'}</Button>
              <Button size="sm" variant="ghost" aria-label={ar ? 'إلغاء الجهاز' : 'Remove device'} data-testid={`push-revoke-${d.id}`} onClick={() => revoke.mutate(d.id)}>
                <Trash2 size={15} />
              </Button>
            </SettingRow>
          ))}
        </div>
      )}
    </div>
  )
}
