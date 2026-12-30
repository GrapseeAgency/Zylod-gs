package com.zylod.wholesale.ui.welcome

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.R
import com.zylod.wholesale.ui.home.ZylodMark
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

private const val ONBOARDING_PREFS = "zylod_onboarding"
private const val ONBOARDING_KEY = "zylod-onboarding-seen"
private const val BUSINESS_HINT_KEY = "confirmed_business_hint"
private fun onboardingPrefs(context: Context) = context.getSharedPreferences(ONBOARDING_PREFS, Context.MODE_PRIVATE)

fun isOnboardingSeen(context: Context): Boolean = onboardingPrefs(context).getBoolean(ONBOARDING_KEY, false)

fun markOnboardingSeen(context: Context) {
    onboardingPrefs(context).edit().putBoolean(ONBOARDING_KEY, true).apply()
}

private enum class WelcomeStep { Main, GuestReview, Preferences }

@Composable
fun WelcomeScreen(
    onCreateBuyerAccount: () -> Unit,
    onSignIn: () -> Unit,
    onContinueAsGuest: () -> Unit,
    onHelp: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    var step by rememberSaveable { mutableStateOf(WelcomeStep.Main) }
    var more by remember { mutableStateOf(false) }
    fun complete(action: () -> Unit) {
        markOnboardingSeen(context)
        action()
    }
    BackHandler(enabled = step != WelcomeStep.Main) { step = WelcomeStep.Main }
    when (step) {
        WelcomeStep.Main -> WelcomeFrame(
            tag = "design-008-welcome",
            actionTag = "welcome-primary",
            action = zText("শুরু করুন", "Get started"),
            onAction = { complete(onCreateBuyerAccount) },
            onBack = { step = WelcomeStep.GuestReview },
            trailing = {
                Box {
                    IconButton(onClick = { more = true }, modifier = Modifier.size(48.dp).testTag("welcome-more")) {
                        Icon(ZylodIcons.glyph("MoreHorizontal"), zText("অন্য বিকল্প", "More options"))
                    }
                    DropdownMenu(expanded = more, onDismissRequest = { more = false }) {
                        DropdownMenuItem(
                            text = { Text(zText("প্রাথমিক পছন্দ", "Initial preferences")) },
                            modifier = Modifier.testTag("welcome-menu-preferences"),
                            onClick = { more = false; step = WelcomeStep.Preferences },
                        )
                        DropdownMenuItem(
                            text = { Text(zText("অতিথি হিসেবে কেনাকাটা", "Shop as guest")) },
                            modifier = Modifier.testTag("welcome-menu-guest"),
                            onClick = { more = false; step = WelcomeStep.GuestReview },
                        )
                        if (onHelp != null) DropdownMenuItem(
                            text = { Text(zText("সহায়তা", "Help")) },
                            onClick = { more = false; onHelp() },
                        )
                    }
                }
            },
        ) {
            Column(
                Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                ZylodMark(Modifier.size(54.dp))
                Text(zText("স্বাগতম", "Welcome"), fontSize = 24.sp, fontWeight = FontWeight.Black,
                    textAlign = TextAlign.Center, modifier = Modifier.testTag("welcome-heading"))
                Text(zText("আপনার দোকানের জন্য পাইকারি কেনাকাটা", "Wholesale shopping for your store"),
                    fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center)
            }
            // Existing published wholesale warehouse artwork; no private
            // design screenshots, product prices, counts, or live stock claims.
            Image(
                painter = painterResource(R.drawable.home_wholesale_warehouse),
                contentDescription = null,
                modifier = Modifier.fillMaxWidth().aspectRatio(2.62f).clip(RoundedCornerShape(12.dp)),
                contentScale = ContentScale.Crop,
            )
            WelcomeFeature("package", zText("পণ্য খুঁজুন", "Find products"),
                zText("ক্যাটাগরি ও সরবরাহকারী দেখুন", "Browse categories and suppliers"), "welcome-find-products")
            WelcomeFeature("circle", zText("পরিমাণ অনুযায়ী কিনুন", "Buy by quantity"),
                zText("ন্যূনতম অর্ডার ও মূল্য যাচাই করুন", "Review minimum order quantities and prices"), "welcome-quantity")
            WelcomeFeature("package", zText("অর্ডারের খোঁজ রাখুন", "Track your orders"),
                zText("এক জায়গায় সবকিছু", "Keep everything in one place"), "welcome-track-orders")
            WelcomeFeature("circle", zText("অ্যাকাউন্ট আছে?", "Already have an account?"),
                zText("লগইন করুন", "Sign in"), "welcome-sign-in", onClick = { complete(onSignIn) })
            TextButton(onClick = { step = WelcomeStep.GuestReview },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("welcome-guest")) {
                Text(zText("অতিথি হিসেবে কেনাকাটা", "Shop as guest"), fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
        }
        WelcomeStep.GuestReview -> WelcomeFrame(
            tag = "design-008-01-guest-review",
            actionTag = "welcome-guest-confirm",
            action = zText("পর্যালোচনা শেষ", "Finish review"),
            onAction = { complete(onContinueAsGuest) },
            onBack = { step = WelcomeStep.Main },
        ) {
            Text(zText("অতিথি হিসেবে কেনাকাটা", "Shop as guest"), fontSize = 22.sp, fontWeight = FontWeight.Black)
            WelcomeCard {
                WelcomeSummary(zText("কি করতে পারবেন", "Available to you"),
                    zText("পণ্য ও মূল্য দেখতে", "View products and prices"), tag = "welcome-guest-available")
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                WelcomeSummary(zText("অ্যাকাউন্ট দরকার", "Account required"),
                    zText("অর্ডার, সংরক্ষণ", "Ordering, saving"), link = true,
                    tag = "welcome-guest-login", onClick = { complete(onSignIn) })
            }
        }
        WelcomeStep.Preferences -> WelcomePreferencesScreen(
            onBack = { step = WelcomeStep.Main },
            onConfirmed = { step = WelcomeStep.Main },
            onSkip = { complete(onContinueAsGuest) },
        )
    }
}

@Composable
private fun WelcomeFrame(
    tag: String, actionTag: String, action: String, onAction: () -> Unit,
    onBack: (() -> Unit)?, enabled: Boolean = true, trailing: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Scaffold(
        modifier = Modifier.fillMaxSize().testTag(tag),
        containerColor = MaterialTheme.colorScheme.background,
        // Root already owns Android's safe area. No simulated status/navigation bars.
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            Column(Modifier.background(MaterialTheme.colorScheme.background)) {
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 6.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    if (onBack != null) IconButton(onClick = onBack, modifier = Modifier.size(48.dp).testTag("welcome-back")) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, zText("ফিরে যান", "Go back"))
                    } else Spacer(Modifier.width(8.dp))
                    Text(zText("স্বাগতম", "Welcome"), modifier = Modifier.weight(1f).padding(vertical = 8.dp),
                        fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    trailing?.invoke()
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        },
        bottomBar = {
            Surface(color = MaterialTheme.colorScheme.surfaceContainer) {
                Column {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Button(onClick = onAction, enabled = enabled, shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp).fillMaxWidth()
                            .heightIn(min = 48.dp).testTag(actionTag)) {
                        Text(action, fontSize = 14.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                    }
                }
            }
        },
    ) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).testTag("welcome-scroll")
                .verticalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp), content = content,
        )
    }
}

