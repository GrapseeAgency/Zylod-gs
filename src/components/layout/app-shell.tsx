'use client'

import { useWebLocale } from '@/lib/web-locale'
import { Header } from '@/components/layout/header'
import { Footer } from '@/components/layout/footer'
import { VerificationBanner } from '@/components/layout/verification-banner'
import { MobileBottomNav } from '@/components/mobile/mobile-bottom-nav'
import { MobileSiteLinks } from '@/components/layout/mobile-site-links'
import { useIsMobile } from '@/hooks/use-mobile'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useNativeHost } from '@/lib/native-host'
import { useSessionRefresh } from '@/hooks/use-session-refresh'
import { ArrowLeft } from 'lucide-react'

/* ─── Page category helpers (compact) ─── */
const FULLSCREEN_PAGES = new Set([
  'welcome', 'onboarding', 'register', 'login', 'register-buyer', 'register-supplier',
  'otp-verification', 'forgot-password', 'reset-password', 'phone-verification',
  'email-verification', 'account-suspended', 'two-factor-auth', 'backup-codes',
  'account-recovery', 'checkout',
])

const DETAIL_PAGES = new Set([
  'product-detail', 'order-detail', 'chat-detail', 'order-processing',
])

function isCustomHeaderPage(page: string): boolean {
  // Pages that render their own header — just need bottom nav
  return page.startsWith('supplier-') || page.startsWith('buyer-') || page.startsWith('admin-') || page.startsWith('seller-') ||
    page.includes('-products') || page.includes('-orders') || page.includes('-reviews') ||
    page.includes('-dashboard') || page.includes('-profile') || page.includes('-settings') ||
    ['cart', 'wishlist', 'notifications', 'addresses', 'profile', 'explore',
     'category-products', 'search-results', 'compare', 'orders', 'checkout', 'product-detail'].includes(page)
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useWebLocale()
  const isMobile = useIsMobile()
  const currentPage = useNavigationStore((s) => s.currentPage)
  const { goBack } = useNavigationStore()
  // Task 124: one silent session rotation per page load (httpOnly cookie)
  useSessionRefresh()
  // Deterministic native-host boundary (Phase 1 remediation): inside the
  // Android/iOS shell the app owns navigation chrome (its own bottom bar and
  // back affordances), so the web shell drops its back-bar and the tall
  // bottom inset. Browsers never match the shell markers — web UI unchanged.
  const isNative = useNativeHost()

  // Fullscreen pages (welcome onboarding, auth) - render immediately without desktop header
  if (FULLSCREEN_PAGES.has(currentPage)) {
    return (
      <div className="min-h-screen bg-background">
        {children}
      </div>
    )
  }

  // During SSR / first paint, isMobile is undefined — show a neutral loading
  // state instead of flashing the desktop layout on mobile devices.
  if (isMobile === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    )
  }

  // Mobile layout
  if (isMobile) {
    // t214: home previously rendered BARE children here ("home has its own
    // top nav + bottom nav") — true for the pre-t211 mobile home, FALSE since
    // the homepage rebuild: mobile users landed on a chrome-less page with no
    // menu, no cart, no login, no search — they were stuck. Home now uses the
    // same shell as every other page: content + MobileBottomNav (Home /
    // Categories / Hot Deals / Cart / Profile), hero-first design kept.
    if (currentPage === 'home') {
      return (
        <div data-zylod-nav-padding="" className={`min-h-screen flex flex-col bg-background ${isNative ? 'pb-4' : 'pb-[calc(64px+env(safe-area-inset-bottom)+16px)]'}`}>
          <main className="flex-1">
            {children}
          </main>
          {/* t220: legal/company links were desktop-only (77 footer links) —
              mobile exposed ZERO of them. Real pages, same SPA navigate(). */}
          <MobileSiteLinks />
          <MobileBottomNav />
        </div>
      )
    }

    // Fullscreen pages (auth, checkout) - no nav at all
    if (FULLSCREEN_PAGES.has(currentPage)) {
      return (
        <div className="min-h-screen bg-background">
          {children}
        </div>
      )
    }

    // Pages with custom header - show bottom nav only, page handles its own header
    if (isCustomHeaderPage(currentPage)) {
      return (
        // data-zylod-nav-padding: native shells flatten this to 16px via
        // document-start CSS (the app's own bottom bar provides the inset).
        <div data-zylod-nav-padding="" className={`${isNative ? 'min-h-screen pb-4' : 'min-h-screen pb-[calc(64px+env(safe-area-inset-bottom)+16px)]'} flex flex-col`}>
          {['buyer-profile','supplier-profile','seller-profile','profile','buyer-dashboard','supplier-dashboard','seller-dashboard'].includes(currentPage)&&<VerificationBanner/>}
          <main className="flex-1">
            {children}
          </main>
          <MobileSiteLinks />
          <MobileBottomNav />
        </div>
      )
    }

    // Detail/sub pages - show back button + bottom nav
    if (DETAIL_PAGES.has(currentPage)) {
      return (
        <div data-zylod-nav-padding="" className={`min-h-screen flex flex-col bg-background ${isNative ? 'pb-4' : 'pb-[calc(64px+env(safe-area-inset-bottom)+16px)]'}`}>
          {/* Mobile top bar with back button — web-only chrome: the native
              shells provide their own deterministic back (Android BackHandler
              with WebView history, iOS NavigationStack back button), so the
              bar would duplicate native affordances inside the shell. */}
          {!isNative && (
            <header className="sticky top-0 z-50 flex items-center gap-3 px-4 h-12 bg-background border-b border-border/50">
              <button
                onClick={goBack}
                className="p-1.5 rounded-lg active:scale-95 transition-transform"
                aria-label={t("Go back")}
              >
                <ArrowLeft className="w-5 h-5 text-foreground" />
              </button>
              <h1 className="text-sm font-semibold text-foreground capitalize">
                {currentPage.replace(/-/g, ' ')}
              </h1>
            </header>
          )}
          {['buyer-profile','supplier-profile','seller-profile','profile','buyer-dashboard','supplier-dashboard','seller-dashboard'].includes(currentPage)&&<VerificationBanner/>}
          <main className="flex-1">
            {children}
          </main>
          <MobileSiteLinks />
          <MobileBottomNav />
        </div>
      )
    }

    // Default mobile layout - show bottom nav
    return (
      <div data-zylod-nav-padding="" className={`min-h-screen flex flex-col bg-background ${isNative ? 'pb-4' : 'pb-[calc(64px+env(safe-area-inset-bottom)+16px)]'}`}>
        {['buyer-profile','supplier-profile','seller-profile','profile','buyer-dashboard','supplier-dashboard','seller-dashboard'].includes(currentPage)&&<VerificationBanner/>}
          <main className="flex-1">
          {children}
        </main>
        <MobileSiteLinks />
        <MobileBottomNav />
      </div>
    )
  }

  // Desktop layout
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Header />
      <VerificationBanner />
      <main className="flex-1">
        {children}
      </main>
      <Footer />
    </div>
  )
}
