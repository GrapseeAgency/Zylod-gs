'use client'

import React, { useCallback, useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useWebLocale } from '@/lib/web-locale'
import { WithdrawalFilingHistory } from '@/components/wallet/withdrawal-filing-history'
import { walletAmount } from '@/lib/wallet-display'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, ArrowUpRight,
  CheckCircle2, AlertCircle, Loader2,
  Lock,
} from 'lucide-react'

type ReviewedWithdrawal={amount:number;method:string;accountNumber:string;holderName:string;bankName?:string}
type OriginalFiling={payoutId:string;amount:number;status:'pending';onHoldAfter:number;availableAfter:number}
function isOriginal(v:unknown):v is OriginalFiling{
 if(!v||typeof v!=='object')return false
 const x=v as Record<string,unknown>
 return typeof x.payoutId==='string'&&!!x.payoutId&&x.status==='pending'&&['amount','onHoldAfter','availableAfter'].every(k=>typeof x[k]==='number'&&Number.isFinite(x[k]))
}
interface PayoutRow {
  id: string
  amount: number
  method: string
  status: string
  destination: string | null
  reference: string | null
  processedAt: string | null
  createdAt: string
}

interface WithdrawData {
  balance: number | null
  onHold: number | null
  available: number | null
  state: string
  currency: string | null
  recordedBalance: number | null
  buyerHeld: number | null
  supplierHeld: number | null
  payouts: PayoutRow[]
}

export function WithdrawMoneyPage() {
  const user=useAuthStore(s=>s.user),token=useAuthStore(s=>s.token)
  if(!user?.id||!token)return <AccountGate title="Sign in to view withdrawals" message="Your withdrawal history and available wallet funds belong to your account." />
  return <OwnedWithdrawals key={user.id+':'+user.userType} />
}

