package com.zylod.wholesale.ui.wallet
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
/** The server receipt lookup needs only its opaque key. Do not persist raw remittance references,
 * bank destinations, holder names or a reusable verifier for matching a retyped draft. */
internal object PrivateMoneyDraft{
 @Synchronized fun mark(key:String,reviewed:String,create:Boolean):String?=runCatching{
  val ks=KeyStore.getInstance("AndroidKeyStore").apply{load(null)};val alias="zylod_private_manual_money_review_v1"
  val h=(ks.getKey(alias,null) as? SecretKey)?:if(create)KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,"AndroidKeyStore").apply{init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY).setDigests(KeyProperties.DIGEST_SHA256).build())}.generateKey()else return null
  Mac.getInstance("HmacSHA256").apply{init(h)}.doFinal((key+":"+reviewed).toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
 }.getOrNull()
}
