package com.zylod.wholesale.ui.nav

import android.net.Uri
import android.util.Log
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.runtime.DisposableEffect
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FlashOn
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.ShoppingCart
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Surface
import androidx.compose.material3.HorizontalDivider
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.home.homePalette
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.zylod.wholesale.session.PendingRegistration
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.auth.AccountSuspendedScreen
import com.zylod.wholesale.ui.auth.ForgotPasswordScreen
import com.zylod.wholesale.ui.auth.LoginScreen
import com.zylod.wholesale.ui.auth.OtpVerificationScreen
import com.zylod.wholesale.ui.auth.RegisterBuyerScreen
import com.zylod.wholesale.ui.auth.RegisterSupplierScreen
import com.zylod.wholesale.ui.auth.ResetPasswordScreen
import com.zylod.wholesale.ui.auth.TwoFactorAuthScreen
import com.zylod.wholesale.ui.cart.CartScreen
import com.zylod.wholesale.ui.cart.CartStore
import com.zylod.wholesale.ui.deals.DealsScreen
import com.zylod.wholesale.ui.nav.RouteOwnership.Destination
import com.zylod.wholesale.ui.orders.OrdersScreen
import com.zylod.wholesale.ui.pdp.ProductDetailScreen
import com.zylod.wholesale.ui.web.WebScreen
import com.zylod.wholesale.ui.welcome.WelcomeScreen
import com.zylod.wholesale.ui.welcome.isOnboardingSeen
import com.zylod.wholesale.ui.welcome.markOnboardingSeen
import com.zylod.wholesale.util.DeepLinkParser
import com.zylod.wholesale.util.ParsedDeepLink

// Approved Android navigation: search remains a first-class Home action;
// the five tab destinations share the same RouteOwnership resolver.
private data class TabItem(val id: String, val label: String, val icon: ImageVector, val pageId: String)
private val TABS = listOf(
    TabItem("home", "Home", ZylodIcons.glyph("Home"), "home"),
    TabItem("categories", "Categories", ZylodIcons.glyph("CategoryGrid"), "category-browser"),
    TabItem("deals", "Deals", ZylodIcons.glyph("DealsTag"), "flash-deals"),
    TabItem("cart", "Cart", ZylodIcons.glyph("ShoppingCart"), "cart"),
    TabItem("profile", "Profile", ZylodIcons.glyph("Person"), "profile"),
)

/**
 * Bridge for web-initiated navigation (`window.ZylodNativeBridge.openPage`):
 * when a web page inside a shell must change the NATIVE route (e.g. a legacy
 * web bundle whose bottom bar slipped past chrome suppression), the tap must
 * land in the same navigation contract as the native bottom bar — never in a
 * WebView-internal SPA state that diverges from the shell chrome.
 *
 * [ZylodRoot] installs the handler while it is composed; the host activity
 * forwards bridge calls here. Registered on the main thread only.
 */
object NativeNavBus {
    @Volatile
    internal var openPageHandler: ((pageId: String, params: String) -> Unit)? = null

    /** Called from the bridge thread — always hops to main. */
    fun openPage(pageId: String, params: String) {
        val handler = openPageHandler ?: return
        android.os.Handler(android.os.Looper.getMainLooper()).post { handler(pageId, params) }
    }
}

/**
 * Deep-link intake (round-4: ONE navigation authority). The manifest's only
 * activity is the native shell — intents land here and are consumed by
 * [ZylodRoot] through the SAME [RouteOwnership] resolver as every other
 * entry point. Links that arrive while the welcome gate is up (first run)
 * are held through startup and auth; the ready Home or Cart surface can consume them.
 * [tick] is observable so composition re-runs the drain when a link arrives
 * while either ready surface is active.
 */
object DeepLinkBus {
    private val pending = java.util.concurrent.ConcurrentLinkedQueue<ParsedDeepLink>()

