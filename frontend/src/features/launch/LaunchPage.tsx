import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BarChart3, CheckCircle2, CircleCheck, CircleDashed, CircleDot, CircleHelp, ClipboardList, FileText, Filter, Megaphone, MousePointerClick, Rocket, ShoppingCart, Users, XCircle } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { PageIntro } from '@/components/ui/PageIntro'
import { Skeleton } from '@/components/ui/States'
import { ErrorSummary, type FieldError } from '@/components/forms'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { objectiveLabel, providerLabel } from '@/features/campaigns/labels'
import { Field } from '@/components/ui/Field'
import { DateField } from '@/components/ui/DateField'
import { toApiError } from '@/lib/api/client'
import { usePortalPath } from '@/app/portalPath'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { accounts as countedAccounts, days as countedDays } from '@/lib/counted'
import { publishPlan, savePlan, splitBudget, useLaunchOptions, useLaunchPlans, useLaunchStrategy, useMetaPages, type MetaPage, type AccountReadiness, type BudgetAllocation, type BudgetMode, type BusinessGoal, type EventStatus, type StrategyAccount, type LaunchOptions, type LaunchPlan, type LaunchReviewRow, type ReadinessItem, type LaunchSpec, type LaunchStep, type StepState } from './api'
import { AdPreview, Chip, ModeChoice, SectionRow, Segments } from './launchParts'
import { NewCampaignMenu } from './NewCampaignMenu'
import { TikTokAdFields } from './TikTokAdFields'
import { UploadDrop, type Dropped } from './UploadDrop'
import { AGES, COUNTRIES, DURATIONS, FLOW, GENDERS, GOAL_OBJECTIVE, GOAL_OPTIMISATION, OBJECTIVE_LABEL, SECTIONS, SECTION_TITLE, budgetSuggestions, countryText, ctaText, defaultName, endAfterDays, eventText, goalText, type SectionId } from './launchVocab'
import { localStill } from '@/features/content/providerMedia'
import { withMark } from '@/lib/money/mark'
import { ChoiceSelect } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'

/**
 * LAUNCH-001 — «حملة جديدة»: a real launch on the platforms' own APIs, not an internal draft.
 *
 * LAUNCH-STEPS-001 (Owner 2026-12-25) — laid out as TikTok lays out «إنشاء إعلان», for every platform at once: the objective
 * first, then one page of sections (platforms and accounts, details, content, targeting, budget, schedule), each saying what it
 * holds and opening its own sheet with «تعديل», and one «نشر» at the foot. Every choice the page offers is one the server's write
 * services perform; every refusal the review shows is the one the server would raise. Nothing is sent before the confirmation
 * dialog, a running launch asks for its spend to be approved there, and the results show the provider's own ids and errors.
 */
const PROBLEM: Record<string, { ar: string; en: string }> = {
  account_not_selected: { ar: 'الحساب غير محدد لهذا المشروع', en: 'Account not selected for this project' },
  awaiting_credentials: { ar: 'المنصة بانتظار بيانات اعتماد التطبيق', en: 'Platform awaiting app credentials' },
  not_connected: { ar: 'الاتصال غير مصرَّح — أعد ربط الحساب', en: 'Connection not authorised — reconnect' },
  not_implemented: { ar: 'غير منفَّذ لهذه المنصة بعد', en: 'Not implemented for this platform yet' },
  provider_unsupported: { ar: 'لا تسمح به المنصة عبر واجهتها', en: 'The platform does not allow it through its API' },
  no_permission: { ar: 'لا تملك الصلاحية', en: 'You lack the permission' },
  invalid_objective: { ar: 'الهدف غير متاح على هذه المنصة', en: 'Objective not offered on this platform' },
  demo: { ar: 'بيانات تجريبية — لا منصة خلفها', en: 'Demo data — no platform behind it' },
  'launch:no_permission': { ar: 'تشغيل الحملات يحتاج صلاحية الإطلاق', en: 'Running campaigns needs the launch permission' },
}
const problemText = (p: string, ar: boolean): string => {
  const [head, ...rest] = p.split(':')
  const known = PROBLEM[p] ?? PROBLEM[rest.join(':')] ?? PROBLEM[head]
  const scope = head === 'ad_set' ? (ar ? 'المجموعة: ' : 'Ad group: ') : head === 'ad' ? (ar ? 'الإعلان: ' : 'Ad: ') : ''
  return scope + (known ? (ar ? known.ar : known.en) : rest.join(':') || p)
}

const META_CALLS = ['LEARN_MORE', 'SHOP_NOW', 'SIGN_UP', 'CONTACT_US', 'ORDER_NOW', 'BOOK_NOW', 'GET_OFFER', 'SUBSCRIBE', 'DOWNLOAD']
const TIKTOK_CALLS = ['LEARN_MORE', 'SHOP_NOW', 'ORDER_NOW', 'SIGN_UP', 'CONTACT_US', 'BOOK_NOW', 'APPLY_NOW', 'VISIT_STORE']

/*
 * LAUNCH-SNAP-002 (Owner 2026-11-24) — a new campaign comes with its ad group and its ad, the way Snapchat opens a draft with
 * «New Ad Set #1» and «New Ad #1». Both can still be switched off; their names follow the campaign's until the person types one.
 */
const empty = (): LaunchSpec => ({ name: '', objective: '', objectives: {}, accounts: [], ad_set: { name: '', countries: ['SA'], optimization_goal: {}, bid_amount: {} }, ad: { name: '', creative_id: {} }, tracking: { url: '' }, launch: false })

/**
 * SCOPE-DRIVES-PAGE-001 — keyed by the project: a launch half-built on one project's ad accounts starts again for another. It used
 * to stay on screen under the new project's name, one press away from being published there.
 */
export function LaunchPage() {
  const projectId = useProject((s) => s.currentProjectId)

  return <Launch key={projectId ?? 'none'} />
}

