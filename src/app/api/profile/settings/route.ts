import {view as displayPrivacy} from '@/lib/account-display-privacy'
import {view as noticePreferences} from '@/lib/reviewed-notification-preferences'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { viewContactHandles } from '@/lib/linked-account-mutation'

/**
 * GET /api/profile/settings — Composite user settings from DB.
 *
 * The notifications and 2FA sections are read from their real models
 * (notificationPreferences / users). The privacy + linkedAccounts sections
 * are backed by the userSettings row (Task 52-c) — unset values report their
 * platform defaults instead of previously hardcoded fabrications. No row is
 * created by this read.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id
    const [user, prefs, contacts, privacy] = await Promise.all([
      db.users.findUnique({
        where: { id: userId },
        select: { isTwoFactorEnabled: true },
      }),
      db.$transaction(tx=>noticePreferences(tx,userId)),
      db.$transaction(tx=>viewContactHandles(tx,userId)),
      db.$transaction(tx=>displayPrivacy(tx,userId)),
    ])


    return NextResponse.json({
      success: true,
      data: {
        notifications: {
          email:null,push:null,sms:null, // No blanket OS permission or transport enrollment is stored here.
          orderUpdates:prefs.fields.pushOrderUpdates.value,
          priceAlerts:prefs.fields.pushPriceDrops.value,
          promotions:prefs.fields.pushPromotions.value,
          source:prefs.source,canonicalPath:'/api/notifications/preferences',deliveryConfirmed:false,
        },
        privacy:{profileVisible:null,preference:privacy.profileVisibility,showEmail:privacy.showEmail,showPhone:privacy.showPhone,effects:privacy.effects,canonicalPath:'/api/profile/privacy'},
        twoFactorEnabled: user?.isTwoFactorEnabled || false,
        linkedAccounts:contacts.accounts,
        linkedAccountEffects:contacts.effects,
        linkedAccountsPath:'/api/profile/linked-accounts',
      },
    })
  } catch (error) {
    console.error('Settings GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
