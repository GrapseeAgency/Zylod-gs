package com.zylod.wholesale.ui.discovery

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

internal enum class ScheduledKind(val type: String) { FLASH("flash"), DAILY("daily"), FLASH_DETAIL("flash") }
internal enum class ScheduledStatus { LOADING, PAUSED, UNKNOWN }
internal fun scheduledStatus(response: ScheduledOfferResponse?): ScheduledStatus =
    if (response?.success == true && response.program?.available == false) ScheduledStatus.PAUSED else ScheduledStatus.UNKNOWN

private class ScheduledOffersViewModel(private val context: Context, private val kind: ScheduledKind) : ViewModel() {
    private val _state = MutableStateFlow(ScheduledStatus.LOADING)
    val state: StateFlow<ScheduledStatus> = _state
    private var loading = false
    fun refresh() {
        if (loading) return
        loading = true; _state.value = ScheduledStatus.LOADING
        viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(context)
                val result = ApiClient.retrofit(base).create(ScheduledOfferApi::class.java).status(kind.type)
                _state.value = scheduledStatus(result.body()?.takeIf { result.isSuccessful })
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { _state.value = ScheduledStatus.UNKNOWN }
            finally { loading = false }
        }
    }
}
private class ScheduledOffersFactory(private val context: Context, private val kind: ScheduledKind) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T: ViewModel> create(modelClass: Class<T>): T = ScheduledOffersViewModel(context, kind) as T
}

object DailyOffersPageMeta : NativePageMeta() {
    override val pageId = "daily-deals"
    override val title = "Daily offers"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.DEALS
    override val endpoint = "api/deals?type=daily"
    override val summary = "Read the server-confirmed status of the scheduled offer program."
    override val tabHint = "deals"
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("all-products", "All products"), NativePageLink("new-arrivals", "New arrivals"))
}
@Composable internal fun ScheduledOffersScreen(kind: ScheduledKind, onBack: (() -> Unit)?, openPage: (String, String) -> Unit) {
    val context = LocalContext.current
    val vm: ScheduledOffersViewModel = viewModel(key = "scheduled-" + kind.name, factory = ScheduledOffersFactory(context.applicationContext, kind))
    val state by vm.state.collectAsStateWithLifecycle()
    var information by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { vm.refresh() }
    val daily = kind == ScheduledKind.DAILY
    val detail = kind == ScheduledKind.FLASH_DETAIL
    val title = if (daily) zText("আজকের অফার", "Daily offers") else if (detail)
        zText("ফ্ল্যাশ অফারের বিস্তারিত", "Flash offer details") else zText("ফ্ল্যাশ অফার", "Flash offers")
    val paused = state == ScheduledStatus.PAUSED
    val status = when (state) {
        ScheduledStatus.LOADING -> zText("অবস্থা যাচাই হচ্ছে…", "Checking availability…")
        ScheduledStatus.PAUSED -> zText("বর্তমানে বন্ধ", "Currently paused")
        ScheduledStatus.UNKNOWN -> zText("অবস্থা নিশ্চিত নয়", "Availability not confirmed")
    }
    val reason = if (paused) zText("সরবরাহকারীর সম্মতি, স্টক বরাদ্দ এবং চেকআউট মূল্য যাচাই না হওয়া পর্যন্ত ফ্ল্যাশ ও দৈনিক অফার বন্ধ।",
        "Flash and daily offers are paused until supplier consent, stock allocation and checkout pricing are verified.")
    else zText("যাচাই করা অফার ও দাম পাওয়া যায়নি। এই অ্যাপে নির্ধারিত অফার কেনা যাবে না।",
        "Verified offers and prices are unavailable. Scheduled offer purchases are not available in this app.")
    AuthReferenceFrame(
        modifier = Modifier.testTag("scheduled-" + kind.name.lowercase()),
        title = title, onBack = onBack, action = zText("সাধারণ ক্যাটালগ", "Browse ordinary catalog"),
        onAction = { openPage("all-products", "") },
    ) {
        Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth().testTag("scheduled-offer-status")) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(title, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Text(status, color = MaterialTheme.colorScheme.primary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                if (state == ScheduledStatus.LOADING) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                else Text(reason, fontSize = 14.sp)
            }
        }
        if (state == ScheduledStatus.UNKNOWN) AuthReferenceLink(zText("আবার চেষ্টা করুন", "Retry"), vm::refresh)
        if (!detail) {
            if (daily) {
                AuthReferenceLink(zText("আজকের অফারের শর্ত", "Daily offer terms"), { information = "terms" })
                AuthReferenceLink(zText("আগামী অফার", "Upcoming offers"), { information = "future" })
                AuthReferenceLink(zText("ফ্ল্যাশ অফার", "Flash offers"), { openPage("flash-deals", "") })
            } else {
                AuthReferenceLink(zText("ফ্ল্যাশ অফারের বিস্তারিত", "Flash offer details"), { openPage("flash-sale-page", "") })
                AuthReferenceLink(zText("শেষ হয়ে যাওয়া অফার", "Ended offers"), { information = "ended" })
                AuthReferenceLink(zText("আজকের অফার", "Daily offers"), { openPage("daily-deals", "") })
            }
        }
        AuthReferenceLink(zText("নতুন পণ্য দেখুন", "Browse new arrivals"), { openPage("new-arrivals", "") })
    }
    information?.let { kindInfo ->
        AlertDialog(onDismissRequest = { information = null },
            title = { Text(when (kindInfo) {
                "terms" -> zText("আজকের অফারের শর্ত", "Daily offer terms")
                "future" -> zText("আগামী অফার", "Upcoming offers")
                else -> zText("শেষ হয়ে যাওয়া অফার", "Ended offers")
            }) },
            text = { Column {
                Text(status, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(when (kindInfo) {
                    "terms" -> reason
                    "future" -> zText("যাচাই করা আগামী অফারের সময় প্রকাশিত হয়নি।", "No verified future offer schedule is published.")
                    else -> zText("এই তালিকায় যাচাই করা শেষ হয়ে যাওয়া অফারের রেকর্ড নেই।", "No verified ended-offer history is available in this listing.")
                })
                AuthReferenceLink(if (kindInfo == "future") zText("নতুন পণ্য", "New arrivals") else zText("সাধারণ ক্যাটালগ", "Ordinary catalog"),
                    { information = null; openPage(if (kindInfo == "future") "new-arrivals" else "all-products", "") })
            } },
            confirmButton = { TextButton(onClick = { information = null }) { Text(zText("ফিরে যান", "Go back")) } },
        )
    }
}
