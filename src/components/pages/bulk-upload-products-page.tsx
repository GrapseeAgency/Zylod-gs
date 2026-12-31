'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigationStore } from '@/store/navigation-store';
import { useAuthStore } from '@/store/auth-store';
import {useWebLocale} from '@/lib/web-locale'
import { Button } from '@/components/ui/button';
import { UploadCloud, FileSpreadsheet, History, AlertTriangle, CheckCircle2, FileWarning, Loader2 } from 'lucide-react';

/**
 * Task 77 — the REAL bulk upload. The old page was a fake: handleUpload was
 * `setTimeout(() => setUploading(false), 2000)` — a spinner that uploaded
 * NOTHING while the REAL POST /api/supplier/bulk-upload sat unused (a seller
 * got a success animation and zero products). Now: a real file picker, the
 * real multipart POST, and the server's honest per-row results.
 */

interface RowError { row: number; error: string }

interface UploadResult {
  uploadId: string
  totalRows: number
  createdCount: number
  successCount: number
  failureCount: number
  errors: RowError[]
  replayed?: boolean
}

/** Keep the opaque pending intent in this browser for the exact owner and
 * file fingerprint, not the raw CSV. Successful receipt clears its key so a
 * later intentional import of the same file remains a distinct run. */
const storageKey=(owner:string,digest:string)=>'zylod-seller-upload-intent:'+owner+':'+digest
function readIntent(owner:string,digest:string):string|null{
  const key=localStorage.getItem(storageKey(owner,digest))
  if(key!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(key))throw Error('Saved upload recovery state is invalid. Review upload history before starting a new import.')
  return key
}
async function fileFingerprint(file:File):Promise<string>{
  if(!globalThis.crypto?.subtle||!crypto.randomUUID)throw Error('A secure browser is required to prepare a recoverable upload.')
  const bytes=new TextEncoder().encode(JSON.stringify({fileName:file.name,csvText:await file.text()}))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
}
function saveIntent(owner:string,digest:string,key:string){
  const prior=readIntent(owner,digest)
  if(prior&&prior!==key)throw Error('Another pending intent exists for this file. Retry to recover it.')
  localStorage.setItem(storageKey(owner,digest),key)
  if(readIntent(owner,digest)!==key)throw Error('Could not persist the upload recovery key. Enable browser storage before uploading.')
}
function clearIntent(owner:string,digest:string,key:string){
  if(readIntent(owner,digest)===key)localStorage.removeItem(storageKey(owner,digest))
}
async function withFileIntent(owner:string,digest:string,work:()=>Promise<void>){
  // Per-file storage avoids unrelated-tab map races. Where supported, the
  // browser lock also serializes recovery of the same file across tabs.
  if(navigator.locks?.request)await navigator.locks.request(storageKey(owner,digest),work)
  else await work()
}

function validResult(data:unknown):data is UploadResult{
  if(!data||typeof data!=='object')return false
  const v=data as UploadResult
  return typeof v.uploadId==='string'&&[v.totalRows,v.createdCount,v.successCount,v.failureCount].every(n=>Number.isSafeInteger(n)&&n>=0)&&v.successCount+v.failureCount===v.totalRows&&v.createdCount===v.successCount&&Array.isArray(v.errors)
}

