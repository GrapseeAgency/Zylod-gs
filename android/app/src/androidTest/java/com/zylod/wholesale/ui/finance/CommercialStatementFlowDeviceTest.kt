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
 * document picker. Requires a disposable, offline emulator with adb reverse.
 * The test refuses a regular debug or release build. No provider or inbox is used. */
@RunWith(AndroidJUnit4::class)
class CommercialStatementFlowDeviceTest{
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
        val labels=listOf("Welcome","স্বাগতম","Home","হোম","Invoice management","ইনভয়েস পরিচালনা","প্রবেশ","Sign in","Allow","Continue","অর্ডার রসিদ","Order receipt").filter{nodes(it).isNotEmpty()}
        // No tree dump or record content: only the expected action and
        // actionable state/bounds for that exact hard-coded test label.
        val action=description.removePrefix("clickable ")
        val candidates=tree().filter { n-> normalized(n.text).contains(normalized(action),true) || normalized(n.contentDescription).contains(normalized(action),true) }.take(5)
        val signals=candidates.map { n->var a:AccessibilityNodeInfo?=n;(0..3).mapNotNull { val node=a?:return@mapNotNull null;val rect=Rect();node.getBoundsInScreen(rect);a=node.parent;listOf(node.className.toString(),node.isEnabled,node.isVisibleToUser,node.isClickable,listOf(rect.left,rect.top,rect.right,rect.bottom)) }}
        fail("Timed out: $description (window=$active, reachableNodes=${tree().size}, known labels=$labels, exactActionSignals=$signals)")
    }
    private fun shows(text:String)=waitFor("visible $text"){nodes(text).isNotEmpty()}
    private fun click(text:String){
        waitFor("clickable $text"){
            nodes(text).any { n->
                var a:AccessibilityNodeInfo?=n
                var hit=false
                for(i in 0..8){
                    val current=a?:break
                    // A virtual row selection can change a sibling action.
                    // Read the current accessibility state, not the first
                    // query's cached pre-selection node.
                    if(!current.refresh())break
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
        val dir=File(ctx.cacheDir,"qa-statement-images").apply{mkdirs()}
        if(name!="failure"){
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
            val payload=JSONObject().put("email",address).put("password","DisposableStatementOnly-9!")
            con.outputStream.use{it.write(payload.toString().toByteArray(Charsets.UTF_8))}
            assertEquals(200,con.responseCode)
            val login=JSONObject(con.inputStream.bufferedReader().use{it.readText()})
            assertTrue(login.getBoolean("success"));SessionManager.setSession(login.getString("token"),login.getJSONObject("user").toString())
        }finally{con.disconnect()}
        markOnboardingSeen(ctx)
    }
    private fun refuseNextFixtureRead(kind:String){
        require(kind=="archive" || kind=="detail")
        val con=URL("http://127.0.0.1:3000/qa/statement-fixture/refuse-next-"+kind).openConnection() as HttpURLConnection
        try {con.requestMethod="POST";assertEquals(204,con.responseCode)} finally {con.disconnect()}
    }
    private fun pageIntent(id:String)=Intent(ctx,NativeMainActivity::class.java).setAction(Intent.ACTION_VIEW)
        .setData(Uri.parse("https://zylod.com/?page="+id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    @Test fun archiveFilterRecordReceiptsAndActualChosenPdf(){
        signInFixture("statement-buyer@example.invalid")
        val intent=Intent(ctx,NativeMainActivity::class.java).setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("https://zylod.com/?page=invoice-management")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        withRegisteredFinanceLink(intent){
            shows("ইনভয়েস পরিচালনা");shows("INV-QA-045");capture("118-archive")
            menu("ফিল্টার");shows("ইনভয়েস ফিল্টার");click("আংশিক পরিশোধিত");capture("118-01-filter")
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("INV-QA-045")
            menu("ফিল্টার");click("আংশিক পরিশোধিত");click("নির্বাচন করুন");shows("INV-QA-003")
            click("INV-QA-003");refuseNextFixtureRead("detail");click("ইনভয়েস দেখুন")
            shows("বিবরণী লোড করা যায়নি।");assertTrue(nodes("বিবরণী দেখুন").isEmpty())
            capture("118-detail-retry");click("আবার চেষ্টা করুন");shows("ইনভয়েস রেকর্ড")
            shows("ইস্যু করা ফাইল রেকর্ডে নেই");capture("118-02-record")
            scrollTo("অর্ডার রসিদ");click("অর্ডার রসিদ");shows("অর্ডারের পেমেন্ট ও পণ্য বিবরণ");shows("মূল পরিচয় যাচাই হয়নি");capture("069-receipt")
            menu("রসিদের পেমেন্ট অবস্থা")
            shows("রসিদের পেমেন্ট অবস্থা");scrollTo("৳৩২.২৫");shows("৳১০.০০");capture("069-01-payment")
            click("ফিরে যান");menu("রসিদ শেয়ার")
            shows("ব্যক্তিগত তথ্য");shows("পর্যালোচনা শেষ");capture("069-02-privacy")
            // No chooser or external recipient is opened just by reading a receipt.
            click("পর্যালোচনা শেষ");shows("অর্ডারের পেমেন্ট ও পণ্য বিবরণ")
            click("ইনভয়েস দেখুন");shows("পাইকারি অর্ডারের চালান");shows("মূল পরিচয় যাচাই হয়নি");capture("056-invoice")
            menu("ইনভয়েসের পূর্ণ বিবরণ");shows("INV-QA-003");capture("056-01-details")
            scrollTo("৳৩২.২৫");shows("সফল প্রাপ্তি");shows("৳১০.০০");capture("056-reconciliation")
            click("ফিরে যান");menu("ইনভয়েস প্রিভিউ ও শেয়ার")
            shows("গোপনীয়তা");capture("056-02-share-review");click("ফিরে যান")
            click("ইনভয়েস ডাউনলোড");shows("ফাইলের ধরন");shows("ইস্যু করা ফাইল রেকর্ডে নেই");capture("070-download")
            menu("ডাউনলোড প্রিভিউ");shows("INV-QA-003-statement-copy.pdf");scrollTo("পরের পৃষ্ঠা")
            shows("আগের পৃষ্ঠা");capture("070-01-preview");click("ফিরে যান")
            click("বিবরণীর কপি সংরক্ষণ");waitFor("system create-document picker"){filePicker()}
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("ফাইলের ধরন")
            assertTrue(nodes("পিডিএফ সংরক্ষিত হয়েছে").isEmpty())
            click("বিবরণীর কপি সংরক্ষণ");waitFor("system create-document picker after cancel"){filePicker()}
            waitFor("enabled document picker Save action"){
                val root=ui.rootInActiveWindow?:return@waitFor false
                val pkg=root.packageName?.toString()?:return@waitFor false
                val controls=root.findAccessibilityNodeInfosByViewId("$pkg:id/action_menu_select")+
                    root.findAccessibilityNodeInfosByText("SAVE")+root.findAccessibilityNodeInfosByText("Save")
                controls.any{it.isVisibleToUser && it.isEnabled && it.performAction(AccessibilityNodeInfo.ACTION_CLICK)}
            }
            // On a second viewport run SAF may ask to replace only this exact
            // synthetic fixture created by the first run on the disposable device.
            SystemClock.sleep(600)
            if(filePicker() && nodes("INV-QA-003-statement-copy.pdf").isNotEmpty() && nodes("Replace").isNotEmpty())click("Replace")
            shows("পিডিএফ সংরক্ষিত হয়েছে");capture("070-saved")
            click("শেয়ার করুন");waitFor("Android share chooser (no recipient selected)"){
                chooser().let{it=="android"||it.contains("intentresolver")||it.contains("resolver")}
            }
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK)
            shows("পিডিএফ সংরক্ষিত হয়েছে")
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("পাইকারি অর্ডারের চালান");shows("INV-QA-003")
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("অর্ডারের পেমেন্ট ও পণ্য বিবরণ")
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("ইনভয়েস রেকর্ড");shows("INV-QA-003")
            ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);shows("ইনভয়েস পরিচালনা");shows("INV-QA-003")

        }
    }
    @Test fun missingSelectedRecordShowsDownloadFailure(){
        signInFixture("statement-buyer@example.invalid")
        val missing=Intent(ctx,NativeMainActivity::class.java).setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("https://zylod.com/?page=order-invoice-download&orderId=qa-no-such-statement"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        withRegisteredFinanceLink(missing){
            shows("ডাউনলোড ব্যর্থ");shows("অর্ডারটি পাওয়া যায়নি।");capture("070-02-failure")
            assertTrue(nodes("বিবরণীর কপি সংরক্ষণ").isEmpty())
        }
    }
    @Test fun exactProcurementLookupKeepsTheDhakaDayAndStatus(){
        signInFixture("statement-buyer@example.invalid")
        withRegisteredFinanceLink(pageIntent("invoice-management&status=partial&period=custom&from=2025-05-01&to=2025-05-01&orderNumber=QA-003")){
            shows("মিলে যাওয়া চালান: ১");shows("INV-QA-003")
            assertTrue(nodes("INV-QA-004").isEmpty());capture("118-exact-day-and-order")
            click("INV-QA-003");click("ইনভয়েস দেখুন");shows("ইনভয়েস রেকর্ড");shows("INV-QA-003")
        }
    }
    @Test fun wholesaleBuyerSeesAndRechecksOwnPurchases(){
        signInFixture("statement-supplier@example.invalid")
        withRegisteredFinanceLink(pageIntent("invoice-management")){
            shows("INV-QA-046");shows("INV-BUY-OTHER");assertTrue(nodes("INV-QA-045").isEmpty())
            refuseNextFixtureRead("archive")
            menu("চালান নতুন করে পড়ুন");scrollTo("আগে পড়া চালান দেখানো হচ্ছে।")
            shows("INV-BUY-OTHER");capture("118-refresh-interrupted");click("আবার চেষ্টা করুন");shows("INV-BUY-OTHER")
            waitFor("archive refresh reconfirmed"){nodes("আগে পড়া চালান দেখানো হচ্ছে।").isEmpty()}
            capture("118-wholesaler-purchases")
            click("INV-BUY-OTHER");click("ইনভয়েস দেখুন")
            shows("৳২৫.০০");scrollTo("অর্ডার রসিদ");click("অর্ডার রসিদ")
            shows("goods-B");shows("BUY-OTHER")
        }
    }
    @Test fun sameWholesalerSeesOnlyOwnSellerShipment(){
        signInFixture("statement-supplier@example.invalid")
        withRegisteredFinanceLink(pageIntent("seller-tax-invoices")){
            shows("INV-QA-045-SUP");click("ইনভয়েস দেখুন");shows("বিস্তারিত দেখতে একটি চালান বেছে নিন।")
            click("INV-QA-046-SUP");click("ইনভয়েস দেখুন")
            shows("৳১২.২৫");scrollTo("অর্ডার রসিদ");click("অর্ডার রসিদ")
            shows("goods-A");menu("রসিদের পেমেন্ট অবস্থা")
            scrollTo("আপনার এসক্রো থেকে ছাড়া");assertTrue(nodes("সফল প্রাপ্তি").isEmpty())
            capture("118-wholesaler-sale")
        }
    }
}
