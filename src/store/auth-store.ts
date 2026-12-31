import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type UserRole = 'buyer' | 'supplier' | 'admin' | 'driver' | null

interface UserProfile {
  id: string
  userType: UserRole
  email: string | null
  phone: string | null
  fullName: string | null
  businessName: string | null
  avatarUrl: string | null
  isProfileComplete: boolean | null
  profileCompletionPct: number | null
  // t196: real verification flags (session truth) — the checkout surfaces
  // use these to gate Cash on Delivery; server enforces the same rule.
  isEmailVerified?: boolean
  isPhoneVerified?: boolean
  // Supplier-specific
  verificationStatus?: string
  rejectionReason?: string
  companyName?: string
  supplierSlug?: string
}

interface AuthState {
  isAuthenticated: boolean
  user: UserProfile | null
  token: string | null
  
  login: (user: UserProfile, token: string) => void
  logout: () => Promise<void>
  updateUser: (updates: Partial<UserProfile>) => void
  setToken: (token: string) => void
  /** Fetch fresh user profile from /api/profile/me */
  refreshProfile: () => Promise<void>
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      isAuthenticated: false,
      user: null,
      token: null,

      login: (user, token) => {
        set({ isAuthenticated: true, user, token })
      },

      logout: async () => {
        try {
          // Call the real logout API
          await fetch('/api/auth/logout', { method: 'POST' })
        } catch {
          // Ignore API errors on logout
        }
        // t206 B1: when running inside the native Android shell, the mirrored
        // native session (secure prefs auth_token + user_json + local cart)
        // must die with the web session, or the next WebView pool checkout
        // re-seeds b2b-auth-storage from a now-dead session — a ghost login
        // that every /api call 401s against. Best-effort, web-only no-op.
        try {
          const { clearNativeAuthToken } = await import('@/lib/native-bridge')
          clearNativeAuthToken()
        } catch {
          // Native bridge absent (plain web) — nothing to clear.
        }
        set({ isAuthenticated: false, user: null, token: null })
      },

      updateUser: (updates) => {
        set((state) => ({
          user: state.user ? { ...state.user, ...updates } : null,
        }))
      },

      setToken: (token) => {
        set({ token })
      },

      refreshProfile: async () => {
        const { token, isAuthenticated, user } = get()
        const owner=user?.id
        if (!isAuthenticated || !owner) return

        try {
          const res = await fetch('/api/profile/me', {
            credentials:'include',cache:'no-store',headers: token ? { Authorization: `Bearer ${token}` } : {},
          })
          if (res.ok) {
            const data = await res.json()
            if (data.success && data.data) {
              const u = data.data
              if(u.id!==owner||get().user?.id!==owner||get().token!==token||!get().isAuthenticated)return
              set({
                user: {
                  id: u.id,
                  userType: u.userType,
                  email: u.email,
                  phone: u.phone,
                  fullName: u.fullName || u.buyerProfile?.fullName || u.supplierProfile?.contactPersonName || null,
                  businessName: u.buyerProfile?.businessName ?? u.supplierProfile?.companyName ?? null,
                  avatarUrl: u.avatarUrl || null,
                  isProfileComplete: u.isProfileComplete ?? null,
                  profileCompletionPct: u.profileCompletionPct ?? null,
                  isEmailVerified: u.isEmailVerified ?? false,
                  isPhoneVerified: u.isPhoneVerified ?? false,
                  verificationStatus: u.supplierProfile?.verificationStatus,
                  rejectionReason: u.supplierProfile?.rejectionReason ?? null,
                  companyName: u.supplierProfile?.companyName,
                  supplierSlug: u.supplierProfile?.slug,
                },
              })
            }
          }
        } catch {
          // Silent fail — keep existing profile
        }
      },
    }),
    {
      name: 'b2b-auth-storage',
    }
  )
)
