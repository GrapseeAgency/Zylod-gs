package com.zylod.wholesale.ui.nav

/** An owner opening a profile section is drilling into the visible profile, not switching tabs.
 * Never retain an arbitrary query (especially an auth callback) as a profile drill-down. */
internal fun retainsOwnerAccountParent(route:String?,parent:String?,child:String,query:String,prior:String?):Boolean{
 if(route?.startsWith("native/")!=true)return false
 return when(parent){
  "profile","my-profile"->when{
   child=="my-profile"->query in setOf("view=summary","view=quick")&&prior.orEmpty()!=query
   else->query.isEmpty()&&child in setOf("buyer-orders","my-wallet","profile-photo","edit-profile","business-profile","account-settings","account-verification-badge","help-center","wishlist","address-book","seller-dashboard")
  }
  "account-settings"->query.isEmpty()&&child in setOf("privacy-settings","notification-preferences","linked-accounts","app-language-settings","theme-settings","account-verification-badge","change-password","edit-profile","profile-photo","delete-account")
  else->false
 }
}
