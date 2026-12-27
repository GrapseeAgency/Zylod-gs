package com.zylod.wholesale.ui.home

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons

/**
 * Small original vector category illustrations, following the approved
 * object-based rail rather than emoji or arbitrary product photos.
 * The live category slug assigns the semantic illustration; its real
 * name and destination remain the API category.
 */
@Composable
internal fun CategoryArtwork(kind: CategoryArtKind, modifier: Modifier = Modifier) {
    val palette = homePalette()
    if (kind == CategoryArtKind.Other) {
        Icon(ZylodIcons.glyph("Package"), null, modifier = modifier, tint = palette.red)
        return
    }
    Canvas(modifier) {
        withTransform({ scale(size.width / 48f, size.height / 48f, pivot = Offset.Zero) }) {
            when (kind) {
                CategoryArtKind.All -> {
                    for (x in listOf(7f, 25f)) for (y in listOf(7f, 25f)) {
                        drawRoundRect(palette.red, Offset(x, y), Size(15f, 15f), CornerRadius(5f))
                        drawRoundRect(Color.White.copy(alpha = .18f), Offset(x+2, y+2), Size(10f, 2f), CornerRadius(1f))
                    }
                }
                CategoryArtKind.More -> repeat(3) { drawCircle(palette.ink, radius = 3.3f, center = Offset(12f + 12f * it, 24f)) }
                CategoryArtKind.Food -> groceries()
                CategoryArtKind.Fashion -> shirt()
                CategoryArtKind.Electronics -> laptop()
                CategoryArtKind.Home -> cookware()
                CategoryArtKind.Beauty -> bottles()
                CategoryArtKind.Packaging -> cardboard()
                CategoryArtKind.Other -> Unit
            }
        }
    }
}

private fun DrawScope.groceries() {
    // Greens, oranges and produce above the basket.
    drawOval(Color(0xFF5A943B), Offset(20f, 2f), Size(13f, 22f))
    drawOval(Color(0xFF84AF39), Offset(28f, 1f), Size(10f, 22f))
    drawOval(Color(0xFF258449), Offset(34f, 6f), Size(12f, 16f))
    drawCircle(Color(0xFFFBAA16), 8f, Offset(13f, 16f))
    drawCircle(Color(0xFFFFC044), 7f, Offset(22f, 12f))
    drawCircle(Color(0xFFED731E), 7f, Offset(33f, 19f))
    drawCircle(Color(0xFFFED656), 3f, Offset(11f, 12f))
    val basket = Path().apply { moveTo(4f, 21f); lineTo(44f, 21f); lineTo(39f, 40f); quadraticBezierTo(38f, 44f, 34f, 44f); lineTo(14f,44f); quadraticBezierTo(10f,44f,9f,40f); close() }
    drawPath(basket, Brush.verticalGradient(listOf(Color(0xFFF9AF32), Color(0xFFF47720)), startY = 21f, endY = 44f))
    drawPath(basket, Color(0xFFB85D1D), style = Stroke(1f))
    drawRoundRect(Color(0xFFFFCA61), Offset(3f,20f), Size(42f,5f), CornerRadius(2.5f))
    for (x in listOf(13f, 20f, 27f, 34f)) for (y in listOf(30f, 36f)) drawRoundRect(Color(0xFFB45A22), Offset(x,y),Size(3f,4f),CornerRadius(1.1f))
}

private fun DrawScope.shirt() {
    val body = Path().apply {
        moveTo(16f,5f); lineTo(10f,7f); lineTo(2f,17f); lineTo(11f,25f); lineTo(15f,20f);
        lineTo(15f,42f); quadraticBezierTo(24f,45f,39f,42f); lineTo(39f,20f); lineTo(43f,23f);
        lineTo(48f,16f); lineTo(38f,7f); lineTo(31f,5f); close()
    }
    drawPath(body, Brush.horizontalGradient(listOf(Color(0xFFFA786D), Color(0xFFFFB0A5), Color(0xFFEC4A4B)), startX = 4f, endX = 44f))
    drawPath(body, Color(0xFFBA303A), style = Stroke(1.3f))
    val collar=Path().apply { moveTo(16f,5f); lineTo(24f,14f); lineTo(31f,5f); lineTo(34f,8f); lineTo(31f,15f); lineTo(24f,12f); lineTo(19f,16f); close() }
    drawPath(collar, Color(0xFFF0474D))
    drawPath(collar, Color(0xFFB52F3F), style = Stroke(1.1f))
    drawLine(Color(0xFFCC4A50), Offset(24f,14f),Offset(24f,41f),strokeWidth=1.1f)
    for(y in listOf(19f, 25f, 31f, 37f)) drawCircle(Color(0xFFFFDBD1), .9f, Offset(26f,y))
    drawLine(Color(0xFFFFC3B4),Offset(18f,24f),Offset(18f,40f),strokeWidth=1.3f,cap=StrokeCap.Round)
}

