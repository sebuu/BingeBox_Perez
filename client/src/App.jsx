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

// BingeBox is shared: anyone can add a title and review it under their own
// name. There are no accounts, so the name a person types is their only
// identity. It is remembered in their own browser so they do not retype it.
//
// Loading, empty, no-match and error are four different screens, because
// "nothing here yet" and "we could not find out" must not read the same way.
//
// Search, filters and sorting run in the browser over one list loaded once.

const FRESH_AT = 4          // a review of 4 or 5 stars counts as fresh
const FRESH_CUTOFF = 60     // a title is Fresh when at least 60% of its reviews are fresh
const NAME_KEY = 'bingebox:reviewer-name'

const EMPTY_TITLE_FORM = { title: '', type: 'movie', year: '', synopsis: '', posterUrl: '' }
const EMPTY_REVIEW_FORM = { rating: 5, thoughts: '', watchedAt: '' }

const SORT_LABELS = {
  newest: 'Newest',
  fresh: 'Most fresh',
  rated: 'Highest average',
  reviewed: 'Most reviewed',
  title: 'A to Z',
}

const RATING_WORDS = {
  5: 'Loved it',
  4: 'Really liked it',
  3: 'It was fine',
  2: 'Not for me',
  1: 'Hated it',
}

function freshPercent(row) {
  if (!row.reviewCount) return null
  return Math.round((row.freshCount / row.reviewCount) * 100)
}

function hueFor(text) {
  let hash = 0
  for (const character of text) hash = (hash * 31 + character.charCodeAt(0)) % 360
  return hash
}

function readSavedName() {
  try {
    return localStorage.getItem(NAME_KEY) || ''
  } catch {
    return ''
  }
}

function saveName(name) {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // Private browsing can refuse storage. The name still works for this post.
  }
}

function Stars({ rating }) {
  return (
    <span className="stars" aria-label={`${rating} out of 5 stars`}>
      {'★'.repeat(rating)}
      <span className="stars-empty">{'★'.repeat(5 - rating)}</span>
    </span>
  )
}

// A poster made from the title itself, so every film has a cover with no
// image to load. A real poster URL is used when one is given.
function Poster({ row }) {
  if (row.posterUrl) {
    return <img className="poster" src={row.posterUrl} alt="" />
  }
  return (
    <div className="poster poster-art" style={{ '--hue': hueFor(row.title) }} aria-hidden="true">
      <span className="poster-kind">{row.type === 'tv' ? 'TV series' : 'Film'}</span>
      <span className="poster-title">{row.title}</span>
      {row.year && <span className="poster-year">{row.year}</span>}
    </div>
  )
}

// The community score as a ring: the share of reviews that are fresh.
function ScoreRing({ row }) {
  const percent = freshPercent(row)

  if (percent == null) {
    return (
      <div className="ring ring-empty" aria-label="No reviews yet">
        <span className="ring-empty-text">No score yet</span>
      </div>
    )
  }

  const isFresh = percent >= FRESH_CUTOFF
  const reviewWord = row.reviewCount === 1 ? 'review' : 'reviews'
  return (
    <div
      className={`ring ${isFresh ? 'is-fresh' : 'is-rotten'}`}
      style={{ '--pct': percent }}
      role="img"
      aria-label={`${isFresh ? 'Fresh' : 'Rotten'}: ${percent}% of ${row.reviewCount} ${reviewWord} rated ${FRESH_AT} stars or more`}
    >
      <div className="ring-inner">
        <span className="ring-icon" aria-hidden="true">{isFresh ? '🍅' : '🤢'}</span>
        <span className="ring-pct">{percent}%</span>
      </div>
    </div>
  )
}

function applyFilters(rows, { query, typeFilter, sortBy }) {
  const needle = query.trim().toLowerCase()

  const matching = rows.filter(
    (row) =>
      (!typeFilter || row.type === typeFilter) &&
      (!needle || row.title.toLowerCase().includes(needle))
  )

  const sorted = [...matching]
  const byTitle = (a, b) => a.title.localeCompare(b.title)

  if (sortBy === 'title') {
    sorted.sort(byTitle)
  } else if (sortBy === 'fresh') {
    // Titles with no score go to the bottom.
    sorted.sort((a, b) => (freshPercent(b) ?? -1) - (freshPercent(a) ?? -1) || byTitle(a, b))
  } else if (sortBy === 'rated') {
    sorted.sort((a, b) => (b.avgRating ?? -1) - (a.avgRating ?? -1) || byTitle(a, b))
  } else if (sortBy === 'reviewed') {
    sorted.sort((a, b) => b.reviewCount - a.reviewCount || byTitle(a, b))
  }
  // 'newest' keeps the order the API returned, newest first.
  return sorted
}

