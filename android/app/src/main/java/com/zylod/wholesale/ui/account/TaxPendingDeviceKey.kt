package com.zylod.wholesale.ui.account
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
/** Non-exportable app-private key used ONLY to recognize a retyped pending draft on this device.
 * No tax number, shared verifier or device MAC is sent with a receipt lookup. Losing the device
 * key disables re-filing; original receipt retrieval still works without it. */
internal object TaxPendingDeviceKey {
 private const val ALIAS="zylod_pending_tax_input_v1"
 @Synchronized fun mark(requestId:String,raw:String,allowCreate:Boolean):String?=runCatching{
  val ks=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
  val existing=ks.getKey(ALIAS,null) as? SecretKey
  val key=existing?:if(allowCreate)KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,"AndroidKeyStore").apply{
   init(KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY).setDigests(KeyProperties.DIGEST_SHA256).build())
  }.generateKey()else return null
  taxIntentMarker(key,requestId,raw)
 }.getOrNull()
}