private fun DrawScope.laptop() {
    drawRoundRect(Color(0xFF252F3A), Offset(7f,7f), Size(34f,28f), CornerRadius(3f))
    drawRoundRect(Brush.linearGradient(listOf(Color(0xFF8CC8EB),Color(0xFF507FA8))), Offset(10f,10f), Size(28f,22f), CornerRadius(1f))
    val shine=Path().apply { moveTo(12f,12f); lineTo(30f,12f); lineTo(15f,27f); lineTo(12f,27f); close() }
    drawPath(shine, Color.White.copy(alpha=.21f))
    val keyboard = Path().apply { moveTo(7f,34f);lineTo(41f,34f);lineTo(47f,41f);quadraticBezierTo(47f,43f,44f,43f);lineTo(4f,43f);quadraticBezierTo(1f,43f,1f,41f);close() }
    drawPath(keyboard, Brush.verticalGradient(listOf(Color(0xFFBAC3C9),Color(0xFF394653)), startY=34f,endY=43f))
    drawRoundRect(Color(0xFF283846),Offset(11f,35f),Size(26f,3f),CornerRadius(1f))
    drawRoundRect(Color(0xFFCFD2D4),Offset(19f,39f),Size(10f,1.8f),CornerRadius(.6f))
}

private fun DrawScope.cookware() {
    drawRoundRect(Color(0xFF626A71),Offset(0f,20f),Size(11f,4.5f),CornerRadius(2f))
    drawRoundRect(Color(0xFF626A71),Offset(37f,20f),Size(11f,4.5f),CornerRadius(2f))
    val pot = Path().apply {moveTo(7f,17f); lineTo(41f,17f); lineTo(38f,37f); quadraticBezierTo(37f,43f,25f,43f); quadraticBezierTo(11f,43f,10f,37f); close()}
    drawPath(pot, Brush.horizontalGradient(listOf(Color(0xFF626D75),Color(0xFFDCE4E8),Color(0xFF9AA4AC),Color(0xFF525D65)), startX=7f,endX=41f))
    drawPath(pot, Color(0xFF65717A), style=Stroke(1f))
    drawOval(Brush.horizontalGradient(listOf(Color(0xFF6B757D), Color(0xFFF3F5F7), Color(0xFF8A939B)), startX=5f,endX=43f), Offset(5f,10f),Size(38f,11f))
    drawOval(Color(0xFF636F77),Offset(5f,10f),Size(38f,11f),style=Stroke(1f))
    drawRoundRect(Color(0xFF333940),Offset(20f,5f),Size(8f,5f),CornerRadius(2f))
    drawLine(Color.White.copy(alpha=.65f),Offset(15f,23f),Offset(16f,37f),strokeWidth=2f,cap=StrokeCap.Round)
}

private fun DrawScope.bottles() {
    fun DrawScope.bottle(x:Float, y:Float, w:Float, h:Float, dark:Color, light:Color) {
        drawRoundRect(dark,Offset(x+w*.32f,y),Size(w*.36f,6f),CornerRadius(1f))
        drawRoundRect(light, Offset(x+w*.25f,y-2f), Size(w*.5f,3.5f), CornerRadius(1f))
        drawRoundRect(Brush.horizontalGradient(listOf(dark,light,dark),startX=x,endX=x+w),Offset(x,y+6f),Size(w,h),CornerRadius(4f))
        drawRoundRect(Color.White.copy(alpha=.28f),Offset(x+2f,y+12f),Size(2.4f,h-8f),CornerRadius(1.2f))
        drawRoundRect(Color.White.copy(alpha=.35f),Offset(x+3f,y+17f),Size(w-6f,10f),CornerRadius(1f))
    }
    bottle(4f,7f,16f,32f,Color(0xFFDD958C),Color(0xFFFFDDD2))
    bottle(25f,4f,18f,35f,Color(0xFFE25F43),Color(0xFFFFA58A))
}


private fun DrawScope.cardboard() {
    // Warm carton artwork for the actual Packaging category, matching the
    // object illustration family rather than pretending a missing beauty tile.
    val left = Path().apply { moveTo(5f, 14f); lineTo(23.5f, 24f); lineTo(23.5f, 45f); lineTo(5f, 34f); close() }
    val right = Path().apply { moveTo(23.5f,24f); lineTo(44f,14f); lineTo(44f,34f); lineTo(23.5f,45f); close() }
    val top = Path().apply { moveTo(5f,14f); lineTo(24f,4f); lineTo(44f,14f); lineTo(23.5f,24f); close() }
    drawPath(left, Brush.horizontalGradient(listOf(Color(0xFFBC783D), Color(0xFFE7AF70)), startX=5f,endX=24f))
    drawPath(right, Brush.horizontalGradient(listOf(Color(0xFFE7AF70),Color(0xFFBD783E)),startX=24f,endX=44f))
    drawPath(top, Brush.verticalGradient(listOf(Color(0xFFF5CD9A),Color(0xFFDDA162)),startY=4f,endY=24f))
    val tape = Path().apply { moveTo(13f,10f); lineTo(32f,20f); lineTo(37f,17f); lineTo(18f,7f); close() }
    drawPath(tape, Color(0xFFF6DBB6))
    drawPath(left,Color(0xFF9A6036),style=Stroke(.8f))
    drawPath(right,Color(0xFF9A6036),style=Stroke(.8f))
    drawPath(top,Color(0xFFAA794D),style=Stroke(.8f))
    drawLine(Color(0xFF80512D),Offset(28f,34f),Offset(39f,28.5f),strokeWidth=1f,cap=StrokeCap.Round)
    drawLine(Color(0xFF80512D),Offset(28f,37f),Offset(35f,33.5f),strokeWidth=1f,cap=StrokeCap.Round)
}
