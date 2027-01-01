package com.zylod.wholesale.qa

import android.app.Activity
import android.os.Bundle
import android.widget.TextView

/** Local pre-test readiness marker, in the instrumentation APK (never in the app).
 * No network, credentials, overlay, permission controller, picker or Zylod navigation. */
class EmulatorHome : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        setContentView(TextView(this).apply { text = "Disposable QA device ready"; gravity = android.view.Gravity.CENTER })
    }
}
