'use client'

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {useSearchHistory} from '@/hooks/use-search-history'
import { useAuthStore } from '@/store/auth-store'
import { X, Mic, MicOff, Search } from 'lucide-react'
import { hasNativeVoiceRecognition, recognizeSpeechWithNative } from '@/lib/native-bridge'

interface VoiceHistoryItem {
  id: string
  query: string
  createdAt: string
}

type RecognitionState = 'idle' | 'listening' | 'processing' | 'done' | 'unsupported'

export function VoiceSearchPage(){const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token);return <Voice key={JSON.stringify([owner,token])} owner={owner??null} token={token}/>}
function Voice({owner,token}:{owner:string|null;token:string|null}){
  const bn=useWebLocale().language==='bn',t=(a:string,b:string)=>bn?b:a,local=useSearchHistory('voice'),alive=useRef(false),session=useRef(0)
  const { navigate, goBack } = useNavigationStore()
  const isAuthenticated=Boolean(owner)
  const [state, setState] = useState<RecognitionState>('idle')
  const [transcript, setTranscript] = useState('')
  const [voiceHistory, setVoiceHistory] = useState<VoiceHistoryItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const recognitionRef = useRef<any>(null)

  const suggestedPhrases = bn?['পাইকারি সুতি কাপড়','এক ডজন তোয়ালে','তাঁতের শাড়ি']:[
    'Angle grinder wholesale',
    'Cotton fabric bulk order',
    'Electronics distributor Bangladesh',
    'Industrial heavy machinery',
    'Minimum order 50 units',
  ]

  async function fetchVoiceHistory() {
    if (!isAuthenticated) return
    setLoadingHistory(true)
    try {
      const res=await fetch('/api/search/history?type=voice&limit=5',{credentials:'include',cache:'no-store',headers:token?{Authorization:'Bearer '+token}:{}})
      if (res.ok) {
        const json = await res.json()
        if(alive.current&&json.meta?.ownerId===owner)setVoiceHistory((json.data||[]).slice(0,5))
      }
    } catch {}
    if(alive.current)setLoadingHistory(false)
  }

  useEffect(()=>{alive.current=true;const speechApi=(window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if(!speechApi&&!hasNativeVoiceRecognition())setState('unsupported')
    void fetchVoiceHistory()
    return()=>{alive.current=false;session.current++;const r=recognitionRef.current;if(r){r.onresult=null;r.onend=null;r.onerror=null;try{r.abort()}catch{/* no active recognizer */}}}
  },[owner,token])
  const shownHistory:VoiceHistoryItem[]=owner?voiceHistory:local.items.slice(0,5).map(r=>({id:r.id,query:r.query,createdAt:new Date(r.searchedAt).toISOString()}))

  function startListening() {
    const gen=++session.current
    // Native Android shell — the WebView does not implement the Web Speech API.
    if (hasNativeVoiceRecognition()) {
      setState('listening')
      setTranscript('')
      setErrorMsg('')
      recognizeSpeechWithNative()
        .then((text) => {
          if(alive.current&&gen===session.current)handleFinalResult(text)
        })
        .catch((err: Error) => {
          if(!alive.current||gen!==session.current)return
          setErrorMsg(err.message || 'Voice recognition failed')
          setState('idle')
        })
      return
    }

    const SpeechRecognitionAPI = (typeof window !== 'undefined' && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition))
    if (!SpeechRecognitionAPI) return

    const recognition = new SpeechRecognitionAPI()
    recognition.lang = bn?'bn-BD':'en-US'
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      setState('listening')
      setTranscript('')
      setErrorMsg('')
    }

    recognition.onresult = (event: any) => {
      if(!alive.current||gen!==session.current)return
      const result = event.results[event.results.length - 1]
      const text = result[0].transcript
      setTranscript(text)
      if (result.isFinal) {
        handleFinalResult(text)
      }
    }

    recognition.onerror = (event: any) => {
      if (event.error === 'no-speech') {
        setErrorMsg('No speech detected. Please try again.')
      } else if (event.error === 'not-allowed') {
        setErrorMsg('Microphone access denied. Please allow microphone access.')
      } else {
        setErrorMsg(`Error: ${event.error}`)
      }
      setState('idle')
    }

    recognition.onend=()=>{if(alive.current&&gen===session.current)setState(v=>v==='listening'?'idle':v)}

    recognitionRef.current = recognition
    recognition.start()
  }

  function stopListening() {
    recognitionRef.current?.stop()
    setState('idle')
  }

  function handleFinalResult(text:string){const phrase=text.trim();if(!phrase){setState('idle');return}setTranscript(phrase);setState('done');setErrorMsg('')}
  function searchReviewed(){const phrase=transcript.trim();if(!phrase||phrase.length>200)return
    // Results record once under the original account/device. A fragment of speech
    // (or an example phrase) is not a request to save or publicly rank anything.
    navigate('search-results',{query:phrase,type:'voice'})
  }

  const micSize = 88
  const ringDelays = [0, 0.2, 0.4]

  return (
    <div data-voice-review-page className="flex flex-col min-h-screen bg-white dark:bg-gray-950 text-gray-900 dark:text-white">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-12 pb-4">
        <button
          onClick={() => { stopListening(); goBack() }}
          className="p-2 rounded-full bg-gray-100 dark:bg-gray-900/10 hover:bg-gray-200 dark:hover:bg-gray-900/20 transition"
        >
          <X className="w-5 h-5 text-gray-900 dark:text-white" />
        </button>
        <span className="text-base font-semibold">Voice Search</span>
        <button
          onClick={() => navigate('search-home')}
          className="p-2 rounded-full bg-gray-100 dark:bg-gray-900/10 hover:bg-gray-200 dark:hover:bg-gray-900/20 transition"
        >
          <Search className="w-4 h-4 text-gray-900 dark:text-white" />
        </button>
      </div>

      {/* Main mic area */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 gap-8 md:max-w-2xl md:mx-auto md:w-full">
        {state === 'unsupported' ? (
          <div className="text-center space-y-4">
            <MicOff className="w-16 h-16 text-gray-500 dark:text-gray-400 dark:text-gray-500 mx-auto" />
            <p className="text-gray-400 dark:text-gray-500 dark:text-gray-400 text-sm">Voice search is not supported in this browser.</p>
            <button
              onClick={() => navigate('search-home')}
              className="px-4 py-2 bg-primary hover:bg-primary/90 rounded-xl text-sm font-medium text-white"
            >
              Use Text Search
            </button>
          </div>
        ) : (
          <>
            {/* Mic button with rings */}
            <div className="relative flex items-center justify-center" style={{ width: 200, height: 200 }}>
              <AnimatePresence>
                {state === 'listening' &&
                  ringDelays.map((delay, i) => (
                    <motion.div
                      key={i}
                      className="absolute rounded-full border border-red-500/40"
                      initial={{ width: micSize, height: micSize, opacity: 0.8 }}
                      animate={{ width: micSize + 40 + i * 30, height: micSize + 40 + i * 30, opacity: 0 }}
                      transition={{ duration: 1.4, repeat: Infinity, delay, ease: 'easeOut' }}
                    />
                  ))}
              </AnimatePresence>

              <motion.button
                data-voice-start onClick={state === 'listening' ? stopListening : startListening}
                className={`relative z-10 flex items-center justify-center rounded-full shadow-2xl transition-colors ${
                  state === 'listening' ? 'bg-red-600 scale-110' : 'bg-red-600 hover:bg-red-700'
                }`}
                style={{ width: micSize, height: micSize }}
                whileTap={{ scale: 0.95 }}
              >
                {state === 'processing' ? (
                  <motion.div
                    className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full"
                    animate={{ rotate: 360 }}
                    transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
                  />
                ) : state === 'listening' ? (
                  <MicOff className="w-9 h-9 text-white" />
                ) : (
                  <Mic className="w-9 h-9 text-white" />
                )}
              </motion.button>
            </div>

            {/* Status text */}
            <div className="text-center space-y-2">
              <AnimatePresence mode="wait">
                <motion.p
                  key={state}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="text-lg font-medium"
                >
                  {state === 'idle' && t('Tap to speak','কথা বলতে চাপুন')}
                  {state === 'listening' && t('Listening…','শোনা হচ্ছে…')}
                  {state === 'processing' && 'Processing...'}
                  {state === 'done' && t('Review your words before searching','খোঁজার আগে কথাগুলো দেখে নিন')}
                </motion.p>
              </AnimatePresence>

              {transcript && state!=='done' && (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="text-sm text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-900/10 px-4 py-2 rounded-xl max-w-xs text-center"
                >
                  &ldquo;{transcript}&rdquo;
                </motion.p>
              )}

              {state==='done'&&<div data-transcript-review className="mx-auto max-w-sm space-y-2 p-2"><label className="block">{t('Search text','অনুসন্ধানের লেখা')}<textarea data-voice-text className="block w-full rounded-lg border p-2" value={transcript} onChange={e=>setTranscript(e.target.value)}/></label><p className="text-xs">{t('Search sends this phrase to the catalog. Cancel discards it without adding a history record.','খুঁজলে এই কথাটি ক্যাটালগে পাঠানো হবে। বাতিল করলে এটি ইতিহাসে যোগ হবে না।')}</p><button data-confirm-voice disabled={!transcript.trim()||transcript.trim().length>200} onClick={searchReviewed} className="rounded-lg bg-primary px-4 py-2 text-white">{t('Search the catalog','ক্যাটালগে খুঁজুন')}</button> <button data-cancel-voice onClick={()=>{session.current++;setTranscript('');setState('idle')}} className="rounded-lg border px-4 py-2">{t('Cancel','বাতিল')}</button></div>}
              {errorMsg && (
                <p className="text-sm text-red-600 dark:text-red-400 mt-2">{errorMsg}</p>
              )}
            </div>

            {/* Suggested phrases */}
            {state === 'idle' && (
              <div className="text-center">
                <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-2">Try saying:</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {suggestedPhrases.map(phrase => (
                    <button
                      key={phrase}
                      data-voice-example onClick={() => handleFinalResult(phrase)}
                      className="text-xs px-3 py-1.5 bg-gray-100 dark:bg-gray-900/10 hover:bg-gray-200 dark:hover:bg-gray-900/20 rounded-full transition text-gray-700 dark:text-gray-300"
                    >
                      &ldquo;{phrase}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Voice history */}
      {shownHistory.length > 0 && (
        <div className="px-4 pb-10">
          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-2">Recent voice searches</p>
          <div className="space-y-1">
            {shownHistory.map(item => (
              <button
                key={item.id}
                onClick={() => navigate('search-results', { query: item.query, type: 'voice' })}
                className="w-full text-left text-sm text-gray-700 dark:text-gray-300 px-3 py-2 bg-gray-100 dark:bg-gray-900/5 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-900/10 transition flex items-center gap-2"
              >
                <Mic className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400 dark:text-gray-500" />
                {item.query}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default VoiceSearchPage
