'use client'

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useWebLocale } from '@/lib/web-locale'
import { useSearchHistory } from '@/hooks/use-search-history'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Search, Mic, Camera, Clock, X, ArrowLeft,
  ChevronRight, Flame, TrendingUp, Hash
} from 'lucide-react'

interface SearchHistoryItem {
  id: string
  query: string
  searchType: string
  createdAt: string
}

interface Category {
  id: string
  name: string
  slug: string
  iconUrl?: string
}

export function SearchHomePage(){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
 return <Home key={JSON.stringify([owner,token])} owner={owner??null} token={token}/>
}
function Home({owner,token}:{owner:string|null;token:string|null}){
  const bn=useWebLocale().language==='bn',t=(a:string,b:string)=>bn?b:a
  const { navigate, goBack } = useNavigationStore()
  // Dual-source doctrine (t291/t293): buyers read the real account history
  // from the server; guests read their own device-local store (the API is
  // buyer-scoped 401-by-design — device-local is the only honest guest
  // history). Popular searches and categories are public.
  const isAuthenticated = Boolean(owner)
  const { items: localHistory, remove: removeLocal, clear: clearLocal } = useSearchHistory()
  const [query, setQuery] = useState('')
  const [history, setHistory] = useState<SearchHistoryItem[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [loadingCategories, setLoadingCategories] = useState(true)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    if (isAuthenticated) fetchHistory()
    else setLoadingHistory(false)
    fetchCategories()
  }, [])

  // Unified rows: server shape {id, query, searchType, createdAt} for buyers,
  // device-local shape {id, query, searchType, searchedAt} for guests.
  const historyRows: SearchHistoryItem[] = isAuthenticated
    ? history
    : localHistory.map(i => ({ id: i.id, query: i.query, searchType: i.searchType, createdAt: new Date(i.searchedAt).toISOString() }))

  async function fetchHistory() {
    setLoadingHistory(true)
    try {
      const res = await fetch('/api/search/history?limit=8',{cache:'no-store',credentials:'include',headers:token?{Authorization:'Bearer '+token}:{}})
      if (res.ok) {
        const json = await res.json()
        setHistory(json.meta?.ownerId===owner ? json.data || [] : [])
      }
    } catch {
      // unauthenticated — just skip history
    } finally {
      setLoadingHistory(false)
    }
  }

  async function fetchCategories() {
    setLoadingCategories(true)
    try {
      const res = await fetch('/api/categories?limit=8&isActive=true')
      if (res.ok) {
        const json = await res.json()
        setCategories(json.data || json.categories || [])
      }
    } catch {
    } finally {
      setLoadingCategories(false)
    }
  }

  function manageItem(id:string){if(owner)navigate('search-history',{itemId:id});else removeLocal(id)}
  function manageAll(){if(owner)navigate('search-history');else if(window.confirm(t('Clear the searches saved on this device?','এই ডিভাইসের সংরক্ষিত অনুসন্ধান মুছবেন?')))clearLocal()}

  function handleSearch(q: string) {
    if (!q.trim()) return
    navigate('search-results', { query: q.trim() })
  }

  return (
    <div className="overflow-x-hidden flex flex-col min-h-screen bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 pt-4 pb-3 md:px-6">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="md:hidden p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 dark:bg-gray-900 transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex-1 flex items-center gap-2 bg-gray-100 dark:bg-gray-900 rounded-xl px-3 py-2">
            <Search className="w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Search wholesale products..."
              className="flex-1 bg-transparent text-sm outline-none text-gray-800 dark:text-gray-200 placeholder:text-gray-400 dark:text-gray-500"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch(query)}
            />
            {query && (
              <button onClick={() => setQuery('')}>
                <X className="w-4 h-4 text-gray-400 dark:text-gray-500" />
              </button>
            )}
          </div>
          <button
            onClick={() => navigate('voice-search')}
            className="p-2 rounded-full bg-gray-100 dark:bg-gray-900 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
          >
            <Mic className="w-4 h-4 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
          </button>
          <button
            onClick={() => navigate('image-search')}
            className="p-2 rounded-full bg-gray-100 dark:bg-gray-900 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
          >
            <Camera className="w-4 h-4 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pb-20 md:pb-10 md:px-6">
        {/* Recent Searches */}
        {(loadingHistory || historyRows.length > 0) && (
          <section className="px-4 pt-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">Recent Searches</h2>
              {!loadingHistory && historyRows.length > 0 && (
                <button
                  onClick={manageAll}
                  className="text-xs text-red-600 font-medium"
                >
                  {owner?t("Manage history","ইতিহাস পরিচালনা করুন"):t("Clear device history","ডিভাইসের ইতিহাস মুছুন")}
                </button>
              )}
            </div>
            {loadingHistory ? (
              <div className="space-y-2">
                {[1, 2, 3].map(i => (
                  <Skeleton key={i} className="h-8 w-full rounded-lg" />
                ))}
              </div>
            ) : (
              <div className="space-y-1">
                <AnimatePresence>
                  {historyRows.slice(0, 8).map((item, idx) => (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 10 }}
                      transition={{ delay: idx * 0.04 }}
                      className="flex items-center gap-3 py-2 px-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 dark:bg-gray-950 cursor-pointer group"
                      onClick={() => handleSearch(item.query)}
                    >
                      <Clock className="w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />
                      <span className="flex-1 text-sm text-gray-700 dark:text-gray-300">{item.query}</span>
                      <button
                        onClick={e => { e.stopPropagation(); manageItem(item.id) }}
                        className="opacity-0 group-hover:opacity-100 transition p-1"
                      >
                        <X className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </section>
        )}

        <section className="px-4 pt-5"><button className="rounded-xl border px-4 py-3 text-start" onClick={()=>navigate('popular-searches')}>{t('Browse the public catalog','প্রকাশ্য ক্যাটালগ দেখুন')}</button></section>
        {/* Catalog categories */}
        <section className="pt-6">
          <div className="px-4 flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">Browse Categories</h2>
            <button
              onClick={() => navigate('category-browser')}
              className="text-xs text-red-600 flex items-center gap-0.5"
            >
              See all <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {loadingCategories ? (
            <div className="flex gap-3 px-4 overflow-x-auto pb-2">
              {[1, 2, 3, 4].map(i => (
                <Skeleton key={i} className="h-20 w-20 flex-shrink-0 rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="flex gap-3 px-4 overflow-x-auto pb-2 scrollbar-hide">
              {categories.map((cat, idx) => (
                <motion.button
                  key={cat.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  onClick={() => navigate('category-products', { category: cat.slug })}
                  className="flex-shrink-0 flex flex-col items-center gap-1.5 p-3 bg-gray-50 dark:bg-gray-950 hover:bg-red-50 rounded-xl w-20 transition"
                >
                  {cat.iconUrl ? (
                    <img src={cat.iconUrl} alt={cat.name} className="w-8 h-8 object-contain" />
                  ) : (
                    <Hash className="w-8 h-8 text-gray-400 dark:text-gray-500" />
                  )}
                  <span className="text-xs text-gray-700 dark:text-gray-300 text-center leading-tight line-clamp-2">{cat.name}</span>
                </motion.button>
              ))}
            </div>
          )}
        </section>

        {/* Search tip */}
        <div className="px-4 pt-6 pb-4">
          <div className="bg-red-50 dark:bg-red-950/40 rounded-xl p-3 flex items-start gap-3">
            <Search className="w-4 h-4 text-red-500 dark:text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-medium text-red-700 dark:text-red-200">Wholesale Search Tips</p>
              <p className="text-xs text-red-600 dark:text-red-300 mt-0.5">Try searching by product name, SKU, brand, or supplier name. Use filters on results to narrow by MOQ, price, and certifications.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default SearchHomePage
