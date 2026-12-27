package com.zylod.wholesale.ui.home

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.icons.Icon

/** Native visual tokens sampled from the approved red/porcelain Home reference.
 * Dark mode remains a deliberate contrast-safe adaptation, not a forced theme.
 */
internal data class HomePalette(
    val canvas: Color, val card: Color, val photo: Color, val border: Color,
    val ink: Color, val muted: Color, val red: Color, val pink: Color,
    val hero: Color, val dark: Boolean,
)

@Composable
internal fun homePalette(): HomePalette {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() < 0.3f
    return if (dark) HomePalette(
        canvas = scheme.background, card = scheme.surfaceContainer, photo = scheme.surfaceVariant,
        border = scheme.outline, ink = scheme.onSurface, muted = scheme.onSurfaceVariant,
        red = Color(0xFFFF6371), pink = Color(0xFF432027), hero = Color(0xFF301B20), dark = true,
    ) else HomePalette(
        canvas = Color(0xFFF8F4F5), card = Color(0xFFFFFDFD), photo = Color(0xFFF4F0F0),
        border = Color(0xFFEDE7E8), ink = Color(0xFF171113), muted = Color(0xFF655E66),
        red = Color(0xFFD90018), pink = Color(0xFFFFE2E5), hero = Color(0xFFFFE8E9), dark = false,
    )
}

@Composable
internal fun ZylodMark(modifier: Modifier = Modifier) {
    val color = homePalette().red
    Canvas(modifier) {
        // Rounded, slanted Z silhouette; a vector logo, not a text-glyph stand-in.
        val w = size.width
        val h = size.height
        val p = Path().apply {
            moveTo(w*.20f,h*.08f); lineTo(w*.87f,h*.08f)
            cubicTo(w*1.01f,h*.08f,w*1.02f,h*.25f,w*.90f,h*.37f)
            lineTo(w*.47f,h*.72f); lineTo(w*.84f,h*.72f)
            cubicTo(w*.96f,h*.72f,w*.98f,h*.87f,w*.87f,h*.94f)
            lineTo(w*.12f,h*.94f); cubicTo(-w*.01f,h*.94f,-w*.02f,h*.80f,w*.08f,h*.69f)
            lineTo(w*.55f,h*.29f); lineTo(w*.17f,h*.29f)
            cubicTo(w*.02f,h*.29f,w*.05f,h*.08f,w*.20f,h*.08f); close()
        }
        drawPath(p, color)
    }
}

@Composable
internal fun ReferenceAction(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    badge: Boolean = false,
    narrow: Boolean = false,
) {
    val p = homePalette()
    // Keep the real 44dp interaction region while matching the smaller,
    // softer visible circle in 30398.png (the previous 44dp fill looked huge).
    Box(
        modifier.size(44.dp).clickable(onClickLabel = label, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(if (narrow) 30.dp else 33.dp).shadow(.9.dp, CircleShape).clip(CircleShape).background(p.card),
            contentAlignment = Alignment.Center) {
            Icon(icon, label, tint = p.ink, modifier = Modifier.size(if (narrow) 18.dp else 19.dp))
            if (badge) Box(
                Modifier.align(Alignment.TopEnd).size(10.dp).clip(CircleShape).background(p.card),
                contentAlignment = Alignment.Center,
            ) { Box(Modifier.size(7.dp).clip(CircleShape).background(p.red)) }
        }
    }
}
