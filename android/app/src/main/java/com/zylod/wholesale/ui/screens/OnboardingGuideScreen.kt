package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.welcome.WelcomePreferencesScreen

/**
 * t233 — NATIVE Kotlin screen for the SPA pageId "onboarding-guide"
 * (src/lib/page-loader.ts registry entry, now owned by Compose — the
 * WebView is fallback-only for unregistered ids).
 *
 * No obvious SPA endpoint feeds this page — it renders its curated Kotlin metadata.
"Onboarding Guide — a Zylod marketplace surface. This long-tail page renders its honest on-device content and links into the live native surfaces around it."
 */
data object OnboardingGuidePageMeta : NativePageMeta() {
    override val pageId = "onboarding-guide"
    override val title = "Onboarding Guide"
    override val category = "Zylod Marketplace"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Browse wholesale products from suppliers on Zylod and order direct — with zero friction."
    override val tabHint = ""
    override val bullets = listOf(
        "Orders start unpaid and are only marked paid once your payment is verified — every status shown in real time.",
        "Add items to your cart, place orders at wholesale quantities, and track each shipment until it arrives.",
    )
    override val related = listOf(
        NativePageLink("home", "Home"),
        NativePageLink("category-browser", "Category Browser"),
        NativePageLink("help-center", "Help Center"),
    )
}

/** Existing registered route remains the owner of the optional local
 * preference step outside first-run onboarding. No profile/server writes. */
@Composable
fun OnboardingGuideScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    WelcomePreferencesScreen(
        onBack = onBack,
        onConfirmed = { if (onBack != null) onBack() else openPage("home", "") },
        onSkip = { openPage("home", "") },
    )
}
