'use client'

import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import {readStoreStory,sectionObject,sectionSnapshot,storyKeys,type Sections} from '@/lib/storefront-sections'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, Building2, Factory, Users, Globe2, Award,
  ShieldCheck, Save, Check, Plus, Trash2, Camera
} from 'lucide-react'
import StorefrontCertifications, { StorefrontCertRollup } from '@/components/supplier/storefront-certifications'

interface CompanyStoryData {
  companyName: string
  foundedYear: string
  factorySizeSqFt: string
  workforceCount: string
  productionCapacityMonthly: string
  mainExportMarkets: string[]
  certifications: string[]
  aboutBio: string
  factoryPhotos: string[]
  machineryList: string[]
}

export function StoreStoryAboutPage() {
  const owner=useAuthStore(s=>s.user?.id)
  return <StoryEditor key={owner??'guest'}/>
}
function StoryEditor(){
  const { navigate } = useNavigationStore()

  const [formData, setFormData] = useState<CompanyStoryData>({
    companyName: '',
    foundedYear: '',
    factorySizeSqFt: '',
    workforceCount: '',
    productionCapacityMonthly: '',
    mainExportMarkets: [],
    certifications: [],
    aboutBio: '',
    factoryPhotos: [],
    machineryList: []
  })

  const [original,setOriginal]=useState<Sections|null>(null)
  const [reload,setReload]=useState(0),[changedElsewhere,setChangedElsewhere]=useState(false)
  const [newMarket, setNewMarket] = useState('')
  const [newCert, setNewCert] = useState('')
  const [newMachine, setNewMachine] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savedSuccess, setSavedSuccess] = useState(false)
  // Task 96: what the REAL certification rail serves on this supplier's
  // storefront — shown in the editor so the supplier sees exactly what a
  // buyer sees (server-computed statuses, expired rows badged).
  const [liveCertRollup, setLiveCertRollup] = useState<StorefrontCertRollup | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const { isAuthenticated, user } = useAuthStore()

  useEffect(() => {
    let active=true
    async function loadStory() {
      try {
        setLoading(true)
        setLoadError(null);setOriginal(null);setChangedElsewhere(false);setSaveError(null)
        const res = await fetch('/api/supplier/storefront')
        if(!active)return
        if (res.status === 401 || res.status === 403) {
          setSessionExpired(true)
          return
        }
        if (!res.ok) {
          setLoadError('Could not load your company story. Please try again later.');return
        }
        const data = await res.json()
        if (data.success && data.data) {
          const supplier = data.data
          if(!active)return
          const original=sectionObject(supplier.storeCustomization?.customSections)
          const story=readStoreStory(supplier.storeCustomization?.customSections)
          if(!original||!story){setLoadError('Stored company profile could not be read. No change was made.');return}
          setOriginal(original);setFormData({...story,companyName:supplier.companyName||''})
          setLiveCertRollup(supplier.certificationRollup ?? null)
        }
      } catch (err) {
        console.error('Failed to load story:', err)
        setLoadError('Could not load your company story. Please try again later.')
      } finally {
        if(active)setLoading(false)
      }
    }
    loadStory();return ()=>{active=false}
  }, [reload,user?.id])

  const prior=original&&readStoreStory(original)
  const changed=prior?storyKeys.filter(k=>JSON.stringify(prior[k])!==JSON.stringify(formData[k])):[]
  const handleSave = async () => {
    if(!original||!changed.length||changedElsewhere||saving)return
    try {
      setSaving(true)
      setSaveError(null)
      const res = await fetch('/api/supplier/storefront', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customSections:Object.fromEntries(changed.map(k=>[k,formData[k as keyof CompanyStoryData]])),
          expectedCustomSections:sectionSnapshot(original,changed)
        })
      })
      const result=await res.json().catch(()=>null)
      const persisted=result?.data&&sectionObject(result.data.customSections)
      if (res.ok&&result?.success&&persisted) {
        setOriginal(persisted)
        const story=readStoreStory(persisted)
        if(story)setFormData(v=>({...story,companyName:v.companyName}))
        setSavedSuccess(true)
        setTimeout(() => setSavedSuccess(false), 3000)
      } else if(res.status===409){
        setChangedElsewhere(true);setSaveError(result?.error||'The saved company profile has changed.')
      } else if (res.status === 401 || res.status === 403) {
        setSessionExpired(true)
      } else {
        setSaveError(`Save failed (HTTP ${res.status}). Please try again.`)
      }
    } catch (err) {
      console.error('Failed to save company story:', err)
      setSaveError('Could not reach the save service. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  const addMarket = () => {
    if (!newMarket.trim()) return
    setFormData(prev => ({
      ...prev,
      mainExportMarkets: [...prev.mainExportMarkets, newMarket.trim()]
    }))
    setNewMarket('')
  }

  const removeMarket = (index: number) => {
    setFormData(prev => ({
      ...prev,
      mainExportMarkets: prev.mainExportMarkets.filter((_, i) => i !== index)
    }))
  }

  const addCert = () => {
    if (!newCert.trim()) return
    setFormData(prev => ({
      ...prev,
      certifications: [...prev.certifications, newCert.trim()]
    }))
    setNewCert('')
  }

  const removeCert = (index: number) => {
    setFormData(prev => ({
      ...prev,
      certifications: prev.certifications.filter((_, i) => i !== index)
    }))
  }

  const addMachine = () => {
    if (!newMachine.trim()) return
    setFormData(prev => ({
      ...prev,
      machineryList: [...prev.machineryList, newMachine.trim()]
    }))
    setNewMachine('')
  }

  const removeMachine = (index: number) => {
    setFormData(prev => ({
      ...prev,
      machineryList: prev.machineryList.filter((_, i) => i !== index)
    }))
  }

  if (sessionExpired) return <AccountGate title="Session expired" message="Your session has expired. Sign in again to edit your company story." />
  if (!isAuthenticated) return <AccountGate title="Sign in to edit your company story" message="The company story editor belongs to supplier storefronts. Sign in with a supplier account to continue." showBecomeSupplier />
  if (user && user.userType !== 'supplier') return <AccountGate title="Supplier accounts only" message={`The company story editor belongs to supplier storefronts — you are signed in as a ${user.userType}.`} showBecomeSupplier />

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 pb-20 md:pb-8">
      {/* Top Bar */}
      <div className="sticky top-0 z-30 bg-white/90 dark:bg-neutral-900/90 backdrop-blur border-b border-neutral-200 dark:border-neutral-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('store-customization')}
            className="md:hidden p-2 -ml-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="font-bold text-base sm:text-lg flex items-center gap-2">
              <Building2 className="w-5 h-5 text-primary" />
              Company Story & Factory Profile
            </h1>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Establish trust with verified overseas wholesale buyers</p>
          </div>
        </div>

        <Button
          onClick={handleSave}
          disabled={saving||loading||!original||!changed.length||changedElsewhere}
          className="bg-primary hover:bg-primary/90 text-white text-xs sm:text-sm font-semibold h-9 px-4 flex items-center gap-1.5 shadow-lg shadow-red-950/40"
        >
          {saving ? (
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : savedSuccess ? (
            <>
              <Check className="w-4 h-4 text-white" />
              Saved!
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              Save Profile
            </>
          )}
        </Button>
      </div>

      <fieldset disabled={saving} className="min-w-0 max-w-4xl mx-auto px-4 py-6 space-y-6">
        {/* Real load/save errors */}
        {(loadError || saveError) && (
          <div className="rounded-xl border border-red-900 bg-red-950/60 px-4 py-3">
            <p role="alert" className="text-xs font-semibold text-red-300">{loadError || saveError}</p>
            {(changedElsewhere||loadError)&&<Button variant="outline" type="button" onClick={()=>setReload(n=>n+1)}>{changedElsewhere?'Load saved profile and discard this draft':'Retry loading profile'}</Button>}
          </div>
        )}

        {/* Core Overview Card */}
        <Card className="bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-sm">
          <CardContent className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
              <Factory className="w-4 h-4 text-primary" />
              Factory Specifications & Capacity
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs text-neutral-500 dark:text-neutral-400 font-medium mb-1 block">Year Established</label>
                <Input
                  value={formData.foundedYear}
                  onChange={e => setFormData(prev => ({ ...prev, foundedYear: e.target.value }))}
                  placeholder="e.g. 2012"
                  className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
                />
              </div>

              <div>
                <label className="text-xs text-neutral-500 dark:text-neutral-400 font-medium mb-1 block">Factory Area (Sq. Ft.)</label>
                <Input
                  value={formData.factorySizeSqFt}
                  onChange={e => setFormData(prev => ({ ...prev, factorySizeSqFt: e.target.value }))}
                  placeholder="e.g. 50,000 Sq. Ft."
                  className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
                />
              </div>

              <div>
                <label className="text-xs text-neutral-500 dark:text-neutral-400 font-medium mb-1 block">Total Workforce</label>
                <Input
                  value={formData.workforceCount}
                  onChange={e => setFormData(prev => ({ ...prev, workforceCount: e.target.value }))}
                  placeholder="e.g. 300+ employees"
                  className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
                />
              </div>

              <div>
                <label className="text-xs text-neutral-500 dark:text-neutral-400 font-medium mb-1 block">Monthly Production Volume</label>
                <Input
                  value={formData.productionCapacityMonthly}
                  onChange={e => setFormData(prev => ({ ...prev, productionCapacityMonthly: e.target.value }))}
                  placeholder="e.g. 100,000 units / month"
                  className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-neutral-500 dark:text-neutral-400 font-medium mb-1 block">Company Introduction & Heritage</label>
              <Textarea
                rows={4}
                value={formData.aboutBio}
                onChange={e => setFormData(prev => ({ ...prev, aboutBio: e.target.value }))}
                placeholder="Describe your manufacturing heritage, specialized OEM/ODM capabilities, and quality assurance process..."
                className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
              />
            </div>
          </CardContent>
        </Card>

        {/* Global Export Markets */}
        <Card className="bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-sm">
          <CardContent className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
              Primary Export Markets
            </h2>

            <div className="flex gap-2">
              <Input
                value={newMarket}
                onChange={e => setNewMarket(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addMarket())}
                placeholder="Add export destination (e.g. Australia, Japan)..."
                className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
              />
              <Button onClick={addMarket} className="bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 px-4">
                <Plus className="w-4 h-4 mr-1" /> Add
              </Button>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {formData.mainExportMarkets.map((market, idx) => (
                <Badge
                  key={idx}
                  className="bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 pl-3 pr-1.5 py-1 flex items-center gap-1.5"
                >
                  {market}
                  <button onClick={() => removeMarket(idx)} className="hover:text-red-500 dark:hover:text-red-400 p-0.5">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Certifications & Quality Accreditations */}
        <Card className="bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-sm">
          <CardContent className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-500 dark:text-amber-400" />
              Industrial Certifications & Compliance
            </h2>

            <div className="flex gap-2">
              <Input
                value={newCert}
                onChange={e => setNewCert(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addCert())}
                placeholder="Add accreditation (e.g. ISO 14001, FDA Registered)..."
                className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
              />
              <Button onClick={addCert} className="bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 px-4">
                <Plus className="w-4 h-4 mr-1" /> Add
              </Button>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {formData.certifications.map((cert, idx) => (
                <Badge
                  key={idx}
                  className="bg-amber-950/30 text-amber-300 border border-amber-800/50 pl-3 pr-1.5 py-1 flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                  {cert}
                  <button onClick={() => removeCert(idx)} className="hover:text-red-400 p-0.5">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </Badge>
              ))}
            </div>

            {/* Task 96: the SERVER-VERIFIED side of the trust story. These are
                NOT the free-text badges above — they are documents the
                supplier filed per product through the guarded rail, exactly
                as buyers see them on the public storefront. */}
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-medium mb-3 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                Verified product certifications — live on your public storefront
              </p>
              <StorefrontCertifications rollup={liveCertRollup} />
            </div>
          </CardContent>
        </Card>

        {/* Key Machinery & Tech Equipment */}
        <Card className="bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-sm">
          <CardContent className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
              <Factory className="w-4 h-4 text-sky-400" />
              Key Production Machinery & Equipment
            </h2>

            <div className="flex gap-2">
              <Input
                value={newMachine}
                onChange={e => setNewMachine(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addMachine())}
                placeholder="e.g. 5-Axis Automated CNC Lathes (8 Units)..."
                className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 text-sm focus-visible:ring-primary"
              />
              <Button onClick={addMachine} className="bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 px-4">
                <Plus className="w-4 h-4 mr-1" /> Add
              </Button>
            </div>

            <div className="space-y-2 pt-1">
              {formData.machineryList.map((machine, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-lg px-3 py-2 text-xs sm:text-sm text-neutral-700 dark:text-neutral-300"
                >
                  <span>{machine}</span>
                  <button onClick={() => removeMachine(idx)} className="text-neutral-500 hover:text-red-400">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </fieldset>
    </div>
  )
}

export default StoreStoryAboutPage
