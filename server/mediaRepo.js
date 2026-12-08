// The data-access layer for media (movies and TV shows).
//
// Every query is parameterised: values go in the array, never into the
// string. This is the single most important habit in database code, and it
// is what stops "'; DROP TABLE media; --" in a form field from being a real
// problem.
//
// Each title comes back with its review statistics already worked out by the
// database: how many reviews it has, how many of those are "fresh" (4 stars
// or more), and the sum of the ratings. The list page needs these for every
// card at once, so counting in SQL is one query rather than one per title.
//
// Columns are aliased to camelCase here, so the rows that leave this file
// have the same shape as the simulated backend in the client.

const FRESH_AT = 4

const COLUMNS = `
  m.id,
  m.title,
  m.type,
  m.status,
  m.poster_url AS "posterUrl",
  COUNT(r.id)::int AS "reviewCount",
  COUNT(r.id) FILTER (WHERE r.rating >= ${FRESH_AT})::int AS "freshCount",
  COALESCE(SUM(r.rating), 0)::int AS "ratingSum"`

const FROM = 'FROM media m LEFT JOIN reviews r ON r.media_id = m.id'

// Only digits are ever a valid id. Anything else would reach Postgres as an
// integer and fail there with a 500, so refuse it here with a plain "not found".
function isId(value) {
  return /^\d+$/.test(String(value))
}

function withAverage(row) {
  return {
    ...row,
    avgRating: row.reviewCount
      ? Math.round((row.ratingSum / row.reviewCount) * 10) / 10
      : null,
  }
}

export async function getAll(pool, { status, type } = {}) {
  const conditions = []
  const params = []

  if (status) {
    params.push(status)
    conditions.push(`m.status = $${params.length}`)
  }
  if (type) {
    params.push(type)
    conditions.push(`m.type = $${params.length}`)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const result = await pool.query(
    `SELECT ${COLUMNS} ${FROM} ${where}
     GROUP BY m.id
     ORDER BY m.created_at DESC, m.id DESC`,
    params
  )
  return result.rows.map(withAverage)
}

export async function getById(pool, id) {
  if (!isId(id)) return null
  const result = await pool.query(
    `SELECT ${COLUMNS} ${FROM} WHERE m.id = $1 GROUP BY m.id`,
    [id]
  )
  return result.rows[0] ? withAverage(result.rows[0]) : null
}

export async function create(pool, { title, type, status, posterUrl }) {
  const inserted = await pool.query(
    `INSERT INTO media (title, type, status, poster_url)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [title, type, status ?? 'planned', posterUrl ?? '']
  )
  return getById(pool, inserted.rows[0].id)
}

export async function update(pool, id, { title, type, status, posterUrl }) {
  if (!isId(id)) return null
  const result = await pool.query(
    `UPDATE media
     SET title = $1, type = $2, status = $3, poster_url = $4
     WHERE id = $5
     RETURNING id`,
    [title, type, status, posterUrl ?? '', id]
  )
  if (result.rowCount === 0) return null
  return getById(pool, id)
}

export async function remove(pool, id) {
  if (!isId(id)) return false
  // ON DELETE CASCADE on reviews.media_id means this also removes that
  // title's reviews -- no orphaned rows left behind.
  const result = await pool.query(
    'DELETE FROM media WHERE id = $1 RETURNING id',
    [id]
  )
  return result.rowCount > 0
}
