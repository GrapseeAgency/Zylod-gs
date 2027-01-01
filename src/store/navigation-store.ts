import { create } from 'zustand'
import { detectNativeHost, notifyNativePageChanged } from '@/lib/native-host'

// PageId is a plain string for memory efficiency
// 400+ union literals caused OOM in Turbopack dev server (4GB container)
export type PageId = string

interface NavigationState {
  currentPage: PageId
  pageParams: Record<string, string>
  previousPage: PageId | null
  previousPageParams: Record<string, string> | null
  restoreScrollY: number

  navigate: (page: PageId, params?: Record<string, string>) => void
  setCurrentPage: (page: PageId, params?: Record<string, string>) => void
  goBack: () => void
}

/** t208: History API URLs ALWAYS carry ?page=<id>. The previous code wrote
 * pathname + bare params, so ANY in-app navigation stripped the deep-link
 * param — a manual refresh (or a shared URL copy) re-landed on Home instead
 * of the page the user was on. AppEntry's boot logic already consumes
 * ?page= on mount, so refreshing now reproduces the exact page. */
function pageToSearch(page: string, params: Record<string, string>): string {
  const qs = new URLSearchParams({ page, ...params }).toString()
  return `?${qs}`
}

/** Parse pageId + params from a History API state object. */
function fromHistoryState(state: any): { page: PageId; params: Record<string, string> } | null {
  if (state && typeof state.page === 'string') {
    return { page: state.page, params: state.params ?? {} }
  }
  return null
}

function parsePage(page: string): { targetPage: PageId; params: Record<string, string> } {
  let targetPage = page.replace(/^\//, '')
  const params: Record<string, string> = {}
  if (targetPage.includes('?')) {
    const [p, query] = targetPage.split('?')
    targetPage = p
    try {
      const parsed = new URLSearchParams(query)
      parsed.forEach((value, key) => {
        params[key] = value
      })
    } catch {}
  }
  return { targetPage, params }
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  currentPage: 'home' as PageId,
  pageParams: {},
  previousPage: null,
  previousPageParams: null,
  restoreScrollY: 0,

  navigate: (page, params = {}) => {
    const { currentPage, pageParams } = get()
    const { targetPage, params: embeddedParams } = parsePage(page)
    const combinedParams = { ...embeddedParams, ...params }

    // A browser Back should recover the previous shopping position; store
    // the precise offset before switching to a different route. Native shells
    // retain their established navigation contract.
    if (!detectNativeHost()) {
      window.history.replaceState({ ...window.history.state, page: currentPage, params: pageParams, scrollY: window.scrollY }, '', window.location.href)
    }
    // User-initiated navigation pushes a real history entry so the browser
    // + Android hardware back button can traverse it.
    window.history.pushState(
      { page: targetPage, params: combinedParams, scrollY: 0 },
      '',
      window.location.pathname + pageToSearch(targetPage, combinedParams),
    )

    set({
      previousPage: currentPage,
      previousPageParams: pageParams,
      currentPage: targetPage,
      pageParams: combinedParams,
      restoreScrollY: 0,
    })

    // Fresh navigation ALWAYS lands at the top of the new page. Without this
    // the viewport keeps the previous page's scroll depth: clicking a footer
    // link swaps the content but the (identical) footer still fills the
    // screen, so navigation looks like "nothing happened" — and every other
    // navigate() call lands mid-page on the new content.
    // setCurrentPage already did this; navigate() was the missing half.
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  },

  // Alias for navigate — used by sidebar, promo features, product cards.
  // This REPLACES the current history entry instead of pushing, so repeated
  // in-place navigation from the sidebar doesn't pile up a deep back-stack.
  setCurrentPage: (page, params = {}) => {
    const { currentPage, pageParams } = get()
    const { targetPage, params: embeddedParams } = parsePage(page)
    const combinedParams = { ...embeddedParams, ...params }

    // A shared-sheet invitation carries its credential only in the URL fragment.
    // Preserve it during initial same-route hydration, never transfer it to a new
    // route, a history-state payload, a query parameter, or the request URL.
    const incoming = new URL(window.location.href)
    const shareFragment = targetPage==='shared-wishlist-detail' && incoming.searchParams.get('page')===targetPage &&
      /^#partner=[A-Za-z0-9_-]{43}$/.test(incoming.hash) ? incoming.hash : ''

    window.history.replaceState(
      { page: targetPage, params: combinedParams, scrollY: 0 },
      '',
      window.location.pathname + pageToSearch(targetPage, combinedParams) + shareFragment,
    )

    set({
      previousPage: currentPage,
      previousPageParams: pageParams,
      currentPage: targetPage,
      pageParams: combinedParams,
      restoreScrollY: 0,
    })

    // Fresh page always starts at the top — otherwise the new page renders
    // with the window still scrolled to the previous page's depth, which
    // looks like the design is "cut in half" until you scroll up enormously.
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  },

  goBack: () => {
    const { currentPage, previousPage, previousPageParams } = get()

    // Prefer the store's own navigation trail — always lands on the page
    // the user actually came FROM, never a random browser history entry.
    if (previousPage && previousPage !== currentPage) {
      window.history.back() // triggers popstate, which syncs the store
      return
    }
    if (currentPage !== 'home') {
      // No stored trail but not on home — go back to home directly
      set({
        previousPage: currentPage,
        previousPageParams: get().pageParams,
        currentPage: 'home',
        pageParams: {},
        restoreScrollY: 0,
      })
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    }
    // Already on home — let the host (Android) handle minimising the app.
  },
}))

