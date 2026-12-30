package com.zylod.wholesale.ui.cart
import android.content.Context
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.CartSavePreview
import com.zylod.wholesale.ui.pdp.PdpCartScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** One ambiguous reviewed cart-to-saved action, buyer/origin scoped. */
internal class CartSaveJournal(context:Context){
    private val prefs=context.getSharedPreferences("native_cart_save_attempt",Context.MODE_PRIVATE)
    private companion object{val gate=Mutex()}
    suspend fun stored(scope:PdpCartScope):CartSavePreview?=withContext(Dispatchers.IO){
        prefs.getString(scope.storage,null)?.let{ApiClient.json.decodeFromString(CartSavePreview.serializer(),it)}
    }
    suspend fun reserve(scope:PdpCartScope,review:CartSavePreview):CartSavePreview=gate.withLock{
        stored(scope)?:run{
            check(withContext(Dispatchers.IO){prefs.edit().putString(scope.storage,ApiClient.json.encodeToString(CartSavePreview.serializer(),review)).commit()})
            review
        }
    }
    suspend fun clear(scope:PdpCartScope,key:String):Boolean=gate.withLock{
        val old=stored(scope)
        when{old==null->true;old.reviewKey!=key->false;else->withContext(Dispatchers.IO){prefs.edit().remove(scope.storage).commit()}}
    }
}
