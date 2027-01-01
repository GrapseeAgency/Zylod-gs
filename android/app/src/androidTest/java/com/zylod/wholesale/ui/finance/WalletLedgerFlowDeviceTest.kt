package com.zylod.wholesale.ui.finance

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Rect
import android.view.MotionEvent
import android.view.InputDevice
import android.net.Uri
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.zylod.wholesale.BuildConfig
import com.zylod.wholesale.NativeMainActivity
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.welcome.markOnboardingSeen
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Exercises the actual registered native pages and the real Android system
 * read-only wallet register. Requires a disposable, offline emulator with adb reverse.
 * The test refuses a regular debug or release build. No provider or inbox is used. */
@RunWith(AndroidJUnit4::class)
class WalletLedgerFlowDeviceTest{
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ctx get()=inst.targetContext
    private val ui get()=inst.uiAutomation
    // Compose supplies virtual descendants. Provider-level findByText is
    // optional; traverse the actual active window, as UI Automator does.
    private fun tree():List<AccessibilityNodeInfo>{
        val out=ArrayList<AccessibilityNodeInfo>()
        fun visit(n:AccessibilityNodeInfo?,depth:Int){
            if(n==null || depth>50 || out.size>=1000)return
            out.add(n)
            for(i in 0 until n.childCount)visit(n.getChild(i),depth+1)
        }
        visit(ui.rootInActiveWindow,0)
        return out
    }
    private fun normalized(s:CharSequence?)=java.text.Normalizer.normalize(s?.toString().orEmpty(),java.text.Normalizer.Form.NFC)
    private fun nodes(text:String):List<AccessibilityNodeInfo>{
        val needle=normalized(text)
        return tree().filter { n->n.isVisibleToUser && (normalized(n.text).contains(needle,true) || normalized(n.contentDescription).contains(needle,true)) }
    }
    private var unrelatedLauncherWaitUsed=false
    private fun waitFor(description:String,timeout:Int=24_000,test:()->Boolean){
        val end=SystemClock.elapsedRealtime()+timeout
        do{
            if(!unrelatedLauncherWaitUsed&&waitForUnrelatedEmulatorLauncher())unrelatedLauncherWaitUsed=true
            if(test())return
            SystemClock.sleep(180)
        }while(SystemClock.elapsedRealtime()<end)
        // Only the QA localhost build can reach here, with a synthetic account
        // and a new disposable emulator. No raw logcat, token or live user data.
        runCatching{capture("failure")}
        val active=ui.rootInActiveWindow?.packageName?.toString().orEmpty()
        val labels=listOf("Welcome","স্বাগতম","Home","হোম","লেনদেন","প্রবেশ","Sign in","Allow","Continue").filter{nodes(it).isNotEmpty()}
        fail("Timed out: $description (window=$active, reachableNodes=${tree().size}, known labels=$labels)")
    }
    private fun shows(text:String)=waitFor("visible $text"){nodes(text).isNotEmpty()}
    private fun click(text:String){
        waitFor("clickable $text"){
            nodes(text).any { n->
                var a:AccessibilityNodeInfo?=n
                var hit=false
                for(i in 0..8){
                    val current=a?:break
                    if(current.isClickable && current.isEnabled && current.isVisibleToUser){
                        hit=current.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                        if(!hit){
                            // Some virtual providers decline ACTION_CLICK on a
                            // visible button. Perform a normal touch on that
                            // same enabled node's current on-screen bounds.
                            val bounds=Rect();current.getBoundsInScreen(bounds)
                            if(!bounds.isEmpty && bounds.left>=0 && bounds.top>=0){
                                val now=SystemClock.uptimeMillis();val x=bounds.exactCenterX();val y=bounds.exactCenterY()
                                val down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,x,y,0)
                                val up=MotionEvent.obtain(now,now+50,MotionEvent.ACTION_UP,x,y,0)
                                down.source=InputDevice.SOURCE_TOUCHSCREEN;up.source=InputDevice.SOURCE_TOUCHSCREEN
                                try{hit=ui.injectInputEvent(down,true) && ui.injectInputEvent(up,true)}finally{down.recycle();up.recycle()}
                            }
                        }
                        break
                    }
                    a=current.parent
                }
                hit
            }
        }
        SystemClock.sleep(180)
    }
    private fun menu(label:String){click("আরও বিকল্প");click(label)}
    private fun capture(name:String){
        inst.waitForIdleSync()
        val bitmap=ui.takeScreenshot()?:error("No emulator screenshot")
        val dir=File(ctx.cacheDir,"qa-wallet-images").apply{mkdirs()}
        if(name!="failure" && name!="106-review-unsent"){
            val wrongTab=tree().firstOrNull{
                it.isVisibleToUser && (it.viewIdResourceName?.substringAfterLast('/') in setOf("tab-home","tab-cart","tab-profile") ||
                    it.isClickable && it.contentDescription?.toString() in setOf("Home","হোম","Cart","কার্ট"))
            }
            assertNull("Document footer is not a global Home/Cart tab surface",wrongTab)
        }
        try{File(dir,"$name.png").outputStream().use{check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it))}}finally{bitmap.recycle()}
    }
    private fun scrollTo(text:String){
        fun scrollable(n:AccessibilityNodeInfo?):AccessibilityNodeInfo?{
            if(n==null)return null
            if(n.isScrollable && n.isVisibleToUser)return n
            for(i in 0 until n.childCount){val found=scrollable(n.getChild(i));if(found!=null)return found}
            return null
        }
        repeat(15){if(nodes(text).isNotEmpty())return;scrollable(ui.rootInActiveWindow)?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);SystemClock.sleep(280)}
        shows(text)
    }
    private fun chooser()=ui.rootInActiveWindow?.packageName?.toString().orEmpty()
    private fun filePicker()=chooser().let{it=="com.android.documentsui" || it=="com.google.android.documentsui"}
    private fun signInFixture(address:String){
        assertEquals(listOf("http://127.0.0.1:3000"),BuildConfig.SERVER_ENDPOINTS.toList())
        val con=URL("http://127.0.0.1:3000/api/auth/login").openConnection() as HttpURLConnection
        try{
            con.requestMethod="POST";con.doOutput=true;con.connectTimeout=5000;con.readTimeout=5000
            con.setRequestProperty("Content-Type","application/json")
            val payload=JSONObject().put("email",address).put("password","DisposableWalletOnly-5!")
            con.outputStream.use{it.write(payload.toString().toByteArray(Charsets.UTF_8))}
            assertEquals(200,con.responseCode)
            val login=JSONObject(con.inputStream.bufferedReader().use{it.readText()})
            assertTrue(login.getBoolean("success"));SessionManager.setSession(login.getString("token"),login.getJSONObject("user").toString())
        }finally{con.disconnect()}
        markOnboardingSeen(ctx)
    }
    private fun pageIntent(id:String)=Intent(ctx,NativeMainActivity::class.java).setAction(Intent.ACTION_VIEW)
        .setData(Uri.parse("https://zylod.com/?page="+id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)


    private fun typeFirstEditable(value:String){
        waitFor("editable wallet control"){
            tree().firstOrNull{it.isVisibleToUser && it.isEditable}?.performAction(
                AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,value)}
            )==true
        }
    }
    @Test fun actualPostingSelectedThroughFiltersAndReviewedWithoutFiling(){
        signInFixture("wallet-ledger@example.invalid")
        withRegisteredFinanceLink(pageIntent("transaction-history")){
            shows("সকল জমা ও খরচ");shows("রিফান্ড");capture("105-home")
            click("লেনদেন বিস্তারিত");shows("লেনদেনের তালিকা");shows("qa-zero");capture("105-02-list")
            click("ফিরে যান");click("সাম্প্রতিক");shows("লেনদেন নেই");capture("105-03-empty")
            click("ফিল্টার বদলান");shows("লেনদেন ফিল্টার");scrollTo("ফিল্টার মুছুন");click("ফিল্টার মুছুন");click("নির্বাচন করুন");shows("সকল জমা ও খরচ");click("অন্যান্য");shows("লেনদেন ফিল্টার");capture("105-01-filter");click("আরও ফিল্টার");scrollTo("রেফারেন্স বা বিবরণ")
            typeFirstEditable("qa-b-SAME1234")
            click("নির্বাচন করুন");shows("−৳৮.২৫");click("অর্ডার পেমেন্ট");shows("qa-b-SAME1234");shows("নথিভুক্ত নেই");capture("106-debit")
            menu("লেনদেনের রেফারেন্স");shows("qa-b-SAME1234");shows("৳১০৪.০০");capture("106-01-reference");click("ফিরে যান")
            menu("লেনদেন নিয়ে সমস্যা");shows("সমস্যার বিবরণ");click("পরবর্তী ধাপ");shows("২০–২০০০");typeFirstEditable("Disposable test narrative for this exact ledger entry.")
            capture("106-02-issue");click("পরবর্তী ধাপ");shows("টিকিট পর্যালোচনা");shows("qa-b-SAME1234");shows("Disposable test narrative")
            capture("106-review-unsent")
            // Deliberately leave without sending a ticket or performing any financial transaction.
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("লেনদেন নিয়ে সমস্যা");shows("Disposable test narrative")
            click("ফিরুন");shows("লেনদেনের বিস্তারিত");click("ফিরুন");shows("সকল জমা ও খরচ");shows("−৳৮.২৫")
        }
    }
    @Test fun readsOnlyTheCorroboratedMaskedPayout(){
        signInFixture("wallet-ledger@example.invalid")
        withRegisteredFinanceLink(pageIntent("transaction-detail&id=qa-linked-payout")){
            shows("qa-linked-payout");shows("−৳১০.০০");scrollTo("•••• 6789")
            shows("অপারেটরের নথিতে বাহ্যিক নিষ্পত্তি নিশ্চিত।");assertTrue(nodes("০১২৩-৪৫৬৭-৮৯").isEmpty());capture("106-linked-payout")
        }
    }

    @Test fun chosenWalletEntryOpensActualOrderPaymentRegisterAndBack(){
        signInFixture("wallet-ledger@example.invalid")
        withRegisteredFinanceLink(pageIntent("transaction-detail&id=qa-b-SAME1234")){
            shows("qa-b-SAME1234");click("পেমেন্ট ইতিহাস");shows("অর্ডারের পেমেন্ট রেকর্ড");shows("BOOK-ORDER-12");capture("112-history")
            shows("১–২০ / ৪৫");click("পরের");shows("২১–৪০ / ৪৫");click("পরের");shows("৪১–৪৫ / ৪৫")
            scrollTo("REGISTER-001");click("REGISTER-001");shows("wallet-payment-old-001");capture("112-oldest-receipt");click("ফিরে যান")
            click("আগের");shows("২১–৪০ / ৪৫");click("আগের");shows("১–২০ / ৪৫")
            menu("পেমেন্ট ফিল্টার");shows("পেমেন্ট ফিল্টার");click("অপেক্ষমাণ");capture("112-01-filter");click("নির্বাচন করুন")
            shows("৳৫.২৫");click("BOOK-ORDER-12");shows("পেমেন্টের বিবরণ");shows("device-pending-9");shows("SYNTHETIC-REMIT-9");shows("৳১৫.০০");capture("112-02-payment")
            scrollTo("এটি সফল পেমেন্টের রসিদ নয়।");click("ফিরে যান");shows("৳৫.২৫")
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("qa-b-SAME1234");shows("−৳৮.২৫")
        }
    }
}