// The numbers across everything in BingeBox, for the summary strip.
function summarize(rows) {
  const reviews = rows.reduce((sum, row) => sum + row.reviewCount, 0)
  const fresh = rows.reduce((sum, row) => sum + row.freshCount, 0)
  const ratingSum = rows.reduce((sum, row) => sum + row.ratingSum, 0)
  return {
    titles: rows.length,
    reviews,
    fresh: reviews ? Math.round((fresh / reviews) * 100) : null,
    average: reviews ? Math.round((ratingSum / reviews) * 10) / 10 : null,
  }
}

export default function App() {
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [slow, setSlow] = useState(false)

  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [sortBy, setSortBy] = useState('newest')

  const [titleForm, setTitleForm] = useState(EMPTY_TITLE_FORM)
  const [savingTitle, setSavingTitle] = useState(false)

  const [expandedPanel, setExpandedPanel] = useState(null) // { id, mode: 'read' | 'write' } | null
  const [reviews, setReviews] = useState([])
  const [reviewsStatus, setReviewsStatus] = useState('ready') // loading | ready | error
  const [reviewForm, setReviewForm] = useState(EMPTY_REVIEW_FORM)
  const [reviewerName, setReviewerName] = useState(readSavedName)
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
    () => applyFilters(rows, { query, typeFilter, sortBy }),
    [rows, query, typeFilter, sortBy]
  )

  const summary = useMemo(() => summarize(rows), [rows])

  // After a review changes, re-fetch that title so its score updates in place.
  async function refreshRow(id) {
    try {
      const fresh = await getMedia(id)
      setRows((current) => current.map((row) => (row.id === id ? fresh : row)))
    } catch (caught) {
      setError(caught)
    }
  }

  async function handleAddTitle(event) {
    event.preventDefault()
    if (!titleForm.title.trim()) return

    setSavingTitle(true)
    try {
      const created = await createMedia({
        title: titleForm.title.trim(),
        type: titleForm.type,
        year: titleForm.year ? Number(titleForm.year) : null,
        synopsis: titleForm.synopsis.trim(),
        posterUrl: titleForm.posterUrl.trim(),
      })
      setRows((current) => [created, ...current])
      setTitleForm(EMPTY_TITLE_FORM)
    } catch (caught) {
      setError(caught)
    } finally {
      setSavingTitle(false)
    }
  }

  // Prompts for an image URL and saves it on an existing title. This is a
  // plain window.prompt rather than a form, since it is a quick one-field
  // change, not a new entry.
  async function handleSetPoster(row) {
    const url = window.prompt(
      'Poster image URL (must start with http:// or https://, or leave empty to remove it)',
      row.posterUrl || ''
    )
    if (url === null) return // cancelled

    const trimmed = url.trim()
    if (trimmed && !/^https?:\/\//.test(trimmed)) {
      setError(new Error('Poster URL must start with http:// or https://'))
      return
    }

    const previous = rows
    try {
      const updated = await updateMedia(row.id, {
        title: row.title,
        type: row.type,
        year: row.year,
        synopsis: row.synopsis,
        posterUrl: trimmed,
      })
      setRows((current) => current.map((item) => (item.id === row.id ? updated : item)))
    } catch (caught) {
      setRows(previous)
      setError(caught)
    }
  }

  async function handleDeleteMedia(row) {
    // Anyone can delete anything here, so a second look is worth the click.
    if (!window.confirm(`Delete "${row.title}" and all of its reviews for everyone?`)) return

    const previous = rows
    setRows(rows.filter((item) => item.id !== row.id))
    if (expandedPanel?.id === row.id) setExpandedPanel(null)
    try {
      await deleteMedia(row.id)
    } catch (caught) {
      setRows(previous)
      setError(caught)
    }
  }

  async function openPanel(id, mode) {
    if (expandedPanel?.id === id && expandedPanel?.mode === mode) {
      setExpandedPanel(null)
      return
    }
    const isNewCard = expandedPanel?.id !== id
    setExpandedPanel({ id, mode })
    if (mode === 'write') {
      setReviewForm(EMPTY_REVIEW_FORM)
    }
    if (mode === 'read' && (isNewCard || reviewsStatus !== 'ready')) {
      setReviewsStatus('loading')
      try {
        setReviews(await listReviews(id))
        setReviewsStatus('ready')
      } catch (caught) {
        setError(caught)
        setReviewsStatus('error')
      }
    }
  }

  async function handleAddReview(event) {
    event.preventDefault()
    const name = reviewerName.trim()
    if (!name) {
      setError(new Error('Add your name so people know who wrote this review.'))
      return
    }

    const mediaId = expandedPanel?.id
    if (!mediaId) return
    setSavingReview(true)
    try {
      const created = await createReview(mediaId, {
        reviewerName: name,
        rating: Number(reviewForm.rating),
        thoughts: reviewForm.thoughts.trim(),
        watchedAt: reviewForm.watchedAt || undefined,
      })
      saveName(name)
      setReviews((current) => [created, ...current])
      setReviewForm(EMPTY_REVIEW_FORM)
      await refreshRow(mediaId)
      setExpandedPanel({ id: mediaId, mode: 'read' })
      setReviews(await listReviews(mediaId))
      setReviewsStatus('ready')
    } catch (caught) {
      setError(caught)
    } finally {
      setSavingReview(false)
    }
  }

  async function handleDeleteReview(review) {
    if (!window.confirm(`Delete ${review.reviewerName}'s review?`)) return

    const mediaId = expandedPanel?.id
    if (!mediaId) return
    const previous = reviews
    setReviews(reviews.filter((item) => item.id !== review.id))
    try {
      await deleteReview(review.id)
      await refreshRow(mediaId)
    } catch (caught) {
      setReviews(previous)
      setError(caught)
    }
  }

  const filtersActive = Boolean(query.trim() || typeFilter)

  return (
    <div className="page">
      <header className="masthead">
        <div className="marquee" aria-hidden="true"></div>
        <p className="kicker">Now showing</p>
        <h1>BingeBox</h1>
        <p className="lede">
          Add what you have seen, give it a rating, and see what everyone else thinks.
        </p>
      </header>

      <DemoNotice />

      {error && (
        <p className="error" role="alert">
          {error.message}{' '}
          {status === 'error' ? (
            <button onClick={load}>Try again</button>
          ) : (
            <button onClick={() => setError(null)}>Dismiss</button>
          )}
        </p>
      )}

      {status === 'ready' && rows.length > 0 && (
        <section aria-labelledby="summary-heading" className="summary">
          <h2 id="summary-heading" className="visually-hidden">Across BingeBox</h2>
          <dl className="stats">
            <div className="stat">
              <dt>Titles</dt>
              <dd>{summary.titles}</dd>
            </div>
            <div className="stat">
              <dt>Reviews</dt>
              <dd>{summary.reviews}</dd>
            </div>
            <div className="stat">
              <dt>Fresh overall</dt>
              <dd>{summary.fresh == null ? '—' : `${summary.fresh}%`}</dd>
            </div>
            <div className="stat">
              <dt>Average</dt>
              <dd>{summary.average == null ? '—' : `★ ${summary.average}`}</dd>
            </div>
          </dl>
          <div className="explainer">
            <p>
              <strong>How the score works.</strong> Every review of 4 or 5 stars is{' '}
              <em>fresh</em>. A title shows 🍅 Fresh when at least {FRESH_CUTOFF}% of its
              reviews are fresh, and 🤢 Rotten when fewer are. Titles with no reviews yet
              have no score.
            </p>
          </div>
        </section>
      )}

      <div className="card controls">
        <div className="search-field">
          <label htmlFor="query">Find a title</label>
          <input
            id="query"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Try “Severance”"
          />
        </div>
        <div>
          <label htmlFor="typeFilter">Show</label>
          <select id="typeFilter" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
            <option value="">Films and TV</option>
            <option value="movie">Films only</option>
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

      <form onSubmit={handleAddTitle} className="card title-form">
        <h2>Add a title</h2>
        <p className="muted small">Anyone can add one. Check it is not already listed first.</p>

        <div className="form-grid">
          <div className="span-2">
            <label htmlFor="title">Title</label>
            <input
              id="title"
              value={titleForm.title}
              onChange={(event) => setTitleForm({ ...titleForm, title: event.target.value })}
              maxLength={200}
              required
            />
          </div>
          <div>
            <label htmlFor="type">Type</label>
            <select id="type" value={titleForm.type} onChange={(event) => setTitleForm({ ...titleForm, type: event.target.value })}>
              <option value="movie">Film</option>
              <option value="tv">TV series</option>
            </select>
          </div>
          <div>
            <label htmlFor="year">Year</label>
            <input
              id="year"
              type="number"
              min="1888"
              max="2100"
              value={titleForm.year}
              onChange={(event) => setTitleForm({ ...titleForm, year: event.target.value })}
            />
          </div>
          <div className="span-2">
            <label htmlFor="synopsis">Short description</label>
            <textarea
              id="synopsis"
              rows={2}
              maxLength={500}
              value={titleForm.synopsis}
              onChange={(event) => setTitleForm({ ...titleForm, synopsis: event.target.value })}
            />
          </div>
          <div className="span-2">
            <label htmlFor="posterUrl">Poster image URL</label>
            <input
              id="posterUrl"
              value={titleForm.posterUrl}
              onChange={(event) => setTitleForm({ ...titleForm, posterUrl: event.target.value })}
              placeholder="https://..."
            />
          </div>
        </div>

        <button type="submit" disabled={savingTitle}>
          {savingTitle ? 'Adding...' : 'Add to BingeBox'}
        </button>
      </form>

      {status === 'loading' && (
        <p className="muted">
          Loading{slow ? '. The server may be waking up, which can take up to a minute.' : '...'}
        </p>
      )}

      {status === 'ready' && rows.length === 0 && (
        <p className="muted empty">Nothing here yet. Be the first to add a title above.</p>
      )}

      {status === 'ready' && rows.length > 0 && (
        <p className="muted result-count" aria-live="polite">
          Showing {visibleRows.length} of {rows.length} {rows.length === 1 ? 'title' : 'titles'}
          {filtersActive && ' (filtered)'}
        </p>
      )}

      {status === 'ready' && rows.length > 0 && visibleRows.length === 0 && (
        <p className="muted empty">Nothing matches that search. Try a different word.</p>
      )}

      {status === 'ready' && visibleRows.length > 0 && (
        <ul className="list">
          {visibleRows.map((row) => {
            const isReading = expandedPanel?.id === row.id && expandedPanel?.mode === 'read'
            const isWriting = expandedPanel?.id === row.id && expandedPanel?.mode === 'write'

            return (
              <li key={row.id} className="card ticket">
                <Poster row={row} />
                <div className="ticket-perforation" aria-hidden="true"></div>

                <div className="ticket-body">
                  <div className="ticket-head">
                    <div className="ticket-title">
                      <h3>{row.title}</h3>
                      <p className="ticket-meta">
                        {row.year && <span>{row.year} · </span>}
                        {row.type === 'tv' ? 'TV series' : 'Film'}
                      </p>
                    </div>
                    <ScoreRing row={row} />
                  </div>

                  {row.synopsis && <p className="synopsis">{row.synopsis}</p>}

                  <p className="ticket-stats">
                    {row.reviewCount === 0 ? (
                      <span className="muted">Not reviewed yet</span>
                    ) : (
                      <>
                        <span className="ticket-average">★ {row.avgRating}</span>{' '}
                        <span className="muted">
                          average from {row.reviewCount} {row.reviewCount === 1 ? 'review' : 'reviews'}
                        </span>
                      </>
                    )}
                  </p>

                  <div className="ticket-actions">
                    <div className="review-actions" role="group" aria-label="Review actions">
                      <button
                        type="button"
                        className={`review-btn review-btn-show ${isReading ? 'is-active' : ''}`}
                        onClick={() => openPanel(row.id, 'read')}
                      >
                        {isReading
                          ? 'Hide reviews'
                          : `Show reviews${row.reviewCount > 0 ? ` (${row.reviewCount})` : ''}`}
                      </button>
                      <button
                        type="button"
                        className={`review-btn review-btn-write ${isWriting ? 'is-active' : ''}`}
                        onClick={() => openPanel(row.id, 'write')}
                      >
                        {isWriting ? 'Close form' : 'Write a review'}
                      </button>
                    </div>

                    <div className="ticket-secondary-actions">
                      <button type="button" className="action-pill" onClick={() => handleSetPoster(row)}>
                        {row.posterUrl ? 'Change poster' : 'Add poster'}
                      </button>
                      <button type="button" className="action-pill action-pill-danger" onClick={() => handleDeleteMedia(row)}>
                        Delete
                      </button>
                    </div>
                  </div>
                </div>

                {isReading && (
                  <div className="reviews-panel reviews-panel-read">
                    <div className="panel-header">
                      <h4>Show reviews</h4>
                      <button
                        type="button"
                        className="review-btn review-btn-write compact-btn"
                        onClick={() => openPanel(row.id, 'write')}
                      >
                        Write a review
                      </button>
                    </div>

                    {reviewsStatus === 'loading' && <p className="muted">Loading reviews...</p>}

                    {reviewsStatus === 'error' && (
                      <p className="muted">Could not load reviews. Close this and try again.</p>
                    )}

                    {reviewsStatus === 'ready' && reviews.length === 0 && (
                      <div className="empty-reviews">
                        <p className="muted">No reviews yet. Be the first to share your take.</p>
                        <button
                          type="button"
                          className="review-btn review-btn-write"
                          onClick={() => openPanel(row.id, 'write')}
                        >
                          Write a review
                        </button>
                      </div>
                    )}

                    {reviewsStatus === 'ready' && reviews.length > 0 && (
                      <ul className="review-list">
                        {reviews.map((review) => (
                          <li key={review.id} className="review-entry">
                            <div className="review-top">
                              <span className="review-name">{review.reviewerName}</span>
                              <span className="verdict" aria-hidden="true">
                                {review.rating >= FRESH_AT ? '🍅' : '🤢'}
                              </span>
                              <Stars rating={review.rating} />
                              <span className="review-word">{RATING_WORDS[review.rating]}</span>
                            </div>
                            <time className="review-date" dateTime={review.watchedAt}>
                              Watched {new Date(`${review.watchedAt}T00:00:00`).toLocaleDateString()}
                            </time>
                            {review.thoughts && <p className="review-text">{review.thoughts}</p>}
                            <button
                              type="button"
                              className="action-pill action-pill-danger small-pill"
                              onClick={() => handleDeleteReview(review)}
                            >
                              Delete
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {isWriting && (
                  <div className="reviews-panel reviews-panel-write">
                    <div className="panel-header">
                      <h4>Write a review</h4>
                      {row.reviewCount > 0 && (
                        <button
                          type="button"
                          className="review-btn review-btn-show compact-btn"
                          onClick={() => openPanel(row.id, 'read')}
                        >
                          Show reviews ({row.reviewCount})
                        </button>
                      )}
                    </div>

                    <form onSubmit={handleAddReview} className="review-form">
                      <p className="muted small">No account needed. Your name is shown with your review.</p>

                      <div className="review-form-row">
                        <div>
                          <label htmlFor="reviewerName">Your name</label>
                          <input
                            id="reviewerName"
                            value={reviewerName}
                            maxLength={40}
                            onChange={(event) => setReviewerName(event.target.value)}
                            placeholder="Enter your name"
                            required
                          />
                        </div>

                        <div>
                          <label htmlFor="rating">Rating</label>
                          <select
                            id="rating"
                            value={reviewForm.rating}
                            onChange={(event) => setReviewForm({ ...reviewForm, rating: event.target.value })}
                          >
                            {[5, 4, 3, 2, 1].map((value) => (
                              <option key={value} value={value}>
                                {'★'.repeat(value)} {RATING_WORDS[value]}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="watchedAt">Date watched</label>
                          <input
                            id="watchedAt"
                            type="date"
                            value={reviewForm.watchedAt}
                            onChange={(event) => setReviewForm({ ...reviewForm, watchedAt: event.target.value })}
                          />
                        </div>
                      </div>

                      <label htmlFor="thoughts">Thoughts</label>
                      <textarea
                        id="thoughts"
                        value={reviewForm.thoughts}
                        onChange={(event) => setReviewForm({ ...reviewForm, thoughts: event.target.value })}
                        placeholder="What stood out to you?"
                        maxLength={2000}
                        rows={3}
                      />

                      <div className="review-form-actions">
                        <button type="submit" disabled={savingReview}>
                          {savingReview ? 'Posting...' : 'Post review'}
                        </button>
                        <button
                          type="button"
                          className="action-pill"
                          onClick={() => setExpandedPanel(null)}
                        >
                          Close
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
