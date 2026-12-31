package com.zylod.wholesale.ui.account
import androidx.compose.runtime.Composable
/** This route files an owner-reviewed privacy request. It must never call the
 * unrelated account-suspension writer or assert that any record was erased. */
@Composable fun DeleteAccountScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit){PrivacyRequestScreen(onBack,openPage,"delete")}
