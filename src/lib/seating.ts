import type { GuestCategory } from '@/lib/types'

type SeatingGuest = { title: string | null; category: GuestCategory | null }

const isPastor = (g: SeatingGuest) => (g.title ?? '').trim().toLowerCase() === 'pastor'
const isHonour = (g: SeatingGuest) => g.category === 'guest_of_honor'
const isBridesFamily = (g: SeatingGuest) => g.category === 'brides_family'
const isGroomsFamily = (g: SeatingGuest) => g.category === 'grooms_family'

/**
 * Restricted tables: only guests passing the rule may sit there. Tables not listed here are open to everyone
 * (except table 1, the bridal party, which is handled by the screens directly).
 *
 *  4  guests of honour and pastors only
 *  5  bride's family only
 *  6  groom's family only
 *  7  open to everyone: both families mixed, plus all other categories (overflow when 5 or 6 is full)
 */
export const TABLE_RULES: Record<number, { label: string; allows: (g: SeatingGuest) => boolean }> = {
  4: { label: 'Guests of honour & pastors', allows: (g) => isHonour(g) || isPastor(g) },
  5: { label: "Bride's family", allows: isBridesFamily },
  6: { label: "Groom's family", allows: isGroomsFamily },
}


/** Can this guest sit at this table? */
export const canSitAt = (guest: SeatingGuest, table: number) => TABLE_RULES[table]?.allows(guest) ?? true

/** Tables to try first, in order. The first one with enough free seats is used automatically. */
export function preferredTables(guest: SeatingGuest): number[] {
  if (isHonour(guest) || isPastor(guest)) return [4]
  if (isBridesFamily(guest)) return [5, 7]
  if (isGroomsFamily(guest)) return [6, 7]
  return []
}

export const tableRuleLabel = (n: number) => TABLE_RULES[n]?.label ?? null
