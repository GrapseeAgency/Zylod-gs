package com.zylod.wholesale.ui.nav

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.cart.CartPageMeta
import com.zylod.wholesale.ui.categories.CategoriesPageMeta
import com.zylod.wholesale.ui.deals.DealsPageMeta
import com.zylod.wholesale.ui.home.HomePageMeta
import com.zylod.wholesale.ui.notifications.NotificationsPageMeta
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.profile.ProfilePageMeta
import com.zylod.wholesale.ui.rewards.PointsDetailTypedPageMeta
import com.zylod.wholesale.ui.rewards.PointsHistoryTypedPageMeta
import com.zylod.wholesale.ui.rewards.RedeemPointsTypedPageMeta
import com.zylod.wholesale.ui.search.SearchPageMeta
import com.zylod.wholesale.ui.screens.*
import com.zylod.wholesale.ui.wishlist.RecentlyViewedProductsTypedPageMeta
import com.zylod.wholesale.ui.wishlist.RecentlyViewedTypedPageMeta
import com.zylod.wholesale.ui.wishlist.SaveForLaterTypedPageMeta
import com.zylod.wholesale.ui.wishlist.WishlistPageMeta

/**
 * t233 — THE Kotlin page registry: EVERY pageId the web SPA serves
 * (src/lib/page-loader.ts + src/lib/page-chunks/) maps to a NATIVE Compose
 * screen here. RouteOwnership resolves registered ids to
 * [Destination.NativePage] FIRST — the `web/{pageId}` route is a LAST-RESORT
 * fallback for ids the SPA contract does not know (matching the SPA's own
 * isKnownPage(), which never rejects).
 *
 * One dynamic destination (`native/{pageId}`) hosts every entry: a per-pageId
 * route explosion would buy nothing — each entry's screen owns its own
 * Scaffold, metadata object and ViewModel key, and the registry entry is the
 * single binding point (map value → composable), checked into Kotlin.
 *
 * `tabLike` marks tab-root pages (bottom bar visible, no back arrow, pushed
 * with tab state semantics). `meta.tabHint` drives the bottom-bar highlight
 * (RouteOwnership.activeTabFor consults it before the alias map).
 */
object NativePageRegistry {

    /** One registry row: metadata + whether the page is a tab root + renderer. */
    class NativePageEntry(
        val meta: NativePageMeta,
        val tabLike: Boolean,
        val content: @Composable (
            onBack: (() -> Unit)?,
            openPage: (pageId: String, query: String) -> Unit,
            query: String,
        ) -> Unit,
    )

    fun knows(pageId: String): Boolean = all.containsKey(pageId)

    fun entryFor(pageId: String): NativePageEntry? = all[pageId]

    fun metaFor(pageId: String): NativePageMeta? = all[pageId]?.meta

    /** Bottom-bar highlight hint; null when the page has no tab preference. */
    fun tabHintFor(pageId: String): String? =
        all[pageId]?.meta?.tabHint?.takeIf { it.isNotBlank() }

    fun tabLike(pageId: String): Boolean = all[pageId]?.tabLike ?: false

    private fun entry(
        meta: NativePageMeta,
        tabLike: Boolean = false,
        content: @Composable (
            onBack: (() -> Unit)?,
            openPage: (pageId: String, query: String) -> Unit,
            query: String,
        ) -> Unit,
    ): NativePageEntry = NativePageEntry(meta, tabLike, content)

