import type { GuestCategory } from '@/lib/types'

/** The table kept for guests of honour and pastors. Nobody else may sit here. */
export const RESERVED_TABLE = 4

export const RESERVED_TABLE_LABEL = 'Guests of honour & pastors'

/** True when this guest is allowed (and expected) to sit at the reserved table. */
export function canSitAtReservedTable(guest: { title: string | null; category: GuestCategory | null }): boolean {
  return guest.category === 'guest_of_honor' || (guest.title ?? '').trim().toLowerCase() === 'pastor'
}
