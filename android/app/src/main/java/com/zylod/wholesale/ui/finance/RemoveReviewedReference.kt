package com.zylod.wholesale.ui.finance

import kotlinx.coroutines.CancellationException

internal enum class RemovalResult { Changed, NoLongerListed, Unconfirmed, ReadFailed, SessionChanged }

/** No optimistic deletion: the exact reviewed item must still exist before the
 * single write. A lost acknowledgement is resolved only by a subsequent owner read. */
internal suspend fun <T> removeReviewedReference(
    reviewed: T,
    current: () -> Boolean,
    readMatching: suspend () -> T?,
    removeOnce: suspend () -> Unit
): RemovalResult {
    if (!current()) return RemovalResult.SessionChanged
    val before = try { readMatching() } catch (e: CancellationException) { throw e }
        catch (_: Exception) { return RemovalResult.ReadFailed }
    if (!current()) return RemovalResult.SessionChanged
    if (before != reviewed) return RemovalResult.Changed
    try { removeOnce() } catch (e: CancellationException) { throw e } catch (_: Exception) { /* acknowledgement unknown */ }
    if (!current()) return RemovalResult.SessionChanged
    val after = try { readMatching() } catch (e: CancellationException) { throw e }
        catch (_: Exception) { return RemovalResult.Unconfirmed }
    return when {
        !current() -> RemovalResult.SessionChanged
        after == null -> RemovalResult.NoLongerListed
        else -> RemovalResult.Unconfirmed
    }
}
