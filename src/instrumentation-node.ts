/**
 * Demo fixtures are never installed at production boot. An empty catalog is
 * a legitimate business state (or a recovery incident), not consent to erase
 * existing users/orders. Operators seed only an isolated development DB.
 */
export async function registerNode() {
  // No implicit writes at boot. CI/staging provision fixtures explicitly.
}
