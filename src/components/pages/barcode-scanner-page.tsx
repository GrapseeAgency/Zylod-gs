'use client'

import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { formatSettlementBdt, purchasableUnitLabel } from '@/lib/settlement-display'
import type { CatalogQuantityTerms } from '@/lib/catalog-quantity-terms'
import { isNativeAndroidApp, scanBarcodeWithNativeCamera } from '@/lib/native-bridge'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { X, Zap, ZapOff, QrCode, ShoppingCart, ArrowLeft, RefreshCw, Package } from 'lucide-react'

interface ScannedProduct {
  id: string
  name: string
  sku: string
  basePrice: number
  currency: string
  unit: string
  bundleSize?:number|null
  moq: number
  thumbnailUrl?: string
  stockQuantity: number
  supplier?: { companyName: string }|null
}

type ScanMode = 'barcode' | 'qr'
type ScanState = 'idle' | 'scanning' | 'processing' | 'found' | 'not-found' | 'ambiguous' | 'error'
interface ExactBarcodeMatch {
  matchedBy:'product_id'|'product_sku'|'variant_sku'
  variantId:string|null;variantName:string|null;variantValue:string|null;variantSku:string|null
  availableStock:number;orderUnit:string;terms:CatalogQuantityTerms
}
const issueMessages:Record<string,string>={
 variant_required:'Choose the exact variant on the product page to see its purchase terms and stock.',
 insufficient_stock:'There is not enough available stock for the current minimum order.',
 below_current_moq:'The requested quantity is below the current minimum order.',
 above_current_maximum:'The quantity is outside the current maximum.',
 invalid_quantity:'The current quantity is not an exact supported purchase quantity.',
 unsupported_currency:'Purchase currency is not supported for this listing.',
 pricing_unavailable:'A current purchase price is not available.',
}