export function BulkUploadProductsPage() {
  const {t}=useWebLocale()
  const { navigate, goBack } = useNavigationStore();
  const { token,user } = useAuthStore();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const submitting=useRef(false)
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<UploadResult | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [recovering,setRecovering]=useState(false)
  useEffect(()=>{setFile(null);setResult(null);setError('');setRecovering(false);if(fileRef.current)fileRef.current.value=''},[user?.id])

  const pick = (f: File | null) => {
    if(submitting.current)return
    setError('');setResult(null);setRecovering(false)
    if(f&&(!/\.(csv|txt)$/i.test(f.name)||f.size===0||f.size>1024*1024)){
      setFile(null);if(fileRef.current)fileRef.current.value=''
      setError('Choose a nonempty CSV file no larger than 1 MB. The template is on the template page.')
      return
    }
    setFile(f)
  }

  const upload = async () => {
    if(submitting.current)return
    if(!file){setError('Choose a CSV file first.');return}
    const owner=user?.id
    if(!owner){setNeedsAuth(true);setError('Sign in as a supplier before uploading.');return}
    const selected=file
    submitting.current=true
    setUploading(true);setError('');setNeedsAuth(false)
    let digest='',key='',sent=false
    try{
      digest=await fileFingerprint(selected)
      await withFileIntent(owner,digest,async()=>{
        const active=()=>useAuthStore.getState().user?.id===owner
        if(!active())throw Error('The supplier account changed before this upload started.')
        const prior=readIntent(owner,digest)
        key=prior||crypto.randomUUID()
        saveIntent(owner,digest,key)
        setRecovering(!!prior)
        const fd=new FormData();fd.append('file',selected)
        const headers:Record<string,string>={'Idempotency-Key':key}
        if(token)headers.Authorization='Bearer '+token
        sent=true
        const res=await fetch('/api/supplier/bulk-upload',{method:'POST',headers,body:fd,credentials:'include'})
        const json=await res.json().catch(()=>null)
        if((res.status===200||res.status===201||res.status===422)&&validResult(json?.data)&&(json?.success===true||res.status===422)){
          // Confirmed original-owner receipt clears only its matching key.
          try{clearIntent(owner,digest,key)}catch{if(active())setError('Result confirmed, but this browser could not clear its recovery record. Check history before a new import.')}
          if(active()){setResult(json.data);setFile(null);setRecovering(false);if(fileRef.current)fileRef.current.value=''}
          return
        }
        if(res.status===400||res.status===413){
          try{clearIntent(owner,digest,key)}catch{}
          if(active())setError(json?.error||'The file was rejected. Review the CSV and choose the corrected file.')
          return
        }
        if(!active())return
        if(res.status===401){setNeedsAuth(true);setError('Sign in again and select the same file to recover the exact upload outcome.');return}
        if(res.status===403){setError('An authorized supplier profile is required. Keep this file to recover any pending upload.');return}
        setError(typeof json?.error==='string'?json.error:'Upload outcome could not be confirmed. Retry the same file and upload intent; review history before starting a new import.')
        setRecovering(true)
      })

    }catch(e){
      // A failure after saving the intent leaves the exact key available.
      if(useAuthStore.getState().user?.id===owner){
        setError(sent?'Upload outcome could not be confirmed. Retry the same file; the recorded intent will be reused. Review history before a new import.':(e instanceof Error?e.message:'Could not prepare a recoverable upload. No new request was made.'))
        setRecovering(sent&&!!key)
      }
    }finally{
      submitting.current=false;setUploading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex flex-col">
      <header className="bg-primary text-white p-4 flex items-center justify-between md:hidden">
        <div className="flex items-center">
          <button onClick={goBack} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl leading-none active:scale-95 transition-transform" aria-label="Go back">←</button>
          <h1 className="text-xl font-bold">Bulk Upload</h1>
        </div>
        <button onClick={() => navigate('bulk-upload-history')} aria-label="History">
          <History className="w-6 h-6" />
        </button>
      </header>
      <main className="flex-1 p-4 md:p-6 md:py-8">
        <div className="hidden md:flex items-center justify-between max-w-3xl mx-auto mb-6">
          <div className="flex items-center gap-3">
            <UploadCloud className="w-7 h-7 text-primary" />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-neutral-100">Bulk Upload Products</h1>
          </div>
          <Button variant="outline" onClick={() => navigate('bulk-upload-history')} className="rounded-xl text-xs font-bold gap-2">
            <History className="w-4 h-4" /> History
          </Button>
        </div>

        <div className="max-w-3xl mx-auto space-y-4">
          {/* Task 77: the REAL upload card — file picker + server truth. */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-2xs p-5 md:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-primary mt-0.5" />
              <div className="text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500 leading-relaxed">
                <p className="font-bold text-gray-900 dark:text-gray-100">Upload a CSV of products</p>
                <p className="mt-1 break-words">
                  Start with <code className="bg-gray-100 dark:bg-gray-900 px-1 rounded font-mono text-[11px] break-all">name,categoryId,unit,moq,basePrice,stockQuantity</code>. For measured packs add <code>bundleSize</code> as the last column. MOQ, stock and the BDT price refer to purchasable units or packs, not their contents. One product per row, up to 100 rows.
                  Valid rows become new products in your moderation queue. Uploads support up to 100 rows and 1 MB; new imports create new listings. If an upload outcome is unknown, select the same file to recover the recorded intent rather than starting another batch.
                  Get the template with your live category ids from the <button onClick={() => navigate('bulk-upload-template')} className="text-primary font-bold underline">template page</button>.
                </p>
              </div>
            </div>

            <label className="block border-2 border-dashed border-gray-300 rounded-2xl p-6 text-center cursor-pointer hover:border-primary/50 hover:bg-primary/[0.03] transition focus-within:ring-2 focus-within:ring-primary">
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Choose CSV file"
                disabled={uploading}
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
              <UploadCloud className="w-8 h-8 text-gray-400 dark:text-gray-500 mx-auto mb-2" />
              <span className="text-xs font-bold text-gray-700 dark:text-gray-300 block break-all">
                {file ? file.name : 'Click to choose a CSV file'}
              </span>
              {file && <span className="text-[10px] text-gray-400 dark:text-gray-500 block mt-0.5">{(file.size / 1024).toFixed(1)} KB — click to change</span>}
            </label>

            {error && (
              <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-2xl px-4 py-3 text-xs text-red-700 font-bold" role="alert">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{error}{needsAuth ? ' — sign in with your seller account.' : ''}</span>
              </div>
            )}

            <Button
              onClick={upload}
              disabled={uploading || !file}
              className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold text-xs shadow-md"
            >
              {uploading ? (
                <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Processing on the server…</span>
              ) : (
                <span className="flex items-center gap-2"><UploadCloud className="w-4 h-4" /> {recovering?'Recover same upload':'Upload & process'}</span>
              )}
            </Button>
          </div>

          {/* Task 77: the server's HONEST per-row results. */}
          {result && (
            <div className={`rounded-3xl border p-5 md:p-6 space-y-3 ${result.failureCount === 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
              <div className="flex items-center gap-2">
                {result.failureCount === 0
                  ? <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  : <FileWarning className="w-5 h-5 text-amber-600" />}
                <span className="text-sm font-black text-gray-900 dark:text-gray-100">
                  {result.replayed?'Recovered recorded upload: ':''}{result.successCount} of {result.totalRows} rows created
                  {result.failureCount > 0 ? ` · ${result.failureCount} failed` : ''}
                </span>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500">
                The receipt records the result of this upload. Created products land in the moderation queue — an admin approves them onto the marketplace.
                Upload id <span className="font-mono">{result.uploadId.slice(-8)}</span> is recorded in your history.
              </p>
              {result.errors.length > 0 && (
                <div className="bg-white dark:bg-gray-900 rounded-2xl border border-red-100 max-h-56 overflow-y-auto divide-y divide-gray-50">
                  {result.errors.map((e) => (
                    <div key={e.row} className="px-3 py-2 text-xs">
                      <span className="font-black text-red-600 mr-2">Row {e.row}</span>
                      <span className="text-gray-700 dark:text-gray-300 break-words">{e.error}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <Button variant="outline" onClick={() => navigate('bulk-upload-history')} className="flex-1 h-10 rounded-2xl text-xs font-bold">
                  View history
                </Button>
                <Button variant="outline" onClick={() => navigate('product-listings-manager')} className="flex-1 h-10 rounded-2xl text-xs font-bold">
                  {t('Go to my products')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
export default BulkUploadProductsPage;
