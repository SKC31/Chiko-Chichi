import { supabase } from '@/lib/supabase'
import type { CheckInLogRow, CheckInRow, CheckInSearchRow, EventTable, SeatSuggestion } from '@/lib/types'

/** Name, title or invitation code. Every word typed must match. */
export async function searchGuests(term: string): Promise<CheckInSearchRow[]> {
  const { data, error } = await supabase.rpc('checkin_search', { p_term: term })
  if (error) throw error
  return (data ?? []) as CheckInSearchRow[]
}

export async function listTables(): Promise<EventTable[]> {
  const { data, error } = await supabase.rpc('checkin_tables')
  if (error) throw error
  return (data ?? []) as EventTable[]
}

interface SeatArgs {
  guestId: string
  arrived: number
  /** Usher picked a table by hand. Fails if it does not fit. */
  forceTable?: number | null
  /** Shared by guests looked up close together, so they sit together. */
  groupId?: string | null
}

/** Asks the database where this party would be seated. Writes nothing. */
export async function suggestTable({ guestId, arrived, forceTable, groupId }: SeatArgs): Promise<SeatSuggestion> {
  const { data, error } = await supabase.rpc('checkin_guest', {
    p_guest_id: guestId,
    p_arrived: arrived,
    p_force_table: forceTable ?? null,
    p_group_id: groupId ?? null,
    p_request_id: null,
    p_dry_run: true,
  })
  if (error) throw error
  return data as SeatSuggestion
}

/** `requestId` makes a double-tap or a retry safe: the same id never checks in twice. */
export async function checkInGuest(args: SeatArgs & { requestId: string }): Promise<{ table_number: number; arrived: number }> {
  const { data, error } = await supabase.rpc('checkin_guest', {
    p_guest_id: args.guestId,
    p_arrived: args.arrived,
    p_force_table: args.forceTable ?? null,
    p_group_id: args.groupId ?? null,
    p_request_id: args.requestId,
    p_dry_run: false,
  })
  if (error) throw error
  return data as { table_number: number; arrived: number }
}

/** All check-ins for one guest, including undone ones (kept as history). */
export async function listGuestCheckIns(guestId: string): Promise<CheckInRow[]> {
  const { data, error } = await supabase.from('check_ins').select('*').eq('guest_id', guestId).order('created_at', { ascending: true })
  if (error) throw error
  return data as CheckInRow[]
}

export async function undoCheckIn(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('checkin_undo', { p_check_in_id: id, p_reason: reason })
  if (error) throw error
}

export async function correctCheckIn(id: string, arrived: number): Promise<void> {
  const { error } = await supabase.rpc('checkin_correct', { p_check_in_id: id, p_arrived: arrived })
  if (error) throw error
}

export async function moveCheckIn(id: string, table: number): Promise<void> {
  const { error } = await supabase.rpc('checkin_move', { p_check_in_id: id, p_table: table })
  if (error) throw error
}

export async function listActivity(): Promise<CheckInLogRow[]> {
  const { data, error } = await supabase.from('check_in_log').select('*').order('created_at', { ascending: false }).limit(30)
  if (error) throw error
  return data as CheckInLogRow[]
}

/** True for administrators and for accounts listed as check-in staff. */
export async function hasCheckinAccess(): Promise<boolean> {
  const { data, error } = await supabase.rpc('checkin_has_access')
  if (error) return false
  return data === true
}

interface NameParts {
  title: string | null
  first_name: string | null
  last_name: string | null
  display_name: string
}

/**
 * Puts the first name back into the display name, e.g. "Mr. and Mrs Sikelete" with first name
 * "Peter" becomes "Mr. and Mrs Peter Sikelete". Falls back to the display name as typed.
 */
export function buildFullName(g: NameParts): string {
  const display = g.display_name.trim()
  const first = (g.first_name ?? '').trim()
  const last = (g.last_name ?? '').trim()
  if (!first) return display
  if (display.toLowerCase().includes(first.toLowerCase())) return display
  if (last) {
    const at = display.toLowerCase().lastIndexOf(last.toLowerCase())
    if (at >= 0) return `${display.slice(0, at)}${first} ${display.slice(at)}`
    return [g.title, first, last].filter(Boolean).join(' ')
  }
  return `${display} ${first}`
}

/** The guest's full name for the check-in screen. Never fails: uses the display name if the lookup does not work. */
export async function fetchFullName(guest: { id: string; display_name: string }): Promise<string> {
  try {
    const { data, error } = await supabase.from('guests').select('title, first_name, last_name, display_name').eq('id', guest.id).maybeSingle()
    if (error || !data) return guest.display_name
    return buildFullName(data as NameParts)
  } catch {
    return guest.display_name
  }
}
