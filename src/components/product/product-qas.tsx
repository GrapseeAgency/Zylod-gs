'use client'

/**
 * THE PRODUCT Q&A SURFACE (Task 93) — the pre-purchase conversation,
 * fed ONLY by the real productQas rail:
 *
 *   - Public list: real questions with the asker's REAL display name,
 *     answers attributed by time. Honest empty state — never seeded
 *     with fake Q&A.
 *   - Ask: any signed-in user asks through the real POST rail; anonymous
 *     visitors get an honest sign-in prompt, never a fake form.
 *   - Answer: rendered ONLY when the GET says canAnswer (the server
 *     resolved the caller as the product's owning supplier or admin) —
 *     inline on unanswered rows, immutable once answered (409 enforced
 *     server-side).
 *   - Live: listens on the PUBLIC product:<id> room — a question asked
 *     from another tab or an answer landing refreshes the list without
 *     a reload.
 */

import { useCallback, useEffect, useState, useRef } from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useRealtimeRoom } from '@/hooks/use-realtime-room'
import { useAuthStore } from '@/store/auth-store'
import { toast } from 'sonner'
import {
  HelpCircle, Loader2, MessageSquareText, Send, ShieldQuestion, User,
} from 'lucide-react'

interface QaRow {
  id: string
  question: string
  askedBy: string
  askedAt: string
  answer: string | null
  answeredAt: string | null
  answeredByRole?: 'supplier'|'admin'|null
  helpful: number
}

