package com.zylod.wholesale.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.TorchState
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.zylod.wholesale.R
import kotlin.math.roundToInt
import java.util.concurrent.Executors

/**
 * BarcodeScannerActivity — full-screen CameraX + MLKit scanner.
 * Returns one unambiguous decoded code via [RESULT_BARCODE] to the native
 * scanner screen or the existing WebView bridge. No arbitrary QR link is opened.
 */
class BarcodeScannerActivity : AppCompatActivity() {

    companion object {
        private const val CAMERA_PERMISSION_CODE = 100
        const val RESULT_BARCODE = "scanned_barcode"
    }

    private lateinit var previewView: PreviewView
    private var camera: Camera? = null
    private var torchButton: ImageButton? = null
    private var hintView: TextView? = null
    private var torchOn = false
    private var torchPending = false
    private var delivered = false
    private val analysisExecutor by lazy { Executors.newSingleThreadExecutor() }

    /** t207-c: held so onDestroy can release the detector (one per scan). */
    private var mlKitScanner: BarcodeScanner? = null
    private fun px(dp: Int): Int = (dp * resources.displayMetrics.density).roundToInt()
    private fun controlBackground() = GradientDrawable().apply {
        setColor(0xB3000000.toInt())
        cornerRadius = px(12).toFloat()
    }

    private fun scannerControl(icon: Int, description: String): ImageButton = ImageButton(this).apply {
        setImageResource(icon)
        contentDescription = description
        background = controlBackground()
        scaleType = ImageView.ScaleType.CENTER_INSIDE
        setPadding(px(12), px(12), px(12), px(12))
        layoutParams = LinearLayout.LayoutParams(px(48), px(48))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.CAMERA),
                CAMERA_PERMISSION_CODE
            )
        } else {
            startScanner()
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == CAMERA_PERMISSION_CODE && grantResults.isNotEmpty()
            && grantResults[0] == PackageManager.PERMISSION_GRANTED
        ) {
            startScanner()
        } else {
            Toast.makeText(this, "Camera permission required for barcode scanning", Toast.LENGTH_LONG).show()
            finish()
        }
    }

    private fun startScanner() {
        setContentView(buildUi())
        bindCamera()
    }

    private fun buildUi(): View {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }

        previewView = PreviewView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        root.addView(previewView)

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            setPadding(px(16), px(16), px(16), 0)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            )
        }

        val closeButton = scannerControl(R.drawable.ic_scanner_close, "Close scanner").apply {
            setOnClickListener { finish() }
        }
        topBar.addView(closeButton)

        torchButton = scannerControl(R.drawable.ic_scanner_torch, "Turn flashlight on").apply {
            layoutParams = LinearLayout.LayoutParams(px(48), px(48)).also { it.leftMargin = px(8) }
            alpha = 0.65f
            visibility = View.GONE
            setOnClickListener { toggleTorch() }
        }
        topBar.addView(torchButton)
        root.addView(topBar)

        val hint = TextView(this).apply {
            text = "Align a barcode or QR code within the frame"
            textSize = 14f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setBackgroundColor(0x88000000.toInt())
            setPadding(px(16), px(10), px(16), px(10))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            ).apply { bottomMargin = px(32) }
        }
        hintView = hint
        root.addView(hint)

        return root
    }

    private fun toggleTorch() {
        val cam = camera ?: return
        if (!cam.cameraInfo.hasFlashUnit() || torchPending) return
        torchPending = true
        val pending = cam.cameraControl.enableTorch(!torchOn)
        pending.addListener({
            runCatching { pending.get() }
            torchOn = cam.cameraInfo.torchState.value == TorchState.ON
            torchPending = false
            torchButton?.alpha = if (torchOn) 1.0f else 0.65f
            torchButton?.contentDescription = if (torchOn) "Turn flashlight off" else "Turn flashlight on"
        }, ContextCompat.getMainExecutor(this))
    }

    @OptIn(ExperimentalGetImage::class)
    private fun bindCamera() {
        val providerFuture = ProcessCameraProvider.getInstance(this)
        providerFuture.addListener({
            if (isFinishing || isDestroyed) return@addListener
            try {
                val provider = providerFuture.get()

                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }

                val scanner = BarcodeScanning.getClient(
                    BarcodeScannerOptions.Builder()
                        .setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS)
                        .build()
                )
                mlKitScanner = scanner

                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                analysis.setAnalyzer(analysisExecutor) { imageProxy ->
                    val mediaImage = imageProxy.image
                    if (mediaImage == null || delivered) {
                        imageProxy.close()
                        return@setAnalyzer
                    }
                    try {
                        val input = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
                        scanner.process(input)
                            .addOnSuccessListener { barcodes ->
                                if (isFinishing || isDestroyed) return@addOnSuccessListener
                                val codes = barcodes.mapNotNull { b -> b.rawValue?.trim()?.takeIf(String::isNotBlank) }.distinct()
                                when (codes.size) {
                                    0 -> hintView?.text = "Align a barcode or QR code within the frame"
                                    1 -> deliverResult(codes.single())
                                    else -> hintView?.text = "Multiple codes found. Center just one code."
                                }
                            }
                            .addOnCompleteListener { imageProxy.close() }
                    } catch (_: Exception) {
                        // A transient unreadable frame must never stall the
                        // analyzer or invent a decoded result.
                        imageProxy.close()
                    }
                }

                provider.unbindAll()
                camera = provider.bindToLifecycle(
                    this,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    analysis
                )
                torchButton?.visibility =
                    if (camera?.cameraInfo?.hasFlashUnit() == true) View.VISIBLE else View.GONE
            } catch (e: Exception) {
                Toast.makeText(this, "Camera unavailable: ${e.message}", Toast.LENGTH_LONG).show()
                finish()
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun deliverResult(code: String) {
        if (delivered) return
        delivered = true
        val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator?.vibrate(
                VibrationEffect.createOneShot(80, VibrationEffect.DEFAULT_AMPLITUDE)
            )
        } else {
            @Suppress("DEPRECATION")
            vibrator?.vibrate(80)
        }
        setResult(RESULT_OK, Intent().putExtra(RESULT_BARCODE, code))
        finish()
    }

    override fun onDestroy() {
        analysisExecutor.shutdown()
        // t207-c: the MLKit detector was never released — every scan session
        // leaked one native client. close() is the documented release path.
        runCatching { mlKitScanner?.close() }
        mlKitScanner = null
        super.onDestroy()
    }
}
