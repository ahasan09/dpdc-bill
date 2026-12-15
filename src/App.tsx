import { Cloud, Coins, ExternalLink, House, ShieldCheck, Smartphone, WifiOff, X, Zap } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { AccountsCard } from './components/AccountsCard'
import { AuthDialog } from './components/AuthDialog'
import { CheckBillCard } from './components/CheckBillCard'
import { Header } from './components/Header'
import { InstallHint } from './components/InstallHint'
import { HistoryCard } from './components/HistoryCard'
import { ReminderCard } from './components/ReminderCard'
import { useToast } from './components/Toast'
import { Alert, AlertDescription, AlertTitle } from './components/ui/alert'
import { Button } from './components/ui/button'
import { Skeleton } from './components/ui/skeleton'
import { Toaster } from './components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs'
import { useAppUpdate } from './hooks/useAppUpdate'
import { useAuth } from './hooks/useAuth'
import { useOnline } from './hooks/useOnline'
import { useTheme } from './hooks/useTheme'
import { useUserData } from './hooks/useUserData'
import { DPDC_HOME_URL } from './lib/dpdc'
import { BAJUS_URL } from './lib/gold'
import { isFirebaseConfigured } from './lib/firebase'
import { useI18n } from './lib/i18n'
import { deleteCloud } from './lib/storage'

// Only the first screen ships with the page; the others load when opened, and ahead of time once the page is idle.
const loadHistory = () => import('./components/BillHistoryCard').then((m) => ({ default: m.BillHistoryCard }))
const loadRent = () => import('./components/RentCard').then((m) => ({ default: m.RentCard }))
const loadGold = () => import('./components/GoldCard').then((m) => ({ default: m.GoldCard }))
const BillHistoryCard = lazy(loadHistory)
const RentCard = lazy(loadRent)
const GoldCard = lazy(loadGold)
const cardSkeleton = <Skeleton className="h-[420px] rounded-xl" aria-busy="true" />

const BANNER_KEY = 'dpdc-bill-check:sync-banner-dismissed'

/** Every screen; the two electricity ones share one tab and are switched inside it. */
const VIEWS = ['check', 'history', 'rent', 'gold'] as const
type View = (typeof VIEWS)[number]
type BillView = 'check' | 'history'
const isBillView = (view: View): view is BillView => view === 'check' || view === 'history'
/** The small text switch between the two electricity screens. */
// Drawn small, but the tap area reaches 44px tall through the invisible ::after.
const BILL_SWITCH =
  'relative rounded-full border border-transparent px-3.5 text-[13px] after:absolute after:inset-x-0 after:-inset-y-1.5 data-[state=active]:border-border'
/** A main tab: icon over label in the phone's bottom bar, side by side in the bar under the header. */
const MAIN_TAB =
  'flex-col gap-0.5 rounded-[1.25rem] text-[11px] text-foreground/75 data-[state=active]:bg-(--glass-lens) data-[state=active]:text-primary data-[state=active]:shadow-(--glass-lens-shadow) dark:data-[state=active]:text-secondary-foreground max-sm:[&_svg]:size-5 sm:flex-row sm:gap-1.5 sm:rounded-full sm:text-sm sm:data-[state=active]:text-foreground'
/** The open screen lives in the URL hash, so reloads and shared links keep it. */
const viewFromHash = (): View => {
  const hash = window.location.hash.slice(1)
  return (VIEWS as readonly string[]).includes(hash) ? (hash as View) : 'check'
}