function fmt(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function ProductQas({productId}:{productId:string}){
  const actor=useAuthStore(s=>s.user?.id)
  return <ScopedProductQas key={(actor??'guest')+':'+productId} productId={productId}/>
}
function ScopedProductQas({ productId }: { productId: string }) {
  const nav=useNavigationStore(),{language}=useWebLocale(),bn=language==='bn'
  const [whole,setWhole]=useState<{total:number;answered:number}|null>(null),generation=useRef(0)
  const t=(en:string,bengali:string)=>bn?bengali:en
  const user = useAuthStore((s) => s.user)
  const [qas, setQas] = useState<QaRow[] | null>(null)
  const [canAnswer, setCanAnswer] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState('')
  const [answerDraft, setAnswerDraft] = useState<Record<string, string>>({})
  const [answeringId, setAnsweringId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!productId) return
    const generationId=++generation.current
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(productId)}/qa?view=archive&limit=6`, { credentials: 'include' })
      const json = await res.json().catch(() => null)
      if(generationId!==generation.current)return
      if (res.ok && json?.product?.id===productId && Number.isInteger(json.total) && Number.isInteger(json.counts?.answered)) {
        setWhole({total:json.total,answered:json.counts.answered})
        setQas(Array.isArray(json.data) ? json.data : [])
        setCanAnswer(Boolean(json.canAnswer))
        setLoadError('')
      } else {
        setLoadError(json?.error || 'Failed to load Q&A')
      }
    } catch {
      if(generationId!==generation.current)return
      setLoadError('Failed to load Q&A')
    }
  }, [productId])

  useEffect(() => { load();return()=>{generation.current++} }, [load])

  // PUBLIC product room — asks/answers refresh the open PDP live.
  useRealtimeRoom(productId ? [`product:${productId}`] : [], {
    onEvent: (m) => { if (m.event === 'product:qa') load() },
  })

  const submitQuestion = async (e: React.FormEvent) => {
    e.preventDefault()
    setAskError('')
    setAsking(true)
    try {
      const res = await fetch(`/api/products/${productId}/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ question: question.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (res.status === 201) {
        toast.success('Question sent — the supplier has been notified')
        setQuestion('')
        load()
      } else if (res.status === 400 && json?.issues) {
        const first = Object.values(json.issues as Record<string, string[]>)[0]?.[0]
        setAskError(first || json.error || 'Invalid question')
      } else {
        setAskError(json?.error || `Failed to send question (${res.status})`)
      }
    } catch {
      setAskError('Network error — question not sent')
    } finally {
      setAsking(false)
    }
  }

  const submitAnswer = async (qaId: string) => {
    const answer = (answerDraft[qaId] || '').trim()
    setAnsweringId(qaId)
    try {
      const res = await fetch(`/api/products/${productId}/qa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ qaId, answer }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok) {
        toast.success('Answer published — the buyer has been notified')
        setAnswerDraft((d) => ({ ...d, [qaId]: '' }))
        load()
      } else {
        toast.error(json?.error || `Failed to publish answer (${res.status})`)
      }
    } catch {
      toast.error('Network error — answer not published')
    } finally {
      setAnsweringId(null)
    }
  }

  if (qas === null && !loadError) {
    return (
      <div className="flex items-center gap-2 p-6 text-xs text-slate-400 dark:text-neutral-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading Q&amp;A…
      </div>
    )
  }

  if (loadError) {
    return <div className="p-6 text-xs text-rose-600">{loadError}</div>
  }

  const list = qas ?? []
  const amount=(n:number)=>n.toLocaleString(bn?'bn-BD':'en-BD')

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <MessageSquareText className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-black text-slate-900 dark:text-neutral-100">{t('Questions and answers','প্রশ্ন ও উত্তর')}</h3>
        {whole && (
          <span className="text-[10px] font-bold text-slate-400 dark:text-neutral-500 uppercase tracking-wider">
            {bn?`${amount(whole.total)}টি প্রশ্ন · ${amount(whole.answered)}টির উত্তর আছে`:`${amount(whole.total)} questions · ${amount(whole.answered)} answered`}
          </span>
        )}
      </div>

      <button type="button" className="min-h-11 text-sm font-semibold text-primary hover:underline" onClick={()=>nav.navigate('product-qa',{productId})}>{t('Read all product questions','পণ্যের সব প্রশ্ন দেখুন')}</button>
      {/* Ask form — honest sign-in gate for anonymous visitors */}
      {user ? (
        <form onSubmit={submitQuestion} className="space-y-2">
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Ask the supplier about this product (minimum order, materials, bulk pricing…)`}
            rows={3}
            maxLength={500}
            className="text-xs bg-white dark:bg-gray-900 resize-none"
            aria-label="Your question"
          />
          {askError && (
            <p className="text-[11px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">
              {askError}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400 dark:text-neutral-500">{question.trim().length < 5 ? 'Minimum 5 characters' : `${question.length}/500`}</span>
            <Button
              type="submit"
              disabled={asking || question.trim().length < 5}
              className="h-9 px-4 rounded-xl bg-primary text-white text-xs font-bold"
            >
              {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Send className="h-3.5 w-3.5 mr-1" />}
              Ask the supplier
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start gap-3 p-3.5 bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 rounded-2xl">
          <HelpCircle className="h-4 w-4 text-slate-400 dark:text-neutral-500 mt-0.5 shrink-0" />
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
            <Link href="/?page=login" className="font-bold text-primary hover:underline">Sign in</Link>
            {' '}to ask the supplier a question about this product.
          </p>
        </div>
      )}

      {/* The real thread */}
      <div className="space-y-3">
        {list.length === 0 ? (
          <div className="flex items-start gap-3 p-4">
            <ShieldQuestion className="h-4 w-4 text-slate-300 mt-0.5 shrink-0" />
            <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
              No questions yet. Be the first to ask — answers here are published for every buyer to see.
            </p>
          </div>
        ) : (
          list.map((qa) => (
            <div key={qa.id} className="rounded-2xl border border-slate-100 dark:border-neutral-800 bg-white dark:bg-gray-900 overflow-hidden">
              <div className="p-3.5 pb-2">
                <p className="text-xs font-bold text-slate-900 dark:text-neutral-100">{qa.question}</p>
                <p className="text-[10px] text-slate-400 dark:text-neutral-500 mt-1 flex items-center gap-1">
                  <User className="h-3 w-3" /> {qa.askedBy} · {fmt(qa.askedAt)}
                </p>
              </div>
              {qa.answer ? (
                <div className="mx-3.5 mb-3.5 rounded-xl bg-emerald-50/60 border border-emerald-100 p-3">
                  <p className="text-xs text-slate-800 dark:text-neutral-200 leading-relaxed">{qa.answer}</p>
                  <p className="text-[10px] text-emerald-700 font-bold mt-1.5 uppercase tracking-wide">
                    {qa.answeredByRole==='admin'?t('Platform administrator answer','প্ল্যাটফর্ম প্রশাসকের উত্তর'):qa.answeredByRole==='supplier'?t('Supplier answer','সরবরাহকারীর উত্তর'):t('Recorded answer','নথিভুক্ত উত্তর')}{qa.answeredAt ? ' · '+fmt(qa.answeredAt) : ''}
                  </p>
                </div>
              ) : canAnswer ? (
                <div className="mx-3.5 mb-3.5 rounded-xl bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 p-3 space-y-2">
                  <Textarea
                    value={answerDraft[qa.id] || ''}
                    onChange={(e) => setAnswerDraft((d) => ({ ...d, [qa.id]: e.target.value }))}
                    placeholder="Answer this buyer's question (published on the product page)…"
                    rows={2}
                    maxLength={2000}
                    className="text-xs bg-white dark:bg-gray-900 resize-none"
                    aria-label={`Answer to: ${qa.question}`}
                  />
                  <div className="flex justify-end">
                    <Button
                      onClick={() => submitAnswer(qa.id)}
                      disabled={answeringId === qa.id || (answerDraft[qa.id] || '').trim().length < 2}
                      className="h-8 px-3 rounded-xl bg-primary text-white text-[11px] font-bold"
                    >
                      {answeringId === qa.id ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Send className="h-3 w-3 mr-1" />}
                      Publish answer
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mx-3.5 mb-3.5 rounded-xl bg-slate-50 dark:bg-background border border-slate-100 dark:border-neutral-800 p-3">
                  <p className="text-[11px] text-slate-400 dark:text-neutral-500 italic">Awaiting the supplier&apos;s answer.</p>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