export function BarcodeScannerPage() {
  const { navigate, goBack } = useNavigationStore()
  const { formatPrice,currentCurrency } = useCurrencyStore()
  const [scanState, setScanState] = useState<ScanState>('idle')
  // t229b: these three pairs are declared through tuple access instead of
  // array destructuring — an environment-level byte-mangler kept rewriting
  // `const [m…` openings on exactly these lines (mode / manualEntry /
  // manualCode), which shipped a SyntaxError chunk and made the scanner page
  // unusable (the owner's "scan is fake/abnormal" root cause).
  const modeTuple = useState<ScanMode>('barcode')
  const mode = modeTuple[0]
  const setMode = modeTuple[1]
  const manualEntryTuple = useState(false)
  const manualEntry = manualEntryTuple[0]
  const setManualEntry = manualEntryTuple[1]
  const manualCodeTuple = useState('')
  const manualCode = manualCodeTuple[0]
  const setManualCode = manualCodeTuple[1]
  const [scannedCode, setScannedCode] = useState('')
  const [resultMessage, setResultMessage] = useState('')
  const [product, setProduct] = useState<ScannedProduct | null>(null)
  const [match,setMatch]=useState<ExactBarcodeMatch|null>(null)
  const lookupSeq=useRef(0),cameraRun=useRef(0),mounted=useRef(true)
  const [torchAvailable,setTorchAvailable]=useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectRafRef = useRef<number | null>(null)
  const lastDetectRef = useRef(0)
  // t229: controls handle for the zxing live-decode fallback (below) —
  // stopCamera() must tear down BOTH decode paths.
  const zxingControlsRef = useRef<{ stop: () => void } | null>(null)
  // Inside the Android shell the native MLKit scanner is faster and more
  // reliable than any in-browser decoding.
  const [nativeMode] = useState(() => isNativeAndroidApp())

  useEffect(() => {
    mounted.current=true
    if (nativeMode) void launchNativeScan()
    else void startCamera()
    return () => {mounted.current=false;lookupSeq.current++;stopCamera()}

  }, [])

  async function launchNativeScan() {
    const seq=++lookupSeq.current
    setScanState('scanning')
    try {
      const code = await scanBarcodeWithNativeCamera()
      if(seq!==lookupSeq.current)return
      if (code) {
        void lookupCode(code)
      } else {
        // User closed the scanner without a result.
        setScanState('idle')
      }
    } catch {
      if(seq!==lookupSeq.current)return
      setCameraError('Native scanner unavailable')
      setScanState('idle')
    }
  }

  async function startCamera() {
    stopCamera();const run=++cameraRun.current;setCameraError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
      })
      if(cameraRun.current!==run){stream.getTracks().forEach(t=>t.stop());return}
      streamRef.current = stream
      const capabilities=stream.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities&{torch?:boolean})|undefined
      setTorchAvailable(Boolean(capabilities?.torch))
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {
          // Autoplay of a muted camera stream is allowed everywhere; a denied
          // play() still leaves the element ready for zxing's own pump.
        })
      }
      if(cameraRun.current!==run)return
      setScanState('scanning')
      startBrowserDetection()
    } catch {
      if(cameraRun.current!==run)return
      setCameraError('Camera access denied or unavailable')
      setScanState('idle')
    }
  }

  /** Live decoding via the platform BarcodeDetector API when available. */
  function startBrowserDetection() {
    const run=cameraRun.current
    const video = videoRef.current
    const detectorCtor = (window as unknown as { BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector
    if (detectorCtor && video) {
      let detector: InstanceType<typeof detectorCtor>
      try {
        detector = new detectorCtor()
      } catch {
        return startZxingFallback(video)
      }
      const step = (timestamp: number) => {
        if (!streamRef.current || !videoRef.current||cameraRun.current!==run) return
        if (timestamp - lastDetectRef.current > 350) {
          lastDetectRef.current = timestamp
          detector.detect(videoRef.current)
            .then(codes => {
              const value = codes?.[0]?.rawValue
              if (value&&streamRef.current&&cameraRun.current===run) void lookupCode(value)
            })
            .catch(() => {
              // Transient per-frame decode failures are expected; keep scanning.
            })
        }
        detectRafRef.current = requestAnimationFrame(step)
      }
      detectRafRef.current = requestAnimationFrame(step)
      return
    }
    if (video) startZxingFallback(video)
  }

  /** t229: when the platform BarcodeDetector is missing (desktop Chrome,
   * Safari, Firefox — the environments where the owner reported the scanner
   * "opening the camera and never finding anything"), the rAF loop above
   * silently no-oped and the page LOOKED fake: camera on, zero feedback.
   * Fall back to @zxing/browser's continuous video decoder — the same
   * on-device engine used for uploaded photos — so live scanning works on
   * every browser with a camera. */
  function startZxingFallback(video: HTMLVideoElement) {
    const run=cameraRun.current
    try {
      const reader = new BrowserMultiFormatReader()
      const maybeControls = reader.decodeFromVideoElement(video, (result) => {
        if (result) {
          const text = typeof result.getText === 'function' ? result.getText() : String(result)
          if (text&&streamRef.current&&cameraRun.current===run) void lookupCode(text)
        }
        // Per-frame NotFoundException-style errors are expected while nothing
        // is in frame; zxing keeps pumping regardless.
      })
      Promise.resolve(maybeControls)
        .then((controls) => {
          if(cameraRun.current!==run){controls?.stop();return}
          zxingControlsRef.current = controls ?? null
        })
        .catch(() => {
          if(cameraRun.current!==run)return
          setCameraError('Live scanning is not supported in this browser — use "Scan from Photo" or type the code below.')
          setScanState('idle')
        })
    } catch {
      setCameraError('Live scanning is not supported in this browser — use "Scan from Photo" or type the code below.')
      setScanState('idle')
    }
  }

  function stopCamera() {
    cameraRun.current++;if(mounted.current){setTorchAvailable(false);setTorchOn(false)}
    if (detectRafRef.current !== null) {
      cancelAnimationFrame(detectRafRef.current)
      detectRafRef.current = null
    }
    // t229: tear down the zxing fallback loop too.
    try {
      zxingControlsRef.current?.stop()
    } catch { /* controls may already be stopped with the unmounted video */ }
    zxingControlsRef.current = null
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
  }

  async function toggleTorch() {
    const track=streamRef.current?.getVideoTracks()[0]
    if(!track||!torchAvailable)return
    const next=!torchOn
    try {
      await track.applyConstraints({advanced:[{torch:next}]} as unknown as MediaTrackConstraints)
      setTorchOn(next)
    }catch{setTorchAvailable(false);setTorchOn(false)}
  }

  function applyResult(json:any,seq:number,photo=false){
    if(seq!==lookupSeq.current)return
    const found=photo?json?.data?.product:json?.data
    if(photo&&typeof json?.code==='string')setScannedCode(json.code)
    if(json?.state==='found'&&found?.id&&json.match&&json.match.terms){
      setProduct(found);setMatch(json.match);setResultMessage('');setScanState('found')
    }else if(json?.state==='ambiguous'){
      setResultMessage(json.message||'More than one listed item matches this exact code. Choose the actual seller and option in catalog search.')
      setScanState('ambiguous')
    }else if(json?.state==='not_found'||json?.success&&json.data===null){
      setResultMessage(json.message||'No listed product or variant matches this exact code.')
      setScanState('not-found')
    }else{
      setResultMessage(json?.error||'Exact product purchase terms could not be verified. Try again.')
      setScanState('error')
    }
  }

  async function lookupCode(code:string){
    if(!code.trim())return
    const trimmed=code.trim(),seq=++lookupSeq.current
    setScannedCode(trimmed);setResultMessage('');setProduct(null);setMatch(null);setScanState('processing')
    stopCamera()
    try{
      const res=await fetch(`/api/search/barcode?code=${encodeURIComponent(trimmed)}`,{cache:'no-store'})
      const json=await res.json().catch(()=>null)
      if(seq!==lookupSeq.current)return
      if(!res.ok){setResultMessage(json?.error||'Barcode lookup could not be completed. Try again.');setScanState('error');return}
      applyResult(json,seq)
    }catch{
      if(seq===lookupSeq.current){setResultMessage('Could not reach the barcode lookup. Check your connection and retry.');setScanState('error')}
    }
  }

  /**
   * Photo scan, both stages REAL:
   * 1) On-device decode of the uploaded photo with zxing (deterministic).
   * 2) If no decode, the server reads the printed digits with the vision
   *    model and matches them against the catalog. No photo → arbitrary
   *    product substitutions; a miss stays a miss.
   */
  async function handleFileUpload(file: File) {
    const seq=++lookupSeq.current
    setScanState('processing');setScannedCode('');setResultMessage('');setProduct(null);setMatch(null)
    stopCamera()

    // Stage 1 — local zxing decode of the picked photo.
    const objectUrl = URL.createObjectURL(file)
    try {
      const reader = new BrowserMultiFormatReader()
      const result = await reader.decodeFromImageUrl(objectUrl)
      const text = result.getText?.() || ''
      if(seq!==lookupSeq.current)return
      if (text.trim()) {
        void lookupCode(text)
        return
      }
    } catch {
      // No decodable symbol in the photo — fall through to the server stage.
    } finally {
      URL.revokeObjectURL(objectUrl)
    }

    // Stage 2: use the existing opt-in photo decoder. Do not forward a
    // stale photo if the user restarted/manual-searched while decoding.
    if(seq!==lookupSeq.current)return
    const formData=new FormData();formData.append('image',file)
    try{
      const res=await fetch('/api/search/barcode',{method:'POST',body:formData})
      const json=await res.json().catch(()=>null)
      if(seq!==lookupSeq.current)return
      if(!res.ok){setResultMessage(json?.error||'Could not process the uploaded barcode image.');setScanState('error');return}
      applyResult(json,seq,true)
    }catch{
      if(seq===lookupSeq.current){setResultMessage('Could not process the image. Try again or enter the exact code manually.');setScanState('error')}
    }
  }

  function reset(startScan=true){
    lookupSeq.current++;stopCamera()
    setScanState('idle');setProduct(null);setMatch(null);setScannedCode('');setManualCode('');setResultMessage('')
    if(!startScan){setManualEntry(true);return}
    if(nativeMode)void launchNativeScan()
    else void startCamera()
  }

  const isActiveScanning = scanState === 'scanning'

  return (
    <div className="flex flex-col min-h-screen bg-white dark:bg-gray-950">
      {/* Header */}
      <div className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-4 pt-12 pb-3 md:pt-4 md:max-w-3xl md:mx-auto">
        <button
          onClick={() => { stopCamera(); goBack() }}
          aria-label="Go back" className="size-11 flex items-center justify-center rounded-full bg-black/40 backdrop-blur-sm"
        >
          <ArrowLeft className="w-5 h-5 text-white" />
        </button>
        <h1 className="text-white font-semibold">{mode === 'qr' ? 'Scan QR Code' : 'Scan Barcode'}</h1>
        {!nativeMode && torchAvailable ? (
          <button aria-label={torchOn?"Turn flashlight off":"Turn flashlight on"} aria-pressed={torchOn}
            onClick={toggleTorch}
            className="size-11 flex items-center justify-center rounded-full bg-black/40 backdrop-blur-sm"
          >
            {torchOn ? <Zap className="w-5 h-5 text-yellow-400" /> : <ZapOff className="w-5 h-5 text-white" />}
          </button>
        ) : <span className="w-9" />}
      </div>

      {/* Camera viewfinder */}
      <div className="relative flex-1 min-h-[280px] bg-gray-900 overflow-hidden">
        {cameraError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6">
            <QrCode className="w-12 h-12 text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-3" />
            <p className="text-gray-300 text-sm mb-4">{cameraError}</p>
            <Button onClick={() => fileInputRef.current?.click()} variant="outline" size="sm" className="text-white border-white/30">
              Upload Image Instead
            </Button>
          </div>
        ) : nativeMode ? (
          <button
            onClick={launchNativeScan}
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gray-900"
          >
            <QrCode className="w-12 h-12 text-gray-500 dark:text-gray-400 dark:text-gray-500" />
            <span className="text-gray-300 text-sm">Tap to scan with camera</span>
          </button>
        ) : (
          <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        )}

        {/* Scan frame overlay */}
        {(scanState === 'scanning' || scanState === 'idle') && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="relative w-64 h-64">
              {/* Corner brackets */}
              {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(corner => (
                <div
                  key={corner}
                  className={`absolute w-8 h-8 border-red-500 ${
                    corner === 'top-left' ? 'top-0 left-0 border-t-2 border-l-2' :
                    corner === 'top-right' ? 'top-0 right-0 border-t-2 border-r-2' :
                    corner === 'bottom-left' ? 'bottom-0 left-0 border-b-2 border-l-2' :
                    'bottom-0 right-0 border-b-2 border-r-2'
                  }`}
                />
              ))}
              {/* Scanning line */}
              <AnimatePresence>
                {isActiveScanning && (
                  <motion.div
                    className="absolute left-1 right-1 h-0.5 bg-red-500 shadow-red-500 shadow-sm"
                    initial={{ top: 4 }}
                    animate={{ top: ['4px', '252px', '4px'] }}
                    transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
                  />
                )}
              </AnimatePresence>
            </div>
          </div>
        )}

        {/* Processing overlay */}
        {scanState === 'processing' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60">
            <motion.div
              className="w-12 h-12 border-2 border-white/20 border-t-white rounded-full"
              animate={{ rotate: 360 }}
              transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
            />
            <p className="text-white text-sm mt-3">Looking up product...</p>
          </div>
        )}
      </div>

      {/* Bottom panel */}
      <div className="bg-gray-50 dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 px-4 pt-4 pb-8 space-y-4 md:w-full md:max-w-3xl md:mx-auto md:pb-6">
        {/* Mode tabs */}
        <div className="flex gap-2 justify-center">
          {(['barcode', 'qr'] as ScanMode[]).map(m => (
            <button
              key={m}
              onClick={() => setMode(m)} aria-pressed={mode===m}
              className={`min-h-11 px-4 py-1.5 rounded-full text-sm font-medium transition ${
                mode === m ? 'bg-red-600 text-white' : 'bg-gray-200 dark:bg-white/10 text-gray-600 dark:text-gray-400'
              }`}
            >
              {m === 'barcode' ? 'Barcode' : 'QR Code'}
            </button>
          ))}
        </div>

        {/* Found product card */}
        {scanState === 'found' && product && match && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <Card className="bg-white dark:bg-gray-900 overflow-hidden">
              <CardContent className="p-3 flex gap-3">
                <div className="w-16 h-16 bg-gray-100 dark:bg-gray-900 rounded-xl overflow-hidden flex-shrink-0">
                  {product.thumbnailUrl ? (
                    <img src={product.thumbnailUrl} alt={product.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Package className="w-6 h-6 text-gray-400 dark:text-gray-300" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 line-clamp-2">{product.name}</p>
                  <p className="text-xs text-muted-foreground break-words">SKU: {match.variantSku??product.sku}</p>
                  {match.variantId&&<p className="text-sm font-medium break-words">{match.variantName}: {match.variantValue}</p>}
                  {product.supplier?.companyName&&<p className="text-xs text-muted-foreground break-words">{product.supplier.companyName}</p>}
                  <p className="text-xs mt-1">Minimum order: {product.moq} {purchasableUnitLabel(product.unit,product.bundleSize)}</p>
                  {match.terms.issue?<p role="status" className="text-sm text-muted-foreground mt-1">{issueMessages[match.terms.issue]??'Current purchase terms unavailable.'}</p>:<>
                    {match.terms.unitPrice!==null&&<p className="text-sm font-semibold text-primary mt-1">{currentCurrency==='BDT'?formatSettlementBdt(match.terms.unitPrice):formatPrice(match.terms.unitPrice)} / {purchasableUnitLabel(product.unit,product.bundleSize)} at minimum order</p>}
                    {currentCurrency!=='BDT'&&match.terms.unitPrice!==null&&<p className="text-xs text-muted-foreground">Recorded BDT unit price: {formatSettlementBdt(match.terms.unitPrice)}</p>}
                    {match.terms.lineTotal!==null&&<p className="text-xs">Goods at minimum order: {formatSettlementBdt(match.terms.lineTotal)}</p>}
                  </>}
                  {match.terms.issue!=='variant_required'&&<p className="text-xs text-muted-foreground mt-1">Currently available: {match.availableStock} {purchasableUnitLabel(product.unit,product.bundleSize)}</p>}
                  <p className="text-xs text-muted-foreground mt-1">Catalog preview, not a stock reservation or shipping quote.</p>
                </div>
              </CardContent>
            </Card>
            <div className="flex gap-2 mt-2">
              <Button
                className="flex-1 min-h-11 bg-primary text-primary-foreground text-sm"
                onClick={() => navigate('product-detail', { productId: product.id,...(match.variantId?{variantId:match.variantId}:{}) })}
              >
                View Product
              </Button>
              <Button variant="outline" size="icon" aria-label="Scan again" onClick={()=>reset()} className="size-11 border-gray-300 dark:border-white/20 text-gray-900 dark:text-white">
                <RefreshCw className="w-4 h-4" />
              </Button>
            </div>
          </motion.div>
        )}

        {(scanState==='not-found'||scanState==='ambiguous'||scanState==='error')&&<div className="text-center space-y-2" role={scanState==='error'?'alert':'status'}>
          <h2 className="text-sm font-semibold">{scanState==='ambiguous'?'Multiple exact matches':scanState==='error'?'Lookup unavailable':'No exact product match'}</h2>
          <p className="text-sm text-muted-foreground break-words">{resultMessage}</p>
          {scannedCode&&<p className="text-xs text-muted-foreground break-all">Code: {scannedCode}</p>}
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" className="min-h-11" onClick={()=>reset()}>Scan again</Button>
            {scanState==='ambiguous'&&<Button variant="outline" className="min-h-11" onClick={()=>navigate('search-results',{query:scannedCode})}>Search catalog manually</Button>}
            <Button variant="outline" className="min-h-11" onClick={()=>reset(false)}>Enter another code</Button>
          </div>
        </div>}
        {scanState==='found'&&<Button variant="outline" className="w-full min-h-11" onClick={()=>reset(false)}>Enter another code</Button>}

        {/* Manual entry */}
        {(scanState === 'scanning' || scanState === 'idle' || scanState === 'not-found' || scanState==='ambiguous'||scanState==='error') && (
          <div className="space-y-2">
            {!manualEntry ? (
              <button
                onClick={() => setManualEntry(true)}
                className="w-full min-h-11 text-center text-sm text-muted-foreground underline focus-visible:outline-2 focus-visible:outline-primary"
              >
                Enter barcode manually
              </button>
            ) : (
              <div className="flex gap-2">
                <Input
                  aria-label="Enter barcode or SKU" placeholder="Enter barcode or SKU..."
                  value={manualCode}
                  onChange={e => setManualCode(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && lookupCode(manualCode)}
                  className="flex-1 min-w-0 min-h-11 bg-white dark:bg-gray-900/10 border-gray-300 dark:border-white/20 text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 text-sm"
                />
                <Button
                  onClick={() => lookupCode(manualCode)}
                  className="min-h-11 bg-primary text-primary-foreground text-sm px-3"
                >
                  Search
                </Button>
              </div>
            )}

            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-11 text-center text-sm text-muted-foreground underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Upload barcode image
            </button>
          </div>
        )}

        <p className="text-xs text-center text-gray-600 dark:text-gray-400 dark:text-gray-500">
          {mode === 'qr' ? 'Point camera at any product QR code' : 'Point camera at any product barcode'}
        </p>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
      />
    </div>
  )
}

export default BarcodeScannerPage