@Composable
private fun WelcomeCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 12.dp), content = content)
    }
}

@Composable
private fun WelcomeFeature(
    glyph: String, title: String, description: String, tag: String, onClick: (() -> Unit)? = null,
) {
    Surface(
        modifier = Modifier.fillMaxWidth().heightIn(min = 57.dp).testTag(tag)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier),
        shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(33.dp).background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(9.dp)),
                contentAlignment = Alignment.Center) {
                // Use the rounded Lucide native icon set, not screenshots.
                val tint = MaterialTheme.colorScheme.primary
                if (glyph == "circle") Canvas(Modifier.size(20.dp)) {
                    drawCircle(tint, radius = size.minDimension * .4f, style = Stroke(1.5.dp.toPx()))
                    drawCircle(tint, radius = size.minDimension * .08f)
                } else Icon(ZylodIcons.glyph("Package"), null,
                    modifier = Modifier.size(20.dp), tint = tint)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Text(description, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (onClick != null) Icon(ZylodIcons.glyph("KeyboardArrowRight"), null, Modifier.size(18.dp))
        }
    }
}

@Composable
private fun WelcomeSummary(
    label: String, value: String, tag: String, link: Boolean = false, onClick: (() -> Unit)? = null,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(tag)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
        Text(value, modifier = Modifier.weight(1f), textAlign = TextAlign.End, fontSize = 14.sp,
            fontWeight = FontWeight.Bold, color = if (link) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
    }
}

/** Both the welcome step and the existing onboarding-guide route use this
 * single native owner. Draft choices do not persist until confirmation. */
@Composable
internal fun WelcomePreferencesScreen(
    onBack: (() -> Unit)?, onConfirmed: () -> Unit, onSkip: () -> Unit,
) {
    val prefs = onboardingPrefs(LocalContext.current)
    var selected by rememberSaveable { mutableStateOf(BusinessHint.fromSaved(prefs.getString(BUSINESS_HINT_KEY, null))) }
    var failed by remember { mutableStateOf(false) }
    val language = LocalZylodLanguage.current
    WelcomeFrame(
        tag = "design-008-02-preferences",
        actionTag = "welcome-preferences-confirm",
        action = zText("নির্বাচন করুন", "Confirm selection"),
        onAction = {
            selected?.let { hint ->
                if (prefs.edit().putString(BUSINESS_HINT_KEY, hint.wire).commit()) onConfirmed()
                else failed = true
            }
        },
        onBack = onBack, enabled = selected != null,
    ) {
        Text(zText("প্রাথমিক পছন্দ", "Initial preferences"), fontSize = 22.sp, fontWeight = FontWeight.Black)
        WelcomeCard {
            WelcomeSummary(zText("ভাষা", "Language"), language.choose("বাংলা", "English"), tag = "welcome-language")
        }
        Text(zText("ব্যবসার ধরন", "Business type"), fontSize = 16.sp, fontWeight = FontWeight.Bold)
        BusinessHint.entries.forEach { hint ->
            val active = selected == hint
            Surface(
                shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, if (active) MaterialTheme.colorScheme.primary.copy(alpha = .5f)
                    else MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).testTag("welcome-business-" + hint.wire)
                    .selectable(selected = active, role = Role.RadioButton, onClick = { failed = false; selected = hint }),
            ) {
                Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = active, onClick = null)
                    Spacer(Modifier.width(12.dp))
                    Text(if (hint == BusinessHint.Retail) zText("খুচরা", "Retail") else zText("পাইকার", "Wholesale"),
                        fontSize = 14.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        Text(zText("এটি শুধু এই ডিভাইসের পছন্দ, অ্যাকাউন্ট বা ব্যবসার যাচাই নয়।",
            "This is a preference on this device, not an account or business verification."),
            fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        WelcomeCard {
            WelcomeSummary(zText("এড়িয়ে যান", "Skip"), zText("হোম", "Home"), link = true,
                tag = "welcome-preferences-skip", onClick = onSkip)
        }
        if (failed) Text(zText("পছন্দ সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।", "Couldn't save the preference. Try again."),
            color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("welcome-preference-error"))
    }
}