function OwnedWithdrawals() {
  const { goBack } = useNavigationStore()
  const { token } = useAuthStore()
  const sessionUser = useAuthStore((s) => s.user)
  const {language}=useWebLocale()
  const formatPrice=(value:number|null|undefined,currency:string|null='BDT')=>walletAmount(value,currency,language)

  // Task 119: the rail is USER-TYPE AWARE — buyers withdraw from their
  // sourcing fund (/api/buyer/withdrawals, the Task 119 buyer rail with the
  // same hold/verify doctrine), sellers settle earnings (/api/wallet/withdraw,
  // Task 107). One honest page, two real rails — no dead ends.
  const isBuyer = sessionUser?.userType === 'buyer'
  const railPath = isBuyer ? '/api/buyer/withdrawals' : '/api/wallet/withdraw'

  const [data, setData] = useState<WithdrawData | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'bank' | 'bKash' | 'Nagad' | 'Rocket' | 'Upay'>('bank')
  const [accountNumber, setAccountNumber] = useState('')
  const [holderName, setHolderName] = useState('')
  const [bankName, setBankName] = useState('')

  const [loading, setLoading] = useState(false)
  const [historyRefresh,setHistoryRefresh]=useState(0)
  const [initialLoading, setInitialLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const s=(en:string,bn:string)=>language==='bn'?bn:en
  const storage='zylod-withdrawal-filing:'+sessionUser?.id+':'+(isBuyer?'buyer':'supplier')
  const [restored,setRestored]=useState(false),[key,setKey]=useState<string|null>(null)
  const [editing,setEditing]=useState(false),[missing,setMissing]=useState(false)
  const [review,setReview]=useState<ReviewedWithdrawal|null>(null),[original,setOriginal]=useState<OriginalFiling|null>(null)
  const busy=useRef(false)
  useEffect(()=>{
    try{setKey(sessionStorage.getItem(storage))}catch{setErrorMsg(s('Tab storage is not available. No request can be filed here.','ট্যাবের সংরক্ষণ ব্যবস্থা চালু নেই। এখান থেকে অনুরোধ জমা দেওয়া যাবে না।'))}
    setRestored(true)
  },[storage])
  const showOriginal=(r:OriginalFiling)=>{
    setOriginal(r);setReview(null);setKey(null);setMissing(false);setEditing(false);setErrorMsg('')
    setAccountNumber('');setHolderName('');setBankName('');setAmount('')
    try{sessionStorage.removeItem(storage)}catch{}
    setHistoryRefresh(v=>v+1);void load()
  }
  const checkOriginal=async()=>{
    if(!key||busy.current)return
    busy.current=true;setLoading(true);setMissing(false);setErrorMsg('')
    try{
      const r=await fetch(railPath+'/receipt',{credentials:'include',cache:'no-store',headers:{Authorization:'Bearer '+token,'Idempotency-Key':key}})
      const j=await r.json().catch(()=>null)
      if(r.ok&&j?.success&&isOriginal(j.data)){showOriginal(j.data);return}
      if(r.status===404&&j?.code==='withdrawal_filing_not_found'){setMissing(true);return}
      setErrorMsg(r.status===401?s('Sign in again to check your original filing.','আগের আবেদনটি দেখতে আবার সাইন ইন করুন।'):s('The filing could not be checked. No new request was made.','আবেদনটির খোঁজ নেওয়া যায়নি। নতুন কোনো আবেদন তৈরি হয়নি।'))
    }catch{setErrorMsg(s('Connection interrupted. No new request was made by this check.','সংযোগ বিচ্ছিন্ন। এই খোঁজের ফলে নতুন কোনো আবেদন তৈরি হয়নি।'))}
    finally{busy.current=false;setLoading(false)}
  }

  const load = useCallback(async () => {
    if (!token) return
    try {
      const res = await fetch(railPath, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success) { setData(json.data); return }
      setData(null)
      setErrorMsg(res.status===401?'Sign in again to view your withdrawal records.':json?.error||'Withdrawal records could not be loaded.')
    } catch {
      setData(null);setErrorMsg('Withdrawal records could not be loaded.')
    } finally {
      setInitialLoading(false)
    }
  }, [token, railPath])

  useEffect(() => { load() }, [load])

  const availableBalance = data?.state==='recorded' && typeof data.available==='number' ? data.available : null
  const parsedAmount=exactPurchaseQuantity(amount)
  const fundsReason=data?.state==='incompatible'?'This wallet is not in BDT. Its balance cannot be withdrawn in taka here.':data?.state==='not_opened'?'No wallet is open for this account.':data?.state==='unavailable'?'These wallet records need reconciliation before withdrawal.':null

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault()
    const numeric = parsedAmount
    if(availableBalance===null){setErrorMsg(fundsReason||'Load available funds before submitting a request.');return}

    if (numeric===null || numeric < 50) {
      setErrorMsg('Enter at least ৳50 in whole poisha (at most two decimal places).')
      return
    }
    if (numeric > availableBalance) {
      setErrorMsg('Withdrawal amount exceeds the available balance (balance minus requests already pending verification)')
      return
    }
    if (!accountNumber || !holderName) {
      setErrorMsg('Please enter account number and beneficiary name')
      return
    }

    if(!restored||busy.current)return
    setReview({amount:numeric,method,accountNumber:accountNumber.trim(),holderName:holderName.trim(),...(method==='bank'&&bankName.trim()?{bankName:bankName.trim()}:{})});setErrorMsg('')
  }

  const fileReviewed=async()=>{
    if(!review||busy.current||!sessionUser?.id)return
    const effective=key||crypto.randomUUID()
    // Persist only an opaque lookup key, never the bank/mobile number or holder.
    try{sessionStorage.setItem(storage,effective)}catch{setErrorMsg(s('Keep tab storage enabled so this request can be recovered before filing.','জমা দেওয়ার আগে এই আবেদনটি খুঁজে পাওয়ার জন্য ট্যাবের সংরক্ষণ ব্যবস্থা চালু করুন।'));return}
    busy.current=true;setKey(effective);setEditing(false);setMissing(false);setOriginal(null);setLoading(true);setErrorMsg('')
    try{
      const r=await fetch(railPath+'/file',{method:'POST',credentials:'include',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':effective},body:JSON.stringify(review)})
      const j=await r.json().catch(()=>null)
      if(r.ok&&j?.success&&isOriginal(j.data)){showOriginal(j.data);return}
      setReview(null)
      if(!key&&[400,403,404].includes(r.status)&&j?.error){
        // First submission definitively rejected. An interrupted previous
        // attempt, by contrast, retains its lookup key on every error.
        try{sessionStorage.removeItem(storage)}catch{};setKey(null);setEditing(false);void load()
      }
      setErrorMsg(j?.code==='withdrawal_intent_changed'?s('These details differ from the original filing. Check that filing instead of making another request.','এই তথ্য আগের আবেদনের সঙ্গে মিলছে না। আরেকটি আবেদন না করে আগেরটি দেখুন।'):j?.error||s('No filing acknowledgement arrived. Check the original filing; do not assume the request failed.','আবেদনের স্বীকারপত্র আসেনি। আগের আবেদনটি দেখুন; ব্যর্থ ধরে নেবেন না।'))
    }catch{setReview(null);setErrorMsg(s('No filing acknowledgement arrived. Its outcome is unknown.','আবেদনের স্বীকারপত্র আসেনি। ফলাফল এখনো জানা যায়নি।'))}
    finally{busy.current=false;setLoading(false)}
  }

  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-24 md:pb-10">
      {/* Header */}
      <header className="md:hidden sticky top-0 z-30 bg-white dark:bg-gray-900/95 backdrop-blur-md border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs flex items-center justify-between">
        <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="text-base font-black tracking-tight text-primary">{isBuyer ? 'Withdraw Funds' : 'Request Payout'}</span>
        <div className="w-8" />
      </header>
      <h1 className="hidden md:block text-2xl font-bold text-slate-900 dark:text-neutral-100">{isBuyer ? 'Withdraw Funds' : 'Request Payout'}</h1>

      <main className="max-w-lg mx-auto px-4 py-5 space-y-4 md:max-w-2xl md:px-6 md:py-6">
        {/* Balance box — honest three-way split under the payout doctrine */}
        <div className="bg-gradient-to-br from-slate-100 to-rose-100 dark:from-neutral-900 dark:to-rose-950 rounded-3xl p-5 text-gray-900 dark:text-white shadow-xl space-y-2">
          <span className="text-xs text-slate-600 dark:text-neutral-300">Available for withdrawal</span>
          <div className="text-2xl font-black font-mono">
            {initialLoading ? '…' : formatPrice(availableBalance)}
          </div>
          <div className="flex gap-4 pt-1 text-[11px] text-slate-600 dark:text-neutral-300 font-mono">
            <span>Recorded wallet {formatPrice(data?.recordedBalance,data?.currency)}</span>
            <span>· BDT held across withdrawal requests {formatPrice(data?.onHold)}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-neutral-400 pt-1 flex items-start gap-1.5">
            <Lock className="h-3 w-3 shrink-0 mt-0.5" />
            <span>Pending and processing requests from either role reduce this wallet’s available BDT. A request is not a completed transfer.</span>
          </p>
        </div>

        {fundsReason && <p role="status" className="text-sm">{fundsReason}</p>}
        {!restored?<p role="status">{s('Reading this tab’s filing reference…','এই ট্যাবের আবেদনের রেফারেন্স পড়া হচ্ছে…')}</p>:original?
          <section className="space-y-3 rounded-xl border p-4" aria-live="polite" lang={language}>
            <h2 className="font-bold">{s('Original withdrawal filing','মূল উত্তোলন আবেদনের স্বীকারপত্র')}</h2>
            <p>{s('This request was recorded as pending. This is not a transfer receipt. Use the filing history for its current status.','আবেদনটি জমা দেওয়ার সময় অপেক্ষমাণ ছিল। এটি টাকা পাঠানোর রসিদ নয়। বর্তমান অবস্থার জন্য আবেদনের ইতিহাস দেখুন।')}</p>
            <dl><dt>{s('Filing reference','আবেদনের রেফারেন্স')}</dt><dd className="break-all font-medium">{original.payoutId}</dd><dt>{s('Amount requested','আবেদনের পরিমাণ')}</dt><dd>{formatPrice(original.amount)}</dd></dl>
            <Button variant="outline" onClick={()=>setOriginal(null)}>{s('Prepare another request','অন্য একটি আবেদন প্রস্তুত করুন')}</Button>
          </section>
        :key&&!editing?<section className="space-y-3 rounded-xl border p-4" aria-live="polite" lang={language}>
          <h2 className="font-bold">{s('Check the original withdrawal filing','আগের উত্তোলন আবেদনের খোঁজ নিন')}</h2>
          <p>{s('Checking only reads your filing. It will not create a new hold or send money.','এতে কেবল আবেদনের খোঁজ নেওয়া হবে। নতুন করে টাকা আটকে রাখা বা পাঠানো হবে না।')}</p>
          {errorMsg&&<p role="alert">{errorMsg}</p>}
          <Button disabled={loading} onClick={checkOriginal}>{s('Check original filing','আগের আবেদন খুঁজুন')}</Button>
          {missing&&<><p>{s('No filing is recorded under this reference yet. It may still be processing. You can wait and check again.','এই রেফারেন্সে এখনো কোনো আবেদন নথিভুক্ত নেই। প্রক্রিয়া চলতে পারে। অপেক্ষা করে আবার দেখতে পারেন।')}</p>
            <Button variant="outline" className="h-auto min-h-11 whitespace-normal" disabled={loading} onClick={()=>{setEditing(true);setErrorMsg('');setMissing(false);void load()}}>{s('Review details using the same reference','একই রেফারেন্সে তথ্য পর্যালোচনা করুন')}</Button></>}
        </section>
        :review?<section className="space-y-3 rounded-xl border p-4" lang={language}>
          <h2 className="font-bold">{s('Review withdrawal request','উত্তোলনের আবেদন পর্যালোচনা করুন')}</h2>
          <p>{s('Review the destination before filing. This requests a hold for operator review; it does not send funds.','জমা দেওয়ার আগে গন্তব্য যাচাই করুন। পরিচালকের পর্যালোচনার জন্য এই পরিমাণ টাকা আটকে রাখা হবে; এখন টাকা পাঠানো হবে না।')}</p>
          <dl className="space-y-1 break-words"><dt>{s('Amount','পরিমাণ')}</dt><dd className="font-bold">{formatPrice(review.amount)}</dd><dt>{s('Destination','গন্তব্য')}</dt><dd>{review.method==='bank'?s('Bank','ব্যাংক'):review.method} {review.bankName||''} · •••• {review.accountNumber.slice(-4)}</dd><dt>{s('Beneficiary','প্রাপক')}</dt><dd>{review.holderName}</dd></dl>
          {errorMsg&&<p role="alert">{errorMsg}</p>}
          <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={loading} onClick={()=>setReview(null)}>{s('Edit details','তথ্য সম্পাদনা করুন')}</Button>
          <Button disabled={loading} onClick={fileReviewed}>{s('File withdrawal request','উত্তোলনের আবেদন জমা দিন')}</Button></div>
        </section>:
        <form onSubmit={handleWithdraw} className="space-y-4">
          {/* Amount */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-2">
            <div className="flex justify-between items-center">
              <label className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                Payout Amount
              </label>
              <button
                type="button"
                disabled={availableBalance===null}
                onClick={() => availableBalance!==null&&setAmount(availableBalance.toString())}
                className="text-xs font-bold text-primary hover:underline"
              >
                Withdraw Max
              </button>
            </div>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-black text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-mono">
                ৳
              </span>
              <Input
                aria-label="Payout amount in BDT" type="text" inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value)
                  setErrorMsg('')
                }}
                placeholder="0"
                className="h-14 pl-10 pr-4 text-2xl font-black rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 font-mono text-slate-900 dark:text-neutral-100 focus:border-primary"
              />
            </div>
          </div>

          {/* Method Select */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
            <label className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block">
              Payout Destination
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: 'bank', label: 'Commercial Bank', desc: 'Bank transfer request' },
                { id: 'bKash', label: 'bKash', desc: 'Mobile account' },
                { id: 'Nagad', label: 'Nagad Wallet', desc: 'Mobile account' },
                { id: 'Rocket', label: 'DBBL Rocket', desc: 'Mobile account' },
                { id: 'Upay', label: 'Upay', desc: 'Mobile account' },
              ].map(({ id, label, desc }) => {
                const isSelected = method === id
                return (
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    key={id}
                    onClick={() => setMethod(id as 'bank' | 'bKash' | 'Nagad' | 'Rocket' | 'Upay')}
                    className={`p-3.5 rounded-2xl border text-left space-y-1 transition-all ${
                      isSelected
                        ? 'border-primary bg-rose-50/60 dark:bg-rose-950/40 ring-2 ring-primary/20 shadow-xs'
                        : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:hover:bg-card'
                    }`}
                  >
                    <span className={`text-xs font-bold block ${isSelected ? 'text-primary' : 'text-slate-900 dark:text-neutral-100'}`}>{label}</span>
                    <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block">{desc}</span>
                  </button>
                )
              })}
            </div>

            {/* Account Details */}
            <div className="space-y-3 pt-2">
              {method === 'bank' && (
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-neutral-300 block mb-1">Bank Name</label>
                  <Input aria-label="Destination bank" value={bankName} onChange={e=>setBankName(e.target.value)}
                    autoComplete="off" maxLength={80} placeholder="Enter the bank for this destination"
                    className="w-full h-11 rounded-2xl bg-slate-50 dark:bg-background text-xs" />
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-neutral-300 block mb-1">
                  {method === 'bank' ? 'Account Number' : `${method} Wallet Number`}
                </label>
                <Input
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder={method === 'bank' ? '13-16 digit account number' : '01XXXXXXXXX'}
                  className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-neutral-300 block mb-1">
                  Beneficiary / Corporate Account Title
                </label>
                <Input
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  placeholder="Exact legal name on account"
                  className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold"
                />
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-2xl text-xs font-bold text-rose-600 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          {/* Submit */}
          <Button
            type="submit"
            disabled={loading||availableBalance===null||parsedAmount===null||parsedAmount<50||parsedAmount>availableBalance}
            className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}
            {s('Review withdrawal request','উত্তোলনের আবেদন পর্যালোচনা করুন')}
          </Button>
          {key&&<Button type="button" variant="outline" onClick={()=>setEditing(false)}>{s('Back to original filing','আগের আবেদনে ফিরুন')}</Button>}
        </form>}

        {token&&<WithdrawalFilingHistory token={token} initialRail={isBuyer?'buyer':'supplier'} refresh={historyRefresh}/>}
      </main>
    </div>
  )
}

export default WithdrawMoneyPage
