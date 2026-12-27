'use client'

import React, { useState, useEffect } from 'react'
import { liveBroadcastAvailable,LIVE_STREAM_REASON } from '@/lib/merchandising-availability'
import { useNavigationStore } from '@/store/navigation-store'
import { PageLoader } from '@/components/ui/page-loader'
import {
  ArrowLeft, Radio, Play, Eye,
  Sparkles, Star
} from 'lucide-react'

export function LiveShoppingPage() {
  const { navigate, goBack } = useNavigationStore()

  const [streams, setStreams] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    fetch('/api/live-shopping')
      .then(res => res.json().catch(() => null))
      .then(data => {
        if (data?.success && data.data) {
          setStreams(data.data)
        } else {
          setLoadError('Could not load live streams right now — please try again later.')
        }
      })
      .catch(() => {
        setLoadError('Network error while loading live streams. Check your connection and retry.')
      })
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="flex flex-col min-h-screen bg-background text-gray-900 dark:text-white">
      {/* Header */}
      <div className="md:hidden sticky top-0 z-20 bg-card/95 backdrop-blur-md border-b border-slate-200 dark:border-neutral-800 px-4 py-3.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-card transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-slate-500" />
            <h1 className="font-bold text-base">Supplier Showcases</h1>
          </div>
        </div>
      </div>

      <div className="flex-1 px-4 py-4 max-w-3xl mx-auto lg:max-w-6xl w-full space-y-4 md:space-y-6 md:px-6 md:py-6 pb-24 md:pb-8">
        {/* Banner */}
        <div className="bg-gradient-to-r from-red-600 via-rose-600 to-primary/90 rounded-3xl p-5 md:p-6 text-white shadow-xl space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-red-100">
            <Sparkles className="w-4 h-4 text-amber-300" /> Recorded supplier showcases
          </div>
          <h2 className="text-base sm:text-lg md:text-2xl font-black">Explore listings featured by suppliers</h2>
          <p className="text-xs md:text-sm text-red-100">
            {LIVE_STREAM_REASON} These records link to ordinary seller listings only.
          </p>
        </div>

        {/* Streams List */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {loading ? (
            <div className="col-span-full">
              <PageLoader className="min-h-0 py-10" />
            </div>
          ) : loadError ? (
            <div className="col-span-full bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl p-4 text-xs text-red-700 dark:text-red-300">
              {loadError}
            </div>
          ) : streams.length === 0 ? (
            <div className="col-span-full text-center py-16">
              <Radio className="w-12 h-12 text-slate-700 dark:text-neutral-300 mx-auto mb-3" />
              <h3 className="text-sm font-bold text-slate-600 dark:text-neutral-300">No recorded showcases returned</h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs mx-auto">
                No supplier showcase record is currently available.
              </p>
            </div>
          ) : (
            streams.map(st => (
              <button type="button"
                aria-label={'View recorded showcase '+st.title}
                key={st.id}
                onClick={() => navigate('live-shopping-detail', { id: st.id })}
                className="bg-white dark:bg-card border border-slate-200 dark:border-neutral-800 rounded-3xl overflow-hidden shadow-sm hover:border-red-500 transition cursor-pointer group flex flex-col justify-between text-left"
              >
                <div className="relative aspect-[16/10] bg-slate-200 dark:bg-card overflow-hidden">
                  {st.thumbnailUrl ? (
                    <img
                      src={st.thumbnailUrl}
                      alt={st.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                      <Radio className="w-8 h-8" />
                    </div>
                  )}

                  <div className="absolute top-3 left-3 flex items-center gap-2">
                    {liveBroadcastAvailable()&&st.isLive ? (
                      <span className="bg-red-600 text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-white dark:bg-gray-900 animate-ping" /> LIVE
                      </span>
                    ) : (
                      <span className="bg-neutral-900/80 text-slate-200 dark:text-neutral-300 text-[10px] font-bold px-2 py-0.5 rounded-full backdrop-blur-sm">
                        {st.broadcastState==='recorded_ended'?'Recorded closed':st.broadcastState==='unverified_record'?'Recorded, unverified':'Recorded planned date'}
                      </span>
                    )}

                    {liveBroadcastAvailable()&&st.isLive && (
                      <span className="bg-black/60 text-white text-[10px] font-bold px-2 py-0.5 rounded-full backdrop-blur-sm flex items-center gap-1">
                        <Eye className="w-3 h-3" /> {st.viewerCount}
                      </span>
                    )}
                  </div>


                </div>

                <div className="p-4 space-y-2">
                  <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white line-clamp-2">{st.title}</h3>
                  <p className="text-[11px] text-slate-400 dark:text-neutral-500 line-clamp-2">{st.description}</p>

                  <div className="pt-2 border-t border-slate-200 dark:border-neutral-800 flex items-center justify-between">
                    {st.supplierName ? (
                      <span className="text-xs font-bold text-slate-600 dark:text-neutral-300 truncate pr-2">{st.supplierName}</span>
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500">Supplier unnamed</span>
                    )}
                    {/* Rating row hidden unless a real aggregate rating exists */}
                    {st.supplierRating != null && (
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1 shrink-0">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {Number(st.supplierRating).toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

export default LiveShoppingPage
