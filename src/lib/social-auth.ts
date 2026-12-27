import type { LoginApiResponse } from './auth-api-types'
export type SocialProvider = 'google' | 'facebook'
export interface SocialConsent {providerId:string;email:string;name:string}
export interface SocialAuthResult {success:boolean;requires2FA?:boolean;userId?:string;token?:string;user?:LoginApiResponse['user'];error?:string;suspended?:{reason:string;reference:string}}
/** No local account-chooser identity simulation. Await actual provider onboarding. */
export async function openProviderConsent(_provider: SocialProvider):Promise<SocialConsent|null> {return null}
export async function exchangeSocialConsent(_provider:SocialProvider,_consent:SocialConsent):Promise<SocialAuthResult>{
  return {success:false,error:'Social sign-in is unavailable. Use email or phone sign-in.'}
}
