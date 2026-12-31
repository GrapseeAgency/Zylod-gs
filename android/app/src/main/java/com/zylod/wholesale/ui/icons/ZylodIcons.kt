package com.zylod.wholesale.ui.icons

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Icon as MaterialIcon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

/**
 * One rounded, 24-grid, 2px-stroke Lucide icon family for all native routes.
 * Legacy material vector identities are resolved here so navigation, semantic
 * labels, and page-specific tint/size/state remain intact. The source mapping
 * is checked against every material-symbol call site in the Android tree.
 * Custom vector/bitmap/painter brand art retains its original geometry.
 */
object ZylodIcons {
    private val cache = mutableMapOf<String, ImageVector>()

    fun glyph(name: String, filled: Boolean = false, mirrored: Boolean = false): ImageVector {
        // An unrecognised decorative glyph must never take the entire account screen down.
        // All current app glyphs are validated against the real registry, not this fallback.
        val key = LucideGlyphs.key(name) ?: "info"
        val fill = filled && key in setOf("house", "heart", "star")
        val id = "zylod:$key:$fill:$mirrored"
        return synchronized(cache) {
            cache.getOrPut(id) {
                val builder = ImageVector.Builder(
                    name = id, defaultWidth = 24.dp, defaultHeight = 24.dp,
                    viewportWidth = 24f, viewportHeight = 24f, autoMirror = mirrored,
                )
                val paths = if (fill && key == "house") listOf("M2.8 10.5 L10.7 3.6 Q12 2.5 13.3 3.6 L21.2 10.5 Q22 11.3 22 12.5 V20 Q22 21.5 20.5 21.5 H15.5 V15 Q15.5 13.5 14 13.5 H10 Q8.5 13.5 8.5 15 V21.5 H3.5 Q2 21.5 2 20 V12.5 Q2 11.3 2.8 10.5 Z")
                    else requireNotNull(LucideGlyphs.paths(key))
                paths.forEach { d ->
                    builder.addPath(
                        pathData = PathParser().parsePathString(d).toNodes(),
                        fill = if (fill) SolidColor(Color.Black) else null,
                        stroke = if (fill && key == "house") null else SolidColor(Color.Black),
                        strokeLineWidth = 2f,
                        strokeLineCap = StrokeCap.Round,
                        strokeLineJoin = StrokeJoin.Round,
                    )
                }
                builder.build()
            }
        }
    }

    internal fun replace(vector: ImageVector): ImageVector {
        if (vector.name.startsWith("zylod:")) return vector
        val materialName = vector.name.substringAfterLast('.')
        if (LucideGlyphs.key(materialName) == null) return vector
        return glyph(
            name = materialName,
            filled = vector.name.contains("Filled.") || materialName == "Favorite",
            mirrored = vector.autoMirror,
        )
    }
}

@Composable
fun Icon(
    imageVector: ImageVector,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
) {
    val glyph = remember(imageVector) { ZylodIcons.replace(imageVector) }
    MaterialIcon(glyph, contentDescription, modifier, tint)
}

@Composable
fun Icon(
    painter: Painter,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
) = MaterialIcon(painter, contentDescription, modifier, tint)

@Composable
fun Icon(
    bitmap: ImageBitmap,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
) = MaterialIcon(bitmap, contentDescription, modifier, tint)
