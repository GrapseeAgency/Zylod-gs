/** Accept only the exact two synthetic personas created by native-discovery-seed.
 * Counting alone is insufficient: two unrelated users must never pass. */
export function matchesShippingSeedInput(users, bundle, existingOrders) {
  const expected = new Map([
    ['qa-discovery-user', ['supplier', 'qa-discovery@example.invalid']],
    ['qa-discovery-asker', ['buyer', 'qa-discovery-buyer@example.invalid']],
  ])
  if (existingOrders !== 0 || users.length !== expected.size ||
      bundle?.id !== 'qa-discovery-bundle' || bundle.supplierId !== 'qa-discovery-supplier' ||
      bundle.categoryId !== 'qa-discovery-category') return false
  for (const user of users) {
    const persona = expected.get(user.id)
    if (!persona || user.userType !== persona[0] || user.email !== persona[1]) return false
    expected.delete(user.id)
  }
  return expected.size === 0
}
