import { useEffect, useMemo, useState } from 'react'
import {
  listMedia,
  getMedia,
  createMedia,
  updateMedia,
  deleteMedia,
  listReviews,
  createReview,
  deleteReview,
} from './api'
import DemoNotice from './components/DemoNotice.jsx'

// Four states, not two: loading, ready, empty and error each look different,
// because "nothing here yet" and "we could not find out" are different
// situations and must not read the same way to the person using this.
//
// The whole library is loaded once. Search, filters, sorting and the summary
// at the top are all worked out here, in the browser, from that one list.
// The summary therefore always describes the whole library, not whichever
// filter happens to be on.

const EMPTY_MEDIA_FORM = { title: '', type: 'movie', status: 'planned', posterUrl: '' }
const EMPTY_REVIEW_FORM = { rating: 5, thoughts: '', watchedAt: '' }

const STATUS_LABELS = {
  planned: 'Planned',
  watching: 'Watching',
  completed: 'Completed',
  dropped: 'Dropped',
}

const SORT_LABELS = {
  newest: 'Newest first',
  title: 'Title, A to Z',
  rating: 'Highest rated',
  watches: 'Most watched',
}

// A review of 4 stars or more counts as "fresh", the same rule the server
// uses when it counts freshCount. A title is shown as fresh when at least 60%
// of its reviews are fresh, the same cut-off the film sites use.
const FRESH_AT = 4
const FRESH_CUTOFF_PERCENT = 60

function freshPercent(row) {
  if (!row.reviewCount) return null
  return Math.round((row.freshCount / row.reviewCount) * 100)
}

function Stars({ rating }) {
  return (
    <span className="review-stars" aria-label={`${rating} out of 5 stars`}>
      {'★'.repeat(rating)}
      {'☆'.repeat(5 - rating)}
    </span>
  )
}

// The fresh/rotten score for a title. A title with no reviews shows a dashed
// "No score" rather than a misleading 0%.
function FreshBadge({ row }) {
  const percent = freshPercent(row)

  if (percent == null) {
    return <span className="fresh-badge fresh-none">No score</span>
  }

  const isFresh = percent >= FRESH_CUTOFF_PERCENT
  return (
    <span
      className={`fresh-badge ${isFresh ? 'is-fresh' : 'is-rotten'}`}
      title={`${row.freshCount} of ${row.reviewCount} reviews rated ${FRESH_AT} stars or more`}
    >
      <span aria-hidden="true">{isFresh ? '🍅' : '🤢'}</span>
      {percent}%
      <span className="sr-only">{isFresh ? ' fresh' : ' rotten'}</span>
    </span>
  )
}

// Search, status and type filters, then sorting. Pure, so it is easy to read
// and to check on its own.
function applyFilters(rows, { query, statusFilter, typeFilter, sortBy }) {
  const needle = query.trim().toLowerCase()

  const matching = rows.filter(
    (row) =>
      (!statusFilter || row.status === statusFilter) &&
      (!typeFilter || row.type === typeFilter) &&
      (!needle || row.title.toLowerCase().includes(needle))
  )

  const sorted = [...matching]
  if (sortBy === 'title') {
    sorted.sort((a, b) => a.title.localeCompare(b.title))
  } else if (sortBy === 'rating') {
    // Titles with no reviews sink to the bottom, then ties go A to Z.
    sorted.sort(
      (a, b) =>
        (b.avgRating ?? -1) - (a.avgRating ?? -1) || a.title.localeCompare(b.title)
    )
  } else if (sortBy === 'watches') {
    sorted.sort((a, b) => b.reviewCount - a.reviewCount || a.title.localeCompare(b.title))
  }
  // 'newest' keeps the order the API returned, which is already newest first.
  return sorted
}

// The numbers across the whole library, for the summary strip.
function librarySummary(rows) {
  const reviewCount = rows.reduce((sum, row) => sum + row.reviewCount, 0)
  const freshCount = rows.reduce((sum, row) => sum + row.freshCount, 0)
  const ratingSum = rows.reduce((sum, row) => sum + row.ratingSum, 0)

  return {
    titles: rows.length,
    completed: rows.filter((row) => row.status === 'completed').length,
    watching: rows.filter((row) => row.status === 'watching').length,
    // The first watch of a title is not a rewatch, so only watches past the first count.
    rewatches: rows.reduce((sum, row) => sum + Math.max(row.reviewCount - 1, 0), 0),
    fresh: reviewCount ? Math.round((freshCount / reviewCount) * 100) : null,
    average: reviewCount ? Math.round((ratingSum / reviewCount) * 10) / 10 : null,
    reviewCount,
  }
}

