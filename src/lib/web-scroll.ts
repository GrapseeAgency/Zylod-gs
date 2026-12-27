/**
 * Restore a browser history entry while paginated content is still mounting.
 * The user can cancel by interacting; fresh entries use target 0.
 */
export function restoreWebScroll(target: number, maxWaitMs = 7000): () => void {
  let timer: number | undefined
  let done = false
  const started = performance.now()
  let stable = 0
  const events = ['wheel','touchstart','pointerdown','keydown'] as const
  const cancel = () => {
    done = true
    if (timer != null) clearTimeout(timer)
    for (const event of events) window.removeEventListener(event, cancel)
  }
  const restore = () => {
    if (done) return
    const maximum = Math.max(0, document.documentElement.scrollHeight - innerHeight)
    window.scrollTo({ top: Math.min(target,maximum), behavior:'instant' as ScrollBehavior })
    if (maximum + 2 >= target && Math.abs(window.scrollY-target)<=2) stable++
    else stable=0
    if (stable>=3 || performance.now()-started>maxWaitMs) {cancel();return}
    timer=window.setTimeout(restore,100)
  }
  for (const event of events) window.addEventListener(event,cancel,{passive:true,once:true})
  timer=window.setTimeout(restore,0)
  return cancel
}
