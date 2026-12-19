import { useEffect, useRef, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import type { CheckInLogRow, CheckInSearchRow, EventTable, TableState } from '@/lib/types'
import { tableRuleLabel } from '@/lib/seating'
import { fetchFullName, listActivity, listTables, searchGuests } from '@/services/checkin'
import { CheckInPanel } from './CheckInPanel'
import { Modal } from './Modal'
import { Badge, ErrorBox, categoryBadge, fmtTime, peopleLabel, useLoad } from './shared'

/** Two lookups closer together than this are treated as one party arriving. */
const TOGETHER_WINDOW_MS = 3 * 60 * 1000
const REFRESH_MS = 8000

interface Cluster {
  id: string
  lastLookup: number
  names: string[]
}

interface Open {
  guest: CheckInSearchRow
  fullName: string
  groupId: string
  together: string[]
}

const STATE_TONE: Record<TableState, 'ok' | 'gold' | 'bad'> = { available: 'ok', partial: 'gold', full: 'bad' }
const STATE_LABEL: Record<TableState, string> = { available: 'Available', partial: 'Partly filled', full: 'Full' }

function activityText(a: CheckInLogRow): string {
  switch (a.action) {
    case 'check_in':
      return `${a.guest_name} checked in – ${peopleLabel(a.arrived ?? 0)} – Table ${a.table_number}`
    case 'move':
      return `${a.guest_name} moved from Table ${a.detail.from} to Table ${a.detail.to}`
    case 'correct':
      return `${a.guest_name} corrected from ${a.detail.from} to ${a.detail.to} people`
    case 'undo':
      return `${a.guest_name} check-in undone (${peopleLabel(a.arrived ?? 0)}, Table ${a.table_number})`
  }
}

export function CheckInPage() {
  const tablesQ = useLoad(listTables)
  const feedQ = useLoad(listActivity)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<CheckInSearchRow[] | null>(null)
  const [searchError, setSearchError] = useState('')
  const [tick, setTick] = useState(0)
  const [open, setOpen] = useState<Open | null>(null)
  const cluster = useRef<Cluster | null>(null)

  // Search as you type. Every word must match the title, name or code.
  useEffect(() => {
    const term = q.trim()
    if (!term) {
      setResults(null)
      return
    }
    let alive = true
    const handle = window.setTimeout(() => {
      searchGuests(term)
        .then((r) => {
          if (!alive) return
          setResults(r)
          setSearchError('')
        })
        .catch((e) => alive && setSearchError(friendlyError(e, 'Search failed. Check your connection.')))
    }, 250)
    return () => {
      alive = false
      window.clearTimeout(handle)
    }
  }, [q, tick])

  // Keep every usher's screen current without needing realtime set up.
  const { reload: reloadTables } = tablesQ
  const { reload: reloadFeed } = feedQ
  useEffect(() => {
    const id = window.setInterval(() => {
      void reloadTables()
      void reloadFeed()
    }, REFRESH_MS)
    return () => window.clearInterval(id)
  }, [reloadTables, reloadFeed])

  async function openGuest(guest: CheckInSearchRow) {
    const fullName = await fetchFullName(guest)
    const now = Date.now()
    let c = cluster.current
    if (!c || now - c.lastLookup > TOGETHER_WINDOW_MS) c = cluster.current = { id: crypto.randomUUID(), lastLookup: now, names: [] }
    // Only guests who were actually checked in count as "arrived together". Just opening a guest does not.
    const together = c.names.filter((n) => n !== fullName)
    c.lastLookup = now
    setOpen({ guest, fullName, groupId: c.id, together })
  }

  function checkedIn(fullName: string, joinedParty: boolean) {
    const c = cluster.current
    if (!c || !joinedParty) return
    c.lastLookup = Date.now()
    if (!c.names.includes(fullName)) c.names.push(fullName)
  }

  function changed() {
    setTick((t) => t + 1)
    void reloadTables()
    void reloadFeed()
  }

  const tables: EventTable[] = tablesQ.data ?? []
  const seated = tables.reduce((n, t) => n + t.occupied, 0)
  const capacity = tables.reduce((n, t) => n + t.capacity, 0)

  return (
    <>
      <div className="a-head">
        <h1>Check-in</h1>
        {tables.length > 0 && (
          <p className="muted">
            {seated} seated of {capacity} seats
          </p>
        )}
      </div>

      <div className="ci-layout">
        <section className="ci-find" aria-label="Find a guest">
          <form
            className="a-field"
            onSubmit={(e) => {
              e.preventDefault()
              if (results?.[0]) void openGuest(results[0])
            }}
          >
            <label htmlFor="ci-search">Name, title or invitation code</label>
            <input
              id="ci-search"
              className="ci-search"
              type="search"
              autoFocus
              autoComplete="off"
              placeholder="e.g. Mr Banda, or A8F32K"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </form>

          {searchError && <ErrorBox message={searchError} />}
          {results === null && !searchError && <p className="a-empty">Type a name or code to find an invitation.</p>}
          {results?.length === 0 && <p className="a-empty">No active invitation matches “{q.trim()}”.</p>}

          <ul className="ci-results">
            {results?.map((g) => (
              <li key={g.id}>
                <button className="ci-result" onClick={() => void openGuest(g)}>
                  <span className="ci-result__name">{g.display_name}</span>
                  <span className="muted">
                    <code>{g.invitation_code}</code> · {g.allowed_guests} allocated
                  </span>
                  <span className="ci-result__meta">
                    {categoryBadge(g.category)}
                    {g.arrived === 0 ? (
                      <Badge tone="muted">Not arrived</Badge>
                    ) : g.arrived >= g.allowed_guests ? (
                      <Badge tone="ok">All {g.arrived} arrived</Badge>
                    ) : (
                      <Badge tone="gold">
                        {g.arrived} of {g.allowed_guests} arrived
                      </Badge>
                    )}
                    {g.tables.length > 0 && <Badge tone="muted">Table {g.tables.join(', ')}</Badge>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <aside className="ci-side">
          <section aria-label="Tables">
            <h2>Tables</h2>
            {tablesQ.error && <ErrorBox message={tablesQ.error} onRetry={() => void reloadTables()} />}
            {!tablesQ.data && !tablesQ.error && <p className="muted">Loading tables…</p>}
            <ul className="ci-tables">
              {tables.map((t) => (
                <li key={t.number} className={`ci-table ci-table--${t.state}`}>
                  <span className="ci-table__no">{t.number}</span>
                  <span className="ci-table__body">
                    <span>
                      {t.number === 1 ? 'Bridal party' : tableRuleLabel(t.number) ?? (t.shape === 'straight' ? 'Long table' : 'Round table')}
                      <span className="muted">
                        {' '}
                        · {t.occupied}/{t.capacity}
                      </span>
                    </span>
                    <span className="ci-bar" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, (t.occupied / t.capacity) * 100)}%` }} />
                    </span>
                  </span>
                  <Badge tone={STATE_TONE[t.state]}>{STATE_LABEL[t.state]}</Badge>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Recent activity">
            <h2>Recent activity</h2>
            {feedQ.error && <ErrorBox message={feedQ.error} onRetry={() => void reloadFeed()} />}
            {feedQ.data?.length === 0 && <p className="muted">Nobody has been checked in yet.</p>}
            <ul className="ci-feed">
              {feedQ.data?.map((a) => (
                <li key={a.id} className={a.action === 'undo' ? 'is-undo' : ''}>
                  <span>{activityText(a)}</span>
                  <span className="muted">
                    {fmtTime(a.created_at)}
                    {a.actor_email ? ` · ${a.actor_email.split('@')[0]}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {open && (
        <Modal labelledBy="ci-panel-title" onClose={() => setOpen(null)}>
          <CheckInPanel
            key={open.guest.id}
            guest={open.guest}
            fullName={open.fullName}
            groupId={open.groupId}
            together={open.together}
            tables={tables}
            onClose={() => setOpen(null)}
            onChanged={changed}
            onCheckedIn={(joined) => checkedIn(open.fullName, joined)}
          />
        </Modal>
      )}
    </>
  )
}
