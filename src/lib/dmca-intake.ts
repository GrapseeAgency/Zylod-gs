// Internal intake only. No external party is contacted by this transaction.
import type { Prisma } from '@prisma/client'
import { z } from 'zod'

const httpUrl = z.string().trim().max(4096).url().refine(value => /^https?:\/\//i.test(value), 'An HTTP or HTTPS URL is required.')
export const dmcaReportInput = z.object({
  complainantName: z.string().trim().min(1).max(300),
  complainantEmail: z.string().trim().max(320).email(),
  complainantPhone: z.string().trim().max(80).nullish(),
  infringingUrl: httpUrl,
  originalWorkUrl: z.union([httpUrl, z.literal('')]).nullish(),
  copyrightOwner: z.string().trim().min(1).max(500),
  copyrightWorkDesc: z.string().trim().min(1).max(16000),
  declarationSigned: z.literal(true),
})
export type DmcaIntake = z.infer<typeof dmcaReportInput>
export const dmcaReference = (id: string) => 'DMCA-' + id.slice(-8).toUpperCase()

export async function recordDmcaIntake(tx: Prisma.TransactionClient, input: DmcaIntake, userId?: string) {
  const report = await tx.dmcaReports.create({
    data: {
      ...input, complainantPhone: input.complainantPhone || null, originalWorkUrl: input.originalWorkUrl || null,
      status: 'pending',
    }, select: { id: true, status: true, createdAt: true },
  })
  const ticketRef = dmcaReference(report.id)
  await tx.contactSubmissions.create({
    data: {
      userId, name: input.complainantName, email: input.complainantEmail, phone: input.complainantPhone || null,
      category: 'dmca', subject: ticketRef + ' submitted', message: 'Copyright report recorded for review. Reference: ' + ticketRef,
    },
  })
  return { reportId: report.id, ticketRef, status: report.status, submittedAt: report.createdAt.toISOString() }
}