function Launch() {
  const ar = useUi((s) => s.locale) === 'ar'
  const portal = usePortalPath()
  const qc = useQueryClient()
  const { currentProjectId } = useProject()
  const options = useLaunchOptions(currentProjectId)
  const plans = useLaunchPlans(currentProjectId)
  const [goal, setGoal] = useState<BusinessGoal | null>(null)
  const strategy = useLaunchStrategy(currentProjectId, goal)
  const [spec, setSpec] = useState<LaunchSpec>(empty)
  const [plan, setPlan] = useState<LaunchPlan | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [spendOk, setSpendOk] = useState(false)
  const [errors, setErrors] = useState<FieldError[]>([])
  // LAUNCH-SNAP-001 — the objective is asked first, in its own dialog, the way TikTok and Snapchat open «Create».
  const [asking, setAsking] = useState(true)
  const [picked, setPicked] = useState<BusinessGoal>('sales')
  // LAUNCH-STEPS-001 — the section whose sheet is open, and whether «نشر» (rather than «حفظ كمسودة») asked for the save.
  const [editing, setEditing] = useState<SectionId | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [audience, setAudience] = useState<'auto' | 'custom'>('auto')
  const [timing, setTiming] = useState<'always' | 'custom'>('always')
  const [previewOf, setPreviewOf] = useState<string | null>(null)
  // LAUNCH-IDENTITY-001 — what the preview shows for TikTok: the chosen post's still and the profile's name.
  const [tiktokPick, setTiktokPick] = useState<{ still: string | null; name: string | null }>({ still: null, name: null })
  // LAUNCH-UPLOAD-001 — the file dropped into the launcher, with the still the page shows of it.
  const [dropped, setDropped] = useState<Dropped | null>(null)
  const navigate = useNavigate()
  // LAUNCH-FROM-EXISTING-001 — the campaigns page's menu can open the dialog on «إنشاء من حملة موجودة».
  const [params] = useSearchParams()
  const [door, setDoor] = useState<'new' | 'existing'>(params.get('from') === 'existing' ? 'existing' : 'new')

  const title = ar ? 'حملة جديدة' : 'Launch'
  const purpose = ar
    ? 'حملة واحدة على كل المنصات التي تختارها، من مكان واحد وعبر واجهات المنصات الرسمية. لا يُرسل شيء قبل تأكيدك.'
    : 'One campaign on every platform you choose, from one place and through the platforms’ official APIs. Nothing is sent before you confirm.'

  const providers = useMemo(() => {
    const selected = new Set(spec.accounts.map((a) => a.external_account_id))
    const keys = new Set((options.data?.accounts ?? []).filter((a) => selected.has(a.id)).map((a) => a.provider))
    return (options.data?.providers ?? []).filter((p) => keys.has(p.provider))
  }, [spec.accounts, options.data])

  const accounts = options.data?.accounts ?? []
  const metaAccountId = spec.accounts.map((a) => accounts.find((x) => x.id === a.external_account_id)).find((a) => a?.provider === 'meta')?.id ?? null
  const metaPages = useMetaPages(spec.ad?.page_id?.meta ? currentProjectId : null, metaAccountId)

  /** The ad group's and the ad's names follow the campaign's — «… ــ Ad Set 1», «… ــ Ad 1» — until the person types their own. */
  const named = (st: LaunchSpec): LaunchSpec => {
    const base = st.name.trim()
    if (base === '') return st
    return {
      ...st,
      ad_set: st.ad_set && st.ad_set.name.trim() === '' ? { ...st.ad_set, name: `${base} ــ Ad Set 1` } : st.ad_set,
      ad: st.ad && st.ad.name.trim() === '' ? { ...st.ad, name: `${base} ــ Ad 1` } : st.ad,
    }
  }

  const save = useMutation({
    mutationFn: () => savePlan(currentProjectId!, named(spec), plan?.status === 'draft' ? plan.id : null),
    onSuccess: (p) => {
      setPlan(p); setSpec(named); setErrors([]); void qc.invalidateQueries({ queryKey: ['launch', 'plans'] })
      const problems = (p.review ?? []).reduce((n, r) => n + r.problems.length, 0)
      if (publishing && problems === 0 && p.status === 'draft') setConfirming(true)
      setPublishing(false)
    },
    onError: (e) => {
      setPublishing(false)
      const err = toApiError(e)
      setErrors(Object.entries(err.errors ?? {}).map(([field, m]) => ({ field, message: Array.isArray(m) ? String(m[0]) : String(m) })).concat(err.errors ? [] : [{ field: 'plan', message: err.message }]))
    },
  })
  const publish = useMutation({
    mutationFn: () => publishPlan(currentProjectId!, plan!.id, plan!.spend?.ack_token),
    onSuccess: (p) => { setPlan(p); setConfirming(false); void qc.invalidateQueries({ queryKey: ['launch', 'plans'] }); void qc.invalidateQueries({ queryKey: ['project', currentProjectId, 'campaigns'] }) },
    // LAUNCH-CLAIM-RELEASE-001 — a refused or failed publish changes the plan's state on the server; the history must show it.
    onError: () => { void qc.invalidateQueries({ queryKey: ['launch', 'plans'] }) },
  })

  /**
   * LAUNCH-FLOW-001 — the details come filled: each chosen platform gets the objective the goal maps to (the strategy's own proposal
   * when it has measured the account) and the first optimisation the goal prefers. Only an empty choice is filled; a person's pick stays.
   */
  useEffect(() => {
    if (!goal || providers.length === 0) return
    setSpec((st) => {
      let changed = false
      const objectives = { ...(st.objectives ?? {}) }
      const opt = { ...(st.ad_set?.optimization_goal ?? {}) }
      for (const p of providers) {
        if (!objectives[p.provider]) {
          const measured = (strategy.data?.accounts ?? []).find((x) => x.provider === p.provider && st.accounts.some((a) => a.external_account_id === x.account_id))?.objective
          const pick = [measured, ...(GOAL_OBJECTIVE[goal]?.[p.provider] ?? [])].find((o) => o && p.objectives.includes(o)) ?? p.objectives[0]
          if (pick) { objectives[p.provider] = pick; changed = true }
        }
        if (st.ad_set && !opt[p.provider] && p.optimization_goals.length > 0) {
          opt[p.provider] = (GOAL_OPTIMISATION[goal] ?? []).find((g) => p.optimization_goals.includes(g)) ?? p.optimization_goals[0]!
          changed = true
        }
      }
      if (!changed) return st
      return { ...st, objective: st.objective || Object.values(objectives)[0] || '', objectives, ad_set: st.ad_set ? { ...st.ad_set, optimization_goal: opt } : st.ad_set }
    })
  }, [goal, providers, strategy.data])

  if (!currentProjectId) {
    return <div className="space-y-6"><PageIntro title={title} purpose={purpose} /><ProjectChooser purpose="recommendations" /></div>
  }

  const usable = accounts.filter((a) => a.state === 'available')
  const chosen = (id: string) => spec.accounts.some((a) => a.external_account_id === id)
  const toggleAccount = (id: string) => setSpec((s) => ({ ...s, accounts: chosen(id) ? s.accounts.filter((a) => a.external_account_id !== id) : [...s.accounts, { external_account_id: id, daily_budget: null }] }))
  const setBudget = (id: string, v: string) => setSpec((s) => ({ ...s, accounts: s.accounts.map((a) => (a.external_account_id === id ? { ...a, daily_budget: v === '' ? null : Number(v) } : a)) }))
  // LAUNCH-CREATIVES-PER-ACCOUNT-001 — only content the chosen accounts ran; another account's (or client's) content is not offered.
  const ownCreatives = (provider: string) => (options.data?.creatives[provider] ?? [])
    .filter((c) => c.account_id == null || spec.accounts.some((a) => a.external_account_id === c.account_id))
  const setAdSet = (patch: Partial<NonNullable<LaunchSpec['ad_set']>>) => setSpec((s) => ({ ...s, ad_set: s.ad_set ? { ...s.ad_set, ...patch } : s.ad_set }))
  const setAd = (patch: Partial<NonNullable<LaunchSpec['ad']>>) => setSpec((s) => ({ ...s, ad: s.ad ? { ...s.ad, ...patch } : s.ad }))
  const url = composed(spec)

  const objectiveOf = (p: string) => spec.objectives?.[p] ?? ''
  const objectiveText = (o: string) => OBJECTIVE_LABEL[o]?.[ar ? 0 : 1] ?? objectiveLabel(o, ar ? 'ar' : 'en')
  const creativeOk = (p: LaunchOptions['providers'][number]): boolean => {
    const ad = spec.ad!
    if (p.ad_fields === 'search_ad') return (ad.google?.headlines ?? []).filter((h) => h.trim() !== '').length >= 3 && (ad.google?.descriptions ?? []).filter((d) => d.trim() !== '').length >= 2
    if (p.ad_fields === 'meta_ad') return Boolean(ad.creative_id?.meta) || (Boolean(ad.page_id?.meta) && (ad.meta?.message ?? '').trim() !== '')
    if (p.ad_fields === 'tiktok_ad') return (Boolean(ad.tiktok?.item_id) && Boolean(ad.tiktok?.identity))
      || (Boolean(ad.creative_id?.tiktok) && (ad.tiktok?.ad_text ?? '').trim() !== '')
      // LAUNCH-UPLOAD-001 — an uploaded video runs under the account's own profile, with the ad's text.
      || (dropped?.kind === 'video' && Boolean(ad.upload_id) && Boolean(ad.tiktok?.identity) && ad.tiktok?.identity?.type !== 'AUTH_CODE' && (ad.tiktok?.ad_text ?? '').trim() !== '')
    return Boolean(ad.creative_id?.[p.provider])
  }
  const needsUrl = providers.some((p) => p.ad_fields === 'search_ad' || p.ad_fields === 'tiktok_ad' || (p.ad_fields === 'meta_ad' && !spec.ad?.creative_id?.meta))
  const done: Record<SectionId, boolean> = {
    goal: goal !== null,
    accounts: spec.accounts.length > 0,
    info: spec.name.trim() !== '' && providers.length > 0 && providers.every((p) => objectiveOf(p.provider) !== '')
      && (spec.ad_set === null || providers.every((p) => p.optimization_goals.length === 0 || Boolean(spec.ad_set!.optimization_goal?.[p.provider])))
      && (spec.ad_set === null || providers.every((p) => !p.bid_required || (spec.ad_set!.bid_amount?.[p.provider] ?? 0) > 0)),
    content: spec.ad_set === null || spec.ad === null || (providers.length > 0 && providers.every(creativeOk) && (!needsUrl || url !== null)),
    targeting: spec.ad_set === null || (spec.ad_set.countries ?? []).length > 0,
    budget: spec.accounts.length > 0 && (spec.accounts.every((a) => (a.daily_budget ?? 0) > 0) || (spec.ad_set?.daily_budget ?? 0) > 0),
    schedule: timing === 'always' || Boolean(spec.ad_set?.starts_at) || Boolean(spec.ad_set?.ends_at),
  }
  const allDone = SECTIONS.every((s) => done[s])
  const problemsTotal = (plan?.review ?? []).reduce((n, r) => n + r.problems.length, 0)
  const finished = plan !== null && plan.status !== 'draft'
  // LAUNCH-FLOW-001 — «التالي» walks the flow in order, each step already holding its defaults; a section opened from the summary closes on «تم».
  const nextOpen = (from: SectionId): SectionId | null => (FLOW.includes(from) ? FLOW[FLOW.indexOf(from) + 1] ?? null : null)

  // LAUNCH-RESUME-001 — a saved plan is reachable from the objective dialog as well as the history below it.
  const openPlan = (p: LaunchPlan) => {
    setPlan(p); setSpec({ ...p.spec, launch: p.launch }); setGoal(p.spec.business_goal ?? null); setAsking(false); setEditing(null)
    const set = p.spec.ad_set
    setAudience(set && ((set.countries ?? []).join() !== 'SA' || set.age_min != null || set.age_max != null || (set.genders ?? 'all') !== 'all') ? 'custom' : 'auto')
    setTiming(set?.starts_at || set?.ends_at ? 'custom' : 'always')
  }
  // LAUNCH-NEW-001 — opening a saved plan never takes away creating a new one: this clears the open plan and asks the objective again.
  const startNew = (from: 'new' | 'existing' = 'new') => {
    setPlan(null); setSpec(empty()); setGoal(null); setErrors([]); setConfirming(false); setSpendOk(false); setEditing(null); setAudience('auto'); setTiming('always'); publish.reset(); save.reset()
    setTiktokPick({ still: null, name: null }); setDropped(null); setDoor(from); setAsking(true)
  }
  /**
   * LAUNCH-FROM-EXISTING-001 — a new campaign carrying an earlier one's accounts, objectives, content, audience and budgets. It is a new
   * plan: its own name, its ad group and ad named again from it, no dates carried over (they would be in the past), nothing published.
   */
  const copyPlan = (p: LaunchPlan) => {
    const set = p.spec.ad_set
    setPlan(null); setErrors([]); setConfirming(false); setSpendOk(false); publish.reset(); save.reset()
    setSpec({
      ...p.spec, name: `${p.name} ــ Copy`, launch: Boolean(options.data?.launch_permitted),
      ad_set: set ? { ...set, name: '', starts_at: null, ends_at: null } : null,
      ad: p.spec.ad ? { ...p.spec.ad, name: '' } : null,
    })
    setGoal(p.spec.business_goal ?? 'sales'); setAsking(false); setEditing(null); setTiming('always')
    setAudience(set && ((set.countries ?? []).join() !== 'SA' || set.age_min != null || set.age_max != null || (set.genders ?? 'all') !== 'all') ? 'custom' : 'auto')
  }
  // The ad group's and ad's names are taken from the campaign's at save time, so a default name changed later still names them.
  const close = () => setEditing(null)
  const advance = () => { if (editing !== null) setEditing(nextOpen(editing)) }

  const previewProviders = providers.map((p) => p.provider)
  const shown = previewOf && previewProviders.includes(previewOf) ? previewOf : previewProviders[0] ?? null
  const stillOf = (p: string | null) => {
    if (!p) return null
    if (p === 'tiktok' && spec.ad?.tiktok?.item_id) return tiktokPick.still
    if (spec.ad?.upload_id && dropped && !spec.ad?.creative_id?.[p] && (p === 'meta' || (p === 'tiktok' && dropped.kind === 'video'))) return dropped.still
    const id = spec.ad?.creative_id?.[p]
    return id ? localStill(ownCreatives(p).find((c) => c.id === id)?.thumbnail_url ?? null) : null
  }
  const identityOf = (p: string | null) => {
    if (!p) return null
    if (p === 'meta' && spec.ad?.page_id?.meta) return metaPages.data?.pages.find((pg) => pg.id === spec.ad?.page_id?.meta)?.name ?? null
    if (p === 'tiktok' && tiktokPick.name) return tiktokPick.name
    const acc = spec.accounts.map((a) => accounts.find((x) => x.id === a.external_account_id)).find((a) => a?.provider === p)
    return acc?.name ?? null
  }
  const textOf = (p: string | null) => p === 'meta' ? spec.ad?.meta?.message ?? null : p === 'tiktok' ? (spec.ad?.tiktok?.item_id ? (ar ? 'نص المنشور كما هو على TikTok' : 'The post’s own caption') : spec.ad?.tiktok?.ad_text ?? null) : p === 'google' ? spec.ad?.google?.headlines?.[0] ?? null : null
  const ctaOf = (p: string | null) => p === 'meta' ? ctaText(spec.ad?.meta?.call_to_action ?? 'LEARN_MORE', ar) : p === 'tiktok' ? ctaText(spec.ad?.tiktok?.call_to_action ?? 'LEARN_MORE', ar) : null
  const preview = <AdPreview ar={ar} providers={previewProviders} active={shown} onPick={setPreviewOf} still={stillOf(shown)} identity={identityOf(shown)} text={textOf(shown)} cta={ctaOf(shown)} url={url} />

  const goalName = goal ? GOALS.find((g) => g.id === goal)?.[ar ? 'ar' : 'en'] : null
  const chosenAccounts = accounts.filter((a) => chosen(a.id))
  const ageId = AGES.find((x) => x.min === (spec.ad_set?.age_min ?? null) && x.max === (spec.ad_set?.age_max ?? null))?.id ?? 'all'
  const riyadh = (v: string) => (v === '' ? null : `${v.slice(0, 16)}:00+03:00`)
  const local = (v: string | null | undefined) => (v ? v.slice(0, 16) : '')
  const dateText = (v: string) => v.slice(0, 16).replace('T', ' ')

  return (
    <div className="space-y-4" data-testid="launch-page">
      <PageIntro title={title} purpose={purpose}
        actions={(plan !== null || !asking) ? <NewCampaignMenu ar={ar} testid="launch-new" onNew={() => startNew('new')} onExisting={() => startNew('existing')} /> : undefined} />
      {asking && plan === null && (
        <ObjectivePicker ar={ar} picked={picked} onPick={setPicked} tab={door} onTab={setDoor} plans={plans.data ?? []} onOpenPlan={openPlan} onCopy={copyPlan}
          onCancel={() => (goal === null ? navigate(portal('/campaigns')) : setAsking(false))}
          onNext={() => {
            const first = goal === null
            // LAUNCH-FLOW-001 — a first objective fills the defaults: every ready account ticked, the name in the Owner's style.
            setGoal(picked); setSpec((st) => ({
              ...st, business_goal: picked, launch: first ? Boolean(options.data?.launch_permitted) : st.launch,
              accounts: first && st.accounts.length === 0 ? usable.map((a) => ({ external_account_id: a.id, daily_budget: null })) : st.accounts,
              name: first && st.name.trim() === '' ? defaultName(picked) : st.name,
            })); setAsking(false)
            if (first) setEditing('accounts')
          }} />
      )}
      <ErrorSummary errors={errors} title={ar ? 'لم تُحفظ الحملة' : 'The campaign was not saved'} />

      {options.isPending ? <Skeleton className="h-40" /> : options.isError ? (
        <p role="alert" className="text-sm text-danger">{ar ? 'تعذّرت قراءة حسابات المشروع.' : 'The project’s accounts could not be read.'}</p>
      ) : finished ? (
        <section className="rounded-2xl border border-border bg-surface p-4" data-testid="launch-step-publish">
          <Results plan={plan!} ar={ar} projectId={currentProjectId} accounts={accounts} onRetry={() => publish.mutate()} retrying={publish.isPending} />
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <section className="rounded-2xl border border-border bg-surface" data-testid="launch-summary">
            <div className="p-4 pb-0 sm:p-5 sm:pb-0">
              <h2 className="text-xl font-bold text-text-primary">{ar ? 'نشر حملتك الإعلانية' : 'Publish your campaign'}</h2>
              <p className="mt-1 text-sm text-text-secondary">{ar ? 'راجع كل قسم وعدّله، ثم انشر على كل المنصات دفعة واحدة.' : 'Review and edit each section, then publish to every platform at once.'}</p>
            </div>

            {plan?.status === 'draft' && problemsTotal > 0 && (
              <div className="m-4 space-y-2 rounded-xl border border-warning/40 bg-warning/5 p-3 sm:mx-5" data-testid="launch-review-box">
                <p className="text-sm font-bold text-warning" data-testid="launch-blocked">{ar ? `لا يمكن النشر بعد: ${problemsTotal} ملاحظة تحتاج تعديل.` : `Cannot publish yet: ${problemsTotal} problem(s) to fix.`}</p>
                <ul className="space-y-2" data-testid="launch-review">{(plan.review ?? []).filter((r) => r.problems.length > 0).map((r) => <ReviewRow key={r.account_id} row={r} ar={ar} />)}</ul>
                <Readiness items={plan.launch_readiness ?? []} ar={ar} />
              </div>
            )}

            <ul className="divide-y divide-border px-4 sm:px-5">
              <SectionRow id="goal" ar={ar} done={done.goal} onEdit={() => { setPicked(goal ?? 'sales'); setAsking(true) }}>
                <p>{goalName ?? '—'}</p>
              </SectionRow>
              <SectionRow id="accounts" ar={ar} done={done.accounts} onEdit={() => setEditing('accounts')}>
                {chosenAccounts.length === 0 ? <p>{ar ? 'لم تختر حسابًا بعد' : 'No account chosen yet'}</p> : (
                  <ul className="flex flex-wrap gap-1.5">
                    {chosenAccounts.map((a) => <li key={a.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border px-2 py-1 text-xs"><ProviderMark provider={a.provider} size={14} className="shrink-0" /><span className="truncate">{a.name ?? providerLabel(a.provider, ar ? 'ar' : 'en')}</span></li>)}
                  </ul>
                )}
              </SectionRow>
              <SectionRow id="info" ar={ar} done={done.info} onEdit={() => setEditing('info')}>
                <p className="truncate"><span className="font-semibold text-text-primary">{ar ? 'الاسم: ' : 'Name: '}</span><bdi>{spec.name.trim() || '—'}</bdi></p>
                {providers.map((p) => (
                  <p key={p.provider} className="flex items-center gap-1.5"><ProviderMark provider={p.provider} size={14} className="shrink-0" />
                    <span className="truncate">{objectiveOf(p.provider) ? objectiveText(objectiveOf(p.provider)) : (ar ? 'الهدف لم يُحدد' : 'Objective not set')}
                      {spec.ad_set?.optimization_goal?.[p.provider] ? ` · ${goalText(spec.ad_set.optimization_goal[p.provider]!, ar)}` : ''}</span>
                  </p>
                ))}
              </SectionRow>
              <SectionRow id="content" ar={ar} done={done.content} onEdit={() => setEditing('content')}>
                {spec.ad === null || spec.ad_set === null ? <p>{ar ? 'بدون إعلان — الحملة وحدها' : 'No ad — the campaign only'}</p> : (
                  <>
                    {url && <p className="truncate" dir="ltr" title={url}>{url}</p>}
                    <div className="flex flex-wrap gap-2">
                      {providers.map((p) => {
                        const still = stillOf(p.provider)
                        return (
                          <span key={p.provider} className="relative size-14 overflow-hidden rounded-lg border border-border bg-surface-secondary" title={providerLabel(p.provider, ar ? 'ar' : 'en')}>
                            {still ? <img src={still} alt="" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-[10px] text-text-muted">{creativeOk(p) ? (ar ? 'نص' : 'Text') : '—'}</span>}
                            <ProviderMark provider={p.provider} size={14} className="absolute bottom-0.5 start-0.5" />
                          </span>
                        )
                      })}
                    </div>
                  </>
                )}
              </SectionRow>
              <SectionRow id="targeting" ar={ar} done={done.targeting} onEdit={() => setEditing('targeting')}>
                <p>{spec.ad_set === null ? '—' : audience === 'auto' ? (ar ? 'تلقائي' : 'Automatic') : [
                  (spec.ad_set.countries ?? []).map((c) => countryText(c, ar)).join(ar ? '، ' : ', '),
                  ageId === 'all' ? null : AGES.find((x) => x.id === ageId)?.[ar ? 'ar' : 'en'],
                  (spec.ad_set.genders ?? 'all') === 'all' ? null : GENDERS.find((g) => g.id === spec.ad_set!.genders)?.[ar ? 'ar' : 'en'],
                ].filter(Boolean).join(' · ')}</p>
              </SectionRow>
              <SectionRow id="budget" ar={ar} done={done.budget} onEdit={() => setEditing('budget')}>
                {spec.accounts.length === 0 ? <p>—</p> : spec.accounts.map((a) => {
                  const acc = accounts.find((x) => x.id === a.external_account_id)
                  return <p key={a.external_account_id} className="flex items-center gap-1.5"><ProviderMark provider={acc?.provider ?? ''} size={14} className="shrink-0" /><Num>{a.daily_budget ? withMark(String(a.daily_budget), acc?.currency ?? null) : (ar ? 'بلا مبلغ' : 'No amount')}</Num>{a.daily_budget ? (ar ? ' يومية' : ' daily') : ''}</p>
                })}
              </SectionRow>
              <SectionRow id="schedule" ar={ar} done={done.schedule} onEdit={() => setEditing('schedule')}>
                <p>{timing === 'always' ? (ar ? 'التشغيل باستمرار' : 'Run continuously') : [
                  spec.ad_set?.starts_at ? `${ar ? 'من' : 'From'} ${dateText(spec.ad_set.starts_at)}` : null,
                  spec.ad_set?.ends_at ? `${ar ? 'حتى' : 'until'} ${dateText(spec.ad_set.ends_at)}` : (ar ? 'بلا نهاية' : 'no end'),
                ].filter(Boolean).join(' ')}</p>
                <p>{spec.launch ? (ar ? 'تعمل فور النشر' : 'Runs once published') : (ar ? 'تُنشأ موقوفة' : 'Created paused')}</p>
              </SectionRow>
            </ul>

            {/* The phone's tab bar floats over the bottom of the screen; the footer stays above it there. */}
            <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] z-10 space-y-3 rounded-b-2xl border-t border-border bg-surface p-4 sm:p-5 md:bottom-0" data-testid="launch-footer">
              <Segments done={SECTIONS.map((s) => done[s])} ar={ar} />
              <p className="text-xs text-text-muted">{ar ? 'بالنقر على «نشر» تُنشأ الحملة على كل المنصات المختارة عبر واجهاتها الرسمية، بعد تأكيدك.' : 'Pressing «Publish» creates the campaign on every chosen platform through its official API, after you confirm.'}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="lg" className="flex-1" disabled={!allDone} loading={save.isPending && publishing} onClick={() => { setPublishing(true); save.mutate() }} data-testid="launch-publish">
                  <Rocket size={16} aria-hidden /> {ar ? 'نشر' : 'Publish'}
                </Button>
                <Button size="lg" variant="secondary" disabled={!(done.accounts && done.info)} loading={save.isPending && !publishing} onClick={() => save.mutate()} data-testid="launch-save">{ar ? 'حفظ كمسودة' : 'Save draft'}</Button>
              </div>
              {plan?.status === 'draft' && problemsTotal === 0 && !save.isPending && <p className="text-xs text-success" data-testid="launch-saved">{ar ? 'حُفظت المسودة.' : 'Draft saved.'}</p>}
            </div>
          </section>
          <aside className="hidden rounded-2xl border border-border bg-surface p-4 lg:sticky lg:top-4 lg:block">{preview}</aside>
        </div>
      )}

      {editing !== null && (
        <Modal open onClose={close} title={FLOW.includes(editing) ? `${SECTION_TITLE[editing][ar ? 0 : 1]} · ${FLOW.indexOf(editing) + 1}/${FLOW.length}` : SECTION_TITLE[editing][ar ? 0 : 1]} size="lg"
          footer={<>
            <Button variant="secondary" onClick={close} data-testid="launch-sheet-close">{ar ? 'إغلاق' : 'Close'}</Button>
            <Button disabled={!done[editing]} onClick={advance} data-testid="launch-next">{nextOpen(editing) ? (ar ? 'التالي' : 'Next') : FLOW.includes(editing) ? (ar ? 'مراجعة ونشر' : 'Review & publish') : (ar ? 'تم' : 'Done')}</Button>
          </>}>
          <div className="space-y-3" data-testid={`launch-step-${editing}`}>
            {editing === 'accounts' && (
              <>
                <p className="text-sm text-text-secondary">{ar ? 'اختر حسابًا أو أكثر من كل منصة — تُنشأ الحملة نفسها على كل حساب تختاره.' : 'Choose one or more accounts on each platform — the same campaign is created on every account you choose.'}</p>
                {accounts.length === 0 && (
                  <p className="text-sm text-text-muted">{ar ? 'لا حسابات محددة لهذا المشروع. ' : 'No accounts are selected for this project. '}
                    <Link to={portal(`/projects/${currentProjectId}/integrations`)} className="font-bold text-brand-600 hover:underline">{ar ? 'اختر حسابات المشروع' : 'Choose the project’s accounts'}</Link>
                  </p>
                )}
                <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 [&>*]:min-w-0" data-testid="launch-accounts">
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <label className={`flex items-center gap-3 rounded-xl border p-3 ${a.state !== 'available' ? 'opacity-70' : chosen(a.id) ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
                        <input type="checkbox" className="accent-brand-600" disabled={a.state !== 'available'} checked={chosen(a.id)} onChange={() => toggleAccount(a.id)} data-testid={`launch-account-${a.id}`} />
                        <ProviderMark provider={a.provider} size={22} className="shrink-0" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-semibold text-text-primary">{a.name ?? providerLabel(a.provider, ar ? 'ar' : 'en')}</span>
                          <span className="text-xs text-text-secondary">{providerLabel(a.provider, ar ? 'ar' : 'en')}{a.currency ? ` · ${a.currency}` : ''}</span>
                        </span>
                        <span className="ms-auto">
                          {a.state === 'available' ? <Badge tone="success">{ar ? 'جاهز' : 'Ready'}</Badge> : <Badge tone="warning">{problemText(a.state, ar)}</Badge>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {usable.length === 0 && accounts.length > 0 && (
                  <p className="text-xs text-text-muted" data-testid="launch-no-usable">{ar ? 'لا حساب جاهز للنشر الآن — الحالات أعلاه تقول السبب.' : 'No account is ready to publish to — the states above say why.'}</p>
                )}
              </>
            )}

            {editing === 'info' && (
              <>
                <Field label={ar ? 'اسم الحملة' : 'Campaign name'}>
                  <Input dir="auto" value={spec.name} onChange={(e) => setSpec((s) => ({ ...s, name: e.target.value }))} data-testid="launch-name" data-autofocus />
                </Field>
                {providers.map((p) => {
                  const proposals = (strategy.data?.accounts ?? []).filter((x) => x.provider === p.provider && chosen(x.account_id))
                  return (
                    <div key={p.provider} className="space-y-3 rounded-xl border border-border p-3" data-testid={`launch-info-${p.provider}`}>
                      <p className="flex items-center gap-2 text-sm font-bold text-text-primary"><ProviderMark provider={p.provider} size={18} />{providerLabel(p.provider, ar ? 'ar' : 'en')}
                        {p.ad_set_refusal && <Badge tone="warning">{problemText(p.ad_set_refusal, ar)}</Badge>}</p>
                      {goal && proposals.map((x) => (
                        <ProposalLine key={x.account_id} proposal={x} ar={ar} objectiveText={objectiveText} applied={objectiveOf(p.provider) === x.objective}
                          onApply={() => x.objective && setSpec((st) => ({ ...st, objective: st.objective || x.objective!, objectives: { ...(st.objectives ?? {}), [p.provider]: x.objective! } }))} />
                      ))}
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-text-secondary">{ar ? 'هدف الحملة على المنصة' : 'Objective on the platform'}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {p.objectives.map((o) => (
                            <Chip key={o} on={objectiveOf(p.provider) === o} testId={`launch-obj-${p.provider}-${o}`}
                              onClick={() => setSpec((s) => ({ ...s, objective: s.objective || o, objectives: { ...(s.objectives ?? {}), [p.provider]: o } }))}>
                              {objectiveText(o)}
                            </Chip>
                          ))}
                        </div>
                      </div>
                      {spec.ad_set && p.optimization_goals.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-text-secondary">{ar ? 'هدف التحسين' : 'Optimisation goal'}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {p.optimization_goals.map((g) => (
                              <Chip key={g} on={spec.ad_set!.optimization_goal?.[p.provider] === g} testId={`launch-opt-${p.provider}-${g}`}
                                onClick={() => setAdSet({ optimization_goal: { ...(spec.ad_set!.optimization_goal ?? {}), [p.provider]: g } })}>
                                {goalText(g, ar)}
                              </Chip>
                            ))}
                          </div>
                        </div>
                      )}
                      {spec.ad_set && p.bid_required && (
                        <Field label={ar ? 'المزايدة (مطلوبة على هذه المنصة)' : 'Bid (required on this platform)'}>
                          <Input type="number" min={0} step="0.01" inputMode="decimal" value={spec.ad_set.bid_amount?.[p.provider] ?? ''} onChange={(e) => setAdSet({ bid_amount: { ...(spec.ad_set!.bid_amount ?? {}), [p.provider]: Number(e.target.value) } })} />
                        </Field>
                      )}
                    </div>
                  )
                })}
                <details className="rounded-xl border border-border p-3" data-testid="launch-advanced">
                  <summary className="cursor-pointer text-sm font-semibold text-text-primary">{ar ? 'إعدادات متقدمة' : 'Advanced settings'}</summary>
                  <div className="mt-3 space-y-3">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={spec.ad_set !== null} onChange={(e) => setSpec((s) => ({ ...s, ad_set: e.target.checked ? { name: '', countries: ['SA'], optimization_goal: {}, bid_amount: {} } : null, ad: e.target.checked ? (s.ad ?? { name: '', creative_id: {} }) : null }))} data-testid="launch-adset-on" /> {ar ? 'أنشئ مجموعة مع الحملة' : 'Create an ad group with the campaign'}</label>
                    {spec.ad_set && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={spec.ad !== null} onChange={(e) => setSpec((s) => ({ ...s, ad: e.target.checked ? { name: '', creative_id: {} } : null }))} data-testid="launch-ad-on" /> {ar ? 'أنشئ إعلانًا داخل المجموعة' : 'Create an ad in the ad group'}</label>}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {spec.ad_set && <Field label={ar ? 'اسم المجموعة' : 'Ad group name'}><Input value={spec.ad_set.name} placeholder={spec.name ? `${spec.name} ــ Ad Set 1` : ''} onChange={(e) => setAdSet({ name: e.target.value })} data-testid="launch-adset-name" /></Field>}
                      {spec.ad && <Field label={ar ? 'اسم الإعلان' : 'Ad name'}><Input value={spec.ad.name} placeholder={spec.name ? `${spec.name} ــ Ad 1` : ''} onChange={(e) => setAd({ name: e.target.value })} data-testid="launch-ad-name" /></Field>}
                    </div>
                  </div>
                </details>
              </>
            )}

            {editing === 'content' && (
              spec.ad_set === null || spec.ad === null ? (
                <p className="text-sm text-text-muted">{ar ? 'الحملة بلا إعلان — فعّل المجموعة والإعلان من «معلومات الحملة» ← إعدادات متقدمة.' : 'The campaign has no ad — switch the ad group and the ad on in «Campaign details» → Advanced settings.'}</p>
              ) : (
                <>
                  <div className="space-y-1.5" data-testid="launch-upload">
                    <p className="text-xs font-semibold text-text-secondary">{ar ? 'محتوى جديد — يُرفع مرة ويُنشر على كل منصة تقبله' : 'New content — uploaded once, published on every platform that takes it'}</p>
                    <UploadDrop ar={ar} projectId={currentProjectId} value={dropped}
                      onUploaded={(d) => { setDropped(d); setAd({ upload_id: d.id }) }}
                      onClear={() => { setDropped(null); setAd({ upload_id: null }) }} />
                  </div>
                  {/* On a phone the preview waits behind one line, so the step opens on the content itself. */}
                  <details className="rounded-xl border border-border p-2.5 lg:hidden" data-testid="launch-preview-phone">
                    <summary className="cursor-pointer text-xs font-semibold text-text-secondary">{ar ? 'معاينة الإعلان' : 'Ad preview'}</summary>
                    <div className="mt-2">{preview}</div>
                  </details>
                  {providers.map((p) => (
                    <div key={p.provider} className="space-y-3 rounded-xl border border-border p-3" data-testid={`launch-ad-${p.provider}`}>
                      <p className="flex items-center gap-2 text-sm font-bold text-text-primary"><ProviderMark provider={p.provider} size={18} />{providerLabel(p.provider, ar ? 'ar' : 'en')}
                        {p.ad_refusal && <Badge tone="warning">{problemText(p.ad_refusal, ar)}</Badge>}</p>
                      {p.ad_fields === 'tiktok_ad' ? (
                        <TikTokAdFields ar={ar} projectId={currentProjectId}
                          accountId={spec.accounts.map((a) => accounts.find((x) => x.id === a.external_account_id)).find((a) => a?.provider === 'tiktok')?.id ?? null}
                          tiktok={spec.ad!.tiktok ?? { call_to_action: 'LEARN_MORE' }} creativeId={spec.ad!.creative_id?.tiktok ?? null} creatives={ownCreatives('tiktok')}
                          onTiktok={(t) => setAd({ tiktok: t })}
                          onCreative={(id) => { const rest = { ...(spec.ad!.creative_id ?? {}) }; if (id) rest.tiktok = id; else delete rest.tiktok; setAd({ creative_id: rest }) }}
                          onPicked={(still, name) => setTiktokPick((cur) => ({ still, name: name ?? cur.name }))}
                          upload={spec.ad!.upload_id && dropped ? { kind: dropped.kind, still: dropped.still } : null}
                          cta={<CtaChips ar={ar} calls={TIKTOK_CALLS} value={spec.ad!.tiktok?.call_to_action ?? 'LEARN_MORE'} testId="launch-tiktok-cta" onChange={(c) => setAd({ tiktok: { ...(spec.ad!.tiktok ?? {}), call_to_action: c } })} />} />
                      ) : p.ad_fields === 'search_ad' ? (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <Field label={ar ? 'العناوين (3–15، سطر لكل عنوان)' : 'Headlines (3–15, one per line)'}><textarea className="w-full rounded-lg border border-border bg-surface p-2 text-sm" rows={4} value={(spec.ad!.google?.headlines ?? []).join('\n')} onChange={(e) => setAd({ google: { headlines: e.target.value.split('\n'), descriptions: spec.ad!.google?.descriptions ?? [] } })} data-testid="launch-google-headlines" /></Field>
                          <Field label={ar ? 'الأوصاف (2–4، سطر لكل وصف)' : 'Descriptions (2–4, one per line)'}><textarea className="w-full rounded-lg border border-border bg-surface p-2 text-sm" rows={4} value={(spec.ad!.google?.descriptions ?? []).join('\n')} onChange={(e) => setAd({ google: { headlines: spec.ad!.google?.headlines ?? [], descriptions: e.target.value.split('\n') } })} data-testid="launch-google-descriptions" /></Field>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-text-secondary">{p.ad_fields === 'meta_ad' ? (ar ? 'اختياري: محتوى من الحساب سبق نشره' : 'Optional: content this account already ran') : (ar ? 'المحتوى من الحساب' : 'Content from the account')}</p>
                          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 [&>*]:min-w-0">
                            {ownCreatives(p.provider).map((c) => {
                              const on = spec.ad!.creative_id?.[p.provider] === c.id
                              const still = localStill(c.thumbnail_url)
                              return (
                                <li key={c.id}>
                                  <button type="button" aria-pressed={on} onClick={() => setAd({ creative_id: { ...(spec.ad!.creative_id ?? {}), [p.provider]: c.id } })}
                                    className={`flex w-full flex-col gap-1 rounded-xl border p-1.5 text-start ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}
                                    data-testid={`launch-creative-${c.id}`}>
                                    {still ? <img src={still} alt="" className="aspect-[9/16] w-full rounded-lg object-cover" /> : <div className="aspect-[9/16] w-full rounded-lg bg-surface-secondary" />}
                                    <span className="truncate text-[11px] font-semibold text-text-primary">{c.name ?? c.id}</span>
                                  </button>
                                </li>
                              )
                            })}
                            {ownCreatives(p.provider).length === 0 && p.ad_fields !== 'meta_ad' && <li className="col-span-full text-xs text-text-muted">{ar ? 'لا محتوى محدّث من هذا الحساب بعد — الإعلان يُنشأ من محتوى سبق تحديثه.' : 'No synced content from this account yet — ads are made from already-synced content.'}</li>}
                          </ul>
                        </div>
                      )}
                      {spec.ad!.upload_id && dropped && (p.ad_fields === 'creative' || p.ad_fields === 'search_ad') && (
                        <p className="rounded-lg bg-surface-secondary/60 p-2 text-xs text-text-secondary" data-testid={`launch-upload-not-${p.provider}`}>{p.ad_fields === 'search_ad'
                          ? (ar ? 'إعلانات البحث نصية — لا يُستخدم الملف المرفوع هنا.' : 'Search ads are text — the uploaded file is not used here.')
                          : (ar ? 'رفع المحتوى لهذه المنصة لم يُبنَ بعد — اختر من محتوى الحساب.' : 'Uploading to this platform is not built yet — choose content the account ran.')}</p>
                      )}
                      {p.ad_fields === 'meta_ad' && spec.ad!.upload_id && dropped && !spec.ad!.creative_id?.meta && (
                        <p className="rounded-lg bg-surface-secondary/60 p-2 text-xs text-text-secondary" data-testid="launch-upload-meta">{ar ? 'يُنشر المحتوى المرفوع باسم الصفحة المختارة، مع النص والزر.' : 'The uploaded content is published under the chosen Page, with the text and button.'}</p>
                      )}
                      {p.ad_fields === 'meta_ad' && (
                        <MetaAdFields ar={ar} projectId={currentProjectId} accountId={metaAccountId}
                          pageId={spec.ad!.page_id?.meta ?? null} message={spec.ad!.meta?.message ?? ''} callToAction={spec.ad!.meta?.call_to_action ?? 'LEARN_MORE'} usingCreative={Boolean(spec.ad!.creative_id?.meta)}
                          onPage={(id) => setAd({ page_id: { ...(spec.ad!.page_id ?? {}), meta: id } })}
                          onMessage={(m) => setAd({ meta: { message: m, call_to_action: spec.ad!.meta?.call_to_action ?? 'LEARN_MORE' } })}
                          onCallToAction={(c) => setAd({ meta: { message: spec.ad!.meta?.message ?? '', call_to_action: c } })}
                          onClearCreative={() => { const rest = { ...(spec.ad!.creative_id ?? {}) }; delete rest.meta; setAd({ creative_id: rest }) }} />
                      )}
                    </div>
                  ))}
                  <div className="space-y-3 rounded-xl border border-border p-3" data-testid="launch-link">
                    <p className="text-sm font-bold text-text-primary">{ar ? 'الرابط المقصود' : 'Destination URL'}</p>
                    <Field label={ar ? 'رابط الوجهة (https)' : 'Destination URL (https)'}>
                      <Input dir="ltr" value={spec.tracking?.url ?? ''} onChange={(e) => setSpec((s) => ({ ...s, tracking: { ...(s.tracking ?? {}), url: e.target.value } }))} data-testid="launch-url" />
                    </Field>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <Field label="utm_source"><Input dir="ltr" value={spec.tracking?.utm_source ?? ''} onChange={(e) => setSpec((s) => ({ ...s, tracking: { ...(s.tracking ?? {}), utm_source: e.target.value } }))} /></Field>
                      <Field label="utm_medium"><Input dir="ltr" value={spec.tracking?.utm_medium ?? ''} onChange={(e) => setSpec((s) => ({ ...s, tracking: { ...(s.tracking ?? {}), utm_medium: e.target.value } }))} /></Field>
                      <Field label="utm_campaign"><Input dir="ltr" value={spec.tracking?.utm_campaign ?? ''} onChange={(e) => setSpec((s) => ({ ...s, tracking: { ...(s.tracking ?? {}), utm_campaign: e.target.value } }))} /></Field>
                    </div>
                    <p className="break-all text-xs text-text-muted" dir="ltr" data-testid="launch-url-preview">{url ?? (ar ? '— لا وجهة' : '— no destination')}</p>
                  </div>
                  <ReadinessTable accounts={accounts.filter((a) => chosen(a.id) && a.readiness)} windowDays={options.data?.readiness?.window_days ?? 30} ar={ar} />
                </>
              )
            )}

            {editing === 'targeting' && (
              spec.ad_set === null ? <p className="text-sm text-text-muted">{ar ? 'الاستهداف يُضبط في المجموعة، والحملة بلا مجموعة.' : 'Targeting is set on the ad group, and the campaign has none.'}</p> : (
                <>
                  <ModeChoice value={audience} testId="launch-audience" onChange={(m) => {
                    setAudience(m)
                    if (m === 'auto') setAdSet({ countries: ['SA'], age_min: null, age_max: null, genders: 'all' })
                  }} options={[
                    { id: 'auto', title: ar ? 'تلقائي' : 'Automatic', badge: ar ? 'موصى به' : 'Recommended', hint: ar ? 'السعودية، كل الأعمار والجنسين — تجد كل منصة جمهورها.' : 'Saudi Arabia, every age and gender — each platform finds its audience.' },
                    { id: 'custom', title: ar ? 'مخصّص' : 'Custom', hint: ar ? 'اختر الموقع والعمر والجنس.' : 'Choose the location, age and gender.' },
                  ]} />
                  {audience === 'custom' && (
                    <div className="space-y-4" data-testid="launch-audience-custom">
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-text-secondary">{ar ? 'الموقع' : 'Location'}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {COUNTRIES.map(([code, arName, enName]) => {
                            const on = (spec.ad_set!.countries ?? []).includes(code)
                            return <Chip key={code} on={on} testId={`launch-country-${code}`} onClick={() => setAdSet({ countries: on ? (spec.ad_set!.countries ?? []).filter((c) => c !== code) : [...(spec.ad_set!.countries ?? []), code] })}>{ar ? arName : enName}</Chip>
                          })}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-text-secondary">{ar ? 'العمر' : 'Age'}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {AGES.map((x) => <Chip key={x.id} on={ageId === x.id} testId={`launch-age-${x.id}`} onClick={() => setAdSet({ age_min: x.min, age_max: x.max })}>{ar ? x.ar : x.en}</Chip>)}
                        </div>
                        {providers.some((p) => p.provider === 'tiktok') && ageId !== 'all' && <p className="text-xs text-text-muted">{ar ? 'تيك توك يستهدف بفئات عمرية ثابتة، فيُرسل له أقرب فئات داخل المدى.' : 'TikTok targets fixed age bands; the bands inside the range are sent.'}</p>}
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-text-secondary">{ar ? 'الجنس' : 'Gender'}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {GENDERS.map((g) => <Chip key={g.id} on={(spec.ad_set!.genders ?? 'all') === g.id} testId={`launch-gender-${g.id}`} onClick={() => setAdSet({ genders: g.id })}>{ar ? g.ar : g.en}</Chip>)}
                        </div>
                      </div>
                    </div>
                  )}
                  {providers.filter((p) => !p.countries_in_ad_set).map((p) => <p key={p.provider} className="flex items-center gap-1.5 text-xs text-text-muted"><ProviderMark provider={p.provider} size={14} />{ar ? 'الاستهداف على هذه المنصة يُضبط بعد الإنشاء.' : 'Targeting on this platform is set after creation.'}</p>)}
                </>
              )
            )}

            {editing === 'budget' && (
              <>
                {/* LAUNCH-FLOW-001 — TikTok's «الميزانية والمدة»: a tap on a suggested daily amount, or «مخصص» for any other. */}
                <div className="space-y-2" data-testid="launch-budgets">
                  {spec.accounts.map((a) => {
                    const acc = accounts.find((x) => x.id === a.external_account_id)
                    const picks = budgetSuggestions(acc?.currency)
                    const custom = a.daily_budget != null && !picks.includes(a.daily_budget)
                    return (
                      <div key={a.external_account_id} className="space-y-1.5 rounded-xl border border-border p-2.5">
                        <p className="flex items-center gap-2 text-xs font-semibold text-text-primary"><ProviderMark provider={acc?.provider ?? ''} size={16} className="shrink-0" /><span className="truncate">{acc?.name ?? ''}</span><span className="ms-auto text-text-muted">{ar ? 'يوميًا' : 'daily'} · {acc?.currency ?? ''}</span></p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {picks.map((v) => (
                            <Chip key={v} on={a.daily_budget === v} testId={`launch-budget-pick-${a.external_account_id}-${v}`} onClick={() => setBudget(a.external_account_id, String(v))}><Num>{v}</Num></Chip>
                          ))}
                          <span className="inline-flex w-24 items-center">
                            <Input type="number" min={0} step="0.01" inputMode="decimal" placeholder={ar ? 'مخصص' : 'Custom'} value={custom ? a.daily_budget ?? '' : ''} className="h-9 py-1"
                              onChange={(e) => setBudget(a.external_account_id, e.target.value)} data-testid={`launch-budget-${a.external_account_id}`} />
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {spec.ad_set && providers.filter((p) => p.bid_required).map((p) => (
                  <Field key={p.provider} label={`${providerLabel(p.provider, ar ? 'ar' : 'en')} — ${ar ? 'أقصى مزايدة للنقرة (مطلوبة)' : 'max bid per click (required)'}`}>
                    <Input type="number" min={0} step="0.01" inputMode="decimal" value={spec.ad_set!.bid_amount?.[p.provider] ?? ''} onChange={(e) => setAdSet({ bid_amount: { ...(spec.ad_set!.bid_amount ?? {}), [p.provider]: Number(e.target.value) } })} data-testid={`launch-bid-${p.provider}`} />
                  </Field>
                ))}
                {spec.ad_set && (
                  <div className="space-y-1.5" data-testid="launch-duration">
                    <p className="text-xs font-semibold text-text-secondary">{ar ? 'المدة' : 'Duration'}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <Chip on={timing === 'always'} testId="launch-duration-always" onClick={() => { setTiming('always'); setAdSet({ starts_at: null, ends_at: null }) }}>{ar ? 'باستمرار' : 'Continuously'}</Chip>
                      {DURATIONS.map((d) => {
                        const end = endAfterDays(d)
                        return <Chip key={d} on={timing === 'custom' && !spec.ad_set!.starts_at && spec.ad_set!.ends_at === end} testId={`launch-duration-${d}`} onClick={() => { setTiming('custom'); setAdSet({ starts_at: null, ends_at: end }) }}>{countedDays(d, ar ? 'ar' : 'en')}</Chip>
                      })}
                      <Chip on={false} testId="launch-duration-custom" onClick={() => { setTiming('custom'); setEditing('schedule') }}>{ar ? 'تواريخ مخصصة' : 'Custom dates'}</Chip>
                    </div>
                  </div>
                )}
                <details className="rounded-xl border border-border p-2.5" data-testid="launch-budget-advanced">
                  <summary className="cursor-pointer text-xs font-semibold text-text-secondary">{ar ? 'توزيع مبلغ واحد على الحسابات، وميزانية المجموعة' : 'Split one amount over the accounts, and the ad group budget'}</summary>
                  <div className="mt-3 space-y-3">
                    {spec.ad_set && (
                      <Field label={ar ? 'ميزانية المجموعة اليومية (اختياري)' : 'Ad group daily budget (optional)'}>
                        <Input type="number" min={0} step="0.01" value={spec.ad_set.daily_budget ?? ''} onChange={(e) => setAdSet({ daily_budget: e.target.value === '' ? null : Number(e.target.value) })} data-testid="launch-adset-budget" />
                      </Field>
                    )}
                    <BudgetPanel projectId={currentProjectId} spec={spec} accounts={accounts} ar={ar}
                      onChange={(budget) => setSpec((st) => ({ ...st, budget }))}
                      onApply={(amounts) => setSpec((st) => ({ ...st, accounts: st.accounts.map((a) => (amounts[a.external_account_id] !== undefined ? { ...a, daily_budget: amounts[a.external_account_id] } : a)) }))} />
                  </div>
                </details>
                {options.data?.launch_permitted && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-text-secondary">{ar ? 'عند النشر:' : 'When published:'}</span>
                    <Chip on={spec.launch} testId="launch-run-on" onClick={() => setSpec((s) => ({ ...s, launch: true }))}>{ar ? 'تعمل فورًا' : 'Runs at once'}</Chip>
                    <Chip on={!spec.launch} testId="launch-run-off" onClick={() => setSpec((s) => ({ ...s, launch: false }))}>{ar ? 'موقوفة' : 'Paused'}</Chip>
                  </div>
                )}
              </>
            )}

            {editing === 'schedule' && (
              <>
                {spec.ad_set && (
                  <>
                    <ModeChoice value={timing} testId="launch-schedule" onChange={(m) => { setTiming(m); if (m === 'always') setAdSet({ starts_at: null, ends_at: null }) }} options={[
                      { id: 'always', title: ar ? 'التشغيل باستمرار' : 'Run continuously', badge: ar ? 'موصى به' : 'Recommended', hint: ar ? 'تبدأ عند النشر وتستمر حتى توقفها.' : 'Starts when published and runs until you stop it.' },
                      { id: 'custom', title: ar ? 'مخصّص' : 'Custom', hint: ar ? 'حدد البداية، والنهاية إن أردت.' : 'Set the start, and the end if you want one.' },
                    ]} />
                    {timing === 'custom' && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="launch-schedule-custom">
                        <Field label={ar ? 'تاريخ البدء' : 'Start'}><DateField withTime value={local(spec.ad_set.starts_at)} onChange={(v) => setAdSet({ starts_at: riyadh(v) })} /></Field>
                        <Field label={ar ? 'تاريخ الانتهاء (اختياري)' : 'End (optional)'}><DateField withTime value={local(spec.ad_set.ends_at)} onChange={(v) => setAdSet({ ends_at: riyadh(v) })} /></Field>
                        <p className="text-xs text-text-muted sm:col-span-2">{ar ? 'المنطقة الزمنية: الرياض (GMT+3).' : 'Time zone: Riyadh (GMT+3).'}</p>
                      </div>
                    )}
                  </>
                )}
                {options.data?.launch_permitted && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-text-secondary">{ar ? 'الحالة عند النشر' : 'Status when published'}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <Chip on={spec.launch} testId="launch-run-on" onClick={() => setSpec((s) => ({ ...s, launch: true }))}>{ar ? 'تعمل فور النشر' : 'Runs once published'}</Chip>
                      <Chip on={!spec.launch} testId="launch-run-off" onClick={() => setSpec((s) => ({ ...s, launch: false }))}>{ar ? 'موقوفة' : 'Paused'}</Chip>
                    </div>
                    {spec.launch && <p className="text-xs text-text-muted">{ar ? 'يبدأ الإنفاق بعد النشر، وتؤكّد حدوده قبل الإرسال.' : 'Spend starts after publishing; you confirm its limits before anything is sent.'}</p>}
                  </div>
                )}
              </>
            )}
          </div>
        </Modal>
      )}

      {confirming && plan && (
        <Modal open onClose={() => { setConfirming(false); setSpendOk(false) }} title={ar ? 'تأكيد النشر' : 'Confirm publishing'} size="md"
          footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>{ar ? 'إلغاء' : 'Cancel'}</Button><Button loading={publish.isPending} disabled={Boolean(plan.spend?.ack_required) && !spendOk} onClick={() => publish.mutate()} data-testid="launch-confirm">{ar ? 'نعم، انشر' : 'Yes, publish'}</Button></>}>
          <div className="space-y-2 text-sm" data-testid="launch-confirm-dialog">
            <p>{ar ? `سيُنشأ «${plan.name}» عبر واجهات المنصات الرسمية — ${countedAccounts(plan.steps.length, 'ar')}.` : `«${plan.name}» will be created through the platforms’ official APIs — ${countedAccounts(plan.steps.length, 'en')}.`}</p>
            <p className="font-semibold">{spec.launch ? (ar ? 'ستُشغَّل الحملات فور إنشائها وسيبدأ الإنفاق.' : 'The campaigns will run at once and spend will start.') : (ar ? 'تُنشأ موقوفة — لا إنفاق قبل تشغيلها.' : 'Created paused — no spend before they run.')}</p>
            {plan.spend?.ack_required && (
              <div className="space-y-1.5 rounded-lg border border-border p-2" data-testid="launch-spend">
                <p className="font-semibold">{ar ? 'حدود الإنفاق اليومي التي ستُشغَّل' : 'The daily spend that will run'}</p>
                <ul className="space-y-0.5 text-xs">
                  {plan.spend.lines.map((l) => (
                    <li key={l.account_id} className="flex justify-between gap-2"><span>{accounts.find((a) => a.id === l.account_id)?.name ?? l.account_id}</span><Num className="font-mono">{l.daily_budget === null ? (ar ? 'بلا ميزانية محددة' : 'no budget set') : withMark(String(l.daily_budget), l.currency)}</Num></li>
                  ))}
                </ul>
                {plan.spend.limit_checks.length > 0 && (
                  <ul className="space-y-1 text-xs" data-testid="launch-limit-checks">
                    {plan.spend.limit_checks.map((c) => (
                      <li key={c.limit_id} data-testid={`launch-limit-${c.status}`} className={c.status === 'exceeds' ? 'text-warning' : 'text-text-secondary'}>
                        {c.status === 'exceeds'
                          ? (ar ? `يتجاوز حدّ الإنفاق (${LIMIT_SCOPE[c.scope].ar}) بمقدار ${withMark(String(c.over_by), c.currency)} حتى ${c.period_ends_on}.` : `Exceeds the ${LIMIT_SCOPE[c.scope].en} spend limit by ${withMark(String(c.over_by), c.currency)} until ${c.period_ends_on}.`)
                          : c.status === 'within'
                            ? (ar ? `ضمن حدّ الإنفاق (${LIMIT_SCOPE[c.scope].ar}) حتى ${c.period_ends_on}.` : `Within the ${LIMIT_SCOPE[c.scope].en} spend limit until ${c.period_ends_on}.`)
                            : (ar ? `لا يمكن مقارنته بحدّ الإنفاق (${LIMIT_SCOPE[c.scope].ar}) — عملة أو أرقام غير قابلة للمقارنة.` : `Cannot be compared with the ${LIMIT_SCOPE[c.scope].en} spend limit — different currency or no comparable spend yet.`)}
                      </li>
                    ))}
                    <li className="text-text-muted">{ar ? 'حدود الإنفاق مراقبة داخلية: المنصة لا تتوقف عندها.' : 'Spend limits are internal monitoring: the platform does not stop at them.'}</li>
                  </ul>
                )}
                <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5 accent-brand-600" checked={spendOk} onChange={(e) => setSpendOk(e.target.checked)} data-testid="launch-spend-ack" />{ar ? 'أوافق على حدود الإنفاق هذه وأفوّض تشغيل الحملات.' : 'I approve these spend limits and authorise the campaigns to run.'}</label>
              </div>
            )}
            {publish.isError && <p className="text-danger" data-testid="launch-publish-error">{publishErrorMessage(toApiError(publish.error).message, ar)}</p>}
          </div>
        </Modal>
      )}

      <section className="rounded-2xl border border-border bg-surface p-4" data-testid="launch-history">
        <h2 className="mb-2 text-sm font-bold text-text-primary">{ar ? 'سجل الإطلاق' : 'Launch history'}</h2>
        {(plans.data ?? []).length === 0 ? <p className="text-xs text-text-muted">{ar ? 'لا خطط بعد.' : 'No plans yet.'}</p> : (
          <ul className="divide-y divide-border">
            {(plans.data ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="font-semibold text-text-primary">{p.name}</span>
                <StatusBadge status={p.status} ar={ar} />
                <span className="text-xs text-text-muted">{countedAccounts(p.steps.length, ar ? 'ar' : 'en')}</span>
                {p.unified_campaign_id && <Link to={portal(`/campaigns/${currentProjectId}/${p.unified_campaign_id}`)} className="text-xs font-bold text-brand-600 hover:underline">{ar ? 'فتح الحملة' : 'Open campaign'}</Link>}
                {p.status !== 'published' && <button type="button" className="text-xs font-bold text-brand-600 hover:underline" onClick={() => openPlan(p)} data-testid={`launch-history-open-${p.id}`}>{ar ? 'فتح' : 'Open'}</button>}
                <button type="button" className="text-xs font-bold text-brand-600 hover:underline" onClick={() => copyPlan(p)} data-testid={`launch-history-copy-${p.id}`}>{ar ? 'نسخ' : 'Copy'}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** The call to action as pressed choices, one at a time — the platform takes one button per ad. */
function CtaChips({ ar, calls, value, onChange, testId }: { ar: boolean; calls: string[]; value: string; onChange: (c: string) => void; testId: string }) {
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <p className="text-xs font-semibold text-text-secondary">{ar ? 'زر الإجراء' : 'Call to action'}</p>
      <div className="flex flex-wrap gap-1.5">
        {calls.map((c) => <Chip key={c} on={value === c} testId={`${testId}-${c}`} onClick={() => onChange(c)}>{ctaText(c, ar)}</Chip>)}
      </div>
    </div>
  )
}

function composed(spec: LaunchSpec): string | null {
  const t = spec.tracking
  if (!t?.url) return null
  const params = [['utm_source', t.utm_source], ['utm_medium', t.utm_medium], ['utm_campaign', t.utm_campaign]].filter((p): p is [string, string] => Boolean(p[1]))
  if (params.length === 0) return t.url
  return t.url + (t.url.includes('?') ? '&' : '?') + params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
}

/**
 * LAUNCH-CLAIM-RELEASE-001 — the server answers some refusals with a code; the person reads a sentence, never the raw code.
 */
const PUBLISH_ERRORS: Record<string, { ar: string; en: string }> = {
  launch_in_progress: { ar: 'هناك محاولة نشر سابقة لهذه الحملة لم تكتمل بعد. حدّث الصفحة بعد قليل ثم أعد المحاولة.', en: 'An earlier publish of this campaign has not finished yet. Refresh the page shortly, then try again.' },
  spend_ack_required: { ar: 'وافق على حدود الإنفاق المعروضة قبل النشر.', en: 'Approve the spend limits shown before publishing.' },
  automation_requires_authorisation: { ar: 'وضع الميزانية التلقائي يحتاج تفويضًا قبل النشر. اختر الميزانية اليدوية.', en: 'Automated budget mode needs an authorisation before publishing. Choose a manual budget.' },
}

function publishErrorMessage(message: string, ar: boolean): string {
  const known = PUBLISH_ERRORS[message.trim()]
  if (known) return ar ? known.ar : known.en
  return message
}

function StatusBadge({ status, ar }: { status: LaunchPlan['status']; ar: boolean }) {
  const map: Record<LaunchPlan['status'], { ar: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
    draft: { ar: 'مسودة', en: 'Draft', tone: 'neutral' },
    publishing: { ar: 'قيد النشر', en: 'Publishing', tone: 'info' },
    published: { ar: 'منشورة', en: 'Published', tone: 'success' },
    partial: { ar: 'نُشرت جزئيًا', en: 'Partially published', tone: 'warning' },
    failed: { ar: 'لم تُنشر', en: 'Not published', tone: 'danger' },
  }
  const m = map[status]
  return <Badge tone={m.tone} data-testid={`launch-status-${status}`}>{ar ? m.ar : m.en}</Badge>
}

const READINESS_LABEL: Record<ReadinessItem['key'], [string, string]> = {
  goal: ['الهدف', 'Goal'], account: ['الحساب', 'Account'], budget: ['الميزانية', 'Budget'],
  content: ['المحتوى', 'Content'], tracking: ['التتبع', 'Tracking'], approval: ['الموافقة', 'Approval'],
}

const READINESS_REASON: Record<string, [string, string]> = {
  goal_not_chosen: ['لم يُختر', 'not chosen'], invalid_objective: ['لا يناسب الحساب', 'not offered'], no_account: ['لا يوجد', 'none'],
  daily_budget_missing: ['بلا يومية', 'no daily amount'], no_ad: ['بلا إعلان', 'no ad'], ad_incomplete: ['الإعلان ناقص', 'ad incomplete'],
  no_event_seen: ['لا أحداث بعد', 'no events yet'], not_requested: ['لم تُطلب', 'not requested'], pending: ['بانتظار العميل', 'awaiting client'],
  changes_requested: ['طلب تعديل', 'changes asked'],
}

function Readiness({ items, ar }: { items: ReadinessItem[]; ar: boolean }) {
  if (items.length === 0) return null
  const lang = ar ? 0 : 1
  return (
    <ul className="flex flex-wrap gap-2" data-testid="launch-readiness" aria-label={ar ? 'جاهزية الإطلاق' : 'Launch readiness'}>
      {items.map((item) => {
        const Icon = item.status === 'ready' ? CircleCheck : item.status === 'unknown' ? CircleDashed : CircleDot
        const tone = item.status === 'ready' ? 'success' : item.status === 'blocked' ? 'danger' : item.status === 'warning' ? 'warning' : 'neutral'
        const reason = item.reason === null ? null : (READINESS_REASON[item.reason]?.[lang] ?? problemText(item.reason, ar))
        return (
          <li key={item.key} data-testid={`launch-readiness-${item.key}`} data-status={item.status}>
            <Badge tone={tone}><Icon size={12} aria-hidden /> {READINESS_LABEL[item.key][lang]}{reason ? ` · ${reason}` : ''}</Badge>
          </li>
        )
      })}
    </ul>
  )
}

function ReviewRow({ row, ar }: { row: LaunchReviewRow; ar: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3" data-testid={`launch-review-${row.account_id}`}>
      <ProviderMark provider={row.provider} size={18} />
      <span className="text-sm font-semibold text-text-primary">{row.account_name ?? providerLabel(row.provider, ar ? 'ar' : 'en')}</span>
      {row.problems.length === 0
        ? <Badge tone="success">{ar ? 'جاهز للنشر' : 'Ready to publish'}</Badge>
        : row.problems.map((p) => <Badge key={p} tone="warning">{problemText(p, ar)}</Badge>)}
    </li>
  )
}

function StepPill({ label, state, ar }: { label: string; state: StepState | null; ar: boolean }) {
  if (state === null) return null
  const tone = state.status === 'done' ? 'success' : state.status === 'failed' ? 'danger' : 'neutral'
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      <Badge tone={tone}>{label}{state.external_id ? ` · ${state.external_id}` : ''}</Badge>
      {/* LAUNCH-STEP-ERROR-001 — a platform's refusal is shown in its own words; a code is only shown when there are none. */}
      {state.status === 'failed' && (
        <span className="text-danger" data-testid="launch-step-error">
          {state.refusal === 'provider_refused' && state.error
            ? `${ar ? 'رفضت المنصة: ' : 'The platform refused: '}${state.error}`
            : state.refusal ? problemText(state.refusal, ar) : state.error}
        </span>
      )}
    </span>
  )
}

function Results({ plan, ar, projectId, accounts, onRetry, retrying }: { plan: LaunchPlan; ar: boolean; projectId: string; accounts: Array<{ id: string; name: string | null; provider: string }>; onRetry: () => void; retrying: boolean }) {
  const portal = usePortalPath()
  const name = (s: LaunchStep) => accounts.find((a) => a.id === s.account_id)?.name ?? (s.provider ? providerLabel(s.provider, ar ? 'ar' : 'en') : s.account_id)
  return (
    <div className="space-y-3" data-testid="launch-results">
      <div className="flex flex-wrap items-center gap-2">
        {plan.status === 'published' ? <CheckCircle2 className="text-success" size={18} aria-hidden /> : <XCircle className={plan.status === 'partial' ? 'text-warning' : 'text-danger'} size={18} aria-hidden />}
        <StatusBadge status={plan.status} ar={ar} />
        {plan.unified_campaign_id && <Link to={portal(`/campaigns/${projectId}/${plan.unified_campaign_id}`)} className="text-sm font-bold text-brand-600 hover:underline" data-testid="launch-open-campaign">{ar ? 'فتح الحملة في كامبينز هب' : 'Open the campaign in CampaignsHub'}</Link>}
      </div>
      {plan.status !== 'published' && plan.last_error && <p className="text-sm text-danger" data-testid="launch-last-error">{ar ? 'سبب التوقف: ' : 'Why it stopped: '}{plan.last_error}</p>}
      <ul className="space-y-2">
        {plan.steps.map((s) => (
          <li key={s.account_id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3" data-testid={`launch-result-${s.account_id}`}>
            {s.provider && <ProviderMark provider={s.provider} size={18} />}
            <span className="text-sm font-semibold text-text-primary">{name(s)}</span>
            <StepPill label={ar ? 'الحملة' : 'Campaign'} state={s.campaign} ar={ar} />
            <StepPill label={ar ? 'المجموعة' : 'Ad group'} state={s.ad_set} ar={ar} />
            <StepPill label={ar ? 'الإعلان' : 'Ad'} state={s.ad} ar={ar} />
            {plan.launch && s.campaign.status === 'done' && (
              s.launched ? <Badge tone="success">{ar ? 'تعمل' : 'Running'}</Badge> : <Badge tone="warning">{ar ? 'موقوفة' : 'Paused'}{s.launch_message ? ` — ${s.launch_message}` : ''}</Badge>
            )}
          </li>
        ))}
      </ul>
      {plan.status !== 'published' && <Button loading={retrying} onClick={onRetry} data-testid="launch-retry">{ar ? 'أعد المحاولة للخطوات المتبقية' : 'Retry the remaining steps'}</Button>}
      <p className="text-xs text-text-muted">{ar ? 'المعرّفات والحالات أعلاه هي ما أكّدته المنصات نفسها.' : 'The ids and states above are what the platforms themselves confirmed.'}</p>
      {plan.steps.some((s) => s.campaign.status === 'done') && (
        <nav aria-label={ar ? 'تابع النتائج' : 'Follow the results'} className="space-y-1.5 border-t border-border pt-3" data-testid="launch-follow">
          <p className="text-xs font-semibold text-text-secondary">{ar ? 'تابع النتائج من نفس المكان' : 'Follow the results from the same place'}</p>
          <ul className="flex flex-wrap gap-2">
            {[
              { to: '/campaigns', icon: Megaphone, ar: 'إدارة الحملات', en: 'Campaigns' },
              { to: '/analytics', icon: BarChart3, ar: 'التحليلات', en: 'Analytics' },
              { to: '/leads', icon: Users, ar: 'العملاء المحتملون', en: 'Leads' },
              { to: '/forms', icon: ClipboardList, ar: 'النماذج والتتبع', en: 'Forms & tracking' },
              { to: '/reports', icon: FileText, ar: 'التقارير', en: 'Reports' },
            ].map((l) => (
              <li key={l.to}>
                <Link to={portal(l.to)} data-testid={`launch-follow-${l.to.slice(1)}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:border-brand-400">
                  <l.icon size={14} aria-hidden /> {ar ? l.ar : l.en}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  )
}

const EVENT_LABEL: Record<string, { en: string; ar: string }> = {
  page_views: { en: 'PageView', ar: 'مشاهدة الصفحة' },
  add_to_cart: { en: 'AddToCart', ar: 'الإضافة للسلة' },
  leads: { en: 'Lead', ar: 'عميل محتمل' },
  purchases: { en: 'Purchase', ar: 'الشراء' },
}

/**
 * LAUNCH-READINESS-001 — which events each chosen account was seen to report, in the Tracking step where tracking is decided.
 *
 * One row per account, one small monochrome mark per event; the words live in the legend, the tooltip and the accessible name, so the
 * account list stays clean. Never a claim about the pixel itself (no official API here reads it): the empty mark means the platform
 * reported nothing for that event in the window.
 */
function ReadinessTable({ accounts, windowDays, ar }: { accounts: Array<{ id: string; name: string | null; provider: string; readiness?: AccountReadiness | null }>; windowDays: number; ar: boolean }) {
  if (accounts.length === 0) return null
  // None of these words says an event «does not exist»: the data can only show what it was seen to carry.
  const word = (s: EventStatus) => (s === 'eligible' ? (ar ? 'مؤهل للتحسين' : 'Eligible') : s === 'proven' ? (ar ? 'مثبت' : 'Proven') : s === 'not_reported' ? (ar ? 'لم يُرصد' : 'Not seen') : ar ? 'لا بيانات بعد' : 'No data yet')
  const mark = (s: EventStatus) => (s === 'eligible' ? <CircleCheck size={16} className="text-success" aria-hidden /> : s === 'proven' ? <CircleDot size={16} className="text-text-secondary" aria-hidden /> : s === 'not_reported' ? <CircleDashed size={16} className="text-text-muted" aria-hidden /> : <CircleHelp size={16} className="text-text-muted" aria-hidden />)
  const keys = Object.keys(EVENT_LABEL) as Array<keyof AccountReadiness['events']>
  return (
    <div className="space-y-2 md:col-span-2" data-testid="launch-readiness">
      <p className="text-xs font-semibold text-text-secondary">{ar ? 'ما أبلغت به المنصات من أحداث' : 'Events the platforms reported'}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-text-muted">
              <th className="py-1 text-start font-medium" />
              {keys.map((k) => <th key={k} scope="col" className="px-2 py-1 text-center font-medium">{ar ? EVENT_LABEL[k].ar : EVENT_LABEL[k].en}</th>)}
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id} className="border-t border-border" data-testid={`launch-readiness-${a.readiness!.tier}`}>
                <th scope="row" className="py-1.5 text-start font-medium text-text-primary">{a.name ?? providerLabel(a.provider, ar ? 'ar' : 'en')}</th>
                {keys.map((k) => {
                  const e = a.readiness!.events[k]
                  return (
                    <td key={k} className="px-2 py-1.5 text-center" title={`${word(e.status)} — ${ar ? `نافذة القياس بالأيام: ${windowDays}` : `measurement window, days: ${windowDays}`}`}>
                      <span data-testid={`launch-event-${a.id}-${k}`} data-status={e.status} className="inline-flex" role="img" aria-label={`${ar ? EVENT_LABEL[k].ar : EVENT_LABEL[k].en}: ${word(e.status)}`}>{mark(e.status)}</span>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-muted" data-testid="launch-readiness-legend">
        <span className="inline-flex items-center gap-1"><CircleCheck size={13} aria-hidden /> {word('eligible')}</span>
        <span className="inline-flex items-center gap-1"><CircleDot size={13} aria-hidden /> {word('proven')}</span>
        <span className="inline-flex items-center gap-1"><CircleDashed size={13} aria-hidden /> {word('not_reported')}</span>
        <span className="inline-flex items-center gap-1"><CircleHelp size={13} aria-hidden /> {word('no_data')}</span>
      </p>
    </div>
  )
}

const GOALS: Array<{ id: BusinessGoal; en: string; ar: string }> = [
  { id: 'sales', en: 'Sales', ar: 'مبيعات' },
  { id: 'leads', en: 'Leads', ar: 'عملاء محتملون' },
  { id: 'awareness', en: 'Awareness', ar: 'وعي' },
  { id: 'traffic', en: 'Traffic', ar: 'زيارات' },
]

const STAGE_TEXT: Record<StrategyAccount['stage'], { en: string; ar: string }> = {
  sales: { en: 'Sales campaign — Purchase is eligible', ar: 'حملة مبيعات — حدث الشراء مؤهل' },
  leads: { en: 'Lead campaign — Lead is eligible', ar: 'حملة عملاء محتملين — حدث العميل مؤهل' },
  awareness: { en: 'Awareness — needs no conversion event', ar: 'وعي — لا يحتاج حدث تحويل' },
  traffic: { en: 'Traffic — needs no conversion event', ar: 'زيارات — لا تحتاج حدث تحويل' },
  bridge: { en: 'Bridge — optimise for a lower-funnel event first', ar: 'مرحلة وسيطة — التحسين لحدث أدنى في المسار أولًا' },
  measurement_first: { en: 'Traffic first — complete the measurement before selling', ar: 'زيارات أولًا — أكمل القياس قبل البيع' },
}

const ACTION_TEXT: Record<string, { en: string; ar: string }> = {
  sync_the_account_first: { en: 'No synced results yet, so nothing can be said about any event — connect and finish syncing this account first.', ar: 'لا تتوفر بيانات بعد للحكم على أي حدث. أكمل ربط الحساب وحدّث بياناته أولًا.' },
  check_the_platform_receives_the_purchase_event: { en: 'Check that the platform receives the Purchase event — link the store and send it if it is not being sent.', ar: 'تحقق من أن المنصة تستقبل حدث الشراء — اربط المتجر وأرسله إن لم يكن يُرسل.' },
  store_linked_but_platform_reports_no_purchase: { en: 'The store is linked but no Purchase was seen in the platform’s results — check the event it receives.', ar: 'المتجر مرتبط لكن لم يُرصد أي شراء في نتائج المنصة — تحقق من الحدث الذي تستقبله.' },
  check_the_platform_receives_the_lead_event: { en: 'Check that the platform receives the Lead event when the form is submitted.', ar: 'تحقق من أن المنصة تستقبل حدث العميل المحتمل عند إرسال النموذج.' },
  check_the_platform_receives_the_event: { en: 'Check that the platform receives this event.', ar: 'تحقق من أن المنصة تستقبل هذا الحدث.' },
}

function ProposalLine({ proposal, ar, applied, onApply, objectiveText }: { proposal: StrategyAccount; ar: boolean; applied: boolean; onApply: () => void; objectiveText: (o: string) => string }) {
  const stage = STAGE_TEXT[proposal.stage]
  return (
    <div className="mt-1.5 space-y-1 rounded-lg border border-border bg-surface-hover/40 p-2 text-xs" data-testid={`launch-proposal-${proposal.stage}`}>
      <p className="font-semibold text-text-primary">{ar ? stage.ar : stage.en}</p>
      {proposal.objective_refusal
        ? <p className="text-text-muted">{ar ? 'هذه المنصة لا تدعم هذا الهدف عبر واجهتها.' : 'This platform does not offer this objective through its API.'}</p>
        : (
          <p className="text-text-secondary">
            {objectiveText(proposal.objective ?? '')}
            {proposal.optimization_event && <> · {ar ? 'التحسين لحدث' : 'optimise for'} {eventText(proposal.optimization_event, ar)}</>}
          </p>
        )}
      {proposal.measurement_plan.map((m) => (
        <p key={`${m.event}-${m.action}`} className="text-text-muted">{(ACTION_TEXT[m.action] ?? ACTION_TEXT.check_the_platform_receives_the_event!)[ar ? 'ar' : 'en']}</p>
      ))}
      {proposal.objective && (
        <button type="button" onClick={onApply} disabled={applied} data-testid={`launch-apply-${proposal.account_id}`}
          className="rounded-md border border-border px-2 py-1 font-semibold text-text-primary hover:border-brand-400 disabled:opacity-60">
          {applied ? (ar ? 'مُطبَّق على الخطة' : 'Applied to the plan') : (ar ? 'استخدم هذا الهدف' : 'Use this objective')}
        </button>
      )}
    </div>
  )
}

const MODE_TEXT: Record<BudgetMode, { en: string; ar: string }> = {
  manual: { en: 'Manual — I set every budget', ar: 'يدوي — أحدد كل ميزانية بنفسي' },
  assisted: { en: 'AI-assisted — proposals I approve', ar: 'بمساعدة الذكاء الاصطناعي — اقتراحات أوافق عليها' },
  automated: { en: 'Authorised automation — needs an authorisation', ar: 'أتمتة مفوَّضة — تحتاج تفويضًا' },
}

const VIOLATION: Record<string, { en: string; ar: string }> = {
  missing_rate: { en: 'No published exchange rate for this account’s currency.', ar: 'لا يوجد سعر صرف منشور لعملة هذا الحساب.' },
  below_min: { en: 'Below this account’s minimum.', ar: 'أقل من الحد الأدنى لهذا الحساب.' },
  above_max: { en: 'Above this account’s maximum.', ar: 'أعلى من الحد الأقصى لهذا الحساب.' },
}

/**
 * LAUNCH-BUDGET-001 — one daily budget split over the chosen accounts, as percentages that total 100 and amounts that total the
 * budget to the cent, in each account's own currency. The arithmetic is the server's; this shows it and applies it on request.
 */
function BudgetPanel({ projectId, spec, accounts, ar, onChange, onApply }: {
  projectId: string
  spec: LaunchSpec
  accounts: Array<{ id: string; name: string | null; currency: string | null }>
  ar: boolean
  onChange: (b: NonNullable<LaunchSpec['budget']>) => void
  onApply: (amounts: Record<string, number>) => void
}) {
  const budget = spec.budget ?? {}
  const [total, setTotal] = useState(budget.total ? String(budget.total) : '')
  const [currency, setCurrency] = useState(budget.currency ?? accounts.find((a) => a.id === spec.accounts[0]?.external_account_id)?.currency ?? 'SAR')
  const [shares, setShares] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(budget.shares ?? {}).map(([k, v]) => [k, String(v)])))
  const [result, setResult] = useState<BudgetAllocation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mode: BudgetMode = budget.mode ?? 'manual'
  const calc = useMutation({
    mutationFn: () => splitBudget(projectId, {
      total: Number(total), currency: currency.toUpperCase(),
      accounts: spec.accounts.map((a) => ({ external_account_id: a.external_account_id, share: shares[a.external_account_id] ? Number(shares[a.external_account_id]) : null })),
    }),
    onSuccess: (r) => { setResult(r); setError(null) },
    onError: (e) => { setResult(null); setError(toApiError(e).message) },
  })
  const push = (patch: Partial<NonNullable<LaunchSpec['budget']>>) =>
    onChange({ ...budget, mode, total: Number(total) || null, currency: currency.toUpperCase(), shares: Object.fromEntries(Object.entries(shares).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])), ...patch })
  if (spec.accounts.length < 1) return null
  return (
    <section className="space-y-3 rounded-xl border border-border p-3" data-testid="launch-budget-panel">
      <h3 className="text-sm font-bold text-text-primary">{ar ? 'توزيع الميزانية على الحسابات' : 'Split the budget across accounts'}</h3>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Field label={ar ? 'الميزانية اليومية الكلية' : 'Total daily budget'}>
          <Input type="number" min={0} step="0.01" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} onBlur={() => push({})} data-testid="launch-budget-total" />
        </Field>
        <Field label={ar ? 'العملة' : 'Currency'}>
          <Input dir="ltr" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} onBlur={() => push({})} data-testid="launch-budget-currency" />
        </Field>
        <Field label={ar ? 'وضع التحكم' : 'Control mode'}>
          <ChoiceSelect className="h-10 w-full rounded-lg border border-border bg-surface px-2 text-sm" value={mode} onChange={(e) => push({ mode: e.target.value as BudgetMode })} data-testid="launch-budget-mode">
            {(Object.keys(MODE_TEXT) as BudgetMode[]).map((m) => <option key={m} value={m}>{ar ? MODE_TEXT[m].ar : MODE_TEXT[m].en}</option>)}
          </ChoiceSelect>
        </Field>
      </div>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 [&>*]:min-w-0">
        {spec.accounts.map((a) => {
          const acc = accounts.find((x) => x.id === a.external_account_id)
          const slot = result?.slots.find((x) => x.id === a.external_account_id)
          const bad = result?.violations.filter((v) => v.id === a.external_account_id) ?? []
          return (
            <li key={a.external_account_id} className="space-y-1 rounded-lg border border-border p-2 text-xs">
              <Field label={`${acc?.name ?? ''} — ${ar ? 'النسبة % (اتركها فارغة للتقسيم المتساوي)' : 'Share % (leave blank to split evenly)'}`}>
                <Input type="number" min={0} max={100} step="0.01" inputMode="decimal" value={shares[a.external_account_id] ?? ''} onChange={(e) => setShares((s) => ({ ...s, [a.external_account_id]: e.target.value }))} onBlur={() => push({})} data-testid={`launch-share-${a.external_account_id}`} />
              </Field>
              {slot && (
                <p data-testid={`launch-split-${a.external_account_id}`} className="text-text-secondary">
                  <Num className="font-mono">{`${slot.share_pct}%`}</Num> · <Num className="font-mono">{slot.amount_in_account_currency === null || slot.amount_in_account_currency === undefined ? '—' : withMark(String(slot.amount_in_account_currency), slot.account_currency)}</Num>
                </p>
              )}
              {bad.map((v) => <p key={v.kind} className="text-warning">{(VIOLATION[v.kind] ?? VIOLATION.missing_rate!)[ar ? 'ar' : 'en']}</p>)}
            </li>
          )
        })}
      </ul>
      {error && <p role="alert" className="text-xs text-danger" data-testid="launch-split-error">{SPLIT_ERROR[error]?.[ar ? 'ar' : 'en'] ?? error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" loading={calc.isPending} disabled={!(Number(total) > 0)} onClick={() => { push({}); calc.mutate() }} data-testid="launch-split-calc">{ar ? 'احسب التوزيع' : 'Calculate the split'}</Button>
        <Button disabled={!result?.ok} onClick={() => result && onApply(Object.fromEntries(result.slots.filter((x) => x.amount_in_account_currency !== null).map((x) => [x.id, x.amount_in_account_currency as number])))} data-testid="launch-split-apply">{ar ? 'طبّق على الحسابات' : 'Apply to the accounts'}</Button>
      </div>
      <p className="text-xs text-text-muted">{ar ? 'تُنشأ الحملة موقوفة بميزانية يومية على مستوى الحملة؛ لا يُنفق شيء قبل تشغيلها.' : 'The campaign is created paused with a campaign-level daily budget; nothing is spent before it runs.'}</p>
    </section>
  )
}

const SPLIT_ERROR: Record<string, { en: string; ar: string }> = {
  shares_must_sum_to_100: { en: 'The shares must total exactly 100%.', ar: 'يجب أن يكون مجموع النسب 100% بالضبط.' },
  shares_leave_nothing_for_the_rest: { en: 'The named shares leave nothing for the other accounts.', ar: 'النسب المحددة لا تترك شيئًا للحسابات الأخرى.' },
  shares_must_not_be_negative: { en: 'A share cannot be negative.', ar: 'لا يمكن أن تكون النسبة سالبة.' },
  account_not_selected: { en: 'An account is not selected for this project.', ar: 'حساب غير محدد لهذا المشروع.' },
}

const LIMIT_SCOPE: Record<'project' | 'platform' | 'account', { en: string; ar: string }> = {
  project: { en: 'project', ar: 'المشروع' },
  platform: { en: 'platform', ar: 'المنصة' },
  account: { en: 'account', ar: 'الحساب' },
}

/** LAUNCH-SNAP-001 — what each business goal is good for, said once in the objective dialog. */
const GOAL_INFO: Record<BusinessGoal, { Icon: typeof Megaphone; ar: string; en: string; outcomesAr: string[]; outcomesEn: string[] }> = {
  awareness: { Icon: Megaphone, ar: 'أوصل علامتك لأكبر عدد وأثِر الاهتمام بها.', en: 'Reach people and create interest in your brand.', outcomesAr: ['الوعي بالعلامة', 'مشاهدات الفيديو', 'التفاعل'], outcomesEn: ['Brand awareness', 'Video views', 'Engagement'] },
  traffic: { Icon: MousePointerClick, ar: 'وجّه الناس لموقعك أو صفحتك.', en: 'Send people to your website or page.', outcomesAr: ['زيارات الموقع', 'النقرات', 'زيارات الصفحة'], outcomesEn: ['Website visits', 'Clicks', 'Landing page views'] },
  leads: { Icon: Filter, ar: 'اجمع بيانات المهتمين بنموذج أو صفحة هبوط.', en: 'Collect interested people through a form or a landing page.', outcomesAr: ['نماذج العملاء', 'التسجيلات', 'التواصل'], outcomesEn: ['Lead forms', 'Sign-ups', 'Contacts'] },
  sales: { Icon: ShoppingCart, ar: 'حقّق طلبات ومبيعات من متجرك.', en: 'Drive orders and sales from your store.', outcomesAr: ['الشراء', 'الإضافة للسلة', 'إتمام الطلب'], outcomesEn: ['Purchases', 'Add to cart', 'Checkout'] },
}

/**
 * META-PAGES-001 — a Meta ad is published under a Facebook Page. The pages are read live from Meta (`pages_show_list`) with the
 * public figures that tell them apart (`pages_read_engagement`), and the person chooses one; the ad text and its button go with it.
 */
function MetaAdFields({ ar, projectId, accountId, pageId, message, callToAction, usingCreative, onPage, onMessage, onCallToAction, onClearCreative }: {
  ar: boolean; projectId: string | null; accountId: string | null; pageId: string | null; message: string; callToAction: string; usingCreative: boolean
  onPage: (id: string) => void; onMessage: (m: string) => void; onCallToAction: (c: string) => void; onClearCreative: () => void
}) {
  const pages = useMetaPages(projectId, accountId)
  const list: MetaPage[] = pages.data?.pages ?? []
  return (
    <div className="space-y-3 border-t border-border pt-3" data-testid="launch-meta-ad">
      <div>
        <p className="text-sm font-semibold text-text-primary">{ar ? 'صفحة فيسبوك' : 'Facebook Page'}</p>
        <p className="text-xs text-text-muted" title={ar ? 'تُقرأ من ميتا مباشرة: الصفحات التي يديرها الحساب المربوط.' : 'Read live from Meta: the Pages the connected account manages.'}>
          {ar ? 'يُنشر الإعلان باسم الصفحة التي تختارها. القائمة تُقرأ من ميتا مباشرة.' : 'The ad is published under the Page you choose. This list is read live from Meta.'}
        </p>
      </div>
      {pages.isPending ? <Skeleton className="h-16" /> : list.length === 0 ? (
        <p className="text-xs text-warning" data-testid="launch-meta-pages-empty">{pages.data?.message ?? (ar ? 'لم تُرجع ميتا أي صفحة لهذا الحساب. أعد ربط ميتا وامنح صلاحية الصفحات.' : 'Meta returned no Pages for this account. Reconnect Meta and grant access to your Pages.')}</p>
      ) : (
        <ul role="radiogroup" aria-label={ar ? 'صفحة فيسبوك' : 'Facebook Page'} className="grid grid-cols-1 gap-2 md:grid-cols-2 [&>*]:min-w-0" data-testid="launch-meta-pages">
          {list.map((pg) => {
            const on = pageId === pg.id
            return (
              <li key={pg.id}>
                <button type="button" role="radio" aria-checked={on} onClick={() => onPage(pg.id)} data-testid={`launch-meta-page-${pg.id}`}
                  className={`flex w-full items-center gap-3 rounded-xl border p-2 text-start ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
                  {pg.picture_url ? <img src={pg.picture_url} alt="" className="size-10 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" /> : <span className="size-10 shrink-0 rounded-full bg-surface-secondary" />}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-text-primary">{pg.name}</span>
                    <span className="block truncate text-xs text-text-muted">
                      {[pg.category, pg.followers !== null ? (ar ? `${pg.followers.toLocaleString('en-US')} متابع` : `${pg.followers.toLocaleString('en-US')} followers`) : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {usingCreative ? (
        <p className="text-xs text-text-muted">{ar ? 'اخترت محتوى سبق نشره، فيُستخدم كما هو.' : 'You chose an existing creative; it is used as it is.'} <button type="button" className="font-bold text-brand-600 hover:underline" onClick={onClearCreative}>{ar ? 'اكتب إعلانًا جديدًا بدلًا منه' : 'Write a new ad instead'}</button></p>
      ) : (
        <div className="space-y-3">
          <Field label={ar ? 'نص الإعلان' : 'Ad text'}><textarea className="w-full rounded-lg border border-border bg-surface p-2 text-sm" rows={3} maxLength={2000} value={message} onChange={(e) => onMessage(e.target.value)} data-testid="launch-meta-message" /></Field>
          <CtaChips ar={ar} calls={META_CALLS} value={callToAction} testId="launch-meta-cta" onChange={onCallToAction} />
        </div>
      )}
      {!usingCreative && <p className="text-xs text-text-muted">{ar ? 'الرابط يُؤخذ من «الرابط المقصود» أسفل هذا القسم.' : 'The link comes from «Destination URL» below.'}</p>}
    </div>
  )
}

function ObjectivePicker({ ar, picked, onPick, onCancel, onNext, tab, onTab, plans = [], onOpenPlan, onCopy }: {
  ar: boolean; picked: BusinessGoal; onPick: (g: BusinessGoal) => void; onCancel: () => void; onNext: () => void
  /** LAUNCH-FROM-EXISTING-001 — TikTok's two doors: «إنشاء جديد» and «إنشاء من عنصر موجود». */
  tab: 'new' | 'existing'; onTab: (t: 'new' | 'existing') => void
  plans?: LaunchPlan[]; onOpenPlan?: (p: LaunchPlan) => void; onCopy?: (p: LaunchPlan) => void
}) {
  const info = GOAL_INFO[picked]
  return (
    <Modal open onClose={onCancel} title={ar ? 'إنشاء حملة' : 'Create a campaign'} size="lg"
      footer={<><Button variant="secondary" onClick={onCancel} data-testid="launch-objective-cancel">{ar ? 'إلغاء' : 'Cancel'}</Button>{tab === 'new' && <Button onClick={onNext} data-testid="launch-objective-next">{ar ? 'التالي' : 'Next'}</Button>}</>}>
      <div className="-mt-1 mb-4 grid grid-cols-2 border-b border-border" role="tablist" aria-label={ar ? 'طريقة الإنشاء' : 'How to create'}>
        {(['new', 'existing'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)} data-testid={`launch-tab-${t}`}
            className={`border-b-2 px-3 py-2.5 text-sm font-bold ${tab === t ? 'border-text-primary text-text-primary' : 'border-transparent text-text-muted hover:text-text-primary'}`}>
            {t === 'new' ? (ar ? 'إنشاء جديد' : 'Create new') : (ar ? 'إنشاء من حملة موجودة' : 'Create from existing')}
          </button>
        ))}
      </div>
      {tab === 'existing' ? (
        <div className="space-y-2" data-testid="launch-existing">
          <p className="text-sm text-text-secondary">{ar ? 'انسخ إعدادات حملة سابقة لحملة جديدة، أو أكمل مسودة محفوظة.' : 'Copy an earlier campaign’s settings into a new one, or continue a saved draft.'}</p>
          {plans.length === 0 ? <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-text-muted" data-testid="launch-existing-empty">{ar ? 'لا حملات سابقة بعد.' : 'No earlier campaigns yet.'}</p> : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {plans.map((p) => {
                const providers = [...new Set(p.steps.map((s) => s.provider).filter((x): x is string => Boolean(x)))]
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-2 p-3 text-sm" data-testid={`launch-existing-${p.id}`}>
                    <span className="flex shrink-0 gap-1">{providers.map((pv) => <ProviderMark key={pv} provider={pv} size={16} />)}</span>
                    <bdi className="min-w-0 flex-1 truncate font-semibold text-text-primary" title={p.name}>{p.name}</bdi>
                    <StatusBadge status={p.status} ar={ar} />
                    <span className="flex gap-1.5">
                      {p.status === 'draft' && onOpenPlan && <Button size="sm" variant="secondary" onClick={() => onOpenPlan(p)} data-testid={`launch-resume-${p.id}`}>{ar ? 'متابعة' : 'Continue'}</Button>}
                      {p.status !== 'draft' && p.status !== 'published' && onOpenPlan && <Button size="sm" variant="secondary" onClick={() => onOpenPlan(p)} data-testid={`launch-resume-${p.id}`}>{ar ? 'النتائج' : 'Results'}</Button>}
                      {onCopy && <Button size="sm" onClick={() => onCopy(p)} data-testid={`launch-copy-${p.id}`}>{ar ? 'نسخ' : 'Copy'}</Button>}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : (
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]" data-testid="launch-objective">
        <div role="radiogroup" aria-label={ar ? 'الهدف' : 'Objective'} className="space-y-1.5">
          {GOALS.map((g) => {
            const Icon = GOAL_INFO[g.id].Icon
            const on = picked === g.id
            return (
              <button key={g.id} type="button" role="radio" aria-checked={on} onClick={() => onPick(g.id)} data-testid={`launch-objective-${g.id}`}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-start transition-colors ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
                <span className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-brand-600' : 'border-border-strong'}`}>{on && <span className="size-2 rounded-full bg-brand-600" />}</span>
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-brand-600 text-white' : 'bg-surface-secondary text-text-secondary'}`}><Icon size={18} aria-hidden /></span>
                <span className="text-sm font-semibold text-text-primary">{ar ? g.ar : g.en}</span>
              </button>
            )
          })}
        </div>
        <div className="space-y-4 rounded-xl bg-surface-secondary/60 p-4" data-testid="launch-objective-info">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600"><info.Icon size={28} aria-hidden /></span>
          <p className="text-sm font-semibold text-text-primary">{ar ? info.ar : info.en}</p>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-text-secondary">{ar ? 'نتائج مناسبة لهذا الهدف' : 'Outcomes this objective is good for'}</p>
            <div className="flex flex-wrap gap-1.5">{(ar ? info.outcomesAr : info.outcomesEn).map((o) => <span key={o} className="rounded-md bg-surface px-2 py-1 text-xs font-semibold text-text-primary">{o}</span>)}</div>
          </div>
          <p className="text-xs text-text-muted">{ar ? 'يقترح النظام هدف كل حساب حسب ما قاسته المنصة فعلًا، وتقدر تغيّره في «معلومات الحملة».' : 'Each account’s objective is proposed from what its platform actually measured; you can change it in «Campaign details».'}</p>
        </div>
      </div>
      )}
    </Modal>
  )
}
