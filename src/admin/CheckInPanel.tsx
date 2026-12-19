import { useCallback, useEffect, useRef, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { canSitAt, preferredTables, tableRuleLabel } from '@/lib/seating'
import type { CheckInRow, CheckInSearchRow, EventTable, SeatSuggestion } from '@/lib/types'
import { checkInGuest, correctCheckIn, listGuestCheckIns, moveCheckIn, suggestTable, undoCheckIn } from '@/services/checkin'
import { Badge, ErrorBox, categoryBadge, fmtTime, peopleLabel, useLoad } from './shared'

interface Props {
  guest: CheckInSearchRow
  /** Shared by guests looked up within a few minutes of each other. */
  fullName: string
  groupId: string
  /** Names looked up just before this guest — possibly the same party. */
  together: string[]
  tables: EventTable[]
  onClose: () => void
  onChanged: () => void
  /** Called once this guest is actually checked in; sent true if they were tagged to the party. */
  onCheckedIn?: (joinedParty: boolean) => void
}

type Edit = { id: string; kind: 'move' | 'correct'; value: string } | null

export function CheckInPanel({ guest, fullName, groupId, together, tables, onClose, onChanged, onCheckedIn }: Props) {
  const load = useCallback(() => listGuestCheckIns(guest.id), [guest.id])
  const { data: history, error: loadError, reload } = useLoad(load)

  const active = (history ?? []).filter((c) => !c.voided_at)
  const arrived = history ? active.reduce((n, c) => n + c.arrived, 0) : guest.arrived
  const remaining = Math.max(0, guest.allowed_guests - arrived)
  const seatedAt = [...new Set(active.map((c) => c.table_number))]

  // Tables 4-7 have seating rules (honour/pastors, bride's family, groom's family, family overflow).
  const canUse = (n: number) => canSitAt(guest, n)

  const [count, setCount] = useState(Math.max(1, guest.allowed_guests - guest.arrived))
  const [withGroup, setWithGroup] = useState(true)
  const [force, setForce] = useState('')
  const [suggest, setSuggest] = useState<SeatSuggestion | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ table: number; arrived: number } | null>(null)
  const [edit, setEdit] = useState<Edit>(null)
  const requestId = useRef(crypto.randomUUID())

  // The first person in a cluster has nobody to sit with, but must still be tagged
  // so the next arrival can join them.
  const sendGroup = together.length === 0 || withGroup

  useEffect(() => {
    if (remaining > 0 && count > remaining) setCount(remaining)
  }, [remaining, count])

  const free = (t: EventTable) => t.capacity - t.occupied
  // Go straight to this guest's own table (family table, then overflow) while it has room, unless the usher picks another.
  // When seating with a party, the party's table wins: forcing a table here would split them up.
  const seatingWithParty = together.length > 0 && withGroup
  const autoTable = seatingWithParty ? undefined : preferredTables(guest).find((n) => {
    const t = tables.find((x) => x.number === n)
    return t && free(t) >= count
  })
  const autoForce = autoTable ? String(autoTable) : ''
  const chosen = force || autoForce

  useEffect(() => {
    if (remaining < 1 || count < 1 || count > remaining) {
      setSuggest(null)
      return
    }
    let alive = true
    suggestTable({ guestId: guest.id, arrived: count, forceTable: chosen ? Number(chosen) : null, groupId: sendGroup ? groupId : null })
      .then((s) => alive && setSuggest(s))
      .catch(() => alive && setSuggest(null))
    return () => {
      alive = false
    }
  }, [guest.id, count, chosen, sendGroup, groupId, remaining, active.length])

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const r = await checkInGuest({
        guestId: guest.id,
        arrived: count,
        forceTable: chosen ? Number(chosen) : null,
        groupId: sendGroup ? groupId : null,
        requestId: requestId.current,
      })
      requestId.current = crypto.randomUUID()
      setForce('')
      setDone({ table: r.table_number, arrived: r.arrived })
      await reload()
      onCheckedIn?.(sendGroup)
      onChanged()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  async function act(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
      setEdit(null)
      setDone(null)
      await reload()
      onChanged()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  // Never offer Table 4 to anyone else, even if the system suggests it (e.g. to sit with a pastor).
  const blockedTable = suggest?.table_number && !canUse(suggest.table_number) ? suggest.table_number : null
  const blocked = blockedTable !== null
  const tableLabel = (n: number) => tables.find((t) => t.number === n)?.name ?? `Table ${n}`

  return (
    <div className="a-card ci-panel">
      <h2 id="ci-panel-title">{fullName}</h2>
      <p className="muted">
        Code <code>{guest.invitation_code}</code> {categoryBadge(guest.category)}{' '}
        {guest.rsvp_status === 'declined' && <Badge tone="bad">RSVP: declined</Badge>}
      </p>

      {(error || loadError) && <ErrorBox message={error || loadError} />}

      {done ? (
        <div className="a-card a-card--success ci-done" role="status">
          <p className="ci-done__label">{peopleLabel(done.arrived)} checked in. Seat them at</p>
          <p className="ci-done__table">{tableLabel(done.table)}</p>
          <button className="a-btn a-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      ) : (
        <>
          {arrived > 0 && (
            <div className="a-alert a-alert--gold ci-already" role="status">
              <strong>{remaining === 0 ? 'Fully checked in' : 'Already checked in'}</strong>
              <ul>
                <li>Number allocated: {guest.allowed_guests}</li>
                <li>Number arrived: {arrived}</li>
                <li>Number remaining: {remaining}</li>
                <li>Table assigned: {seatedAt.join(', ') || '—'}</li>
              </ul>
            </div>
          )}
          {arrived === 0 && (
            <p className="ci-facts">
              <strong>{guest.allowed_guests}</strong> allocated
              {guest.rsvp_status === 'attending' && <> · RSVP’d for {guest.attendee_count}</>}
            </p>
          )}

          {remaining > 0 ? (
            <div className="ci-form">
              <div className="a-field">
                <label htmlFor="ci-count">How many have arrived now?</label>
                <div className="ci-stepper">
                  <button type="button" className="a-btn" aria-label="One fewer" disabled={count <= 1 || busy} onClick={() => setCount(count - 1)}>
                    −
                  </button>
                  <input
                    id="ci-count"
                    inputMode="numeric"
                    value={count}
                    onChange={(e) => setCount(Math.min(remaining, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)))}
                  />
                  <button type="button" className="a-btn" aria-label="One more" disabled={count >= remaining || busy} onClick={() => setCount(count + 1)}>
                    +
                  </button>
                  <span className="muted">of {remaining} remaining</span>
                </div>
              </div>

              {together.length > 0 && (
                <label className="ci-check">
                  <input type="checkbox" checked={withGroup} onChange={(e) => setWithGroup(e.target.checked)} />
                  <span>
                    Arrived with {together.length > 1 ? `${together.slice(0, -1).join(', ')} and ${together[together.length - 1]}` : together[0]}? Seat on the same table.
                  </span>
                </label>
              )}

              <p className="ci-suggest" aria-live="polite">
                {force
                  ? `You chose ${tableLabel(Number(force))}.`
                  : autoForce
                    ? `Reserved for this guest: ${tableLabel(autoTable!)}`
                    : blockedTable
                      ? `${tableLabel(blockedTable)} is reserved (${tableRuleLabel(blockedTable)}). Choose another table below, or untick "Seat on the same table".`
                      : suggest?.table_number
                        ? `Suggested: ${tableLabel(suggest.table_number)}`
                        : suggest
                          ? 'No single table has room for this many. Choose a table below, or check in fewer people.'
                          : ' '}
              </p>

              <div className="a-field">
                <label htmlFor="ci-force">Choose a table by hand (optional)</label>
                <select id="ci-force" value={force} onChange={(e) => setForce(e.target.value)}>
                  <option value="">Let the system choose</option>
                  {tables.filter((t) => canUse(t.number)).map((t) => (
                    <option key={t.number} value={t.number} disabled={free(t) < count}>
                      {t.name} — {free(t)} free
                    </option>
                  ))}
                </select>
              </div>

              <button className="a-btn a-btn--primary ci-go" disabled={busy || blocked || (!chosen && !suggest?.table_number)} onClick={() => void submit()}>
                {busy ? 'Saving…' : `Check in ${peopleLabel(count)}`}
              </button>
            </div>
          ) : (
            <p className="muted">Everyone on this invitation has arrived.</p>
          )}
        </>
      )}

      {history && history.length > 0 && (
        <section className="ci-history" aria-label="Check-in history">
          <h3>History</h3>
          <ul>
            {history.map((c) => (
              <HistoryItem
                key={c.id}
                c={c}
                tables={tables}
                guest={guest}
                edit={edit?.id === c.id ? edit : null}
                busy={busy}
                setEdit={setEdit}
                onMove={(t) => void act(() => moveCheckIn(c.id, t))}
                onCorrect={(n) => void act(() => correctCheckIn(c.id, n))}
                onUndo={() => {
                  const reason = window.prompt('Undo this check-in. Why? (optional)')
                  if (reason !== null) void act(() => undoCheckIn(c.id, reason))
                }}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

interface ItemProps {
  c: CheckInRow
  tables: EventTable[]
  /** Decides which restricted tables this guest may be moved to. */
  guest: CheckInSearchRow
  edit: Edit
  busy: boolean
  setEdit: (e: Edit) => void
  onMove: (table: number) => void
  onCorrect: (n: number) => void
  onUndo: () => void
}

function HistoryItem({ c, tables, guest, edit, busy, setEdit, onMove, onCorrect, onUndo }: ItemProps) {
  const voided = Boolean(c.voided_at)
  return (
    <li className={voided ? 'ci-history__item is-voided' : 'ci-history__item'}>
      <div>
        <strong>{peopleLabel(c.arrived)}</strong> · Table {c.table_number} · {fmtTime(c.created_at)}
        {c.checked_in_by_email && <span className="muted"> · {c.checked_in_by_email}</span>}
        {voided && <Badge tone="muted">Undone {fmtTime(c.voided_at!)}</Badge>}
      </div>

      {!voided && !edit && (
        <div className="a-rowactions">
          <button className="a-btn a-btn--sm" disabled={busy} onClick={() => setEdit({ id: c.id, kind: 'move', value: String(c.table_number) })}>
            Move table
          </button>
          <button className="a-btn a-btn--sm" disabled={busy} onClick={() => setEdit({ id: c.id, kind: 'correct', value: String(c.arrived) })}>
            Correct number
          </button>
          <button className="a-btn a-btn--sm a-btn--danger" disabled={busy} onClick={onUndo}>
            Undo
          </button>
        </div>
      )}

      {edit && (
        <div className="ci-edit">
          {edit.kind === 'move' ? (
            <select aria-label="Move to table" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })}>
              {tables
                .filter((t) => t.number === c.table_number || canSitAt(guest, t.number))
                .map((t) => (
                <option key={t.number} value={t.number} disabled={t.number !== c.table_number && t.capacity - t.occupied < c.arrived}>
                  {t.name} — {t.capacity - t.occupied} free
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-label="Corrected number of people"
              inputMode="numeric"
              value={edit.value}
              onChange={(e) => setEdit({ ...edit, value: e.target.value.replace(/\D/g, '') })}
            />
          )}
          <button
            className="a-btn a-btn--sm a-btn--primary"
            disabled={busy || !edit.value}
            onClick={() => (edit.kind === 'move' ? onMove(Number(edit.value)) : onCorrect(Number(edit.value)))}
          >
            Save
          </button>
          <button className="a-btn a-btn--sm a-btn--ghost" onClick={() => setEdit(null)}>
            Cancel
          </button>
        </div>
      )}
    </li>
  )
}
