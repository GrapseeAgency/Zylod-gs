import {NextRequest} from 'next/server'
import {readAppearance,writeAppearance} from '@/lib/account-appearance'
export async function GET(r:NextRequest){return readAppearance(r,'theme')}
export async function PATCH(r:NextRequest){return writeAppearance(r,'theme')}
