package com.zylod.wholesale.ui.account
import androidx.compose.runtime.Composable
@Composable fun PushNotificationSettingsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit){NotificationPreferencesScreen(onBack,openPage,"system")}