    /**
     * The registry itself. Hand-written cores (home/cart/orders/deals/search/
     * categories/profile/notifications/wishlist) + one generated screen per
     * remaining pageId. Auth suite pageIds (welcome/login/register-/otp/…)
     * and product-detail resolve through RouteOwnership's dedicated rows
     * BEFORE this table — they are parameterized native routes, not entries.
     */
    val all: Map<String, NativePageEntry> = mapOf(
        "about-store" to entry(AboutStorePageMeta) { onBack, openPage, query -> AboutStoreScreen(onBack = onBack, openPage = openPage, query = query) },
        "about-us" to entry(AboutUsPageMeta) { onBack, openPage, query -> AboutUsScreen(onBack = onBack, openPage = openPage, query = query) },
        "account-dashboard" to entry(AccountDashboardPageMeta) { onBack, openPage, query -> AccountDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "account-overview" to entry(AccountOverviewPageMeta) { onBack, openPage, query -> AccountOverviewScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "account-recovery" row REMOVED — bullet stub;
        // WebScreen → the SPA's real account recovery page.
        "account-settings" to entry(AccountSettingsPageMeta) { onBack, openPage, query -> AccountSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "account-suspended" to entry(AccountSuspendedPageMeta) { onBack, openPage, query -> AccountSuspendedScreen(onBack = onBack, openPage = openPage, query = query) },
        "account-verification-badge" to entry(AccountVerificationBadgePageMeta) { onBack, openPage, query -> AccountVerificationBadgeScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-address" to entry(AddAddressPageMeta) { onBack, openPage, query -> AddAddressScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-bank-account" to entry(AddBankAccountPageMeta) { onBack, openPage, query -> AddBankAccountScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-card" to entry(AddCardPageMeta) { onBack, openPage, query -> AddCardScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-listing" to entry(AddListingPageMeta) { onBack, openPage, query -> AddListingScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-money" to entry(AddMoneyPageMeta) { onBack, openPage, query -> AddMoneyScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-payment-method" to entry(AddPaymentMethodPageMeta) { onBack, openPage, query -> AddPaymentMethodScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-product" to entry(AddProductPageMeta) { onBack, openPage, query -> AddProductScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-to-cart-confirm" to entry(AddToCartConfirmPageMeta) { onBack, openPage, query -> AddToCartConfirmScreen(onBack = onBack, openPage = openPage, query = query) },
        "add-to-cart-confirmation" to entry(AddToCartConfirmationPageMeta) { onBack, openPage, query -> AddToCartConfirmationScreen(onBack = onBack, openPage = openPage, query = query) },
        "address-book" to entry(AddressBookPageMeta) { onBack, openPage, query -> AddressBookScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin" to entry(AdminPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.admin.AdminDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-" to entry(AdminPageMeta2) { onBack, openPage, query -> com.zylod.wholesale.ui.admin.AdminDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-analytics" to entry(AdminAnalyticsPageMeta) { onBack, openPage, query -> AdminAnalyticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-audit-logs" to entry(AdminAuditLogsPageMeta) { onBack, openPage, query -> AdminAuditLogsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-categories" to entry(AdminCategoriesPageMeta) { onBack, openPage, query -> AdminCategoriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-complaints" to entry(AdminComplaintsPageMeta) { onBack, openPage, query -> AdminComplaintsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-content" to entry(AdminContentPageMeta) { onBack, openPage, query -> AdminContentScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-dashboard" to entry(AdminDashboardPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.admin.AdminDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-deliveries" to entry(AdminDeliveriesPageMeta) { onBack, openPage, query -> AdminDeliveriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-inspections" to entry(AdminInspectionsPageMeta) { onBack, openPage, query -> AdminInspectionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-inventory" to entry(AdminInventoryPageMeta) { onBack, openPage, query -> AdminInventoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-moderation" to entry(AdminModerationPageMeta) { onBack, openPage, query -> AdminModerationScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-orders" to entry(AdminOrdersPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.admin.AdminOrdersScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-payments" to entry(AdminPaymentsPageMeta) { onBack, openPage, query -> AdminPaymentsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-products" to entry(AdminProductsPageMeta) { onBack, openPage, query -> AdminProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-profile" to entry(AdminProfilePageMeta) { onBack, openPage, query -> AdminProfileScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-reports" to entry(AdminReportsPageMeta) { onBack, openPage, query -> AdminReportsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-returns" to entry(AdminReturnsPageMeta) { onBack, openPage, query -> AdminReturnsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-rfq" to entry(AdminRfqPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.admin.AdminRfqScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-settings" to entry(AdminSettingsPageMeta) { onBack, openPage, query -> AdminSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-shipping" to entry(AdminShippingPageMeta) { onBack, openPage, query -> AdminShippingScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-suppliers" to entry(AdminSuppliersPageMeta) { onBack, openPage, query -> AdminSuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-support-tickets" to entry(AdminSupportTicketsPageMeta) { onBack, openPage, query -> AdminSupportTicketsScreen(onBack = onBack, openPage = openPage, query = query) },
        "admin-users" to entry(AdminUsersPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.admin.AdminUsersScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "advanced-search" row REMOVED — bullet stub;
        // WebScreen → the SPA's real advanced-search page.
        "affiliate-dashboard" to entry(AffiliateDashboardPageMeta) { onBack, openPage, query -> AffiliateDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "affiliate-program" to entry(AffiliateProgramPageMeta) { onBack, openPage, query -> AffiliateProgramScreen(onBack = onBack, openPage = openPage, query = query) },
        "agriculture-food" to entry(AgricultureFoodPageMeta) { onBack, openPage, query -> AgricultureFoodScreen(onBack = onBack, openPage = openPage, query = query) },
        "ai-assistant" to entry(AiAssistantPageMeta) { onBack, openPage, query -> AiAssistantScreen(onBack = onBack, openPage = openPage, query = query) },
        // t277-1c: the orders-family ids now route to the TYPED orders screen
        // (real GET api/orders/my-orders list) instead of curated stubs —
        // checkout/checkout-success/track-order all openPage("orders") after
        // placing an order and used to land on marketing bullets.
        "all-orders" to entry(AllOrdersPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "all-products" to entry(AllProductsPageMeta) { onBack, openPage, query -> AllProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "all-reviews" to entry(AllReviewsPageMeta) { onBack, openPage, query -> AllReviewsScreen(onBack = onBack, openPage = openPage, query = query) },
        "analytics-dashboard" to entry(AnalyticsDashboardPageMeta) { onBack, openPage, query -> AnalyticsDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "annual-report" to entry(AnnualReportPageMeta) { onBack, openPage, query -> AnnualReportScreen(onBack = onBack, openPage = openPage, query = query) },
        "apk-download" to entry(ApkDownloadPageMeta) { onBack, openPage, query -> ApkDownloadScreen(onBack = onBack, openPage = openPage, query = query) },
        "app-general-settings" to entry(AppGeneralSettingsPageMeta) { onBack, openPage, query -> AppGeneralSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "app-language-settings" to entry(AppLanguageSettingsPageMeta) { onBack, openPage, query -> AppLanguageSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "app-network-settings" to entry(AppNetworkSettingsPageMeta) { onBack, openPage, query -> AppNetworkSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "app-security-settings" to entry(AppSecuritySettingsPageMeta) { onBack, openPage, query -> AppSecuritySettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "app-settings" to entry(AppSettingsPageMeta) { onBack, openPage, query -> AppSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "app-update" to entry(AppUpdatePageMeta) { onBack, openPage, query -> AppUpdateScreen(onBack = onBack, openPage = openPage, query = query) },
        "apply-credits" to entry(ApplyCreditsPageMeta) { onBack, openPage, query -> ApplyCreditsScreen(onBack = onBack, openPage = openPage, query = query) },
        "approved-suppliers" to entry(ApprovedSuppliersPageMeta) { onBack, openPage, query -> ApprovedSuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        "arbitration-guide" to entry(ArbitrationGuidePageMeta) { onBack, openPage, query -> ArbitrationGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "auction-page" to entry(AuctionPagePageMeta) { onBack, openPage, query -> AuctionPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "auth-callback" to entry(AuthCallbackPageMeta) { onBack, openPage, query -> AuthCallbackScreen(onBack = onBack, openPage = openPage, query = query) },
        "automotive" to entry(AutomotivePageMeta) { onBack, openPage, query -> AutomotiveScreen(onBack = onBack, openPage = openPage, query = query) },
        "b2b-services" to entry(B2bServicesPageMeta) { onBack, openPage, query -> B2bServicesScreen(onBack = onBack, openPage = openPage, query = query) },
        "back-in-stock-alerts" to entry(BackInStockAlertsPageMeta) { onBack, openPage, query -> BackInStockAlertsScreen(onBack = onBack, openPage = openPage, query = query) },
        "back-in-stock-detail" to entry(BackInStockDetailPageMeta) { onBack, openPage, query -> BackInStockDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "backup-codes" to entry(BackupCodesPageMeta) { onBack, openPage, query -> BackupCodesScreen(onBack = onBack, openPage = openPage, query = query) },
        "balance" to entry(BalancePageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "balance-overview" row REMOVED — bullet stub;
        // WebScreen → the SPA's real balance overview page.
        "bank" to entry(BankPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "bank-accounts" to entry(BankAccountsPageMeta) { onBack, openPage, query -> BankAccountsScreen(onBack = onBack, openPage = openPage, query = query) },
        "barcode-result" to entry(BarcodeResultPageMeta) { onBack, openPage, query -> BarcodeResultScreen(onBack = onBack, openPage = openPage, query = query) },
        "barcode-scanner" to entry(BarcodeScannerPageMeta) { onBack, openPage, query -> BarcodeScannerScreen(onBack = onBack, openPage = openPage, query = query) },
        "beauty-personal-care" to entry(BeautyPersonalCarePageMeta) { onBack, openPage, query -> BeautyPersonalCareScreen(onBack = onBack, openPage = openPage, query = query) },
        "become-a-seller" to entry(BecomeASellerPageMeta) { onBack, openPage, query -> BecomeASellerScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "best-sellers" row REMOVED — bullet stub; WebScreen →
        // the SPA's generic deals page (DEAL_IDS parity).
        "bid-history" to entry(BidHistoryPageMeta) { onBack, openPage, query -> BidHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "billing" to entry(BillingPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "blog" to entry(BlogPageMeta) { onBack, openPage, query -> BlogScreen(onBack = onBack, openPage = openPage, query = query) },
        "blog-post" to entry(BlogPostPageMeta) { onBack, openPage, query -> BlogPostScreen(onBack = onBack, openPage = openPage, query = query) },
        "books-stationery" to entry(BooksStationeryPageMeta) { onBack, openPage, query -> BooksStationeryScreen(onBack = onBack, openPage = openPage, query = query) },
        "brand-showcase" to entry(BrandShowcasePageMeta) { onBack, openPage, query -> BrandShowcaseScreen(onBack = onBack, openPage = openPage, query = query) },
        "broken-link-report" to entry(BrokenLinkReportPageMeta) { onBack, openPage, query -> BrokenLinkReportScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the browse alias renders the live AllProductsScreen catalog grid
        // (the web's browse page is a product-grid page; the stub rendered
        // curated bullets).
        "browse" to entry(BrowsePageMeta) { onBack, openPage, query -> AllProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: browsing-history lands on the typed RecentlyViewedScreen —
        // the web maps browsing-history onto recently-viewed-page too
        // (chunk-misc.ts:176); the old row was a curated-bullets stub.
        "browsing-history" to entry(RecentlyViewedTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.RecentlyViewedScreen(onBack = onBack, openPage = openPage) },
        "bulk-add-to-cart" to entry(BulkAddToCartPageMeta) { onBack, openPage, query -> BulkAddToCartScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-discounts" to entry(BulkDiscountsPageMeta) { onBack, openPage, query -> BulkDiscountsScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-enquiry" to entry(BulkEnquiryPageMeta) { onBack, openPage, query -> BulkEnquiryScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-order" to entry(BulkOrderPageMeta) { onBack, openPage, query -> BulkOrderScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-order-form" to entry(BulkOrderFormPageMeta) { onBack, openPage, query -> BulkOrderFormScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-price-update" to entry(BulkPriceUpdatePageMeta) { onBack, openPage, query -> BulkPriceUpdateScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-pricing" to entry(BulkPricingPageMeta) { onBack, openPage, query -> BulkPricingScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-pricing-guide" to entry(BulkPricingGuidePageMeta) { onBack, openPage, query -> BulkPricingGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-upload-history" to entry(BulkUploadHistoryPageMeta) { onBack, openPage, query -> BulkUploadHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-upload-products" to entry(BulkUploadProductsPageMeta) { onBack, openPage, query -> BulkUploadProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "bulk-upload-template" to entry(BulkUploadTemplatePageMeta) { onBack, openPage, query -> BulkUploadTemplateScreen(onBack = onBack, openPage = openPage, query = query) },
        "business-directory" to entry(BusinessDirectoryPageMeta) { onBack, openPage, query -> BusinessDirectoryScreen(onBack = onBack, openPage = openPage, query = query) },
        // t277-1c P0: the "buy-now" row REMOVED — it rendered a curated marketing
        // stub that dropped productId/quantity entirely (the PDP Buy Now button
        // landed on marketing bullets). The id now falls through to WebScreen →
        // the SPA's REAL buy-now flow (chunk-cart.ts:34, reads productId +
        // quantity from the page params).
        "buyer" to entry(BuyerPageMeta) { onBack, openPage, query -> BuyerDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the buyer-/seller- alias rows render the typed dashboards like
        // their canonical ids (the web's getGenericType prefix branches do the same).
        "buyer-" to entry(BuyerPageMeta2) { onBack, openPage, query -> BuyerDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-complaints" to entry(BuyerComplaintsPageMeta) { onBack, openPage, query -> BuyerComplaintsScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-credit" to entry(BuyerCreditPageMeta) { onBack, openPage, query -> BuyerCreditScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-dashboard" to entry(BuyerDashboardPageMeta) { onBack, openPage, query -> BuyerDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-favorites" to entry(BuyerFavoritesPageMeta) { onBack, openPage, query -> BuyerFavoritesScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-insights" to entry(BuyerInsightsPageMeta) { onBack, openPage, query -> BuyerInsightsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "buyer-profile" row REMOVED — bullet stub; the REAL
        // buyer identity editing lives in the typed edit-profile screen;
        // WebScreen → the SPA's page.
        "buyer-protection" to entry(BuyerProtectionPageMeta) { onBack, openPage, query -> BuyerProtectionScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-protection-policy" to entry(BuyerProtectionPolicyPageMeta) { onBack, openPage, query -> BuyerProtectionPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-queries" to entry(BuyerQueriesPageMeta) { onBack, openPage, query -> BuyerQueriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-returns" to entry(BuyerReturnsPageMeta) { onBack, openPage, query -> BuyerReturnsScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-rewards" to entry(BuyerRewardsPageMeta) { onBack, openPage, query -> BuyerRewardsScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-settings" to entry(BuyerSettingsPageMeta) { onBack, openPage, query -> BuyerSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "buyer-terms" to entry(BuyerTermsPageMeta) { onBack, openPage, query -> BuyerTermsScreen(onBack = onBack, openPage = openPage, query = query) },
        "cache-settings" to entry(CacheSettingsPageMeta) { onBack, openPage, query -> CacheSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "cache-stats" to entry(CacheStatsPageMeta) { onBack, openPage, query -> CacheStatsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t304 RESTORES the removed row on the typed surface —
        // ui/orderdetail/CancelOrderScreen (GET api/orders/[id] + POST cancel
        // with the real selected shipment ids), WebView hop retired.
        "cancel-order" to entry(CancelOrderPageMeta) { onBack, openPage, query -> CancelOrderScreen(onBack = onBack, openPage = openPage, query = query) },
        "card" to entry(CardPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "career-benefits" to entry(CareerBenefitsPageMeta) { onBack, openPage, query -> CareerBenefitsScreen(onBack = onBack, openPage = openPage, query = query) },
        "career-culture" to entry(CareerCulturePageMeta) { onBack, openPage, query -> CareerCultureScreen(onBack = onBack, openPage = openPage, query = query) },
        "career-internships" to entry(CareerInternshipsPageMeta) { onBack, openPage, query -> CareerInternshipsScreen(onBack = onBack, openPage = openPage, query = query) },
        "career-life" to entry(CareerLifePageMeta) { onBack, openPage, query -> CareerLifeScreen(onBack = onBack, openPage = openPage, query = query) },
        "career-page" to entry(CareerPagePageMeta) { onBack, openPage, query -> CareerPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "careers" to entry(CareersPageMeta) { onBack, openPage, query -> CareersScreen(onBack = onBack, openPage = openPage, query = query) },
        "careers-page" to entry(CareersPagePageMeta) { onBack, openPage, query -> CareersPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "catalog-management" to entry(CatalogManagementPageMeta) { onBack, openPage, query -> CatalogManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "category" to entry(CategoryPageMeta) { onBack, openPage, query -> CategoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "category-list" to entry(CategoryListPageMeta) { onBack, openPage, query -> CategoryListScreen(onBack = onBack, openPage = openPage, query = query) },
        "category-navigation" to entry(CategoryNavigationPageMeta) { onBack, openPage, query -> CategoryNavigationScreen(onBack = onBack, openPage = openPage, query = query) },
        "category-products" to entry(CategoryProductsPageMeta) { onBack, openPage, query -> CategoryProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "category-products-detail" to entry(CategoryProductsDetailPageMeta) { onBack, openPage, query -> CategoryProductsDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "category-tree" to entry(CategoryTreePageMeta) { onBack, openPage, query -> CategoryTreeScreen(onBack = onBack, openPage = openPage, query = query) },
        "chat-detail" to entry(ChatDetailPageMeta) { onBack, openPage, query -> ChatDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "chat-list" to entry(ChatListPageMeta) { onBack, openPage, query -> ChatListScreen(onBack = onBack, openPage = openPage, query = query) },
        "chat-support" to entry(ChatSupportPageMeta) { onBack, openPage, query -> ChatSupportScreen(onBack = onBack, openPage = openPage, query = query) },
        "chatbot" to entry(ChatbotPageMeta) { onBack, openPage, query -> ChatbotScreen(onBack = onBack, openPage = openPage, query = query) },
        "checkin-streak" to entry(CheckinStreakPageMeta) { onBack, openPage, query -> CheckinStreakScreen(onBack = onBack, openPage = openPage, query = query) },
        "checkout" to entry(CheckoutPageMeta) { onBack, openPage, query -> CheckoutScreen(onBack = onBack, openPage = openPage, query = query) },
        "checkout-page" to entry(CheckoutPagePageMeta) { onBack, openPage, query -> CheckoutPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "checkout-success" to entry(CheckoutSuccessPageMeta) { onBack, openPage, query -> CheckoutSuccessScreen(onBack = onBack, openPage = openPage, query = query) },
        "clear-cache" to entry(ClearCachePageMeta) { onBack, openPage, query -> ClearCacheScreen(onBack = onBack, openPage = openPage, query = query) },
        "clear-data" to entry(ClearDataPageMeta) { onBack, openPage, query -> ClearDataScreen(onBack = onBack, openPage = openPage, query = query) },
        "clear-storage" to entry(ClearStoragePageMeta) { onBack, openPage, query -> ClearStorageScreen(onBack = onBack, openPage = openPage, query = query) },
        "clearance" to entry(ClearancePageMeta) { onBack, openPage, query -> ClearanceScreen(onBack = onBack, openPage = openPage, query = query) },
        "clearance-sale" to entry(ClearanceSalePageMeta) { onBack, openPage, query -> ClearanceSaleScreen(onBack = onBack, openPage = openPage, query = query) },
        "collection-detail" to entry(CollectionDetailPageMeta) { onBack, openPage, query -> CollectionDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "collection-shared" to entry(CollectionSharedPageMeta) { onBack, openPage, query -> CollectionSharedScreen(onBack = onBack, openPage = openPage, query = query) },
        "collections" to entry(CollectionsPageMeta) { onBack, openPage, query -> CollectionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "commission" to entry(CommissionPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "commission-history" row REMOVED — bullet stub;
        // WebScreen → the SPA's real commission history.
        "community-guidelines" to entry(CommunityGuidelinesPageMeta) { onBack, openPage, query -> CommunityGuidelinesScreen(onBack = onBack, openPage = openPage, query = query) },
        "company-milestones" to entry(CompanyMilestonesPageMeta) { onBack, openPage, query -> CompanyMilestonesScreen(onBack = onBack, openPage = openPage, query = query) },
        "company-values" to entry(CompanyValuesPageMeta) { onBack, openPage, query -> CompanyValuesScreen(onBack = onBack, openPage = openPage, query = query) },
        "compare" to entry(ComparePageMeta) { onBack, openPage, query -> CompareScreen(onBack = onBack, openPage = openPage, query = query) },
        "compare-products" to entry(CompareProductsPageMeta) { onBack, openPage, query -> CompareProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "compliance" to entry(CompliancePageMeta) { onBack, openPage, query -> ComplianceScreen(onBack = onBack, openPage = openPage, query = query) },
        "compliance-center" to entry(ComplianceCenterPageMeta) { onBack, openPage, query -> ComplianceCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "construction" to entry(ConstructionPageMeta) { onBack, openPage, query -> ConstructionScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "contact"/"contact-us" — the curated stubs shadowed the TYPED
        // ui/support ContactScreen (support contacts + message submit); the
        // fully-qualified call lands on it directly (wildcard import must not win).
        "contact" to entry(ContactPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.ContactScreen(pageId = "contact", onBack = onBack, openPage = openPage, query = query) },
        "contact-page" to entry(ContactPagePageMeta) { onBack, openPage, query -> ContactPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "contact-us" to entry(ContactUsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.ContactScreen(pageId = "contact-us", onBack = onBack, openPage = openPage, query = query) },
        "contract-management" to entry(ContractManagementPageMeta) { onBack, openPage, query -> ContractManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "cookie-faq" to entry(CookieFaqPageMeta) { onBack, openPage, query -> CookieFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "cookie-policy" to entry(CookiePolicyPageMeta) { onBack, openPage, query -> CookiePolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "cookie-preferences" to entry(CookiePreferencesPageMeta) { onBack, openPage, query -> CookiePreferencesScreen(onBack = onBack, openPage = openPage, query = query) },
        "cookies" to entry(CookiesPageMeta) { onBack, openPage, query -> CookiesScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "coupon-detail" row REMOVED — bullet stub; WebScreen →
        // the SPA's real coupon detail page.
        // t281 5-b removed the "coupon-promo" row (its stub was bullets;
        // WebScreen → the SPA's real coupon promo page). t300 RESTORES it on
        // the typed surface — ui/coupons/CouponPromoScreen IS the real
        // coupon-promo page (typed-code box POST api/coupons/claim { code } +
        // the GET api/coupons?limit=30 campaign rail), so the WebView hop is
        // retired again (t246 zero-WebView contract).
        "coupon-promo" to entry(CouponPromoPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.coupons.CouponPromoScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "coupons" — the curated stub shadowed the TYPED ui/coupons
        // CouponsScreen (GET api/coupons, the same screen "my-coupons" serves).
        "coupons" to entry(CouponsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.coupons.CouponsScreen(onBack = onBack, openPage = openPage, query = query) },
        "coupons-offers" to entry(CouponsOffersPageMeta) { onBack, openPage, query -> CouponsOffersScreen(onBack = onBack, openPage = openPage, query = query) },
        "crash-report" to entry(CrashReportPageMeta) { onBack, openPage, query -> CrashReportScreen(onBack = onBack, openPage = openPage, query = query) },
        "create-account" to entry(CreateAccountPageMeta) { onBack, openPage, query -> CreateAccountScreen(onBack = onBack, openPage = openPage, query = query) },
        "create-collection" to entry(CreateCollectionPageMeta) { onBack, openPage, query -> CreateCollectionScreen(onBack = onBack, openPage = openPage, query = query) },
        "create-promotion" to entry(CreatePromotionPageMeta) { onBack, openPage, query -> CreatePromotionScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "create-ticket" row now delegates to the TYPED
        // SupportCenterScreen (the submit-ticket precedent — its dialog IS the
        // real POST api/support/tickets form).
        "create-ticket" to entry(CreateTicketPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.SupportCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "credit" to entry(CreditPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "credit-debit-cards" to entry(CreditDebitCardsPageMeta) { onBack, openPage, query -> CreditDebitCardsScreen(onBack = onBack, openPage = openPage, query = query) },
        "credit-limit" to entry(CreditLimitPageMeta) { onBack, openPage, query -> CreditLimitScreen(onBack = onBack, openPage = openPage, query = query) },
        "credit-score" to entry(CreditScorePageMeta) { onBack, openPage, query -> CreditScoreScreen(onBack = onBack, openPage = openPage, query = query) },
        "credit-terms" to entry(CreditTermsPageMeta) { onBack, openPage, query -> CreditTermsScreen(onBack = onBack, openPage = openPage, query = query) },
        "crop-image" to entry(CropImagePageMeta) { onBack, openPage, query -> CropImageScreen(onBack = onBack, openPage = openPage, query = query) },
        "cross-border" to entry(CrossBorderPageMeta) { onBack, openPage, query -> CrossBorderScreen(onBack = onBack, openPage = openPage, query = query) },
        "crystal-clear" to entry(CrystalClearPageMeta) { onBack, openPage, query -> CrystalClearScreen(onBack = onBack, openPage = openPage, query = query) },
        "currency-settings" to entry(CurrencySettingsPageMeta) { onBack, openPage, query -> CurrencySettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "custom-orders" to entry(CustomOrdersPageMeta) { onBack, openPage, query -> CustomOrdersScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the curated stub shadowed the TYPED CustomerQueriesScreen (ui/complaints,
        // live GET api/queries) — fully-qualified call, t281 row pattern.
        "customer-queries" to entry(CustomerQueriesPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.complaints.CustomerQueriesScreen(pageId = "customer-queries", onBack = onBack, openPage = openPage, query = query) },
        "customer-query-detail" to entry(CustomerQueryDetailPageMeta) { onBack, openPage, query -> CustomerQueryDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "customer-rfq-inbox" row REMOVED — bullet stub;
        // WebScreen → the SPA's real RFQ inbox.
        "customer-support" to entry(CustomerSupportPageMeta) { onBack, openPage, query -> CustomerSupportScreen(onBack = onBack, openPage = openPage, query = query) },
        "customs-clearance" to entry(CustomsClearancePageMeta) { onBack, openPage, query -> CustomsClearanceScreen(onBack = onBack, openPage = openPage, query = query) },
        "daily-checkin" to entry(DailyCheckinPageMeta) { onBack, openPage, query -> DailyCheckinScreen(onBack = onBack, openPage = openPage, query = query) },
        "dashboard" to entry(DashboardPageMeta) { onBack, openPage, query -> DashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "dashboard-overview" to entry(DashboardOverviewPageMeta) { onBack, openPage, query -> DashboardOverviewScreen(onBack = onBack, openPage = openPage, query = query) },
        "data-collection" to entry(DataCollectionPageMeta) { onBack, openPage, query -> DataCollectionScreen(onBack = onBack, openPage = openPage, query = query) },
        "data-deletion" to entry(DataDeletionPageMeta) { onBack, openPage, query -> DataDeletionScreen(onBack = onBack, openPage = openPage, query = query) },
        "data-rights" to entry(DataRightsPageMeta) { onBack, openPage, query -> DataRightsScreen(onBack = onBack, openPage = openPage, query = query) },
        "data-sync" to entry(DataSyncPageMeta) { onBack, openPage, query -> DataSyncScreen(onBack = onBack, openPage = openPage, query = query) },
        "deep-link-handler" to entry(DeepLinkHandlerPageMeta) { onBack, openPage, query -> DeepLinkHandlerScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on the typed surface —
        // ui/account/DeleteAccountScreen (GET/DELETE api/profile/account +
        // SessionManager.clear on success), WebView hop retired.
        "delete-account" to entry(DeleteAccountPageMeta) { onBack, openPage, query -> DeleteAccountScreen(onBack = onBack, openPage = openPage) },
        "delivery-chat" to entry(DeliveryChatPageMeta) { onBack, openPage, query -> DeliveryChatScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "delivery-confirmation" row REMOVED — bullet stub;
        // WebScreen → the SPA's real delivery confirmation page.
        // t281 5-b: "delivery-method" — the curated stub shadowed the TYPED
        // ui/logistics DeliveryMethodsScreen (GET api/delivery-methods) — the
        // screen AddressBookScreen.onContinue opens mid-checkout.
        "delivery-method" to entry(DeliveryMethodPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.logistics.DeliveryMethodsScreen(pageId = "delivery-method", onBack = onBack, openPage = openPage, query = query) },
        "delivery-options" to entry(DeliveryOptionsPageMeta) { onBack, openPage, query -> DeliveryOptionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "delivery-partner-chat" to entry(DeliveryPartnerChatPageMeta) { onBack, openPage, query -> DeliveryPartnerChatScreen(onBack = onBack, openPage = openPage, query = query) },
        "delivery-photo-proof" to entry(DeliveryPhotoProofPageMeta) { onBack, openPage, query -> DeliveryPhotoProofScreen(onBack = onBack, openPage = openPage, query = query) },
        "delivery-policy" to entry(DeliveryPolicyPageMeta) { onBack, openPage, query -> DeliveryPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "delivery-proof" row REMOVED — bullet stub;
        // WebScreen → the SPA's real delivery proof page.
        "delivery-tracking-alerts" to entry(DeliveryTrackingAlertsPageMeta) { onBack, openPage, query -> DeliveryTrackingAlertsScreen(onBack = onBack, openPage = openPage, query = query) },
        "delivery-update-detail" to entry(DeliveryUpdateDetailPageMeta) { onBack, openPage, query -> DeliveryUpdateDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "delivery-updates" to entry(DeliveryUpdatesPageMeta) { onBack, openPage, query -> DeliveryUpdatesScreen(onBack = onBack, openPage = openPage, query = query) },
        "department-store" to entry(DepartmentStorePageMeta) { onBack, openPage, query -> DepartmentStoreScreen(onBack = onBack, openPage = openPage, query = query) },
        "digital-products" to entry(DigitalProductsPageMeta) { onBack, openPage, query -> DigitalProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "discount-center" to entry(DiscountCenterPageMeta) { onBack, openPage, query -> DiscountCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "discover" to entry(DiscoverPageMeta) { onBack, openPage, query -> DiscoverScreen(onBack = onBack, openPage = openPage, query = query) },
        "display-settings" to entry(DisplaySettingsPageMeta) { onBack, openPage, query -> DisplaySettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "dispute-center" to entry(DisputeCenterPageMeta) { onBack, openPage, query -> DisputeCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "dispute-detail" to entry(DisputeDetailPageMeta) { onBack, openPage, query -> DisputeDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "dispute-guide" to entry(DisputeGuidePageMeta) { onBack, openPage, query -> DisputeGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "dispute-resolution" to entry(DisputeResolutionPageMeta) { onBack, openPage, query -> DisputeResolutionScreen(onBack = onBack, openPage = openPage, query = query) },
        "dispute-resolution-guide" to entry(DisputeResolutionGuidePageMeta) { onBack, openPage, query -> DisputeResolutionGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "disputes-page" to entry(DisputesPagePageMeta) { onBack, openPage, query -> DisputesPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "dmca-faq" to entry(DmcaFaqPageMeta) { onBack, openPage, query -> DmcaFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "dmca-policy" to entry(DmcaPolicyPageMeta) { onBack, openPage, query -> DmcaPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "dmca-submit" to entry(DmcaSubmitPageMeta) { onBack, openPage, query -> DmcaSubmitScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "docs"/"docs-browser"/"documentation" — the curated stubs
        // shadowed the TYPED ui/support DocsScreen (GET api/policies docs).
        "docs" to entry(DocsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.DocsScreen(pageId = "docs", onBack = onBack, openPage = openPage, query = query) },
        "docs-browser" to entry(DocsBrowserPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.DocsScreen(pageId = "docs-browser", onBack = onBack, openPage = openPage, query = query) },
        "docs-page" to entry(DocsPagePageMeta) { onBack, openPage, query -> DocsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "docs-search" to entry(DocsSearchPageMeta) { onBack, openPage, query -> DocsSearchScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "docs-search-results" row REMOVED — HelpCenterScreen's
        // search hop (query=<terms>) landed on bullets with the query dropped.
        // WebScreen → the SPA's real docs search (reads query).
        "documentation" to entry(DocumentationPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.DocsScreen(pageId = "documentation", onBack = onBack, openPage = openPage, query = query) },
        "domestic-shipping" to entry(DomesticShippingPageMeta) { onBack, openPage, query -> DomesticShippingScreen(onBack = onBack, openPage = openPage, query = query) },
        "download-app" to entry(DownloadAppPageMeta) { onBack, openPage, query -> DownloadAppScreen(onBack = onBack, openPage = openPage, query = query) },
        "draft-orders" to entry(DraftOrdersPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        // t281 5-b removed the "earn-coupons" row (its stub was bullets;
        // WebScreen → the SPA's real earn-coupons page). t300 RESTORES it on
        // the typed surface — ui/coupons/EarnCouponsScreen IS the real Task
        // 111 reward rail (GET api/coupons/earn with the server's claimed
        // flag + proof progress, POST { taskId } claims), so the WebView hop
        // is retired again (t246 zero-WebView contract).
        "earn-coupons" to entry(EarnCouponsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.coupons.EarnCouponsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the earnings fragment renders the typed wallet hub (the web's
        // generic finance page serves this id with the real wallet experience).
        "earnings" to entry(EarningsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "earnings-dashboard" row REMOVED — bullet stub;
        // WebScreen → the SPA's real earnings dashboard.
        "eco-friendly-products" to entry(EcoFriendlyProductsPageMeta) { onBack, openPage, query -> EcoFriendlyProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: the "edit-address" row is BACK on the typed surface — the
        // AddAddressViewModel edit-mode (PUT/DELETE api/addresses/{id} + the
        // AddressEditDraft prefill) was fully built but unreachable after
        // t281 removed this row; deep links now open the typed editor.
        "edit-address" to entry(EditAddressPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.returns.AddAddressScreen(pageId = "edit-address", onBack = onBack, openPage = openPage, query = query) },
        "edit-collection" to entry(EditCollectionPageMeta) { onBack, openPage, query -> EditCollectionScreen(onBack = onBack, openPage = openPage, query = query) },
        "edit-product" to entry(EditProductPageMeta) { onBack, openPage, query -> EditProductScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: edit-profile now renders the TYPED EditProfileScreen (ui/profile,
        // real PATCH api/profile/me) in its GENERAL focus; business-profile uses
        // the same screen's BUSINESS focus (the web's two pages, one Kotlin rail).
        "edit-profile" to entry(EditProfilePageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.profile.EditProfileScreen(focus = com.zylod.wholesale.ui.profile.EditProfileFocus.GENERAL, onBack = onBack, openPage = openPage) },
        "business-profile" to entry(BusinessProfilePageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.profile.EditProfileScreen(focus = com.zylod.wholesale.ui.profile.EditProfileFocus.BUSINESS, onBack = onBack, openPage = openPage) },
        "electronics" to entry(ElectronicsPageMeta) { onBack, openPage, query -> ElectronicsScreen(onBack = onBack, openPage = openPage, query = query) },
        "email-preferences" to entry(EmailPreferencesPageMeta) { onBack, openPage, query -> EmailPreferencesScreen(onBack = onBack, openPage = openPage, query = query) },
        "email-verification" to entry(EmailVerificationPageMeta) { onBack, openPage, query -> EmailVerificationScreen(onBack = onBack, openPage = openPage, query = query) },
        "emergency-support" to entry(EmergencySupportPageMeta) { onBack, openPage, query -> EmergencySupportScreen(onBack = onBack, openPage = openPage, query = query) },
        "enterprise" to entry(EnterprisePageMeta) { onBack, openPage, query -> EnterpriseScreen(onBack = onBack, openPage = openPage, query = query) },
        "error-404" to entry(Error404PageMeta) { onBack, openPage, query -> Error404Screen(onBack = onBack, openPage = openPage, query = query) },
        "error-500" to entry(Error500PageMeta) { onBack, openPage, query -> Error500Screen(onBack = onBack, openPage = openPage, query = query) },
        "error-boundary" to entry(ErrorBoundaryPageMeta) { onBack, openPage, query -> ErrorBoundaryScreen(onBack = onBack, openPage = openPage, query = query) },
        "escrow" to entry(EscrowPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "escrow-guide" to entry(EscrowGuidePageMeta) { onBack, openPage, query -> EscrowGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "escrow-protection-guide" to entry(EscrowProtectionGuidePageMeta) { onBack, openPage, query -> EscrowProtectionGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "events" to entry(EventsPageMeta) { onBack, openPage, query -> EventsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "exchange-request" row REMOVED — the post-order
        // exchange action rendered bullets; WebScreen → the SPA's real
        // exchange-request flow (typed ui/returns extension noted for later).
        "exclusive-deal" to entry(ExclusiveDealPageMeta) { onBack, openPage, query -> ExclusiveDealScreen(onBack = onBack, openPage = openPage, query = query) },
        "exclusive-deal-detail" to entry(ExclusiveDealDetailPageMeta) { onBack, openPage, query -> ExclusiveDealDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "exclusive-deals" to entry(ExclusiveDealsPageMeta) { onBack, openPage, query -> ExclusiveDealsScreen(onBack = onBack, openPage = openPage, query = query) },
        "factory-direct" to entry(FactoryDirectPageMeta) { onBack, openPage, query -> FactoryDirectScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "faq"/"faqs" — the curated stubs shadowed the TYPED
        // ui/support FaqScreen (GET api/support/faqs, category filter).
        "faq" to entry(FaqPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.FaqScreen(pageId = "faq", onBack = onBack, openPage = openPage, query = query) },
        "faq-page" to entry(FaqPagePageMeta) { onBack, openPage, query -> FaqPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "faqs" to entry(FaqsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.FaqScreen(pageId = "faqs", onBack = onBack, openPage = openPage, query = query) },
        "favorite-categories" to entry(FavoriteCategoriesPageMeta) { onBack, openPage, query -> FavoriteCategoriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "favorite-products" to entry(FavoriteProductsPageMeta) { onBack, openPage, query -> FavoriteProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "favorite-suppliers" to entry(FavoriteSuppliersPageMeta) { onBack, openPage, query -> FavoriteSuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        "featured-suppliers" to entry(FeaturedSuppliersPageMeta) { onBack, openPage, query -> FeaturedSuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "feedback"/"feedback-suggestions" — the curated stubs
        // shadowed the TYPED ui/support FeedbackScreen (faqs/articles +
        // POST api/support/feedback).
        "feedback" to entry(FeedbackPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.FeedbackScreen(pageId = "feedback", onBack = onBack, openPage = openPage, query = query) },
        "feedback-page" to entry(FeedbackPagePageMeta) { onBack, openPage, query -> FeedbackPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "feedback-suggestions" to entry(FeedbackSuggestionsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.FeedbackScreen(pageId = "feedback-suggestions", onBack = onBack, openPage = openPage, query = query) },
        "filter-sort" to entry(FilterSortPageMeta) { onBack, openPage, query -> FilterSortScreen(onBack = onBack, openPage = openPage, query = query) },
        "finance" to entry(FinancePageMeta) { onBack, openPage, query -> FinanceScreen(onBack = onBack, openPage = openPage, query = query) },
        "financial-filings" to entry(FinancialFilingsPageMeta) { onBack, openPage, query -> FinancialFilingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "flash-sale" to entry(FlashSalePageMeta) { onBack, openPage, query -> FlashSaleScreen(onBack = onBack, openPage = openPage, query = query) },
        "flash-sale-page" to entry(FlashSalePagePageMeta) { onBack, openPage, query -> FlashSalePageScreen(onBack = onBack, openPage = openPage, query = query) },
        "flash-sales" to entry(FlashSalesPageMeta) { onBack, openPage, query -> FlashSalesScreen(onBack = onBack, openPage = openPage, query = query) },
        "free-samples" to entry(FreeSamplesPageMeta) { onBack, openPage, query -> FreeSamplesScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "freight-tracking" row REMOVED — bullet stub;
        // WebScreen → the SPA's real freight tracking page.
        "frequently-bought" to entry(FrequentlyBoughtPageMeta) { onBack, openPage, query -> FrequentlyBoughtScreen(onBack = onBack, openPage = openPage, query = query) },
        "frequently-bought-together" to entry(FrequentlyBoughtTogetherPageMeta) { onBack, openPage, query -> FrequentlyBoughtTogetherScreen(onBack = onBack, openPage = openPage, query = query) },
        "fulfillment-center" to entry(FulfillmentCenterPageMeta) { onBack, openPage, query -> FulfillmentCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "function" to entry(FunctionPageMeta) { onBack, openPage, query -> FunctionScreen(onBack = onBack, openPage = openPage, query = query) },
        "furniture" to entry(FurniturePageMeta) { onBack, openPage, query -> FurnitureScreen(onBack = onBack, openPage = openPage, query = query) },
        "game-history" to entry(GameHistoryPageMeta) { onBack, openPage, query -> GameHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "garments" to entry(GarmentsPageMeta) { onBack, openPage, query -> GarmentsScreen(onBack = onBack, openPage = openPage, query = query) },
        "gdpr" to entry(GdprPageMeta) { onBack, openPage, query -> GdprScreen(onBack = onBack, openPage = openPage, query = query) },
        "general-settings" to entry(GeneralSettingsPageMeta) { onBack, openPage, query -> GeneralSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "gift-card" row REMOVED — bullet stub; WebScreen → the
        // SPA's real gift-card page.
        "gifts-crafts" to entry(GiftsCraftsPageMeta) { onBack, openPage, query -> GiftsCraftsScreen(onBack = onBack, openPage = openPage, query = query) },
        "go-live" to entry(GoLivePageMeta) { onBack, openPage, query -> GoLiveScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "group-buy" row REMOVED — bullet stub; WebScreen →
        // the SPA's generic deals page (DEAL_IDS parity).
        "group-buy-detail" to entry(GroupBuyDetailPageMeta) { onBack, openPage, query -> GroupBuyDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "guidelines" to entry(GuidelinesPageMeta) { onBack, openPage, query -> GuidelinesScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "help"/"help-center"/"support" — the curated stubs shadowed the
        // TYPED ui/support HelpCenterScreen (GET api/support/faqs + status +
        // public settings); help-center has FOUR live native entry points
        // (ZylodRoot onHelp, OrderDetail help, Complaints family).
        "help" to entry(HelpPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.HelpCenterScreen(pageId = "help", onBack = onBack, openPage = openPage, query = query) },
        "help-center" to entry(HelpCenterPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.HelpCenterScreen(pageId = "help-center", onBack = onBack, openPage = openPage, query = query) },
        "helpdesk" to entry(HelpdeskPageMeta) { onBack, openPage, query -> HelpdeskScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: history-page lands on the typed RecentlyViewedScreen — the
        // web maps history-page onto recently-viewed-page too
        // (chunk-misc.ts:235); the old row was a generic stub.
        "history-page" to entry(RecentlyViewedTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.RecentlyViewedScreen(onBack = onBack, openPage = openPage) },
        "home-garden" to entry(HomeGardenPageMeta) { onBack, openPage, query -> HomeGardenScreen(onBack = onBack, openPage = openPage, query = query) },
        "how-it-works" to entry(HowItWorksPageMeta) { onBack, openPage, query -> HowItWorksScreen(onBack = onBack, openPage = openPage, query = query) },
        "image-cache" to entry(ImageCachePageMeta) { onBack, openPage, query -> ImageCacheScreen(onBack = onBack, openPage = openPage, query = query) },
        "image-search" to entry(ImageSearchPageMeta) { onBack, openPage, query -> ImageSearchScreen(onBack = onBack, openPage = openPage, query = query) },
        "image-search-results" to entry(ImageSearchResultsPageMeta) { onBack, openPage, query -> ImageSearchResultsScreen(onBack = onBack, openPage = openPage, query = query) },
        "import-export-tracker" to entry(ImportExportTrackerPageMeta) { onBack, openPage, query -> ImportExportTrackerScreen(onBack = onBack, openPage = openPage, query = query) },
        "import-products" to entry(ImportProductsPageMeta) { onBack, openPage, query -> ImportProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "info" to entry(InfoPageMeta) { onBack, openPage, query -> InfoScreen(onBack = onBack, openPage = openPage, query = query) },
        "inquiry-page" to entry(InquiryPagePageMeta) { onBack, openPage, query -> InquiryPageScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "installment-payment" row REMOVED — bullet stub;
        // WebScreen → the SPA's real installment page.
        "instant-chat" to entry(InstantChatPageMeta) { onBack, openPage, query -> InstantChatScreen(onBack = onBack, openPage = openPage, query = query) },
        "international-shipping" to entry(InternationalShippingPageMeta) { onBack, openPage, query -> InternationalShippingScreen(onBack = onBack, openPage = openPage, query = query) },
        "inventory-alerts" to entry(InventoryAlertsPageMeta) { onBack, openPage, query -> InventoryAlertsScreen(onBack = onBack, openPage = openPage, query = query) },
        "inventory-audit-log" to entry(InventoryAuditLogPageMeta) { onBack, openPage, query -> InventoryAuditLogScreen(onBack = onBack, openPage = openPage, query = query) },
        "inventory-management" to entry(InventoryManagementPageMeta) { onBack, openPage, query -> InventoryManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "inventory-restock" to entry(InventoryRestockPageMeta) { onBack, openPage, query -> InventoryRestockScreen(onBack = onBack, openPage = openPage, query = query) },
        "inventory-warehouse-locations" to entry(InventoryWarehouseLocationsPageMeta) { onBack, openPage, query -> InventoryWarehouseLocationsScreen(onBack = onBack, openPage = openPage, query = query) },
        "investor-contact" to entry(InvestorContactPageMeta) { onBack, openPage, query -> InvestorContactScreen(onBack = onBack, openPage = openPage, query = query) },
        "investor-presentation" to entry(InvestorPresentationPageMeta) { onBack, openPage, query -> InvestorPresentationScreen(onBack = onBack, openPage = openPage, query = query) },
        "investor-relations" to entry(InvestorRelationsPageMeta) { onBack, openPage, query -> InvestorRelationsScreen(onBack = onBack, openPage = openPage, query = query) },
        "invoice" to entry(InvoicePageMeta) { onBack, openPage, query -> InvoiceScreen(onBack = onBack, openPage = openPage, query = query) },
        "invoice-management" to entry(InvoiceManagementPageMeta) { onBack, openPage, query -> InvoiceManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "issue-tracker" to entry(IssueTrackerPageMeta) { onBack, openPage, query -> IssueTrackerScreen(onBack = onBack, openPage = openPage, query = query) },
        "jewelry" to entry(JewelryPageMeta) { onBack, openPage, query -> JewelryScreen(onBack = onBack, openPage = openPage, query = query) },
        "job-apply" to entry(JobApplyPageMeta) { onBack, openPage, query -> JobApplyScreen(onBack = onBack, openPage = openPage, query = query) },
        // t306 RESTORES the removed row on the typed surface —
        // ui/careers/JobDetailScreen (GET api/careers/[id] through the existing
        // CareersInvestorApi), WebView hop retired.
        "job-detail" to entry(JobDetailPageMeta) { onBack, openPage, query -> JobDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "job-listings" to entry(JobListingsPageMeta) { onBack, openPage, query -> JobListingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "join-seller" to entry(JoinSellerPageMeta) { onBack, openPage, query -> JoinSellerScreen(onBack = onBack, openPage = openPage, query = query) },
        "kyc-guide" to entry(KycGuidePageMeta) { onBack, openPage, query -> KycGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on the typed surface —
        // ui/account/LanguageSettingsScreen (GET/PATCH api/profile/language +
        // device-local currency), WebView hop retired.
        "language-settings" to entry(LanguageSettingsPageMeta) { onBack, openPage, query -> LanguageSettingsScreen(onBack = onBack, openPage = openPage) },
        "leadership-team" to entry(LeadershipTeamPageMeta) { onBack, openPage, query -> LeadershipTeamScreen(onBack = onBack, openPage = openPage, query = query) },
        "led-lighting" to entry(LedLightingPageMeta) { onBack, openPage, query -> LedLightingScreen(onBack = onBack, openPage = openPage, query = query) },
        "link-analytics" to entry(LinkAnalyticsPageMeta) { onBack, openPage, query -> LinkAnalyticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "link-configuration" to entry(LinkConfigurationPageMeta) { onBack, openPage, query -> LinkConfigurationScreen(onBack = onBack, openPage = openPage, query = query) },
        "link-generator" to entry(LinkGeneratorPageMeta) { onBack, openPage, query -> LinkGeneratorScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on the typed surface —
        // ui/account/LinkedAccountsScreen (GET/POST/DELETE
        // api/profile/linked-accounts), WebView hop retired.
        "linked-accounts" to entry(LinkedAccountsPageMeta) { onBack, openPage, query -> LinkedAccountsScreen(onBack = onBack, openPage = openPage) },
        "live-chat" to entry(LiveChatPageMeta) { onBack, openPage, query -> LiveChatScreen(onBack = onBack, openPage = openPage, query = query) },
        "live-shopping" to entry(LiveShoppingPageMeta) { onBack, openPage, query -> LiveShoppingScreen(onBack = onBack, openPage = openPage, query = query) },
        "live-shopping-detail" to entry(LiveShoppingDetailPageMeta) { onBack, openPage, query -> LiveShoppingDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "live-shopping-page" to entry(LiveShoppingPagePageMeta) { onBack, openPage, query -> LiveShoppingPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "live-studio" to entry(LiveStudioPageMeta) { onBack, openPage, query -> LiveStudioScreen(onBack = onBack, openPage = openPage, query = query) },
        "logistics" to entry(LogisticsPageMeta) { onBack, openPage, query -> LogisticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "logistics-delivery-policy" to entry(LogisticsDeliveryPolicyPageMeta) { onBack, openPage, query -> LogisticsDeliveryPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "loyalty-points" to entry(LoyaltyPointsPageMeta) { onBack, openPage, query -> LoyaltyPointsScreen(onBack = onBack, openPage = openPage, query = query) },
        "loyalty-program" to entry(LoyaltyProgramPageMeta) { onBack, openPage, query -> LoyaltyProgramScreen(onBack = onBack, openPage = openPage, query = query) },
        "maintenance-mode" to entry(MaintenanceModePageMeta) { onBack, openPage, query -> MaintenanceModeScreen(onBack = onBack, openPage = openPage, query = query) },
        "maintenance-schedule" to entry(MaintenanceSchedulePageMeta) { onBack, openPage, query -> MaintenanceScheduleScreen(onBack = onBack, openPage = openPage, query = query) },
        "manufacturing-partners" to entry(ManufacturingPartnersPageMeta) { onBack, openPage, query -> ManufacturingPartnersScreen(onBack = onBack, openPage = openPage, query = query) },
        "market-trends" to entry(MarketTrendsPageMeta) { onBack, openPage, query -> MarketTrendsScreen(onBack = onBack, openPage = openPage, query = query) },
        "marketplace-news" to entry(MarketplaceNewsPageMeta) { onBack, openPage, query -> MarketplaceNewsScreen(onBack = onBack, openPage = openPage, query = query) },
        "media-kit" to entry(MediaKitPageMeta) { onBack, openPage, query -> MediaKitScreen(onBack = onBack, openPage = openPage, query = query) },
        "medical-supplies" to entry(MedicalSuppliesPageMeta) { onBack, openPage, query -> MedicalSuppliesScreen(onBack = onBack, openPage = openPage, query = query) },
        "mega-sale" to entry(MegaSalePageMeta) { onBack, openPage, query -> MegaSaleScreen(onBack = onBack, openPage = openPage, query = query) },
        "member-area" to entry(MemberAreaPageMeta) { onBack, openPage, query -> MemberAreaScreen(onBack = onBack, openPage = openPage, query = query) },
        "membership-tiers" to entry(MembershipTiersPageMeta) { onBack, openPage, query -> MembershipTiersScreen(onBack = onBack, openPage = openPage, query = query) },
        "membership-trends" to entry(MembershipTrendsPageMeta) { onBack, openPage, query -> MembershipTrendsScreen(onBack = onBack, openPage = openPage, query = query) },
        "merchant-dashboard" to entry(MerchantDashboardPageMeta) { onBack, openPage, query -> MerchantDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "messaging-center" to entry(MessagingCenterPageMeta) { onBack, openPage, query -> MessagingCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "mini-games" to entry(MiniGamesPageMeta) { onBack, openPage, query -> MiniGamesScreen(onBack = onBack, openPage = openPage, query = query) },
        "misc" to entry(MiscPageMeta) { onBack, openPage, query -> MiscScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "missed-delivery" row REMOVED — bullet stub;
        // WebScreen → the SPA's real missed-delivery page.
        "mobile-accessories" to entry(MobileAccessoriesPageMeta) { onBack, openPage, query -> MobileAccessoriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "mobile-app" to entry(MobileAppPageMeta) { onBack, openPage, query -> MobileAppScreen(onBack = onBack, openPage = openPage, query = query) },
        "my-coupons" to entry(MyCouponsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.coupons.CouponsScreen(onBack = onBack, openPage = openPage, query = query) },
        "my-orders" to entry(MyOrdersPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        // t292: my-profile joins the typed profile row — the web's my-profile
        // page IS the profile page; the curated stub rendered bullets instead.
        "my-profile" to entry(MyProfilePageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.profile.ProfileScreen(onBack = onBack, openPage = openPage) },
        "my-queries" to entry(MyQueriesPageMeta) { onBack, openPage, query -> MyQueriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "my-samples" to entry(MySamplesPageMeta) { onBack, openPage, query -> MySamplesScreen(onBack = onBack, openPage = openPage, query = query) },
        "my-wallet" to entry(MyWalletPageMeta) { onBack, openPage, query -> MyWalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "network-settings" to entry(NetworkSettingsPageMeta) { onBack, openPage, query -> NetworkSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "new-arrivals" to entry(NewArrivalsPageMeta) { onBack, openPage, query -> NewArrivalsScreen(onBack = onBack, openPage = openPage, query = query) },
        "new-arrivals-page" to entry(NewArrivalsPagePageMeta) { onBack, openPage, query -> NewArrivalsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "newsletter" to entry(NewsletterPageMeta) { onBack, openPage, query -> NewsletterScreen(onBack = onBack, openPage = openPage, query = query) },
        "non-returnable" to entry(NonReturnablePageMeta) { onBack, openPage, query -> NonReturnableScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-archive" to entry(NotificationArchivePageMeta) { onBack, openPage, query -> NotificationArchiveScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-categories" to entry(NotificationCategoriesPageMeta) { onBack, openPage, query -> NotificationCategoriesScreen(onBack = onBack, openPage = openPage, query = query) },
        // t306 RESTORES the removed row on the typed surface —
        // ui/notifications/NotificationDetailScreen (GET/DELETE
        // api/notifications/[id], read-on-open, real target routing).
        "notification-detail" to entry(NotificationDetailPageMeta) { onBack, openPage, query -> NotificationDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-filter" to entry(NotificationFilterPageMeta) { onBack, openPage, query -> NotificationFilterScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-muted" to entry(NotificationMutedPageMeta) { onBack, openPage, query -> NotificationMutedScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-preferences" to entry(NotificationPreferencesPageMeta) { onBack, openPage, query -> NotificationPreferencesScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-preferences-page" to entry(NotificationPreferencesPagePageMeta) { onBack, openPage, query -> NotificationPreferencesPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-quiet-hours" to entry(NotificationQuietHoursPageMeta) { onBack, openPage, query -> NotificationQuietHoursScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-search" to entry(NotificationSearchPageMeta) { onBack, openPage, query -> NotificationSearchScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-settings" to entry(NotificationSettingsPageMeta) { onBack, openPage, query -> NotificationSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "notification-sound-settings" to entry(NotificationSoundSettingsPageMeta) { onBack, openPage, query -> NotificationSoundSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "offers-page" to entry(OffersPagePageMeta) { onBack, openPage, query -> OffersPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "offline-catalogue" to entry(OfflineCataloguePageMeta) { onBack, openPage, query -> OfflineCatalogueScreen(onBack = onBack, openPage = openPage, query = query) },
        "offline-content" to entry(OfflineContentPageMeta) { onBack, openPage, query -> OfflineContentScreen(onBack = onBack, openPage = openPage, query = query) },
        "offline-data-manager" to entry(OfflineDataManagerPageMeta) { onBack, openPage, query -> OfflineDataManagerScreen(onBack = onBack, openPage = openPage, query = query) },
        "offline-mode" to entry(OfflineModePageMeta) { onBack, openPage, query -> OfflineModeScreen(onBack = onBack, openPage = openPage, query = query) },
        "offline-orders" to entry(OfflineOrdersPageMeta) { onBack, openPage, query -> OfflineOrdersScreen(onBack = onBack, openPage = openPage, query = query) },
        "offline-sync-queue" to entry(OfflineSyncQueuePageMeta) { onBack, openPage, query -> OfflineSyncQueueScreen(onBack = onBack, openPage = openPage, query = query) },
        "onboarding-guide" to entry(OnboardingGuidePageMeta) { onBack, openPage, query -> OnboardingGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "open-ticket" row REMOVED — ticket views land on
        // bullets; WebScreen → the SPA's real ticket detail (id forwarded).
        "order-bulk-actions" to entry(OrderBulkActionsPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        // t304 RESTORES the removed row on the typed surface — the TYPED
        // CheckoutSuccessScreen keyed to "order-confirmation" (the web page
        // IS the success rail: GET api/orders/[id] as the Order Received view).
        "order-confirmation" to entry(OrderConfirmationPageMeta) { onBack, openPage, query -> OrderConfirmationScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the registry row rendered the ui.screens ORDER-DETAIL STUB for
        // direct navigation (web-bridge taps, deep links) while the TYPED
        // OrderDetailScreen (ui/orderdetail, real GET api/orders/[id] + the
        // orderId-from-query contract) was reachable only through the Orders
        // rail. The typed screen IS the one the t280/t281 money-path walks
        // verified — the stub could render bullets with a live order id.
        "order-detail" to entry(OrderDetailPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.orderdetail.OrderDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-feedback" to entry(OrderFeedbackPageMeta) { onBack, openPage, query -> OrderFeedbackScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-invoice" to entry(OrderInvoicePageMeta) { onBack, openPage, query -> OrderInvoiceScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-invoice-download" to entry(OrderInvoiceDownloadPageMeta) { onBack, openPage, query -> OrderInvoiceDownloadScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-management-page" to entry(OrderManagementPagePageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        // t304 RESTORES the removed row on the typed surface —
        // ui/orderdetail/OrderReceiptScreen (GET api/orders/[id]/receipt, the
        // money-moved snapshot), WebView hop retired.
        "order-receipt" to entry(OrderReceiptPageMeta) { onBack, openPage, query -> OrderReceiptScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-status-subscriptions" to entry(OrderStatusSubscriptionsPageMeta) { onBack, openPage, query -> OrderStatusSubscriptionsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t304 RESTORES the removed row on the typed surface — the TYPED
        // CheckoutScreen keyed to "order-summary" (the web page IS the
        // checkout rail: addresses + delivery options + POST api/orders).
        "order-summary" to entry(OrderSummaryPageMeta) { onBack, openPage, query -> OrderSummaryScreen(onBack = onBack, openPage = openPage, query = query) },
        // t304 RESTORES the removed row on the typed surface —
        // ui/orderdetail/OrderTimelineScreen (GET api/orders/[id], the real
        // orderTracking rows as the timeline), WebView hop retired.
        "order-timeline" to entry(OrderTimelinePageMeta) { onBack, openPage, query -> OrderTimelineScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-tracking" to entry(OrderTrackingPageMeta) { onBack, openPage, query -> OrderTrackingScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-update-detail" to entry(OrderUpdateDetailPageMeta) { onBack, openPage, query -> OrderUpdateDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "order-updates" to entry(OrderUpdatesPageMeta) { onBack, openPage, query -> OrderUpdatesScreen(onBack = onBack, openPage = openPage, query = query) },
        "orders" to entry(OrdersPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "orders-history" to entry(OrdersHistoryPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "otp-verification" to entry(OtpVerificationPageMeta) { onBack, openPage, query -> OtpVerificationScreen(onBack = onBack, openPage = openPage, query = query) },
        "packaging" to entry(PackagingPageMeta) { onBack, openPage, query -> PackagingScreen(onBack = onBack, openPage = openPage, query = query) },
        "page-suggestions" to entry(PageSuggestionsPageMeta) { onBack, openPage, query -> PageSuggestionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment" to entry(PaymentPageMeta) { onBack, openPage, query -> PaymentScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-failed" to entry(PaymentFailedPageMeta) { onBack, openPage, query -> PaymentFailedScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-faq" to entry(PaymentFaqPageMeta) { onBack, openPage, query -> PaymentFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-history" to entry(PaymentHistoryPageMeta) { onBack, openPage, query -> PaymentHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-method" to entry(PaymentMethodPageMeta) { onBack, openPage, query -> PaymentMethodScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-methods-detail" to entry(PaymentMethodsDetailPageMeta) { onBack, openPage, query -> PaymentMethodsDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-pending" to entry(PaymentPendingPageMeta) { onBack, openPage, query -> PaymentPendingScreen(onBack = onBack, openPage = openPage, query = query) },
        "payment-terms" to entry(PaymentTermsPageMeta) { onBack, openPage, query -> PaymentTermsScreen(onBack = onBack, openPage = openPage, query = query) },
        "payout" to entry(PayoutPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "payouts" to entry(PayoutsPageMeta) { onBack, openPage, query -> PayoutsScreen(onBack = onBack, openPage = openPage, query = query) },
        "pdf-viewer" to entry(PdfViewerPageMeta) { onBack, openPage, query -> PdfViewerScreen(onBack = onBack, openPage = openPage, query = query) },
        "pending-orders" to entry(PendingOrdersPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "phone-verification" to entry(PhoneVerificationPageMeta) { onBack, openPage, query -> PhoneVerificationScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "pickup-point" — the curated stub shadowed the TYPED
        // ui/logistics PickupPointsScreen (same screen "pickup-points" serves).
        "pickup-point" to entry(PickupPointPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.logistics.PickupPointsScreen(pageId = "pickup-point", onBack = onBack, openPage = openPage, query = query) },
        "pickup-point-selection" to entry(PickupPointSelectionPageMeta) { onBack, openPage, query -> PickupPointSelectionScreen(onBack = onBack, openPage = openPage, query = query) },
        "pickup-points" to entry(PickupPointsPageMeta) { onBack, openPage, query -> PickupPointsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: both points rows are BACK on typed surfaces (the t281
        // "typed ui/rewards port noted for later"): points-detail is the
        // web's static rules page (the web fetches NOTHING for it either)
        // and points-history streams the REAL GET api/rewards/history
        // ledger with the web's three filter tabs.
        "points-detail" to entry(PointsDetailTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.rewards.PointsDetailScreen(onBack = onBack, openPage = openPage) },
        "points-history" to entry(PointsHistoryTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.rewards.PointsHistoryScreen(onBack = onBack, openPage = openPage) },
        "policy" to entry(PolicyPageMeta) { onBack, openPage, query -> PolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "policy-detail" row REMOVED — ChatbotScreen's policy
        // hop (slug=<slug>) landed on bullets. WebScreen → the SPA's real
        // policy detail page (reads slug).
        "popular-searches" to entry(PopularSearchesPageMeta) { onBack, openPage, query -> PopularSearchesScreen(onBack = onBack, openPage = openPage, query = query) },
        "pre-order" to entry(PreOrderPageMeta) { onBack, openPage, query -> PreOrderScreen(onBack = onBack, openPage = openPage, query = query) },
        "press-media" to entry(PressMediaPageMeta) { onBack, openPage, query -> PressMediaScreen(onBack = onBack, openPage = openPage, query = query) },
        "press-release-detail" to entry(PressReleaseDetailPageMeta) { onBack, openPage, query -> PressReleaseDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "price-alert-create" to entry(PriceAlertCreatePageMeta) { onBack, openPage, query -> PriceAlertCreateScreen(onBack = onBack, openPage = openPage, query = query) },
        "price-alerts" to entry(PriceAlertsPageMeta) { onBack, openPage, query -> PriceAlertsScreen(onBack = onBack, openPage = openPage, query = query) },
        "price-drop-alerts" to entry(PriceDropAlertsPageMeta) { onBack, openPage, query -> PriceDropAlertsScreen(onBack = onBack, openPage = openPage, query = query) },
        "price-drop-detail" to entry(PriceDropDetailPageMeta) { onBack, openPage, query -> PriceDropDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "price-list" to entry(PriceListPageMeta) { onBack, openPage, query -> PriceListScreen(onBack = onBack, openPage = openPage, query = query) },
        "pricing" to entry(PricingPageMeta) { onBack, openPage, query -> PricingScreen(onBack = onBack, openPage = openPage, query = query) },
        "privacy" to entry(PrivacyPageMeta) { onBack, openPage, query -> PrivacyScreen(onBack = onBack, openPage = openPage, query = query) },
        "privacy-faq" to entry(PrivacyFaqPageMeta) { onBack, openPage, query -> PrivacyFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "privacy-policy" to entry(PrivacyPolicyPageMeta) { onBack, openPage, query -> PrivacyPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on a DEDICATED typed surface —
        // ui/account/PrivacySettingsScreen (GET/PATCH api/profile/privacy,
        // server-confirmed state), WebView hop retired.
        "privacy-settings" to entry(PrivacySettingsPageMeta) { onBack, openPage, query -> PrivacySettingsScreen(onBack = onBack, openPage = openPage) },
        "product-catalog" to entry(ProductCatalogPageMeta) { onBack, openPage, query -> ProductCatalogScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-comparison" to entry(ProductComparisonPageMeta) { onBack, openPage, query -> ProductComparisonScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-conversion-rate" to entry(ProductConversionRatePageMeta) { onBack, openPage, query -> ProductConversionRateScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-list" to entry(ProductListPageMeta) { onBack, openPage, query -> ProductListScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-listings-manager" to entry(ProductListingsManagerPageMeta) { onBack, openPage, query -> ProductListingsManagerScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-media-gallery" to entry(ProductMediaGalleryPageMeta) { onBack, openPage, query -> ProductMediaGalleryScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-performance" to entry(ProductPerformancePageMeta) { onBack, openPage, query -> ProductPerformanceScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-pricing-tiers" to entry(ProductPricingTiersPageMeta) { onBack, openPage, query -> ProductPricingTiersScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-qa" to entry(ProductQaPageMeta) { onBack, openPage, query -> ProductQaScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-quick-view" to entry(ProductQuickViewPageMeta) { onBack, openPage, query -> ProductQuickViewScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-reviews" to entry(ProductReviewsPageMeta) { onBack, openPage, query -> ProductReviewsScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-reviews-list" to entry(ProductReviewsListPageMeta) { onBack, openPage, query -> ProductReviewsListScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-spec-editor" to entry(ProductSpecEditorPageMeta) { onBack, openPage, query -> ProductSpecEditorScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-specifications" to entry(ProductSpecificationsPageMeta) { onBack, openPage, query -> ProductSpecificationsScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-upload" to entry(ProductUploadPageMeta) { onBack, openPage, query -> ProductUploadScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-variant-matrix" to entry(ProductVariantMatrixPageMeta) { onBack, openPage, query -> ProductVariantMatrixScreen(onBack = onBack, openPage = openPage, query = query) },
        "product-variants" to entry(ProductVariantsPageMeta) { onBack, openPage, query -> ProductVariantsScreen(onBack = onBack, openPage = openPage, query = query) },
        "profile-photo" to entry(ProfilePhotoPageMeta) { onBack, openPage, query -> ProfilePhotoScreen(onBack = onBack, openPage = openPage, query = query) },
        "profile-settings" to entry(ProfileSettingsPageMeta) { onBack, openPage, query -> ProfileSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "prohibited-items" to entry(ProhibitedItemsPageMeta) { onBack, openPage, query -> ProhibitedItemsScreen(onBack = onBack, openPage = openPage, query = query) },
        "promo-detail" to entry(PromoDetailPageMeta) { onBack, openPage, query -> PromoDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "promo-notifications" to entry(PromoNotificationsPageMeta) { onBack, openPage, query -> PromoNotificationsScreen(onBack = onBack, openPage = openPage, query = query) },
        "promo-preferences" to entry(PromoPreferencesPageMeta) { onBack, openPage, query -> PromoPreferencesScreen(onBack = onBack, openPage = openPage, query = query) },
        "promotion-analytics" to entry(PromotionAnalyticsPageMeta) { onBack, openPage, query -> PromotionAnalyticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "promotion-banners" to entry(PromotionBannersPageMeta) { onBack, openPage, query -> PromotionBannersScreen(onBack = onBack, openPage = openPage, query = query) },
        "promotional-items" to entry(PromotionalItemsPageMeta) { onBack, openPage, query -> PromotionalItemsScreen(onBack = onBack, openPage = openPage, query = query) },
        "promotions-page" to entry(PromotionsPagePageMeta) { onBack, openPage, query -> PromotionsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "purchase-history" to entry(PurchaseHistoryPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "purge-cache" to entry(PurgeCachePageMeta) { onBack, openPage, query -> PurgeCacheScreen(onBack = onBack, openPage = openPage, query = query) },
        "push-notification-per-channel" to entry(PushNotificationPerChannelPageMeta) { onBack, openPage, query -> PushNotificationPerChannelScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on the typed surface —
        // ui/account/PushNotificationSettingsScreen (GET/PATCH
        // api/notifications/preferences), WebView hop retired.
        "push-notification-settings" to entry(PushNotificationSettingsPageMeta) { onBack, openPage, query -> PushNotificationSettingsScreen(onBack = onBack, openPage = openPage) },
        "qr-deeplink" to entry(QrDeeplinkPageMeta) { onBack, openPage, query -> QrDeeplinkScreen(onBack = onBack, openPage = openPage, query = query) },
        "qr-scanner" to entry(QrScannerPageMeta) { onBack, openPage, query -> QrScannerScreen(onBack = onBack, openPage = openPage, query = query) },
        "quality-check" to entry(QualityCheckPageMeta) { onBack, openPage, query -> QualityCheckScreen(onBack = onBack, openPage = openPage, query = query) },
        "quality-guarantee" to entry(QualityGuaranteePageMeta) { onBack, openPage, query -> QualityGuaranteeScreen(onBack = onBack, openPage = openPage, query = query) },
        "quick-links" to entry(QuickLinksPageMeta) { onBack, openPage, query -> QuickLinksScreen(onBack = onBack, openPage = openPage, query = query) },
        "quick-order" to entry(QuickOrderPageMeta) { onBack, openPage, query -> QuickOrderScreen(onBack = onBack, openPage = openPage, query = query) },
        "quick-view" to entry(QuickViewPageMeta) { onBack, openPage, query -> QuickViewScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "quote-request" row REMOVED — the deeplink
        // (?page=quote-request&productId=) landed on bullets while the web PDP
        // navigates its REAL quote form with the productId. WebScreen → the
        // SPA's real quote-request page (reads productId).
        "raise-complaint" to entry(RaiseComplaintPageMeta) { onBack, openPage, query -> RaiseComplaintScreen(onBack = onBack, openPage = openPage, query = query) },
        "raise-dispute" to entry(RaiseDisputePageMeta) { onBack, openPage, query -> RaiseDisputeScreen(onBack = onBack, openPage = openPage, query = query) },
        "rate-products" to entry(RateProductsPageMeta) { onBack, openPage, query -> RateProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "rating-page" to entry(RatingPagePageMeta) { onBack, openPage, query -> RatingPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "react" to entry(ReactPageMeta) { onBack, openPage, query -> ReactScreen(onBack = onBack, openPage = openPage, query = query) },
        "recently-searched" to entry(RecentlySearchedPageMeta) { onBack, openPage, query -> RecentlySearchedScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: BOTH ids land on the typed RecentlyViewedScreen — the web
        // maps recently-viewed AND recently-viewed-products onto the same
        // recently-viewed-page component (chunk-misc.ts:251); the old rows
        // rendered curated bullets / the whole catalog as "your history".
        "recently-viewed" to entry(RecentlyViewedTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.RecentlyViewedScreen(onBack = onBack, openPage = openPage) },
        "recently-viewed-products" to entry(RecentlyViewedProductsTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.RecentlyViewedScreen(onBack = onBack, openPage = openPage) },
        "recommended" to entry(RecommendedPageMeta) { onBack, openPage, query -> RecommendedScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: the "redeem-points" row is BACK on the typed surface (the
        // t281 note): real balance via GET api/rewards/loyalty, the web's
        // five fixed options + the custom voucher, POST api/rewards/redeem,
        // voucher codes land in my-coupons.
        "redeem-points" to entry(RedeemPointsTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.rewards.RedeemPointsScreen(onBack = onBack, openPage = openPage) },
        "referral-earnings" to entry(ReferralEarningsPageMeta) { onBack, openPage, query -> ReferralEarningsScreen(onBack = onBack, openPage = openPage, query = query) },
        "referral-program" to entry(ReferralProgramPageMeta) { onBack, openPage, query -> ReferralProgramScreen(onBack = onBack, openPage = openPage, query = query) },
        "referral-program-page" to entry(ReferralProgramPagePageMeta) { onBack, openPage, query -> ReferralProgramPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "refund" to entry(RefundPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        // t305 RESTORES the removed row on the typed surface — the web page
        // is an honest ALIAS of refund-status, so the row delegates to the
        // same ui/returns RefundStatusScreen (GET api/returns/[id]).
        "refund-detail" to entry(RefundDetailPageMeta) { onBack, openPage, query -> RefundDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "refund-policy" to entry(RefundPolicyPageMeta) { onBack, openPage, query -> RefundPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        // t305 RESTORES the removed row on the typed surface —
        // ui/returns/RefundStatusScreen (GET api/returns/[id]: the real
        // refunds ledger + receipts + derived timeline), WebView hop retired.
        "refund-status" to entry(RefundStatusPageMeta) { onBack, openPage, query -> RefundStatusScreen(onBack = onBack, openPage = openPage, query = query) },
        "refund-to-wallet" to entry(RefundToWalletPageMeta) { onBack, openPage, query -> RefundToWalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "register-seller" to entry(RegisterSellerPageMeta) { onBack, openPage, query -> RegisterSellerScreen(onBack = onBack, openPage = openPage, query = query) },
        "reorder" to entry(ReorderPageMeta) { onBack, openPage, query -> ReorderScreen(onBack = onBack, openPage = openPage, query = query) },
        "report-bug" to entry(ReportBugPageMeta) { onBack, openPage, query -> ReportBugScreen(onBack = onBack, openPage = openPage, query = query) },
        "report-issue" to entry(ReportIssuePageMeta) { onBack, openPage, query -> ReportIssueScreen(onBack = onBack, openPage = openPage, query = query) },
        "report-issue-page" to entry(ReportIssuePagePageMeta) { onBack, openPage, query -> ReportIssuePageScreen(onBack = onBack, openPage = openPage, query = query) },
        "report-problem" to entry(ReportProblemPageMeta) { onBack, openPage, query -> ReportProblemScreen(onBack = onBack, openPage = openPage, query = query) },
        "report-seller" to entry(ReportSellerPageMeta) { onBack, openPage, query -> ReportSellerScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "report-user" row REMOVED — OrderDetailScreen's report
    // action (orderId/userId) landed on bullets. WebScreen → the SPA's real
    // report form (reads orderId/userId).
        "report-violation" to entry(ReportViolationPageMeta) { onBack, openPage, query -> ReportViolationScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "reschedule-delivery" row REMOVED — OrderDetailScreen's
        // reschedule action (orderId=<id>) landed on bullets. WebScreen → the
        // SPA's real reschedule form (reads orderId).
        // t281 5-b: the "reset-password" row REMOVED — bullet stub; the token
        // flow is the SPA's own; WebScreen → the SPA's real reset page.
        "restricted-items" to entry(RestrictedItemsPageMeta) { onBack, openPage, query -> RestrictedItemsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "return-claim-detail" row REMOVED — seller claim
        // views landed on bullets; WebScreen → the SPA's real claim detail.
        // t305 RESTORES the removed row on the typed surface —
        // ui/returns/ReturnDetailScreen (GET api/returns?orderId= with the
        // real items/reasons; returnId narrows), WebView hop retired.
        "return-detail" to entry(ReturnDetailPageMeta) { onBack, openPage, query -> ReturnDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "return-faq" to entry(ReturnFaqPageMeta) { onBack, openPage, query -> ReturnFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "return-management" to entry(ReturnManagementPageMeta) { onBack, openPage, query -> ReturnManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "return-page" to entry(ReturnPagePageMeta) { onBack, openPage, query -> ReturnPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "return-policy" to entry(ReturnPolicyPageMeta) { onBack, openPage, query -> ReturnPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "return-policy-settings" to entry(ReturnPolicySettingsPageMeta) { onBack, openPage, query -> ReturnPolicySettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "return-process" to entry(ReturnProcessPageMeta) { onBack, openPage, query -> ReturnProcessScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the curated stub shadowed the TYPED ReturnRequestScreen (ui/returns,
        // real POST api/returns) — fully-qualified call, t281 row pattern.
        "return-request" to entry(ReturnRequestPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.returns.ReturnRequestScreen(pageId = "return-request", onBack = onBack, openPage = openPage, query = query) },
        "returns-exchange" to entry(ReturnsExchangePageMeta) { onBack, openPage, query -> ReturnsExchangeScreen(onBack = onBack, openPage = openPage, query = query) },
        "revenue" to entry(RevenuePageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "revenue-breakdown" row REMOVED — bullet stub;
        // WebScreen → the SPA's real revenue breakdown page.
        "revenue-reports" to entry(RevenueReportsPageMeta) { onBack, openPage, query -> RevenueReportsScreen(onBack = onBack, openPage = openPage, query = query) },
        "review-order" to entry(ReviewOrderPageMeta) { onBack, openPage, query -> ReviewOrderScreen(onBack = onBack, openPage = openPage, query = query) },
        "reviews-page" to entry(ReviewsPagePageMeta) { onBack, openPage, query -> ReviewsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "reward-points" to entry(RewardPointsPageMeta) { onBack, openPage, query -> RewardPointsScreen(onBack = onBack, openPage = openPage, query = query) },
        "rfp" to entry(RfpPageMeta) { onBack, openPage, query -> RfpScreen(onBack = onBack, openPage = openPage, query = query) },
        "rfq-list" to entry(RfqListPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.rfq.RfqListScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "rfq-list-page" row REMOVED — bullet stub; WebScreen →
        // the SPA's real RFQ list page (the typed "rfq-list" stays native).
        "rules" to entry(RulesPageMeta) { onBack, openPage, query -> RulesScreen(onBack = onBack, openPage = openPage, query = query) },
        "safepay-guide" to entry(SafepayGuidePageMeta) { onBack, openPage, query -> SafepayGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "safety" to entry(SafetyPageMeta) { onBack, openPage, query -> SafetyScreen(onBack = onBack, openPage = openPage, query = query) },
        "safety-center" to entry(SafetyCenterPageMeta) { onBack, openPage, query -> SafetyCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "sample-orders" to entry(SampleOrdersPageMeta) { onBack, openPage, query -> SampleOrdersScreen(onBack = onBack, openPage = openPage, query = query) },
        // t282: the row feeds the REAL /api/save-for-later rows now (the old
        // row streamed api/wishlist?limit=50 — wishlist rows under this
        // title); Move-to-Cart + per-row remove are the web page's actions.
        "save-for-later" to entry(SaveForLaterTypedPageMeta) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.SaveForLaterScreen(onBack = onBack, openPage = openPage) },
        "save-for-later-detail" to entry(SaveForLaterDetailPageMeta) { onBack, openPage, query -> SaveForLaterDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the curated stub shadowed the TYPED SavedSearchesScreen (ui/wishlist,
        // real saved-search rails) — fully-qualified call, t281 row pattern.
        "saved-searches" to entry(SavedSearchesPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wishlist.SavedSearchesScreen(pageId = "saved-searches", onBack = onBack, openPage = openPage, query = query) },
        "scan-barcode" to entry(ScanBarcodePageMeta) { onBack, openPage, query -> ScanBarcodeScreen(onBack = onBack, openPage = openPage, query = query) },
        "search-autocomplete" to entry(SearchAutocompletePageMeta) { onBack, openPage, query -> SearchAutocompleteScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "search-filters" row REMOVED — bullet stub;
        // WebScreen → the SPA's real search filters.
        "search-history" to entry(SearchHistoryPageMeta) { onBack, openPage, query -> SearchHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "search-price-alert" to entry(SearchPriceAlertPageMeta) { onBack, openPage, query -> SearchPriceAlertScreen(onBack = onBack, openPage = openPage, query = query) },
        "search-results-category" to entry(SearchResultsCategoryPageMeta) { onBack, openPage, query -> SearchResultsCategoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "search-results-supplier" to entry(SearchResultsSupplierPageMeta) { onBack, openPage, query -> SearchResultsSupplierScreen(onBack = onBack, openPage = openPage, query = query) },
        "search-suggestions" to entry(SearchSuggestionsPageMeta) { onBack, openPage, query -> SearchSuggestionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "search-voice-history" to entry(SearchVoiceHistoryPageMeta) { onBack, openPage, query -> SearchVoiceHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "seasonal-offers" to entry(SeasonalOffersPageMeta) { onBack, openPage, query -> SeasonalOffersScreen(onBack = onBack, openPage = openPage, query = query) },
        "seasonal-sale" to entry(SeasonalSalePageMeta) { onBack, openPage, query -> SeasonalSaleScreen(onBack = onBack, openPage = openPage, query = query) },
        "security-settings" to entry(SecuritySettingsPageMeta) { onBack, openPage, query -> SecuritySettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "self-pickup-settings" to entry(SelfPickupSettingsPageMeta) { onBack, openPage, query -> SelfPickupSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "sell-with-us" to entry(SellWithUsPageMeta) { onBack, openPage, query -> SellWithUsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller" to entry(SellerPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.suppliercore.SupplierDashboardScreen(pageId = "seller", onBack = onBack, openPage = openPage, query = query) },
        "seller-" to entry(SellerPageMeta2) { onBack, openPage, query -> com.zylod.wholesale.ui.suppliercore.SupplierDashboardScreen(pageId = "seller-", onBack = onBack, openPage = openPage, query = query) },
        "seller-add-product" to entry(SellerAddProductPageMeta) { onBack, openPage, query -> SellerAddProductScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-analytics" to entry(SellerAnalyticsPageMeta) { onBack, openPage, query -> SellerAnalyticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-analytics-page" to entry(SellerAnalyticsPagePageMeta) { onBack, openPage, query -> SellerAnalyticsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-badge-levels" to entry(SellerBadgeLevelsPageMeta) { onBack, openPage, query -> SellerBadgeLevelsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-badge-levels-page" to entry(SellerBadgeLevelsPagePageMeta) { onBack, openPage, query -> SellerBadgeLevelsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-bulk-order-inquiry" to entry(SellerBulkOrderInquiryPageMeta) { onBack, openPage, query -> SellerBulkOrderInquiryScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-bulk-upload" to entry(SellerBulkUploadPageMeta) { onBack, openPage, query -> SellerBulkUploadScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-center" to entry(SellerCenterPageMeta) { onBack, openPage, query -> SellerCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-create-ticket" to entry(SellerCreateTicketPageMeta) { onBack, openPage, query -> SellerCreateTicketScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-customer-insights" to entry(SellerCustomerInsightsPageMeta) { onBack, openPage, query -> SellerCustomerInsightsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-customer-queries" to entry(SellerCustomerQueriesPageMeta) { onBack, openPage, query -> SellerCustomerQueriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-dashboard" to entry(SellerDashboardPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.seller.SellerDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-dashboard-page" to entry(SellerDashboardPagePageMeta) { onBack, openPage, query -> SellerDashboardPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-edit-product" to entry(SellerEditProductPageMeta) { onBack, openPage, query -> SellerEditProductScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-education" to entry(SellerEducationPageMeta) { onBack, openPage, query -> SellerEducationScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "seller-financial-statements" row REMOVED — bullet
        // stub; WebScreen → the SPA's real statements page.
        "seller-flash-sale-nomination" to entry(SellerFlashSaleNominationPageMeta) { onBack, openPage, query -> SellerFlashSaleNominationScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-fulfillment" to entry(SellerFulfillmentPageMeta) { onBack, openPage, query -> SellerFulfillmentScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-guide" to entry(SellerGuidePageMeta) { onBack, openPage, query -> SellerGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-guidelines" to entry(SellerGuidelinesPageMeta) { onBack, openPage, query -> SellerGuidelinesScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-help" to entry(SellerHelpPageMeta) { onBack, openPage, query -> SellerHelpScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-home" to entry(SellerHomePageMeta) { onBack, openPage, query -> SellerHomeScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-inventory" to entry(SellerInventoryPageMeta) { onBack, openPage, query -> SellerInventoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-live-console" to entry(SellerLiveConsolePageMeta) { onBack, openPage, query -> SellerLiveConsoleScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-live-studio" to entry(SellerLiveStudioPageMeta) { onBack, openPage, query -> SellerLiveStudioScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-notifications-center" to entry(SellerNotificationsCenterPageMeta) { onBack, openPage, query -> SellerNotificationsCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-onboarding" to entry(SellerOnboardingPageMeta) { onBack, openPage, query -> SellerOnboardingScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-order-cancellation" to entry(SellerOrderCancellationPageMeta) { onBack, openPage, query -> SellerOrderCancellationScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-order-detail" to entry(SellerOrderDetailPageMeta) { onBack, openPage, query -> SellerOrderDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-order-disputes" to entry(SellerOrderDisputesPageMeta) { onBack, openPage, query -> SellerOrderDisputesScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-order-fulfillment" to entry(SellerOrderFulfillmentPageMeta) { onBack, openPage, query -> SellerOrderFulfillmentScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-order-management" to entry(SellerOrderManagementPageMeta) { onBack, openPage, query -> SellerOrderManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-orders" to entry(SellerOrdersPageMeta) { onBack, openPage, query -> SellerOrdersScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "seller-payout-methods" row REMOVED — bullet stub;
        // WebScreen → the SPA's real payout methods page.
        // t281 5-b: the "seller-payout-request" row REMOVED — bullet stub;
        // WebScreen → the SPA's real payout request page.
        "seller-payouts" to entry(SellerPayoutsPageMeta) { onBack, openPage, query -> SellerPayoutsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-payouts-page" to entry(SellerPayoutsPagePageMeta) { onBack, openPage, query -> SellerPayoutsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-policy" to entry(SellerPolicyPageMeta) { onBack, openPage, query -> SellerPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-products-manager" to entry(SellerProductsManagerPageMeta) { onBack, openPage, query -> SellerProductsManagerScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "seller-profile" row REMOVED — bullet stub; the REAL
        // seller identity editing lives in the typed edit-profile screen;
        // WebScreen → the SPA's page.
        "seller-promotions" to entry(SellerPromotionsPageMeta) { onBack, openPage, query -> SellerPromotionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-quick-actions" to entry(SellerQuickActionsPageMeta) { onBack, openPage, query -> SellerQuickActionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-rankings" to entry(SellerRankingsPageMeta) { onBack, openPage, query -> SellerRankingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-registration" to entry(SellerRegistrationPageMeta) { onBack, openPage, query -> SellerRegistrationScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-return-policy" to entry(SellerReturnPolicyPageMeta) { onBack, openPage, query -> SellerReturnPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-revenue" to entry(SellerRevenuePageMeta) { onBack, openPage, query -> SellerRevenueScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-review-reply" to entry(SellerReviewReplyPageMeta) { onBack, openPage, query -> SellerReviewReplyScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-reviews" to entry(SellerReviewsPageMeta) { onBack, openPage, query -> SellerReviewsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-sales-funnel" to entry(SellerSalesFunnelPageMeta) { onBack, openPage, query -> SellerSalesFunnelScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-sales-report" to entry(SellerSalesReportPageMeta) { onBack, openPage, query -> SellerSalesReportScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-shipping-settings" to entry(SellerShippingSettingsPageMeta) { onBack, openPage, query -> SellerShippingSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-signup" to entry(SellerSignupPageMeta) { onBack, openPage, query -> SellerSignupScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-store-customization" to entry(SellerStoreCustomizationPageMeta) { onBack, openPage, query -> SellerStoreCustomizationScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-store-settings" to entry(SellerStoreSettingsPageMeta) { onBack, openPage, query -> SellerStoreSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t277-1c: "seller-storefront" REMOVED — it rendered the stub (id/
        // supplierId dropped) while the typed storefront screen is the
        // SIGNED-IN-SELLER'S OWN store (storefront() with no supplierId — it
        // answers 404 for public viewers). The public supplier profile now
        // falls through to WebScreen → the SPA's real seller-storefront page
        // (chunk-seller.ts:108 — reads supplierId/id and fetches the public
        // storefront), which is what FavoritesScreen/PickupPointsScreen and
        // the zylod://supplier/<id> deep link actually mean.
        "seller-support" to entry(SellerSupportPageMeta) { onBack, openPage, query -> SellerSupportScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-tax-invoices" to entry(SellerTaxInvoicesPageMeta) { onBack, openPage, query -> SellerTaxInvoicesScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-terms" to entry(SellerTermsPageMeta) { onBack, openPage, query -> SellerTermsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "seller-ticket-detail" row REMOVED — seller-side
        // ticket taps landed on bullets. WebScreen → the SPA's real ticket
        // detail page (reads id).
        "seller-tier-benefits" to entry(SellerTierBenefitsPageMeta) { onBack, openPage, query -> SellerTierBenefitsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-tools" to entry(SellerToolsPageMeta) { onBack, openPage, query -> SellerToolsScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-traffic-sources" to entry(SellerTrafficSourcesPageMeta) { onBack, openPage, query -> SellerTrafficSourcesScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "seller-verification" — the curated stub shadowed the TYPED
        // ui/sellerops SellerVerificationStatusScreen (the register flow's
        // verification handoff: SupplierRegisterScreen/SupplierGuide CTAs).
        "seller-verification" to entry(SellerVerificationPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.sellerops.SellerVerificationStatusScreen(pageId = "seller-verification", onBack = onBack, openPage = openPage, query = query) },
        "seller-verification-guide" to entry(SellerVerificationGuidePageMeta) { onBack, openPage, query -> SellerVerificationGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-verification-status" to entry(SellerVerificationStatusPageMeta) { onBack, openPage, query -> SellerVerificationStatusScreen(onBack = onBack, openPage = openPage, query = query) },
        "seller-verification-upload" to entry(SellerVerificationUploadPageMeta) { onBack, openPage, query -> SellerVerificationUploadScreen(onBack = onBack, openPage = openPage, query = query) },
        "server-diagnostics" to entry(ServerDiagnosticsPageMeta) { onBack, openPage, query -> ServerDiagnosticsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: "service-status" — the curated stub shadowed the TYPED
        // ui/support ServiceStatusScreen (GET api/support/status + diagnostics).
        "service-status" to entry(ServiceStatusPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.ServiceStatusScreen(pageId = "service-status", onBack = onBack, openPage = openPage, query = query) },
        "shared-wishlist" to entry(SharedWishlistPageMeta) { onBack, openPage, query -> SharedWishlistScreen(onBack = onBack, openPage = openPage, query = query) },
        "shared-wishlist-detail" to entry(SharedWishlistDetailPageMeta) { onBack, openPage, query -> SharedWishlistDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-address" to entry(ShippingAddressPageMeta) { onBack, openPage, query -> ShippingAddressScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-calculator" to entry(ShippingCalculatorPageMeta) { onBack, openPage, query -> ShippingCalculatorScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-courier-integration" to entry(ShippingCourierIntegrationPageMeta) { onBack, openPage, query -> ShippingCourierIntegrationScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-faq" to entry(ShippingFaqPageMeta) { onBack, openPage, query -> ShippingFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-info" to entry(ShippingInfoPageMeta) { onBack, openPage, query -> ShippingInfoScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-policies" to entry(ShippingPoliciesPageMeta) { onBack, openPage, query -> ShippingPoliciesScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-policy" to entry(ShippingPolicyPageMeta) { onBack, openPage, query -> ShippingPolicyScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-policy-detail" to entry(ShippingPolicyDetailPageMeta) { onBack, openPage, query -> ShippingPolicyDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-settings" to entry(ShippingSettingsPageMeta) { onBack, openPage, query -> ShippingSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-tracker" to entry(ShippingTrackerPageMeta) { onBack, openPage, query -> ShippingTrackerScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-zone-editor" to entry(ShippingZoneEditorPageMeta) { onBack, openPage, query -> ShippingZoneEditorScreen(onBack = onBack, openPage = openPage, query = query) },
        "shipping-zones" to entry(ShippingZonesPageMeta) { onBack, openPage, query -> ShippingZonesScreen(onBack = onBack, openPage = openPage, query = query) },
        "shop-page" to entry(ShopPagePageMeta) { onBack, openPage, query -> ShopPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "similar-products" to entry(SimilarProductsPageMeta) { onBack, openPage, query -> SimilarProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "sitemap" to entry(SitemapPageMeta) { onBack, openPage, query -> SitemapScreen(onBack = onBack, openPage = openPage, query = query) },
        "sitemap-page" to entry(SitemapPagePageMeta) { onBack, openPage, query -> SitemapPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "size-chart" to entry(SizeChartPageMeta) { onBack, openPage, query -> SizeChartScreen(onBack = onBack, openPage = openPage, query = query) },
        "size-guide" to entry(SizeGuidePageMeta) { onBack, openPage, query -> SizeGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "spices" to entry(SpicesPageMeta) { onBack, openPage, query -> SpicesScreen(onBack = onBack, openPage = openPage, query = query) },
        "spin-history" to entry(SpinHistoryPageMeta) { onBack, openPage, query -> SpinHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "spin-wheel" to entry(SpinWheelPageMeta) { onBack, openPage, query -> SpinWheelScreen(onBack = onBack, openPage = openPage, query = query) },
        "spin-win" to entry(SpinWinPageMeta) { onBack, openPage, query -> SpinWinScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "split-payment" row REMOVED — bullet stub; WebScreen →
        // the SPA's real split-payment page.
        "sports-fitness" to entry(SportsFitnessPageMeta) { onBack, openPage, query -> SportsFitnessScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "staff-profile" row REMOVED — bullet stub; WebScreen →
        // the SPA's real staff profile page.
        "stock-alert-create" to entry(StockAlertCreatePageMeta) { onBack, openPage, query -> StockAlertCreateScreen(onBack = onBack, openPage = openPage, query = query) },
        "storage-breakdown" to entry(StorageBreakdownPageMeta) { onBack, openPage, query -> StorageBreakdownScreen(onBack = onBack, openPage = openPage, query = query) },
        "storage-management" to entry(StorageManagementPageMeta) { onBack, openPage, query -> StorageManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-analytics" to entry(StoreAnalyticsPageMeta) { onBack, openPage, query -> StoreAnalyticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-banner-editor" to entry(StoreBannerEditorPageMeta) { onBack, openPage, query -> StoreBannerEditorScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-customization" to entry(StoreCustomizationPageMeta) { onBack, openPage, query -> StoreCustomizationScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-featured-products" to entry(StoreFeaturedProductsPageMeta) { onBack, openPage, query -> StoreFeaturedProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-management" to entry(StoreManagementPageMeta) { onBack, openPage, query -> StoreManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-page" to entry(StorePagePageMeta) { onBack, openPage, query -> StorePageScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-settings" to entry(StoreSettingsPageMeta) { onBack, openPage, query -> StoreSettingsScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-story-about" to entry(StoreStoryAboutPageMeta) { onBack, openPage, query -> StoreStoryAboutScreen(onBack = onBack, openPage = openPage, query = query) },
        "store-theme-customizer" to entry(StoreThemeCustomizerPageMeta) { onBack, openPage, query -> StoreThemeCustomizerScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: "submit-ticket" now delegates to the TYPED SupportCenterScreen —
        // its create dialog is the native's real POST api/support/tickets form
        // (SupportCenterViewModel.createTicket, validation mirrors the route);
        // the old row rendered curated bullets while OrderDetail / HelpCenter /
        // Faq / Docs / DisputeGuides all navigate here expecting a form.
        "submit-ticket" to entry(SubmitTicketPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.SupportCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "subscription-plans" to entry(SubscriptionPlansPageMeta) { onBack, openPage, query -> SubscriptionPlansScreen(onBack = onBack, openPage = openPage, query = query) },
        "suggestions" to entry(SuggestionsPageMeta) { onBack, openPage, query -> SuggestionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier" to entry(SupplierPageMeta) { onBack, openPage, query -> SupplierScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-" to entry(SupplierPageMeta2) { onBack, openPage, query -> SupplierScreen2(onBack = onBack, openPage = openPage, query = query) },
        "supplier-add-product" to entry(SupplierAddProductPageMeta) { onBack, openPage, query -> SupplierAddProductScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-agreement" to entry(SupplierAgreementPageMeta) { onBack, openPage, query -> SupplierAgreementScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-analytics" to entry(SupplierAnalyticsPageMeta) { onBack, openPage, query -> SupplierAnalyticsScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-center" to entry(SupplierCenterPageMeta) { onBack, openPage, query -> SupplierCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-dashboard" to entry(SupplierDashboardPageMeta) { onBack, openPage, query -> SupplierDashboardScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-directory" to entry(SupplierDirectoryPageMeta) { onBack, openPage, query -> SupplierDirectoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-earnings" to entry(SupplierEarningsPageMeta) { onBack, openPage, query -> SupplierEarningsScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-guide" to entry(SupplierGuidePageMeta) { onBack, openPage, query -> SupplierGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-insights" to entry(SupplierInsightsPageMeta) { onBack, openPage, query -> SupplierInsightsScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-listing" to entry(SupplierListingPageMeta) { onBack, openPage, query -> SupplierListingScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-onboarding" to entry(SupplierOnboardingPageMeta) { onBack, openPage, query -> SupplierOnboardingScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-orders" to entry(SupplierOrdersPageMeta) { onBack, openPage, query -> SupplierOrdersScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-products" to entry(SupplierProductsPageMeta) { onBack, openPage, query -> SupplierProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-profile" to entry(SupplierProfilePageMeta) { onBack, openPage, query -> SupplierProfileScreen(onBack = onBack, openPage = openPage, query = query) },
        // t268-fix2: "supplier-queries" was the ONE orphan stub — the t233
        // generation never emitted its row (verified by cross-checking every
        // ui/screens meta pageId against the registry keys: exactly one miss).
        // The deeplink fell back to the WebView render; this row hands the
        // pageId to the typed t268 screen through the same stub delegation
        // every other supplier row uses.
        "supplier-queries" to entry(SupplierQueriesPageMeta) { onBack, openPage, query -> SupplierQueriesScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-resources" to entry(SupplierResourcesPageMeta) { onBack, openPage, query -> SupplierResourcesScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-samples" to entry(SupplierSamplesPageMeta) { onBack, openPage, query -> SupplierSamplesScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-storefront" to entry(SupplierStorefrontPageMeta) { onBack, openPage, query -> SupplierStorefrontScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-verification-page" to entry(SupplierVerificationPagePageMeta) { onBack, openPage, query -> SupplierVerificationPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-verification-status" to entry(SupplierVerificationStatusPageMeta) { onBack, openPage, query -> SupplierVerificationStatusScreen(onBack = onBack, openPage = openPage, query = query) },
        "supplier-warehouse" to entry(SupplierWarehousePageMeta) { onBack, openPage, query -> SupplierWarehouseScreen(onBack = onBack, openPage = openPage, query = query) },
        "suppliers" to entry(SuppliersPageMeta) { onBack, openPage, query -> SuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        "support" to entry(SupportPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.HelpCenterScreen(pageId = "support", onBack = onBack, openPage = openPage, query = query) },
        "support-bot" to entry(SupportBotPageMeta) { onBack, openPage, query -> SupportBotScreen(onBack = onBack, openPage = openPage, query = query) },
        "support-center" to entry(SupportCenterPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.support.SupportCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "support-ticket" row REMOVED — the ticket-view affordances
        // landed on bullets. WebScreen → the SPA's real ticket detail page.
        "support-tickets" to entry(SupportTicketsPageMeta) { onBack, openPage, query -> SupportTicketsScreen(onBack = onBack, openPage = openPage, query = query) },
        "sync-queue" to entry(SyncQueuePageMeta) { onBack, openPage, query -> SyncQueueScreen(onBack = onBack, openPage = openPage, query = query) },
        "system-health" to entry(SystemHealthPageMeta) { onBack, openPage, query -> SystemHealthScreen(onBack = onBack, openPage = openPage, query = query) },
        "system-status" to entry(SystemStatusPageMeta) { onBack, openPage, query -> SystemStatusScreen(onBack = onBack, openPage = openPage, query = query) },
        "tax-compliance-guide" to entry(TaxComplianceGuidePageMeta) { onBack, openPage, query -> TaxComplianceGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "tax-guide" to entry(TaxGuidePageMeta) { onBack, openPage, query -> TaxGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on the typed surface —
        // ui/account/TaxInformationScreen (GET/PATCH api/profile/tax with the
        // buyer-501 honesty contract), WebView hop retired.
        "tax-information" to entry(TaxInformationPageMeta) { onBack, openPage, query -> TaxInformationScreen(onBack = onBack, openPage = openPage) },
        "team-management" to entry(TeamManagementPageMeta) { onBack, openPage, query -> TeamManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "terms" to entry(TermsPageMeta) { onBack, openPage, query -> TermsScreen(onBack = onBack, openPage = openPage, query = query) },
        "terms-and-conditions" to entry(TermsAndConditionsPageMeta) { onBack, openPage, query -> TermsAndConditionsScreen(onBack = onBack, openPage = openPage, query = query) },
        "terms-faq" to entry(TermsFaqPageMeta) { onBack, openPage, query -> TermsFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "terms-history" to entry(TermsHistoryPageMeta) { onBack, openPage, query -> TermsHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "terms-of-service" to entry(TermsOfServicePageMeta) { onBack, openPage, query -> TermsOfServiceScreen(onBack = onBack, openPage = openPage, query = query) },
        "textiles-fabrics" to entry(TextilesFabricsPageMeta) { onBack, openPage, query -> TextilesFabricsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t303 RESTORES the t281-removed row on a DEDICATED typed surface —
        // ui/account/ThemeSettingsScreen (GET/PATCH api/profile/theme,
        // server-confirmed application through the t280 ThemeController).
        "theme-settings" to entry(ThemeSettingsPageMeta) { onBack, openPage, query -> ThemeSettingsScreen(onBack = onBack, openPage = openPage) },
        "ticket" to entry(TicketPageMeta) { onBack, openPage, query -> TicketScreen(onBack = onBack, openPage = openPage, query = query) },
        // t280 4-b#2: the "ticket-detail" row REMOVED — notification "system"
        // taps (id=<ticketId>) landed on bullets. WebScreen → the SPA's real
        // ticket detail page (reads id/ticketId).
        "top-deals" to entry(TopDealsPageMeta) { onBack, openPage, query -> TopDealsScreen(onBack = onBack, openPage = openPage, query = query) },
        "top-suppliers" to entry(TopSuppliersPageMeta) { onBack, openPage, query -> TopSuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        "toys" to entry(ToysPageMeta) { onBack, openPage, query -> ToysScreen(onBack = onBack, openPage = openPage, query = query) },
        "track-consignment" to entry(TrackConsignmentPageMeta) { onBack, openPage, query -> TrackConsignmentScreen(onBack = onBack, openPage = openPage, query = query) },
        "track-order" to entry(TrackOrderPageMeta) { onBack, openPage, query -> TrackOrderScreen(onBack = onBack, openPage = openPage, query = query) },
        "track-package" to entry(TrackPackagePageMeta) { onBack, openPage, query -> TrackPackageScreen(onBack = onBack, openPage = openPage, query = query) },
        "trade-assurance" to entry(TradeAssurancePageMeta) { onBack, openPage, query -> TradeAssuranceScreen(onBack = onBack, openPage = openPage, query = query) },
        "transaction" to entry(TransactionPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "transaction-detail" to entry(TransactionDetailPageMeta) { onBack, openPage, query -> TransactionDetailScreen(onBack = onBack, openPage = openPage, query = query) },
        "transaction-history" to entry(TransactionHistoryPageMeta) { onBack, openPage, query -> TransactionHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "trending" to entry(TrendingPageMeta) { onBack, openPage, query -> TrendingScreen(onBack = onBack, openPage = openPage, query = query) },
        "trending-now" to entry(TrendingNowPageMeta) { onBack, openPage, query -> TrendingNowScreen(onBack = onBack, openPage = openPage, query = query) },
        "trending-products" to entry(TrendingProductsPageMeta) { onBack, openPage, query -> TrendingProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "trending-products-page" to entry(TrendingProductsPagePageMeta) { onBack, openPage, query -> TrendingProductsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "trending-searches" to entry(TrendingSearchesPageMeta) { onBack, openPage, query -> TrendingSearchesScreen(onBack = onBack, openPage = openPage, query = query) },
        "trending-searches-sub" to entry(TrendingSearchesSubPageMeta) { onBack, openPage, query -> TrendingSearchesSubScreen(onBack = onBack, openPage = openPage, query = query) },
        "trust-center" to entry(TrustCenterPageMeta) { onBack, openPage, query -> TrustCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "trust-safety" to entry(TrustSafetyPageMeta) { onBack, openPage, query -> TrustSafetyScreen(onBack = onBack, openPage = openPage, query = query) },
        "two-factor-auth" to entry(TwoFactorAuthPageMeta) { onBack, openPage, query -> TwoFactorAuthScreen(onBack = onBack, openPage = openPage, query = query) },
        // t277-1c: "undefined" REMOVED — JS openPage(undefined) arrived as the
        // literal "undefined" and rendered the UndefinedScreen stub, masking
        // real bridge bugs; it now falls through to the honest web fallback.
        "upcoming-products" to entry(UpcomingProductsPageMeta) { onBack, openPage, query -> UpcomingProductsScreen(onBack = onBack, openPage = openPage, query = query) },
        "update-changelog" to entry(UpdateChangelogPageMeta) { onBack, openPage, query -> UpdateChangelogScreen(onBack = onBack, openPage = openPage, query = query) },
        "update-history" to entry(UpdateHistoryPageMeta) { onBack, openPage, query -> UpdateHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "upgrade-plan" to entry(UpgradePlanPageMeta) { onBack, openPage, query -> UpgradePlanScreen(onBack = onBack, openPage = openPage, query = query) },
        // t281 5-b: the "upi-payment-setup" row REMOVED — bullet stub;
        // WebScreen → the SPA's real UPI setup page.
        "upload-review-photos" to entry(UploadReviewPhotosPageMeta) { onBack, openPage, query -> UploadReviewPhotosScreen(onBack = onBack, openPage = openPage, query = query) },
        "vat-guide" to entry(VatGuidePageMeta) { onBack, openPage, query -> VatGuideScreen(onBack = onBack, openPage = openPage, query = query) },
        "vendor-registration" to entry(VendorRegistrationPageMeta) { onBack, openPage, query -> VendorRegistrationScreen(onBack = onBack, openPage = openPage, query = query) },
        "verification-center" to entry(VerificationCenterPageMeta) { onBack, openPage, query -> VerificationCenterScreen(onBack = onBack, openPage = openPage, query = query) },
        "verified-suppliers" to entry(VerifiedSuppliersPageMeta) { onBack, openPage, query -> VerifiedSuppliersScreen(onBack = onBack, openPage = openPage, query = query) },
        "version-history" to entry(VersionHistoryPageMeta) { onBack, openPage, query -> VersionHistoryScreen(onBack = onBack, openPage = openPage, query = query) },
        "vip-benefits" to entry(VipBenefitsPageMeta) { onBack, openPage, query -> VipBenefitsScreen(onBack = onBack, openPage = openPage, query = query) },
        "vip-benefits-page" to entry(VipBenefitsPagePageMeta) { onBack, openPage, query -> VipBenefitsPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "vip-club" to entry(VipClubPageMeta) { onBack, openPage, query -> VipClubScreen(onBack = onBack, openPage = openPage, query = query) },
        "vip-membership" to entry(VipMembershipPageMeta) { onBack, openPage, query -> VipMembershipScreen(onBack = onBack, openPage = openPage, query = query) },
        "vip-program" to entry(VipProgramPageMeta) { onBack, openPage, query -> VipProgramScreen(onBack = onBack, openPage = openPage, query = query) },
        "visual-search" to entry(VisualSearchPageMeta) { onBack, openPage, query -> VisualSearchScreen(onBack = onBack, openPage = openPage, query = query) },
        "visual-search-results" to entry(VisualSearchResultsPageMeta) { onBack, openPage, query -> VisualSearchResultsScreen(onBack = onBack, openPage = openPage, query = query) },
        "voice-search" to entry(VoiceSearchPageMeta) { onBack, openPage, query -> VoiceSearchScreen(onBack = onBack, openPage = openPage, query = query) },
        "voice-search-results" to entry(VoiceSearchResultsPageMeta) { onBack, openPage, query -> VoiceSearchResultsScreen(onBack = onBack, openPage = openPage, query = query) },
        "wallet" to entry(WalletPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wallet.WalletScreen(onBack = onBack, openPage = openPage, query = query) },
        "wallet-page" to entry(WalletPagePageMeta) { onBack, openPage, query -> WalletPageScreen(onBack = onBack, openPage = openPage, query = query) },
        "warehouse-locator" to entry(WarehouseLocatorPageMeta) { onBack, openPage, query -> WarehouseLocatorScreen(onBack = onBack, openPage = openPage, query = query) },
        "warehouse-management" to entry(WarehouseManagementPageMeta) { onBack, openPage, query -> WarehouseManagementScreen(onBack = onBack, openPage = openPage, query = query) },
        "warranty-claims" to entry(WarrantyClaimsPageMeta) { onBack, openPage, query -> WarrantyClaimsScreen(onBack = onBack, openPage = openPage, query = query) },
        "week-special" to entry(WeekSpecialPageMeta) { onBack, openPage, query -> WeekSpecialScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-account" to entry(WholesaleAccountPageMeta) { onBack, openPage, query -> WholesaleAccountScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-agreement" to entry(WholesaleAgreementPageMeta) { onBack, openPage, query -> WholesaleAgreementScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-buying" to entry(WholesaleBuyingPageMeta) { onBack, openPage, query -> WholesaleBuyingScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-catalog" to entry(WholesaleCatalogPageMeta) { onBack, openPage, query -> WholesaleCatalogScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-faq" to entry(WholesaleFaqPageMeta) { onBack, openPage, query -> WholesaleFaqScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-pricing" to entry(WholesalePricingPageMeta) { onBack, openPage, query -> WholesalePricingScreen(onBack = onBack, openPage = openPage, query = query) },
        "wholesale-terms" to entry(WholesaleTermsPageMeta) { onBack, openPage, query -> WholesaleTermsScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the curated stub shadowed the TYPED WishlistAnalyticsScreen (ui/wishlist,
        // real wishlist stats) — fully-qualified call, t281 row pattern.
        "wishlist-analytics" to entry(WishlistAnalyticsPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wishlist.WishlistAnalyticsScreen(pageId = "wishlist-analytics", onBack = onBack, openPage = openPage, query = query) },
        // t292: the curated stub shadowed the TYPED WishlistDetailScreen (ui/wishlist,
        // real wishlist detail rails) — fully-qualified call, t281 row pattern.
        "wishlist-detail" to entry(WishlistDetailPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.wishlist.WishlistDetailScreen(pageId = "wishlist-detail", onBack = onBack, openPage = openPage, query = query) },
        "wishlist-share" to entry(WishlistSharePageMeta) { onBack, openPage, query -> WishlistShareScreen(onBack = onBack, openPage = openPage, query = query) },
        "wishlist-share-page" to entry(WishlistSharePagePageMeta) { onBack, openPage, query -> WishlistSharePageScreen(onBack = onBack, openPage = openPage, query = query) },
        "wishlist-shared" to entry(WishlistSharedPageMeta) { onBack, openPage, query -> WishlistSharedScreen(onBack = onBack, openPage = openPage, query = query) },
        "withdraw" to entry(WithdrawPageMeta) { onBack, openPage, query -> WithdrawScreen(onBack = onBack, openPage = openPage, query = query) },
        "withdraw-money" to entry(WithdrawMoneyPageMeta) { onBack, openPage, query -> WithdrawMoneyScreen(onBack = onBack, openPage = openPage, query = query) },
        // t292: the curated stub shadowed the TYPED WriteReviewScreen (ui/reviews,
        // real POST api/reviews + photo upload) — fully-qualified call, t281 pattern.
        "write-review" to entry(WriteReviewPageMeta) { onBack, openPage, query -> com.zylod.wholesale.ui.reviews.WriteReviewScreen(pageId = "write-review", onBack = onBack, openPage = openPage, query = query) },
        "zylod-chunk-warmup-v1" to entry(ZylodChunkWarmupV1PageMeta) { onBack, openPage, query -> ZylodChunkWarmupV1Screen(onBack = onBack, openPage = openPage, query = query) },
        "all-categories" to entry(CategoriesPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.categories.CategoriesScreen(onBack = onBack, openPage = openPage) },
        "buyer-orders" to entry(OrdersPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.orders.OrdersScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "cart" to entry(CartPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.cart.CartScreen(onBack = onBack, openPage = openPage, openAuth = { openPage("login", "") }) },
        "categories" to entry(CategoriesPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.categories.CategoriesScreen(onBack = onBack, openPage = openPage) },
        "categories-page" to entry(CategoriesPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.categories.CategoriesScreen(onBack = onBack, openPage = openPage) },
        "category-browser" to entry(CategoriesPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.categories.CategoriesScreen(onBack = onBack, openPage = openPage) },
        "category-directory" to entry(CategoriesPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.categories.CategoriesScreen(onBack = onBack, openPage = openPage) },
        "daily-deals" to entry(com.zylod.wholesale.ui.discovery.DailyOffersPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.discovery.ScheduledOffersScreen(com.zylod.wholesale.ui.discovery.ScheduledKind.DAILY, onBack, openPage) },
        "deals" to entry(DealsPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.deals.DealsScreen(onBack = onBack, openPage = openPage) },
        "explore" to entry(com.zylod.wholesale.ui.discovery.DiscoveryPageMeta, tabLike = true) { onBack, openPage, query -> com.zylod.wholesale.ui.discovery.DiscoveryScreen(com.zylod.wholesale.ui.discovery.DiscoveryMode.EXPLORE, onBack, openPage, query) },
        "explore-page" to entry(com.zylod.wholesale.ui.discovery.DiscoveryPageMeta, tabLike = true) { onBack, openPage, query -> com.zylod.wholesale.ui.discovery.DiscoveryScreen(com.zylod.wholesale.ui.discovery.DiscoveryMode.EXPLORE, onBack, openPage, query) },
        "favorites" to entry(WishlistPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.WishlistScreen(onBack = onBack, openPage = openPage) },
        "favorites-page" to entry(WishlistPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.WishlistScreen(onBack = onBack, openPage = openPage) },
        "flash-deals" to entry(DealsPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.deals.DealsScreen(onBack = onBack, openPage = openPage) },
        "global-search" to entry(SearchPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.search.SearchScreen(onBack = onBack, openPage = openPage) },
        "global-search-page" to entry(SearchPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.search.SearchScreen(onBack = onBack, openPage = openPage) },
        "home" to entry(HomePageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.home.HomeScreen(onBack = onBack, openPage = openPage) },
        "hot-deals" to entry(DealsPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.deals.DealsScreen(onBack = onBack, openPage = openPage) },
        "notification-center" to entry(NotificationsPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.notifications.NotificationsScreen(onBack = onBack, openPage = openPage) },
        "notifications" to entry(NotificationsPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.notifications.NotificationsScreen(onBack = onBack, openPage = openPage) },
        "notifications-page" to entry(NotificationsPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.notifications.NotificationsScreen(onBack = onBack, openPage = openPage) },
        "profile" to entry(ProfilePageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.profile.ProfileScreen(onBack = onBack, openPage = openPage) },
        "search" to entry(SearchPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.search.SearchScreen(onBack = onBack, openPage = openPage) },
        "search-home" to entry(SearchPageMeta, tabLike = true) { onBack, openPage, _ -> com.zylod.wholesale.ui.search.SearchScreen(onBack = onBack, openPage = openPage) },
        // t277-1c: search-results now forwards the ?query= param into the
        // typed search (saved-search taps + ?page=search-results deep links
        // landed on the bare search tab with the query discarded).
        "search-results" to entry(SearchPageMeta, tabLike = true) { onBack, openPage, query -> com.zylod.wholesale.ui.search.SearchScreen(onBack = onBack, openPage = openPage, initialQuery = com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(query, "query").ifBlank { com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(query, "search") }, initialCategory = com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(query, "category").takeIf(String::isNotBlank)) },
        "wishlist" to entry(WishlistPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.WishlistScreen(onBack = onBack, openPage = openPage) },
        "wishlist-page" to entry(WishlistPageMeta, tabLike = false) { onBack, openPage, _ -> com.zylod.wholesale.ui.wishlist.WishlistScreen(onBack = onBack, openPage = openPage) },
    )

    /** Registry size (diagnostics: "the whole SPA, in Kotlin"). */
    val size: Int get() = all.size
}
