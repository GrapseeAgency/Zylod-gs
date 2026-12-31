import {documentEvidence} from '@/lib/profile-verification-evidence'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const userId = auth.user.id

    const user = await db.users.findUnique({ where: { id: userId },select:{userType:true,isEmailVerified:true,isPhoneVerified:true,email:true,phone:true} })
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    let completionStatus: Record<string, unknown> = {
      userId,
      userType: user.userType,
      overallCompletionPct: null,
      scope: 'not_measured',
      sections: [],
    }

    if (user.userType === 'buyer') {
      const profile = await db.buyerProfiles.findUnique({ where: { userId } })
      const addresses = await db.addresses.findMany({ where: { userId },select:{isDefault:true} })

      const sections = [
        {
          name: 'personal_info',
          label: 'Personal Information',
          completionPct: profile ? (profile.fullName ? 100 : 0) : 0,
          isComplete: !!profile?.fullName,
          fields: {
            fullName: !!profile?.fullName,
            businessName: !!profile?.businessName,
            businessType: !!profile?.businessType,
          },
        },
        {
          name: 'contact_verification',
          label: 'Contact Verification',
          completionPct: (user.isEmailVerified && user.isPhoneVerified) ? 100 : (user.isEmailVerified || user.isPhoneVerified ? 50 : 0),
          isComplete: user.isEmailVerified && user.isPhoneVerified,
          fields: {
            emailVerified: user.isEmailVerified,
            phoneVerified: user.isPhoneVerified,
          },
        },
        {
          name: 'delivery_address',
          label: 'Delivery Address',
          completionPct: addresses.length > 0 ? 100 : 0,
          isComplete: addresses.length > 0,
          fields: {
            hasDefaultAddress: addresses.some(a => a.isDefault),
            totalAddresses: addresses.length,
          },
        },
      ]

      completionStatus.scope='buyer_setup_checklist_only'
      const overallPct = sections.reduce((sum, s) => sum + s.completionPct, 0) / sections.length
      completionStatus.overallCompletionPct = Math.round(overallPct)
      completionStatus.sections = sections
    } else if (user.userType === 'supplier') {
      const profile=await db.supplierProfiles.findUnique({where:{userId},select:{id:true,companyName:true,verificationStatus:true}})
      if(profile){const documents=await db.$transaction(tx=>documentEvidence(tx,profile.id))
        completionStatus={...completionStatus,scope:'supplier_records_only',sections:[
          {name:'company_info',label:'Company name on file',isComplete:Boolean(profile.companyName.trim()),completionPct:null},
          {name:'kyc_documents',label:'Required document review records',completionPct:null,isComplete:documents.every(d=>d.status==='verified'&&d.privateReferenceRecorded),fields:{requiredTypes:documents.map(d=>d.type),documents}},
          {name:'verification',label:'Marketplace supplier approval',completionPct:null,isComplete:profile.verificationStatus==='approved',fields:{verificationStatus:profile.verificationStatus}},
        ]}
      }
    }

    return NextResponse.json({ success: true, data: completionStatus },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Profile completion status error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
