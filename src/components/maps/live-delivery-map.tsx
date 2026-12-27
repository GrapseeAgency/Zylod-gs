'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Map as MapLibreMap, Marker, NavigationControl, AttributionControl, ScaleControl,
  type GeoJSONSource, type StyleSpecification, getVersion, setWorkerUrl,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { buildMapStyle, readThemeTokens } from '@/lib/map-style'
import type { LiveDeliveryData } from '@/hooks/use-live-delivery'
import { MapPin } from 'lucide-react'

interface Props {
  data: LiveDeliveryData
  lastKnown?: boolean
  className?: string
}

function formatDistance(m: number | null): string | null {
  if (m == null || !Number.isFinite(m) || m < 0) return null
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`
}

function formatEta(s: number | null): string | null {
  if (s == null || !Number.isFinite(s) || s <= 0) return null
  const min = Math.max(1, Math.round(s / 60))
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}

export default function LiveDeliveryMap({ data, lastKnown = false, className }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const driverMarker = useRef<Marker | null>(null)
  const destinationMarker = useRef<Marker | null>(null)
  const lastFittedPoints = useRef('')
  const [styleRevision, setStyleRevision] = useState(0)
  const [mapUnavailable, setMapUnavailable] = useState(false)
  const [mapWarning,setMapWarning]=useState(false)
  const position = data.legs.find(leg => leg.subOrderId === data.positionSubOrderId)
  const ping = position?.latestPing ?? null
  const dest = data.destination
  // No current route/ETA may be displayed for a failed refresh or stale ping.
  const routing = lastKnown || position?.positionState !== 'fresh' ? null : data.routing
  const routeGeometry = routing?.geometry ?? null
  const straight = !!routing && routeGeometry === null
  const hasPoint = !!(ping || dest)
  const [initialPoint] = useState(() => ping ?? dest)

  useEffect(() => {
    const container = containerRef.current
    // The first stored coordinate, never a guessed city or position.
    const first = initialPoint
    if (!container || !first) return
    let map: MapLibreMap
    try {
      // Keep the library's versioned native worker and its relative import
      // together on same-origin HTTP. Bundling import.meta.url as a file:
      // URL otherwise leaves the browser worker unavailable.
      setWorkerUrl(new URL(`/map-runtime/${encodeURIComponent(getVersion())}/maplibre-gl-worker.mjs`,window.location.origin).href)
      map = new MapLibreMap({
        container, style: buildMapStyle(readThemeTokens()) as StyleSpecification,
        center: [first.lng, first.lat], zoom: 13, attributionControl: false, interactive: true,
      })
    } catch {
      queueMicrotask(() => setMapUnavailable(true))
      return
    }
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left')
    map.addControl(new NavigationControl({ showCompass: false, visualizePitch: false }), 'top-right')
    let ready=false
    const loaded = () => {ready=true;setStyleRevision(revision => revision + 1)}
    map.on('style.load', loaded)
    const workerOrStyleError=()=>setMapWarning(true)
    map.on('error',workerOrStyleError)
    const loadTimeout=setTimeout(()=>{if(!ready){disposeMap();setMapUnavailable(true)}},15000)
    let theme = document.documentElement.className + document.documentElement.getAttribute('data-theme')
    const observer = new MutationObserver(() => {
      const next = document.documentElement.className + document.documentElement.getAttribute('data-theme')
      if (theme === next) return
      theme = next
      map.setStyle(buildMapStyle(readThemeTokens()) as StyleSpecification)
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    let disposed=false
    function disposeMap(){
      if(disposed)return
      disposed=true
      clearTimeout(loadTimeout)
      observer.disconnect()
      driverMarker.current?.remove()
      driverMarker.current = null
      destinationMarker.current?.remove()
      destinationMarker.current = null
      map.off('style.load', loaded)
      map.off('error',workerOrStyleError)
      map.remove()
      mapRef.current = null
      lastFittedPoints.current = ''
    }
    return disposeMap
    // Reuse the existing map across successive positions. Initial centering
    // depends on the first real point; the next effect fits updated points.
  }, [initialPoint])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleRevision) return
    if (ping) {
      if (!driverMarker.current) {
        const element = document.createElement('div')
        element.className = 'live-driver-marker'
        element.innerHTML = '<span class="live-driver-marker__ring"></span><span class="live-driver-marker__dot"></span>'
        driverMarker.current = new Marker({ element, anchor: 'center' }).setLngLat([ping.lng, ping.lat]).addTo(map)
      }
      driverMarker.current.setLngLat([ping.lng, ping.lat])
      driverMarker.current.getElement().classList.toggle('live-driver-marker--last-known', lastKnown)
      driverMarker.current.getElement().setAttribute('aria-label', lastKnown ? 'Last known driver position' : 'Recent recorded driver position')
    } else { driverMarker.current?.remove(); driverMarker.current = null }
    if (dest) {
      if (!destinationMarker.current) {
        const element = document.createElement('div')
        element.className = 'live-dest-marker'
        element.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3" fill="currentColor" stroke="none"/></svg>'
        element.setAttribute('aria-label', 'Recorded delivery destination')
        destinationMarker.current = new Marker({ element, anchor: 'bottom' }).setLngLat([dest.lng, dest.lat]).addTo(map)
      }
      destinationMarker.current.setLngLat([dest.lng, dest.lat])
    } else { destinationMarker.current?.remove(); destinationMarker.current = null }
    const lineCoords: [number, number][] | null =
      routeGeometry && routeGeometry.length >= 2 ? routeGeometry :
      straight && ping && dest ? [[ping.lng, ping.lat], [dest.lng, dest.lat]] : null

    if (!lineCoords) {
      if (map.getLayer('delivery-line')) map.removeLayer('delivery-line')
      if (map.getSource('delivery-line')) map.removeSource('delivery-line')
    } else {
      const feature = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: lineCoords } }
      if (map.getSource('delivery-line')) {
        (map.getSource('delivery-line') as GeoJSONSource).setData(feature)
      } else {
        map.addSource('delivery-line', { type: 'geojson', data: feature })
        map.addLayer({ id: 'delivery-line', type: 'line', source: 'delivery-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': 4 } })
      }
      map.setPaintProperty('delivery-line', 'line-color', straight ? readThemeTokens().mutedForeground : readThemeTokens().primary)
      map.setPaintProperty('delivery-line', 'line-opacity', straight ? 0.5 : 0.9)
      map.setPaintProperty('delivery-line', 'line-dasharray', straight ? [2,2] : undefined)
    }
    const points: [number, number][] = []
    if (ping) points.push([ping.lng, ping.lat])
    if (dest) points.push([dest.lng, dest.lat])
    const pointSignature=JSON.stringify(points)
    if(lastFittedPoints.current===pointSignature)return
    lastFittedPoints.current=pointSignature
    if (points.length === 2) {
      map.fitBounds([[Math.min(points[0][0],points[1][0]),Math.min(points[0][1],points[1][1])],
        [Math.max(points[0][0],points[1][0]),Math.max(points[0][1],points[1][1])]],
        {padding:{top:35,bottom:35,left:35,right:35},maxZoom:15,duration:0})
    } else if (points.length === 1) map.jumpTo({ center: points[0], zoom: 14 })
  }, [styleRevision, ping, dest, routeGeometry, straight, lastKnown])

  if (!hasPoint) return null
  const roadDistance = formatDistance(routing?.distanceM ?? null)
  const shownDistance = roadDistance ?? formatDistance(routing?.straightLineM ?? null)
  const eta = formatEta(routing?.durationS ?? null)
  return (
    <div className={`rounded-xl overflow-hidden border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-card ${className ?? ''}`}>
      <div className="p-3 space-y-1 text-xs text-slate-700 dark:text-neutral-300">
        <p className="font-bold text-slate-900 dark:text-neutral-100">
          {ping ? lastKnown ? 'Last known position (not current)' : 'Recent recorded position' : 'Recorded destination only'}
        </p>
        {position && <p className="break-words">Driver: {position.driver.name}</p>}
        {shownDistance && <p>{roadDistance ? 'Road distance' : 'Straight-line distance'}: {shownDistance}</p>}
        {eta ? <p>Estimated travel time: {eta}</p> : <p>No current travel ETA available.</p>}
        {straight && <p>Dashed line is straight-line distance, not a road route.</p>}
      </div>
      {!mapUnavailable && mapWarning && <p role="status" className="p-3 text-xs text-slate-700 dark:text-neutral-300">Some map data could not load. The recorded shipment status and times remain available.</p>}
      {mapUnavailable ? <p role="status" className="p-3 text-xs text-slate-700 dark:text-neutral-300">Map could not load. Recorded shipment positions and times remain available above.</p>
        : <div ref={containerRef} className="h-[300px] md:h-[420px] w-full" aria-label="Map of recorded shipment positions" />}
      <div className="p-3 flex items-center gap-2 flex-wrap text-xs text-slate-700 dark:text-neutral-300">
        {ping && <span>{lastKnown ? 'Last known driver marker' : 'Recorded driver marker'}</span>}
        {dest && <span className="inline-flex gap-1 items-center"><MapPin className="w-4 h-4" /> Recorded delivery destination</span>}
      </div>
      <style>{`
        .live-driver-marker { width:22px;height:22px;display:flex;align-items:center;justify-content:center; }
        .live-driver-marker__dot { position:absolute;width:12px;height:12px;border-radius:9999px;background:var(--primary,#c0392b);border:2px solid var(--background,#fff);box-shadow:0 1px 5px #0005; }
        .live-driver-marker__ring { position:absolute;width:22px;height:22px;border-radius:9999px;background:var(--primary,#c0392b);animation:recorded-driver-pulse 1.8s ease-out infinite; }
        .live-driver-marker--last-known .live-driver-marker__ring { display:none; }
        @media (prefers-reduced-motion:reduce) { .live-driver-marker__ring { animation:none;opacity:.25; } }
        @keyframes recorded-driver-pulse { 0%{transform:scale(.55);opacity:.5} 100%{transform:scale(1.8);opacity:0} }
        .live-dest-marker { width:30px;height:30px;color:var(--primary,#c0392b); }
        .live-dest-marker svg { width:100%;height:100%; }
      `}</style>
    </div>
  )
}