export default function App() {
  const { t } = useI18n()
  const toast = useToast()
  const online = useOnline()
  const { theme, resolved, cycle } = useTheme()
  const auth = useAuth()
  const [authOpen, setAuthOpen] = useState(false)
  useAppUpdate(() =>
    toast(t('updateReady'), { duration: 30_000, action: { label: t('updateReload'), onClick: () => window.location.reload() } }),
  )
  const [view, setView] = useState<View>(viewFromHash)
  // Coming back to Electricity reopens whichever of its two screens was last in use.
  const [billView, setBillView] = useState<BillView>(() => (isBillView(view) ? view : 'check'))

  // A screen is built the first time it is opened and then kept, so its form input and loaded data survive.
  const [opened, setOpened] = useState<ReadonlySet<View>>(() => new Set([view]))

  function show(next: View) {
    setView(next)
    setOpened((cur) => (cur.has(next) ? cur : new Set(cur).add(next)))
    if (isBillView(next)) setBillView(next)
  }

  useEffect(() => {
    const warm = () => void Promise.all([loadHistory(), loadRent(), loadGold()]).catch(() => {})
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(warm, { timeout: 4000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(warm, 2000)
    return () => clearTimeout(id)
  }, [])

  useEffect(() => {
    const onHash = () => show(viewFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  function selectView(next: View) {
    show(next)
    window.history.replaceState(null, '', `#${next}`)
  }
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem(BANNER_KEY) === '1'
    } catch {
      return false
    }
  })

  const { data, ready, update } = useUserData(auth.state, {
    onImported: (count) => toast(t('imported', { count })),
    onSyncError: () => toast(t('syncError'), { tone: 'error' }),
  })

  // Close the sign-in dialog and confirm once sign-in completes.
  const prevStatus = useRef(auth.state.status)
  useEffect(() => {
    const prev = prevStatus.current
    prevStatus.current = auth.state.status
    if (prev === 'signedOut' && auth.state.status === 'signedIn') {
      setAuthOpen(false)
      toast(t('signedIn'))
    }
  }, [auth.state.status, t, toast])

  async function signOut() {
    await auth.signOut().catch(() => {})
    toast(t('signedOut'))
  }

  async function deleteData() {
    if (auth.state.status !== 'signedIn') return
    if (!window.confirm(t('deleteCloudConfirm'))) return
    try {
      await deleteCloud(auth.state.user.uid)
      // Sign out right away so nothing writes the data back.
      await auth.signOut().catch(() => {})
      toast(t('cloudDeleted'))
    } catch {
      toast(t('ae_generic'), { tone: 'error' })
    }
  }

  const showBanner =
    isFirebaseConfigured && auth.state.status === 'signedOut' && data.accounts.length > 0 && !bannerDismissed

  return (
    <>
      <a
        href="#main"
        // The hash picks the tab, so move focus by hand instead of following the link.
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('skip')}
      </a>
      <Header
        auth={auth.state}
        theme={theme}
        onCycleTheme={cycle}
        onSignIn={() => setAuthOpen(true)}
        onSignOut={signOut}
        onDeleteData={deleteData}
      />

      {!online && (
        <div className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm font-medium text-warning" role="status">
          <WifiOff className="size-4" /> {t('offline')}
        </div>
      )}

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-3 pb-6 outline-none">
        {/* The page's main heading stays for screen readers and search engines, hidden from view. */}
        <h1 className="sr-only">{t('tagline')}</h1>
        <InstallHint />

        <Tabs
          value={isBillView(view) ? 'electricity' : view}
          onValueChange={(v) => selectView(v === 'electricity' ? billView : (v as View))}
          className="gap-2 sm:gap-3"
        >
          {/* On a phone the tabs float at the bottom, in reach of the thumb; from the sm width up they sit under the header. */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:sticky sm:top-14 sm:bottom-auto sm:px-0 sm:py-1.5">
            <TabsList
              aria-label={t('tabsLabel')}
              className="glass pointer-events-auto mx-auto flex h-16 max-w-md rounded-[1.75rem] border bg-(--glass) p-1.5 sm:h-11 sm:rounded-full sm:p-1"
            >
              <TabsTrigger value="electricity" className={MAIN_TAB}>
                <Zap /> {t('tabElectricity')}
              </TabsTrigger>
              <TabsTrigger value="rent" className={MAIN_TAB}>
                <House /> {t('tabRent')}
              </TabsTrigger>
              <TabsTrigger value="gold" className={MAIN_TAB}>
                <Coins /> {t('tabGold')}
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="electricity">
            <Tabs value={billView} onValueChange={(v) => selectView(v as BillView)} className="gap-2.5 sm:gap-3">
              <TabsList aria-label={t('tabElectricityViews')} className="mx-auto h-8 w-auto gap-1 rounded-lg bg-transparent p-0">
                <TabsTrigger value="check" className={BILL_SWITCH}>
                  {t('tabCheck')}
                </TabsTrigger>
                <TabsTrigger value="history" className={BILL_SWITCH}>
                  {t('tabBills')}
                </TabsTrigger>
              </TabsList>

            <TabsContent value="check">
              <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
                <div className="grid grid-cols-1 gap-5">
                  {ready ? (
                    <CheckBillCard key={auth.state.user?.uid ?? 'guest'} data={data} update={update} />
                  ) : (
                    <Skeleton className="h-[420px] rounded-xl" aria-busy="true" />
                  )}
                  <p className="-mt-1 flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                    <span>{t('whyCaptcha')}</span>
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-5">
                  {showBanner && (
                    <Alert variant="info" className="relative pr-10">
                      <Cloud />
                      <AlertTitle>{t('syncBannerTitle')}</AlertTitle>
                      <AlertDescription>
                        <p>{t('syncBannerBody')}</p>
                        <Button size="sm" className="mt-2 w-fit" onClick={() => setAuthOpen(true)}>
                          {t('signIn')}
                        </Button>
                      </AlertDescription>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="absolute top-2 right-2"
                        aria-label={t('close')}
                        onClick={() => {
                          setBannerDismissed(true)
                          try {
                            localStorage.setItem(BANNER_KEY, '1')
                          } catch {
                            /* ignore */
                          }
                        }}
                      >
                        <X />
                      </Button>
                    </Alert>
                  )}
                  {ready && (
                    <>
                      <AccountsCard data={data} update={update} />
                      <HistoryCard data={data} update={update} />
                    </>
                  )}
                  <ReminderCard />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="history">
              {ready && opened.has('history') ? (
                  <Suspense fallback={cardSkeleton}>
                    <BillHistoryCard data={data} update={update} />
                  </Suspense>
                ) : (
                  cardSkeleton
                )}
            </TabsContent>
            </Tabs>
          </TabsContent>

          <TabsContent value="rent">
            <div className="mx-auto max-w-5xl">
              {opened.has('rent') && (
                <Suspense fallback={cardSkeleton}>
                  <RentCard />
                </Suspense>
              )}
            </div>
          </TabsContent>

          <TabsContent value="gold">
            <div className="mx-auto max-w-5xl">
              {opened.has('gold') && (
                <Suspense fallback={cardSkeleton}>
                  <GoldCard />
                </Suspense>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      <footer className="border-t max-sm:pb-24">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-1 px-4 py-3.5 text-center text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <p className="flex items-center justify-center gap-1.5">
              {auth.state.status === 'signedIn' ? <Cloud className="size-3.5" /> : <Smartphone className="size-3.5" />}
              {auth.state.status === 'signedIn'
                ? t('syncedAs', { name: auth.state.user.displayName || auth.state.user.email || '' })
                : auth.state.status === 'unavailable'
                  ? t('authUnavailable')
                  : t('deviceOnly')}
            </p>
            <span aria-hidden="true" className="max-sm:hidden">·</span>
            <nav aria-label={t('officialSites')} className="flex items-center justify-center gap-3">
              {[
                ['DPDC', DPDC_HOME_URL],
                ['BAJUS', BAJUS_URL],
              ].map(([name, href], i) => (
                <span key={name} className="flex items-center gap-3">
                  {i > 0 && <span aria-hidden="true">·</span>}
                  <a
                    className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {name} <ExternalLink className="size-3.5" />
                  </a>
                </span>
              ))}
            </nav>
          </div>
          <p>{t('footerDisclaimer')}</p>
        </div>
      </footer>

      {isFirebaseConfigured && <AuthDialog open={authOpen} onClose={() => setAuthOpen(false)} auth={auth} />}
      <Toaster theme={resolved} position="bottom-center" mobileOffset={{ bottom: 96 }} richColors closeButton />
    </>
  )
}