// ─── Global popstate listener ───
// Triggered by the Android hardware back button (which maps to history.back())
// and by the browser's own back button. Sync the Zustand store from the
// History API state object we pushed earlier.
if (typeof window !== 'undefined') {
  // Never let the browser restore a stale scroll position on reload —
  // every page mount starts at the top.
  history.scrollRestoration = 'manual'

  window.addEventListener('popstate', (event) => {
    const parsed = fromHistoryState(event.state)
    if (parsed) {
      const { currentPage, pageParams } = useNavigationStore.getState()
      useNavigationStore.setState({
        previousPage: currentPage,
        previousPageParams: pageParams,
        currentPage: parsed.page,
        pageParams: parsed.params,
        restoreScrollY: detectNativeHost() ? 0 : Math.max(0, Number(event.state?.scrollY)||0),
      })
      // The destination's async-mounted content restores its position once
      // enough rows have rendered; do not fight the old route's scroll.
      if (detectNativeHost()) window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    }
  })

  // ─── Native-shell live page state (round-4: ONE navigation authority) ───
  // EVERY committed page change — navigate / setCurrentPage / popstate /
  // goBack / deep links — is mirrored to the native shell here, at the single
  // choke point, so the shell's view of "which page is this WebView showing"
  // is the SPA's LIVE truth:
  //  1. `window.__zylodCurrentPage` — synchronously readable by the shell's
  //     restore-in-place probe (replaces drifted per-shell bookkeeping,
  //     which is what previously re-attached a Home-painting shell under
  //     the Profile route).
  //  2. `onPageChanged` ack — tells the hosting shell the SPA has CONSUMED
  //     the page change, so it can stop suppressing the previous route's
  //     stale pixels exactly when the SPA's own loading UI / new page is
  //     committed.
  // Browsers have no native transport: the flag write is inert and the ack
  // is a no-op.
  const hostWindow = window as unknown as { __zylodCurrentPage?: string; __zylodCurrentParams?: string }
  const syncNativePageState = (state: { currentPage: PageId; pageParams: Record<string, string> }) => {
    hostWindow.__zylodCurrentPage = state.currentPage
    // Params ride along so the shell's restore-in-place probe can verify a
    // page+param match (category=A must never be re-attached as category=B).
    try {
      hostWindow.__zylodCurrentParams = JSON.stringify(state.pageParams ?? {})
    } catch {
      hostWindow.__zylodCurrentParams = '{}'
    }
    notifyNativePageChanged(state.currentPage)
  }
  syncNativePageState(useNavigationStore.getState())
  useNavigationStore.subscribe(syncNativePageState)

  // Native-host soft-navigation contract: the embedded shells (Android
  // WebView / iOS WKWebView) probe this flag before driving in-page
  // navigation with history.pushState + a synthetic popstate (no document
  // reload). It flips only after THIS module — which owns the popstate
  // listener — has executed, so a synthetic event can never be lost. Browsers
  // never read it; the assignment is inert outside the native shells.
  ;(window as any).__zylodSpaReady = true

  // Establish the initial entry's state so going back to the very root still
  // resolves. IMPORTANT: does NOT strip the '?page=' deep-link param — AppEntry
  // reads window.location.search on mount to handle deep links, so we must not
  // rewrite the URL before its effect consumes it. Only tag the state object,
  // leaving the current URL (and its query) untouched.
  setTimeout(() => {
    const s = useNavigationStore.getState()
    const hasDeepLink = new URLSearchParams(window.location.search).has('page')
    if (!hasDeepLink) {
      window.history.replaceState(
        { page: s.currentPage, params: s.pageParams },
        '',
        window.location.pathname + pageToSearch(s.currentPage, s.pageParams),
      )
    }
  }, 0)
}