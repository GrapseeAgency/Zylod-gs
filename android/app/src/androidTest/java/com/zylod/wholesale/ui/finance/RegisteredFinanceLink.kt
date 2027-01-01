package com.zylod.wholesale.ui.finance

import android.content.Intent
import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import com.zylod.wholesale.BuildConfig
import com.zylod.wholesale.NativeMainActivity

/**
 * The real singleTask shell deliberately erases a consumed deep-link URI (it may hold a private auth action).
 * An ActivityScenario observer matching its immutable launch Intent can lose the same Activity between
 * PRE_ON_CREATE and CREATED. Do not weaken that production privacy boundary: launch the actual Android
 * link from the test context, observe the resumed app class, then let each case prove its precise route.
 */
internal fun withRegisteredFinanceLink(intent:Intent,journey:()->Unit){
    val inst=InstrumentationRegistry.getInstrumentation();val ctx=inst.targetContext
    require(BuildConfig.DEBUG && BuildConfig.SERVER_ENDPOINTS.toList()==listOf("http://127.0.0.1:3000"))
    require(intent.component?.className==NativeMainActivity::class.java.name && intent.action==Intent.ACTION_VIEW &&
        intent.data?.scheme=="https" && intent.data?.host=="zylod.com" && intent.data?.getQueryParameter("page")?.isNotBlank()==true)
    val monitor=ActivityLifecycleMonitorRegistry.getInstance();var current:NativeMainActivity?=null
    ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    try{
        val end=SystemClock.elapsedRealtime()+30_000
        while(current==null&&SystemClock.elapsedRealtime()<end){
            inst.runOnMainSync{current=monitor.getActivitiesInStage(Stage.RESUMED).filterIsInstance<NativeMainActivity>().singleOrNull()}
            if(current==null)SystemClock.sleep(120)
        }
        check(current!=null){"Registered NativeMainActivity did not resume on the isolated test emulator"}
        journey()
    }finally{inst.runOnMainSync{current?.finish()}}
}

/** A disposable API 34 image can show the launcher's system ANR after the
 * real app is already resumed. Never dismiss an app ANR, a permission prompt,
 * or a crash. Give only the recognized Pixel Launcher one chance to recover. */
internal fun waitForUnrelatedEmulatorLauncher():Boolean{
    if(!BuildConfig.DEBUG||BuildConfig.SERVER_ENDPOINTS.toList()!=listOf("http://127.0.0.1:3000"))return false
    val a=InstrumentationRegistry.getInstrumentation().uiAutomation.rootInActiveWindow?:return false
    if(a.packageName?.toString()!="android")return false
    val title="Pixel Launcher isn't responding"
    if(a.findAccessibilityNodeInfosByText(title).none{it.isVisibleToUser&&it.text?.toString()==title})return false
    val action=a.findAccessibilityNodeInfosByText("Wait").singleOrNull{it.isVisibleToUser&&it.isEnabled&&it.text?.toString()=="Wait"}?:return false
    var node:android.view.accessibility.AccessibilityNodeInfo?=action
    repeat(3){val current=node?:return false
        if(current.isClickable && current.isEnabled)return current.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK)
        node=current.parent}
    return false
}