export default function App() {
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [slow, setSlow] = useState(false)

  // Search, filters and sorting. All applied in the browser.
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [sortBy, setSortBy] = useState('newest')

  // Add-media form
  const [form, setForm] = useState(EMPTY_MEDIA_FORM)
  const [saving, setSaving] = useState(false)

  // Accordion: which media id is expanded, plus that title's reviews.
  const [expandedId, setExpandedId] = useState(null)
  const [reviews, setReviews] = useState([])
  const [reviewsStatus, setReviewsStatus] = useState('ready') // loading | ready | error
  const [reviewForm, setReviewForm] = useState(EMPTY_REVIEW_FORM)
  const [savingReview, setSavingReview] = useState(false)

  async function load() {
    setStatus('loading')
    setError(null)
    const timer = setTimeout(() => setSlow(true), 3000)

    try {
      setRows(await listMedia())
      setStatus('ready')
    } catch (caught) {
      setError(caught)
      setStatus('error')
    } finally {
      clearTimeout(timer)
      setSlow(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const visibleRows = useMemo(
    () => applyFilters(rows, { query, statusFilter, typeFilter, sortBy }),
    [rows, query, statusFilter, typeFilter, sortBy]
  )

  const summary = useMemo(() => librarySummary(rows), [rows])

  // Re-fetch one title after its reviews change, so its score updates in place.
  async function refreshRow(id) {
    try {
      const fresh = await getMedia(id)
      setRows((current) => current.map((row) => (row.id === id ? fresh : row)))
    } catch (caught) {
      setError(caught)
    }
  }

  async function handleAddMedia(event) {
    event.preventDefault()
    if (!form.title.trim()) return

    setSaving(true)
    try {
      const created = await createMedia({
        title: form.title.trim(),
        type: form.type,
        status: form.status,
        posterUrl: form.posterUrl.trim(),
      })
      setRows((current) => [created, ...current])
      setForm(EMPTY_MEDIA_FORM)
    } catch (caught) {
      setError(caught)
    } finally {
      setSaving(false)
    }
  }

  // Changes a title's status from its card, without opening anything. It
  // updates straight away and rolls back if the save fails.
  async function handleStatusChange(row, nextStatus) {
    if (nextStatus === row.status) return
    const previous = rows
    setRows((current) =>
      current.map((item) => (item.id === row.id ? { ...item, status: nextStatus } : item))
    )
    try {
      const saved = await updateMedia(row.id, {
        title: row.title,
        type: row.type,
        status: nextStatus,
        posterUrl: row.posterUrl,
      })
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)))
    } catch (caught) {
      setRows(previous)
      setError(caught)
    }
  }

  async function handleDeleteMedia(id) {
    const previous = rows
    setRows(rows.filter((row) => row.id !== id))
    if (expandedId === id) setExpandedId(null)
    try {
      await deleteMedia(id)
    } catch (caught) {
      setRows(previous)
      setError(caught)
    }
  }

  async function toggleExpand(id) {
    if (expandedId === id) {
      setExpandedId(null)
      return
    }
    setExpandedId(id)
    setReviewForm(EMPTY_REVIEW_FORM)
    setReviewsStatus('loading')
    try {
      setReviews(await listReviews(id))
      setReviewsStatus('ready')
    } catch (caught) {
      setError(caught)
      setReviewsStatus('error')
    }
  }

  async function handleAddReview(event) {
    event.preventDefault()
    const mediaId = expandedId
    setSavingReview(true)
    try {
      const created = await createReview(mediaId, {
        rating: Number(reviewForm.rating),
        thoughts: reviewForm.thoughts.trim(),
        watchedAt: reviewForm.watchedAt || undefined,
      })
      setReviews([created, ...reviews])
      setReviewForm(EMPTY_REVIEW_FORM)
      await refreshRow(mediaId)
    } catch (caught) {
      setError(caught)
    } finally {
      setSavingReview(false)
    }
  }

  async function handleDeleteReview(id) {
    const mediaId = expandedId
    const previous = reviews
    setReviews(reviews.filter((review) => review.id !== id))
    try {
      await deleteReview(id)
      await refreshRow(mediaId)
    } catch (caught) {
      setReviews(previous)
      setError(caught)
    }
  }

  const filtersActive = Boolean(query.trim() || statusFilter || typeFilter)

  return (
    <div className="page">
      <header>
        <h1>BingeBox</h1>
        <p className="lede">
          Track what you watch, rate it, and keep your thoughts on rewatches.
        </p>
      </header>

      <DemoNotice />

      {error && (
        <p className="error" role="alert">
          {error.message} <button onClick={load}>Try again</button>
        </p>
      )}

      {status === 'ready' && rows.length > 0 && (
        <section aria-label="Library summary">
          <dl className="stats">
            <div className="stat">
              <dt>Titles</dt>
              <dd>{summary.titles}</dd>
            </div>
            <div className="stat">
              <dt>Completed</dt>
              <dd>{summary.completed}</dd>
            </div>
            <div className="stat">
              <dt>Watching</dt>
              <dd>{summary.watching}</dd>
            </div>
            <div className="stat">
              <dt>Fresh</dt>
              <dd>{summary.fresh == null ? '—' : `${summary.fresh}%`}</dd>
            </div>
            <div className="stat">
              <dt>Average</dt>
              <dd>{summary.average == null ? '—' : `★ ${summary.average}`}</dd>
            </div>
            <div className="stat">
              <dt>Rewatches</dt>
              <dd>{summary.rewatches}</dd>
            </div>
          </dl>
          <p className="stat-note">
            Fresh is the share of all your reviews rated {FRESH_AT} stars or more.
            A title shows 🍅 when at least {FRESH_CUTOFF_PERCENT}% of its reviews are fresh,
            and 🤢 when fewer are.
          </p>
        </section>
      )}

      <div className="card">
        <h2>Find and filter</h2>
        <div className="filters-row">
          <div className="search-field">
            <label htmlFor="query">Search titles</label>
            <input
              id="query"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g. Severance"
            />
          </div>

          <div>
            <label htmlFor="statusFilter">Status</label>
            <select
              id="statusFilter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="typeFilter">Type</label>
            <select
              id="typeFilter"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
            >
              <option value="">Movies and TV</option>
              <option value="movie">Movies only</option>
              <option value="tv">TV only</option>
            </select>
          </div>

          <div>
            <label htmlFor="sortBy">Sort by</label>
            <select id="sortBy" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <form onSubmit={handleAddMedia} className="card">
        <h2>Add a title</h2>

        <label htmlFor="title">Title</label>
        <input
          id="title"
          value={form.title}
          onChange={(event) => setForm({ ...form, title: event.target.value })}
          maxLength={200}
          required
        />

        <label htmlFor="type">Type</label>
        <select
          id="type"
          value={form.type}
          onChange={(event) => setForm({ ...form, type: event.target.value })}
        >
          <option value="movie">Movie</option>
          <option value="tv">TV show</option>
        </select>

        <label htmlFor="mediaStatus">Status</label>
        <select
          id="mediaStatus"
          value={form.status}
          onChange={(event) => setForm({ ...form, status: event.target.value })}
        >
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>

        <label htmlFor="posterUrl">Poster URL (optional)</label>
        <input
          id="posterUrl"
          value={form.posterUrl}
          onChange={(event) => setForm({ ...form, posterUrl: event.target.value })}
          placeholder="https://..."
        />

        <button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Add title'}
        </button>
      </form>

      {status === 'loading' && (
        <p className="muted">
          Loading{slow ? '. The server may be waking up, which can take up to a minute.' : '...'}
        </p>
      )}

      {status === 'ready' && rows.length === 0 && (
        <p className="muted">Your library is empty. Add a title above.</p>
      )}

      {status === 'ready' && rows.length > 0 && (
        <p className="muted result-count" aria-live="polite">
          Showing {visibleRows.length} of {rows.length} {rows.length === 1 ? 'title' : 'titles'}
          {filtersActive && ' (filtered)'}
        </p>
      )}

      {status === 'ready' && rows.length > 0 && visibleRows.length === 0 && (
        <p className="muted">Nothing matches these filters yet. Try a different search.</p>
      )}

      {status === 'ready' && visibleRows.length > 0 && (
        <ul className="list">
          {visibleRows.map((row) => (
            <li key={row.id} className="card ticket">
              {row.posterUrl ? (
                <img className="ticket-poster" src={row.posterUrl} alt="" />
              ) : (
                <div className="ticket-poster-placeholder" aria-hidden="true">
                  {row.type === 'tv' ? 'TV' : row.title.charAt(0)}
                </div>
              )}
              <div className="ticket-perforation" aria-hidden="true"></div>

              <div className="ticket-body">
                <div className="ticket-top">
                  <h3>{row.title}</h3>
                  <FreshBadge row={row} />
                </div>

                <div className="ticket-meta">
                  {row.type === 'tv' ? 'TV' : 'Movie'}{' · '}
                  <select
                    className="status-select"
                    aria-label={`Status of ${row.title}`}
                    value={row.status}
                    onChange={(event) => handleStatusChange(row, event.target.value)}
                  >
                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>

                <div className="ticket-meta">
                  {row.reviewCount === 0 ? (
                    'Not reviewed yet'
                  ) : (
                    <>
                      ★ {row.avgRating} average · {row.reviewCount}{' '}
                      {row.reviewCount === 1 ? 'watch' : 'watches'}
                      {row.reviewCount > 1 && <span className="rewatch-tag">↻ rewatched</span>}
                    </>
                  )}
                </div>

                <div className="ticket-actions">
                  <button onClick={() => toggleExpand(row.id)}>
                    {expandedId === row.id ? 'Hide reviews' : 'Reviews'}
                  </button>
                  <button onClick={() => handleDeleteMedia(row.id)}>Delete</button>
                </div>
              </div>

              {expandedId === row.id && (
                <div className="reviews-panel" style={{ gridColumn: '1 / -1' }}>
                  <h4>Your reviews</h4>

                  {reviewsStatus === 'loading' && <p className="muted">Loading reviews...</p>}

                  {reviewsStatus === 'ready' && reviews.length === 0 && (
                    <p className="muted">No reviews yet. Add one below, including on a rewatch.</p>
                  )}

                  {reviewsStatus === 'ready' && reviews.length > 0 && (
                    <ul className="list">
                      {reviews.map((review) => (
                        <li key={review.id} className="review-entry">
                          <span className="verdict" aria-hidden="true">
                            {review.rating >= FRESH_AT ? '🍅' : '🤢'}
                          </span>
                          <Stars rating={review.rating} />{' '}
                          <time dateTime={review.watchedAt}>
                            {new Date(`${review.watchedAt}T00:00:00`).toLocaleDateString()}
                          </time>
                          {review.thoughts && <p>{review.thoughts}</p>}
                          <button onClick={() => handleDeleteReview(review.id)}>Delete</button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form onSubmit={handleAddReview}>
                    <label htmlFor="rating">Rating, 1 to 5</label>
                    <input
                      id="rating"
                      type="number"
                      min="1"
                      max="5"
                      value={reviewForm.rating}
                      onChange={(event) =>
                        setReviewForm({ ...reviewForm, rating: event.target.value })
                      }
                      required
                    />

                    <label htmlFor="thoughts">Thoughts</label>
                    <textarea
                      id="thoughts"
                      value={reviewForm.thoughts}
                      onChange={(event) =>
                        setReviewForm({ ...reviewForm, thoughts: event.target.value })
                      }
                      maxLength={2000}
                      rows={3}
                    />

                    <label htmlFor="watchedAt">Date watched (optional, defaults to today)</label>
                    <input
                      id="watchedAt"
                      type="date"
                      value={reviewForm.watchedAt}
                      onChange={(event) =>
                        setReviewForm({ ...reviewForm, watchedAt: event.target.value })
                      }
                    />

                    <button type="submit" disabled={savingReview}>
                      {savingReview ? 'Saving...' : 'Add review'}
                    </button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
