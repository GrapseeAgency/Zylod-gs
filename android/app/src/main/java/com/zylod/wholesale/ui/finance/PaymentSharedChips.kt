package com.zylod.wholesale.ui.finance

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// Shared by funding/withdrawal flows independently of the register.
@Composable
internal fun FilterChipButton(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainer,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick),
    ) {
        Text(
            label,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            color = if (selected) {
                MaterialTheme.colorScheme.onPrimary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
        )
    }
}

@Composable
internal fun PaymentStatusChip(status: String?) {
    Surface(
        color = paymentStatusTint(status).copy(alpha = 0.12f),
        shape = RoundedCornerShape(50),
    ) {
        Text(
            status?.trim()?.uppercase()?.takeIf(String::isNotEmpty) ?: "UNKNOWN",
            fontSize = 9.sp,
            fontWeight = FontWeight.Black,
            color = paymentStatusTint(status),
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
        )
    }
}

/**
 * The web's three-way status coloring (success → emerald, pending → amber,
 * everything else → rose) mapped onto the theme roles so it reads in dark
 * mode too.
 */
@Composable
private fun paymentStatusTint(status: String?): Color = when (status?.trim()?.lowercase()) {
    "success" -> Color(0xFF2E7D32)
    "pending" -> Color(0xFFB26A00)
    else -> MaterialTheme.colorScheme.error
}
