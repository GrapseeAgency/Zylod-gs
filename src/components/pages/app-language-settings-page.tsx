'use client'

import { LanguageSettingsPage } from './language-settings-page'

/** Both legacy web settings entry points use the same locale selection so
 * an account cannot accidentally retain two contradictory language choices. */
export function AppLanguageSettingsPage() { return <LanguageSettingsPage /> }
export default AppLanguageSettingsPage