    var tick by androidx.compose.runtime.mutableIntStateOf(0)
        private set

    fun open(uri: android.net.Uri?) {
        val parsed = DeepLinkParser.parse(uri) ?: return
        pending.add(parsed)
        tick++
    }

    /** Consumes every held link (call only when the app surface exists). */
    fun drain(): List<ParsedDeepLink> {
        val out = mutableListOf<ParsedDeepLink>()
        while (true) out.add(pending.poll() ?: break)
        return out
    }
}

/** The tab root every bottom-bar navigation pops up to (see openPage KDoc). */
private const val HOME_ROUTE = "home"
private const val PDP_ROUTE = "product-detail/{productId}?variantId={variantId}"

// Native fullscreen routes (web FULLSCREEN_PAGES) — the bottom bar is hidden.
private val FULLSCREEN_ROUTES = setOf(
    "welcome", "login", "register-buyer", "register-supplier", "forgot-password",
    "reset-password/{token}", "two-factor/{userId}",
    "otp/{flow}/{target}", "suspended/{reason}/{reference}/{suspendedAt}?email={email}",
)

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun ZylodRoot() {
    val context = LocalContext.current
    // t229 NATIVE FEEL: every tab tap gives the standard light haptic tick —
    // the platform bottom bars all do this; its absence reads as "web page,
    // not app". One funnel (onTab) = one haptic site, no per-button spam.
    val haptics = LocalHapticFeedback.current
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val route = backStackEntry?.destination?.route
    val webPageId = backStackEntry?.arguments?.getString("pageId")
    val cartState by CartStore.state.collectAsStateWithLifecycle()
    // t229 SMOOTHNESS: the root Scaffold consumes exactly ONE fact from the
    // cart stream — the badge count. Deriving it confines recomposition to
    // the badge read: a cart mutation anywhere (native add, server merge,
    // sync) no longer recomposes the whole Scaffold + bottom bar + NavHost
    // content lambda. The owner's standing bar: "no matter how much thing we
    // added the app won't get laggy at all."
    val cartBadge by remember { derivedStateOf { cartState.items.size } }

    // First-run gate (web AppEntry: mobile first-run → welcome).
    val startDestination = remember { if (isOnboardingSeen(context)) "home" else "welcome" }

    // Native fullscreen routes and the back-bar product page highlight no tab;
    // the native cart route highlights the cart tab and the native buyer-orders
    // route highlights the profile tab (same alias TAB_ALIASES gives the
    // "buyer-orders" pageId). Web-surface highlights come from
    // RouteOwnership.activeTabFor (the single alias map).
    val activeTab = when (route) {
        null, "home" -> "home"
        "cart" -> "cart"
        "orders" -> "profile"
        // v2.4.8: the NATIVE Hot Deals route highlights its own bottom-bar
        // tab (the bar HAS a deals tab — TabItem("deals", "Hot Deals") —
        // so it is a tab destination like cart/orders, not fullscreen).
        "deals" -> "deals"
        in FULLSCREEN_ROUTES, PDP_ROUTE -> ""
        else -> RouteOwnership.activeTabFor(webPageId)
    }
    val showBottomBar = route !in FULLSCREEN_ROUTES

    // ── Navigation contract (round-4: ONE navigation authority) ────────────
    //
    // EVERY entry point — the native bottom bar, web-initiated `openPage`
    // (NativeNavBus), Home quick-access tiles, Cart links, PDP links and
    // deep links (DeepLinkBus) — funnels through RouteOwnership.resolve()
    // and [navigateResolved] below. There are NO per-screen special cases:
    // "if pageId == x, open y" logic is forbidden outside the ownership
    // table, and no pageId is owned by both Compose and the WebView.
    //
    // popUpTo targets the HOME ROUTE — not graph.findStartDestination(). The
    // graph's start destination is "welcome" on first run and is popped
    // INCLUSIVELY by the guest flow, so an id-based popUpTo silently no-ops
    // for the app's entire post-onboarding lifetime (saveState/restoreState
    // never engaged and web destinations stacked unboundedly). "home" is the
    // tab root and is always on the stack once onboarding completes.
    //
    // Tier-3 pages all share ONE generic destination ("web/{pageId}"), so
    // saveState/restoreState would couple unrelated tabs (the saved state of
    // destination web/{pageId} would leak args across Categories/Deals/Profile).
    // Tab state restoration is the POOLED SHELL's job: the warm WebView
    // re-attaches and soft-navigates client-side — no Compose state restore
    // needed. The home tab route is likewise a shell-rendered root (home →
    // WEBVIEW, owner directive); Cart and buyer-orders are the fully native
    // tab-highlighted destinations and keep the standard
    // saveState/restoreState pattern.
    val navigateResolved: (Destination) -> Unit = { destination ->
        when (destination) {
            is Destination.Home ->
                // t229g (CI-emulator-reproduced defect): navigate+popUpTo+saveState
                // was a NO-OP whenever another entry sat on top of home, so the
                // Home destination uses popBackStack(HOME_ROUTE) — the EXACT
                // mechanism the hardware Back key drives. Fallback (home not on
                // the stack, e.g. a cold deep link) pushes it. When home is
                // ALREADY the route, this is a no-op — t233: home is the NATIVE
                // HomeScreen, so there is no SPA drift to probe/reset.
                if (!navController.popBackStack(HOME_ROUTE, inclusive = false)) {
                    if (route != HOME_ROUTE) {
                        navController.navigate(HOME_ROUTE) { launchSingleTop = true }
                    }
                }
            is Destination.Cart ->
                navController.navigate("cart") {
                    popUpTo(HOME_ROUTE) { saveState = true }
                    launchSingleTop = true
                    restoreState = true
                }
            is Destination.Orders ->
                // Same tab-destination semantics as Cart (Phase 2 row).
                navController.navigate("orders") {
                    popUpTo(HOME_ROUTE) { saveState = true }
                    launchSingleTop = true
                    restoreState = true
                }
            is Destination.Deals ->
                // v2.4.8: native Hot Deals — tab-destination semantics
                // identical to Cart/Orders. popUpTo(HOME_ROUTE) keeps home
                // DIRECTLY beneath the deals entry, which is the back
                // contract in one move:
                //   • bottom-bar Home tap → Destination.Home →
                //     popBackStack(HOME_ROUTE) pops deals → home (t229g path);
                //   • system Back → the root BackHandler is enabled ONLY on
                //     HOME_ROUTE, so it stays disabled here and the NavHost's
                //     own pop runs → home. No BackHandler may ever be added
                //     inside DealsScreen (it would eat the back event).
                navController.navigate("deals") {
                    popUpTo(HOME_ROUTE) { saveState = true }
                    launchSingleTop = true
                    restoreState = true
                }
            is Destination.Product ->
                navController.navigate("product-detail/${Uri.encode(destination.productId)}" +
                    (destination.variantId?.let { "?variantId=" + Uri.encode(it) } ?: "")) {
                    // t216: dedup rapid double-taps (e.g. the cart item card)
                    // — the same product must not push twice; a DIFFERENT
                    // product id still stacks (launchSingleTop compares args).
                    launchSingleTop = true
                }
                .also { Log.i("ZylodDeepLink", "navigate product-detail/${destination.productId} from route=$route") }
            is Destination.Auth ->
                navController.navigate(destination.route) { launchSingleTop = true }
            is Destination.NativePage -> {
                // t233 — registered native page. Tab-like pages (tab roots:
                // search/categories/…) push with standard tab state semantics;
                // stack pages flatten web→native and native→native hops onto
                // HOME_ROUTE so system Back and the bottom-bar Home tap ALWAYS
                // return Home (the existing popBackStack contract), and no
                // page pileup can rebuild below the visible screen.
                val tabLike = NativePageRegistry.tabLike(destination.pageId)
                navController.navigate(
                    "native/${Uri.encode(destination.pageId)}?params=${Uri.encode(destination.query)}",
                ) {
                    if (tabLike) {
                        popUpTo(HOME_ROUTE) { saveState = true }
                        launchSingleTop = true
                        restoreState = true
                    } else {
                        // These detail views are children, not sibling pages. Keep their
                        // parent on the stack so system Back returns to the actual review.
                        val childDetail = route?.startsWith("native/") == true && (
                            (webPageId in setOf("notifications","notifications-page","notification-center") && destination.pageId == "notification-detail") ||
                            (webPageId == "rfq-list" && destination.pageId == "order-detail") ||
                            (webPageId == "order-detail" && destination.pageId == "reorder") ||
                            (webPageId in setOf("my-samples","sample-orders") && destination.pageId=="my-samples" && destination.query.startsWith("sampleId=")) ||
                            (webPageId == "notification-detail" && destination.pageId in setOf("rfq-list","my-samples","ticket-detail","order-detail","seller-ticket-detail","seller-order-detail")) ||
                            (webPageId in setOf("supplier-orders","seller-orders") && destination.pageId == "seller-order-detail")
                        )
                        if (!childDetail && (route?.startsWith("web/") == true || route?.startsWith("native/") == true)) {
                            popUpTo(HOME_ROUTE) { saveState = false }
                        }
                        launchSingleTop = !childDetail
                    }
                }
            }
            is Destination.Web ->
                // params is an optional query argument: a path segment cannot
                // match an empty value, so an empty query rides the query string.
                navController.navigate(
                    "web/${Uri.encode(destination.pageId)}?params=${Uri.encode(destination.query)}",
                ) {
                    // t206 B3: flatten only web→web hops. When the current top
                    // is a NATIVE screen (product-detail, cart, orders), pushing
                    // the web route WITHOUT popUpTo keeps that screen on the
                    // back stack — hardware Back from buy-now returns to the
                    // PDP, and Back from checkout returns to the cart, instead
                    // of both landing on Home. When the top is already a web
                    // route, flatten (web depth stays 1, no web-on-web pileup).
                    if (route?.startsWith("web/") == true) {
                        popUpTo(HOME_ROUTE) { saveState = false }
                    }
                    launchSingleTop = true
                }
                .also { Log.i("ZylodDeepLink", "navigate WEB pageId=${destination.pageId} query=${destination.query} from route=$route") }
        }
    }

    // THE one navigation entry point. Guest-profile parity: the resolver
    // decides — an unauthenticated Profile request opens native login, the
    // same behavior as the web bar in a browser.
    val openPage: (String, String) -> Unit = { pageId, query ->
        navigateResolved(
            RouteOwnership.resolve(pageId, query, isAuthenticated = SessionManager.token() != null),
        )
    }

    // Post-auth landing: home replaces the whole auth stack (no back into
    // login, no back into welcome). Popping the graph id inclusively is the
    // one deterministic way to guarantee a fresh [home] root — the start
    // destination may itself be "welcome" (first run) and a route-based
    // popUpTo("home") would no-op when no home entry exists yet.
    val goHomeAfterAuth: () -> Unit = {
        navController.navigate(HOME_ROUTE) {
            popUpTo(navController.graph.id) { inclusive = true }
            launchSingleTop = true
        }
    }

    // Web-initiated navigation rides the SAME contract as the native bar.
    // t229e: rememberUpdatedState keeps the handler installed EXACTLY once
    // (round-4 contract: registered while composed, cleared on dispose)
    // while always invoking the CURRENT openPage. The old DisposableEffect
    // capture froze the lambda (and its `route` capture) from the FIRST
    // composition — navigateResolved's web→web popUpTo flatten decision then
    // ran against a stale route for the whole process lifetime, shaping the
    // back stack wrong and leaving extra destinations recomposing behind
    // the visible screen.
    val currentOpenPage by rememberUpdatedState(openPage)
    DisposableEffect(Unit) {
        NativeNavBus.openPageHandler = { pageId, params -> currentOpenPage(pageId, params) }
        onDispose { NativeNavBus.openPageHandler = null }
    }

    // Deep links are consumed only when the app surface exists: the welcome
    // gate (first run) must not be skipped by a cold-start link, and nothing
    // may navigate behind it. The tick re-runs this when a link arrives
    // while a ready surface is on top. Cart is already past the startup gate;
    // an order link must open there immediately, with Back returning to Cart.
    // t274c DIAGNOSTIC: the capture script's product deeplinks correlate
    // 5ms with a WebView construction on every young process while the same
    // link lands the native PDP on mature ones (runs 41698812091 /
    // 41707303870 / 41720404142 logcat) — these one-line logs make the
    // routing decision observable: whether the link DRAINED, on which
    // route, and what the resolver returned. Never fatal, debug-only value.
    val deepLinkTick = DeepLinkBus.tick
    LaunchedEffect(route, deepLinkTick) {
        if (route == HOME_ROUTE || route == "cart") {
            DeepLinkBus.drain().forEach { link ->
                // t277-1c: RAW values — the openPage contract is "producers
                // pass raw, the edge encodes once" (WebScreen's
                // encodeQueryValues + softNavigateScript's URLSearchParams
                // both encode). The per-value Uri.encode here made every
                // drained link with a space/special char arrive
                // pre-encoded and get encoded AGAIN (…%2520…) — the SPA
                // then searched for the literal encoded text and
                // paramsMatch never matched (20s watchdog error).
                val query = link.params.entries.joinToString("&") { (k, v) ->
                    "$k=$v"
                }
                Log.i("ZylodDeepLink", "drained pageId=${link.targetPage} query=$query route=$route")
                openPage(link.targetPage, query)
            }
        } else {
            Log.i("ZylodDeepLink", "link HELD: route=$route tick=$deepLinkTick")
        }
    }

    fun backToLogin() {
        if (!navController.popBackStack("login", inclusive = false)) {
            navController.navigate("login") { launchSingleTop = true }
        }
    }

    Scaffold(
        modifier = Modifier.semantics { testTagsAsResourceId = true },
        containerColor = if (route == HOME_ROUTE) homePalette().canvas else MaterialTheme.colorScheme.background,
        bottomBar = {
            if (showBottomBar) {
                ZylodBottomBar(
                    activeTab = activeTab,
                    cartBadge = cartBadge,
                    onTab = { tab ->
                        // t229: light tick on every tab activation — native
                        // bottom-bar parity (TextHandleMove = the standard
                        // light tap feedback; LongPress would buzz).
                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        // t233: home is the NATIVE HomeScreen — no SPA probe
                        // is needed. Tapping Home while already home resolves
                        // to Destination.Home, whose popBackStack is a no-op.
                        // Every tab goes through the SAME resolver as every
                        // other entry point (RouteOwnership decides native
                        // vs the last-resort WebView) — no special cases.
                        openPage(tab.pageId, "")
                    },
                )
            }
        },
    ) { padding ->
        NavHost(
            navController = navController,
            startDestination = startDestination,
            modifier = Modifier
                .padding(padding)
                // t277-1c: consume the scaffold insets — delegate Scaffolds with
                // no bottomBar re-applied the navigationBarsPadding the root bar
                // already consumed, leaving a navbar-height dead strip at the
                // bottom of every native page.
                .consumeWindowInsets(padding),
            // t216: explicit quick transitions. The defaults were the platform
            // fallback (unspecified, opaque crossfade) — a deterministic
            // 200 ms fade reads snappier on tab taps and PDP pushes; no slide
            // so the WebView shell re-attach doesn't double-animate.
            enterTransition = { fadeIn(tween(200)) },
            exitTransition = { fadeOut(tween(200)) },
            popEnterTransition = { fadeIn(tween(200)) },
            popExitTransition = { fadeOut(tween(200)) },
        ) {
            composable(HOME_ROUTE) {
                // t233 OWNER DIRECTIVE — PURE NATIVE: the home tab root is the
                // NATIVE Compose HomeScreen (banners + stats + deals +
                // categories + an infinitely appending featured grid). The
                // WebView shell no longer renders ANY page in the app; the
                // `web/{pageId}` route below survives only as the last-resort
                // fallback for ids the Kotlin registry does not know.
                com.zylod.wholesale.ui.home.HomeScreen(
                    onBack = null, // tab root — no back bar
                    openPage = { pageId, query -> openPage(pageId, query) },
                )
            }
            composable(
                route = "native/{pageId}?params={params}",
                arguments = listOf(
                    navArgument("pageId") { type = NavType.StringType },
                    navArgument("params") { type = NavType.StringType; defaultValue = "" },
                ),
            ) { entry ->
                // t233 — THE one native page destination: every registered
                // pageId (NativePageRegistry) renders its Kotlin screen here.
                NativePageHost(
                    pageId = entry.arguments?.getString("pageId").orEmpty(),
                    query = entry.arguments?.getString("params").orEmpty(),
                    onBack = { navController.popBackStack() },
                    openPage = { pageId, query -> openPage(pageId, query) },
                )
            }
            composable(
                route = "web/{pageId}?params={params}",
                arguments = listOf(
                    navArgument("pageId") { type = NavType.StringType },
                    navArgument("params") { type = NavType.StringType; defaultValue = "" },
                ),
            ) { entry ->
                WebScreen(
                    pageId = entry.arguments?.getString("pageId").orEmpty(),
                    query = entry.arguments?.getString("params").orEmpty(),
                )
            }
            composable("cart") {
                CartScreen(
                    onBack = null, // tab destination — no back bar
                    openPage = { pageId, query -> openPage(pageId, query) },
                    openAuth = { navController.navigate("login") { launchSingleTop = true } },
                )
            }
            composable("orders") {
                OrdersScreen(
                    onBack = null, // tab-like destination (highlights profile) — no back bar
                    openPage = { pageId, query -> openPage(pageId, query) },
                    openAuth = { navController.navigate("login") { launchSingleTop = true } },
                )
            }
            composable("deals") {
                // v2.4.8: NATIVE Hot Deals (RouteOwnership: flash-deals /
                // daily-deals / hot-deals / deals → Destination.Deals).
                // onBack == null — tab destination (highlights the deals tab),
                // same as Cart/Orders; deals→PDP rides the existing
                // Destination.Product path via openPage.
                DealsScreen(
                    onBack = null,
                    openPage = { pageId, query -> openPage(pageId, query) },
                )
            }
            composable(
                route = PDP_ROUTE,
                arguments = listOf(
                    navArgument("productId") { type = NavType.StringType },
                    navArgument("variantId") { type = NavType.StringType; nullable = true; defaultValue = null },
                ),
            ) { entry ->
                ProductDetailScreen(
                    productId = entry.arguments?.getString("productId").orEmpty(),
                    onBack = { navController.popBackStack() },
                    openPage = { pageId, query -> openPage(pageId, query) },
                    initialVariantId = entry.arguments?.getString("variantId"),
                )
            }

            // ── Auth suite (web FULLSCREEN_PAGES) ──
            composable("welcome") {
                WelcomeScreen(
                    onCreateBuyerAccount = { navController.navigate("register-buyer") { launchSingleTop = true } },
                    onSignIn = { navController.navigate("login") { launchSingleTop = true } },
                    onContinueAsGuest = {
                        markOnboardingSeen(context)
                        navController.navigate("home") {
                            popUpTo("welcome") { inclusive = true }
                            launchSingleTop = true
                        }
                    },
                )
            }
            composable("login") {
                LoginScreen(
                    onAuthenticated = goHomeAfterAuth,
                    onTwoFactor = { userId ->
                        navController.navigate("two-factor/${Uri.encode(userId)}") { launchSingleTop = true }
                    },
                    onSuspended = { reason, reference, suspendedAt, email ->
                        navController.navigate(
                            "suspended/${Uri.encode(reason)}/${Uri.encode(reference)}/${Uri.encode(suspendedAt)}?email=${Uri.encode(email)}",
                        ) { launchSingleTop = true }
                    },
                    onForgotPassword = { navController.navigate("forgot-password") { launchSingleTop = true } },
                    onRegisterBuyer = { navController.navigate("register-buyer") { launchSingleTop = true } },
                    onRegisterSupplier = { navController.navigate("register-supplier") { launchSingleTop = true } },
                    onHelp = { openPage("help-center", "") },
                )
            }
            composable("register-buyer") {
                RegisterBuyerScreen(
                    onOtpSent = { _ ->
                        // The OTP screen re-derives the target from the pending
                        // registration payload (RegisterBuyerScreen stores it).
                        val pending = PendingRegistration.get()
                        val target = pending?.phone ?: pending?.email ?: ""
                        navController.navigate("otp/register/${Uri.encode(target)}") { launchSingleTop = true }
                    },
                    onLogin = { backToLogin() },
                )
            }
            composable("register-supplier") {
                RegisterSupplierScreen(
                    onAuthenticated = goHomeAfterAuth,
                    onLogin = { backToLogin() },
                )
            }
            composable(
                route = "otp/{flow}/{target}",
                arguments = listOf(
                    navArgument("flow") { type = NavType.StringType },
                    navArgument("target") { type = NavType.StringType },
                ),
            ) { entry ->
                OtpVerificationScreen(
                    flow = entry.arguments?.getString("flow").orEmpty(),
                    target = entry.arguments?.getString("target").orEmpty(),
                    onCompletedRegister = goHomeAfterAuth,
                    onRegisterFailed = {
                        // Back to the register form (payload was cleared on failure).
                        if (!navController.popBackStack("register-buyer", inclusive = false)) {
                            navController.navigate("register-buyer") { launchSingleTop = true }
                        }
                    },
                    onCompletedLogin = goHomeAfterAuth,
                    onResetToken = { token ->
                        navController.navigate("reset-password/${Uri.encode(token)}") { launchSingleTop = true }
                    },
                    onBack = { navController.popBackStack() },
                )
            }
            composable("forgot-password") {
                ForgotPasswordScreen(
                    onProceedToOtp = { email ->
                        navController.navigate("otp/reset/${Uri.encode(email)}") { launchSingleTop = true }
                    },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(
                route = "reset-password/{token}",
                arguments = listOf(navArgument("token") { type = NavType.StringType }),
            ) { entry ->
                ResetPasswordScreen(
                    resetToken = entry.arguments?.getString("token").orEmpty(),
                    onSuccess = {
                        Toast.makeText(
                            context,
                            "Password reset successful — please sign in with your new password",
                            Toast.LENGTH_LONG,
                        ).show()
                        // popUpTo login inclusive clears forgot/otp/reset from the stack.
                        navController.navigate("login") {
                            popUpTo("login") { inclusive = true }
                            launchSingleTop = true
                        }
                    },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(
                route = "two-factor/{userId}",
                arguments = listOf(navArgument("userId") { type = NavType.StringType }),
            ) { entry ->
                TwoFactorAuthScreen(
                    userId = entry.arguments?.getString("userId").orEmpty(),
                    onAuthenticated = goHomeAfterAuth,
                    onSuspended = { reason, reference, suspendedAt ->
                        navController.navigate(
                            "suspended/${Uri.encode(reason)}/${Uri.encode(reference)}/${Uri.encode(suspendedAt)}",
                        ) { launchSingleTop = true }
                    },
                    onCancel = { navController.popBackStack() },
                )
            }
            composable(
                route = "suspended/{reason}/{reference}/{suspendedAt}?email={email}",
                arguments = listOf(
                    navArgument("reason") { type = NavType.StringType },
                    navArgument("reference") { type = NavType.StringType },
                    navArgument("suspendedAt") { type = NavType.StringType },
                    navArgument("email") { type = NavType.StringType; defaultValue = "" },
                ),
            ) { entry ->
                AccountSuspendedScreen(
                    email = entry.arguments?.getString("email").orEmpty(),
                    reason = entry.arguments?.getString("reason").orEmpty(),
                    reference = entry.arguments?.getString("reference").orEmpty(),
                    suspendedAt = entry.arguments?.getString("suspendedAt").orEmpty(),
                    onSignOut = { backToLogin() },
                )
            }
        }
    }

    // ── Hardware Back contract (t233 native) ────────────────────────────
    // Composed AFTER the NavHost so this callback takes dispatcher priority
    // whenever it is enabled (home tab root only). Elsewhere it stays
    // disabled and the NavHost's own pop behavior is untouched:
    //
    //   native pages / web fallback routes → NavHost pops (Back from any
    //   sub-page returns toward Home — the popBackStack contract).
    //
    //   HOME tab root (the native HomeScreen) → moveTaskToBack: standard
    //   Android root-back semantics; the app keeps its state in recents.
    //
    // Walking any history is deliberately NOT done: Back must land on the
    // tab root, exactly like the bottom-bar Home tap does.
    BackHandler(enabled = route == HOME_ROUTE) {
        (context as? android.app.Activity)?.moveTaskToBack(true)
    }
}

@Composable
private fun ZylodBottomBar(activeTab: String, cartBadge: Int, onTab: (TabItem) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val dark = colors.background.luminance() < .3f
    val canvas = if (dark) colors.background else Color(0xFFF8F4F5)
    val card = if (dark) colors.surfaceContainer else Color(0xFFFFFDFD)
    val ink = if (dark) colors.onSurface else Color(0xFF171113)
    val red = if (dark) Color(0xFFFF6371) else Color(0xFFD90018)
    val pink = if (dark) Color(0xFF432027) else Color(0xFFFFE2E5)
    Box(Modifier.fillMaxWidth().background(canvas).navigationBarsPadding().padding(horizontal = 4.dp, vertical = 2.dp)) {
        Surface(shape = RoundedCornerShape(17.dp), color = card, shadowElevation = 1.5.dp,
            border = androidx.compose.foundation.BorderStroke(.8.dp, colors.outline.copy(alpha = .27f)),
            modifier = Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().padding(3.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                TABS.forEach { tab ->
                    // Search is subordinate to Home rather than a sixth tab.
                    val active = tab.id == (if (activeTab == "search") "home" else activeTab)
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("tab-" + tab.id)
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (active) pink else card)
                            .clickable { onTab(tab) }
                            .padding(horizontal = 1.dp, vertical = 3.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(if (tab.id == "home" && active) ZylodIcons.glyph("HomeActive", filled = true) else tab.icon,
                                tab.label, tint = if (active) red else ink, modifier = Modifier.size(22.dp))
                            if (tab.id == "cart" && cartBadge > 0) {
                                Text(if (cartBadge > 99) "99+" else cartBadge.toString(),
                                    fontSize = 9.sp, lineHeight = 11.sp, fontWeight = FontWeight.Bold, color = Color.White,
                                    modifier = Modifier.align(Alignment.TopEnd).background(red, CircleShape).padding(horizontal = 4.dp, vertical = 1.dp))
                            }
                        }
                        Spacer(Modifier.height(2.dp))
                        Text(tab.label, fontSize = 11.sp, lineHeight = 13.sp, letterSpacing = 0.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            color = if (active) red else ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}
