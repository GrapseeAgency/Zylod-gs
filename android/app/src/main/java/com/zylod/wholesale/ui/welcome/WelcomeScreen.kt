package com.zylod.wholesale.ui.welcome

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.TrendingUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.ui.components.ZylodEntrance

// Faithful port of src/components/pages/welcome-page.tsx (mobile layout) —
// Phase 1 welcome gate (spec §3.1). Slide copy is verbatim from SLIDES[].
private data class WelcomeSlide(val title: String, val description: String, val icon: ImageVector)

private val SLIDES = listOf(
    WelcomeSlide(
        "Source Global",
        "Access millions of high-quality products from certified manufacturers worldwide with zero friction.",
        Icons.Outlined.LocalShipping,
    ),
    WelcomeSlide(
        "Trade Securely",
        "Every transaction is protected with escrow payments, verified suppliers, and end-to-end encryption.",
        Icons.Outlined.Shield,
    ),
    WelcomeSlide(
        "Scale Faster",
        "From bulk orders to custom manufacturing, streamline your wholesale operations on one platform.",
        Icons.Outlined.TrendingUp,
    ),
)

private const val ONBOARDING_PREFS = "zylod_onboarding"
private const val ONBOARDING_KEY = "zylod-onboarding-seen"

fun isOnboardingSeen(context: android.content.Context): Boolean =
    context.getSharedPreferences(ONBOARDING_PREFS, android.content.Context.MODE_PRIVATE)
        .getBoolean(ONBOARDING_KEY, false)

fun markOnboardingSeen(context: android.content.Context) {
    context.getSharedPreferences(ONBOARDING_PREFS, android.content.Context.MODE_PRIVATE)
        .edit().putBoolean(ONBOARDING_KEY, true).apply()
}

@Composable
fun WelcomeScreen(
    onCreateBuyerAccount: () -> Unit,
    onSignIn: () -> Unit,
    onContinueAsGuest: () -> Unit,
) {
    val context = LocalContext.current
    // t279 — saveable: rotating mid-onboarding used to jump back to slide 1.
    var slide by rememberSaveable { mutableIntStateOf(0) }
    val isLast = slide == SLIDES.lastIndex

    // CTA callbacks always mark onboarding seen first (web markSeen, L254-256).
    fun complete(action: () -> Unit) {
        markOnboardingSeen(context)
        action()
    }

    ZylodEntrance(Modifier.fillMaxSize()) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            // Keep every action reachable without forcing a 260dp illustration
            // onto shorter phone viewports. Long text and landscape can still
            // scroll; no onboarding stage or account option is removed.
            val compact = maxHeight < 760.dp
            val illustration = minOf(260.dp, (maxHeight * .28f).coerceAtLeast(104.dp),
                (maxWidth - 48.dp).coerceAtLeast(104.dp))
            Column(
                Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.background)
                    // t184: scrollable so short screens / landscape never clip the
                    // carousel or the CTAs (weight spacers replaced with fixed ones —
                    // vertical weight is meaningless under scroll).
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Spacer(Modifier.height(if (compact) 18.dp else 48.dp))
                // Brand header (web: text-2xl font-bold text-[#C8102E])
                Text(
                    "Zylod",
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary,
                )
                Spacer(Modifier.height(if (compact) 16.dp else 32.dp))

                // Illustration circle
                Surface(
                    shape = CircleShape,
                    color = Color.Transparent,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.10f)),
                    modifier = Modifier.size(illustration),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(illustration * (230f / 260f))
                                .background(
                                    Brush.linearGradient(
                                        listOf(
                                            MaterialTheme.colorScheme.primaryContainer,
                                            MaterialTheme.colorScheme.background,
                                        )
                                    ),
                                    CircleShape,
                                ),
                        ) {
                            Icon(
                                SLIDES[slide].icon,
                                contentDescription = SLIDES[slide].title,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(illustration * (96f / 260f)),
                            )
                        }
                    }
                }

                Spacer(Modifier.height(if (compact) 16.dp else 32.dp))
                // Slide copy (keyed re-animation per slide — web SlideContent).
                // t216: the re-animation was CLAIMED but never wired — the inner
                // ZylodEntrance stayed composed across slide changes so its
                // Animatable ran only once, and the dead LaunchedEffect(slide) was
                // a no-op. key(slide) actually re-runs the entrance per slide.
                key(slide) {
                    ZylodEntrance(Modifier.fillMaxWidth()) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                SLIDES[slide].title,
                                fontSize = 26.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.Center,
                                color = MaterialTheme.colorScheme.onBackground,
                            )
                            Spacer(Modifier.height(10.dp))
                            Text(
                                SLIDES[slide].description,
                                fontSize = 15.sp,
                                lineHeight = 22.sp,
                                textAlign = TextAlign.Center,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 8.dp),
                            )
                        }
                    }
                }

                Spacer(Modifier.height(if (compact) 14.dp else 28.dp))
                // Pagination dots (active dot widens — web PaginationDots)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SLIDES.indices.forEach { i ->
                        Box(
                            Modifier
                                .width(if (i == slide) 26.dp else 8.dp)
                                .height(8.dp)
                                .background(
                                    if (i == slide) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                                    RoundedCornerShape(50),
                                ),
                        )
                    }
                }

                Spacer(Modifier.height(if (compact) 16.dp else 32.dp))

                // Primary action: Next → … → Get Started (web handleNext)
                Button(
                    onClick = {
                        if (isLast) complete(onContinueAsGuest) else slide++
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                        .testTag("welcome-primary"),
                ) {
                    Text(
                        if (isLast) "Get Started" else "Next",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Spacer(Modifier.height(if (compact) 6.dp else 12.dp))

                // Phase 1 CTA pair (brief §D.11) — account creation shortcuts.
                if (isLast) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = { complete(onCreateBuyerAccount) },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            ),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .testTag("welcome-create-account"),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
                        ) {
                            Text(
                                "Create buyer account",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                textAlign = TextAlign.Center,
                            )
                        }
                        OutlinedButton(
                            onClick = { complete(onSignIn) },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.primary),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .testTag("welcome-sign-in"),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
                        ) {
                            Text("Sign in", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                }

                // The real f28 device advanced to the last slide but this
                // secondary slot retained the previous Skip label. Recreate
                // the slot on the final-state change; the action remains the
                // same legitimate guest onboarding callback on every slide.
                key(isLast) {
                    TextButton(onClick = { complete(onContinueAsGuest) },
                        modifier = Modifier.testTag("welcome-guest")) {
                        Text(
                            if (isLast) "Continue as guest" else "Skip",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Spacer(Modifier.height(if (compact) 14.dp else 28.dp))
            }
        }
    }
}

