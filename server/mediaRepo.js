// The data-access layer for media (movies and TV shows).
//
// Every query is parameterised: values go in the array, never into the
// string. This is the habit that stops "'; DROP TABLE media; --" in a form
// field from being a real problem.
//
// Each title comes back with its review statistics already worked out by the
// database. The list page needs them for every card at once, so counting in
// SQL is one query rather than one per title.

const FRESH_AT = 4

const COLUMNS = `
  m.id,
  m.title,
  m.type,
  m.year,
  m.synopsis,
  m.poster_url AS "posterUrl",
  COUNT(r.id)::int AS "reviewCount",
  COUNT(r.id) FILTER (WHERE r.rating >= ${FRESH_AT})::int AS "freshCount",
  COALESCE(SUM(r.rating), 0)::int AS "ratingSum"`

const FROM = 'FROM media m LEFT JOIN reviews r ON r.media_id = m.id'

// Only digits are ever a valid id. Anything else would reach Postgres as an
// integer and fail there with a 500, so refuse it here with a plain "not found".
export function isId(value) {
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

export async function getAll(pool, { type } = {}) {
  const params = []
  let where = ''
  if (type) {
    params.push(type)
    where = `WHERE m.type = $${params.length}`
  }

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

export async function create(pool, { title, type, year, synopsis, posterUrl }) {
  const inserted = await pool.query(
    `INSERT INTO media (title, type, year, synopsis, poster_url)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [title, type, year ?? null, synopsis ?? '', posterUrl ?? '']
  )
  return getById(pool, inserted.rows[0].id)
}

export async function update(pool, id, { title, type, year, synopsis, posterUrl }) {
  if (!isId(id)) return null
  const result = await pool.query(
    `UPDATE media
     SET title = $1, type = $2, year = $3, synopsis = $4, poster_url = $5
     WHERE id = $6
     RETURNING id`,
    [title, type, year ?? null, synopsis ?? '', posterUrl ?? '', id]
  )
  if (result.rowCount === 0) return null
  return getById(pool, id)
}

export async function remove(pool, id) {
  if (!isId(id)) return false
  // ON DELETE CASCADE removes that title's reviews as well.
  const result = await pool.query(
    'DELETE FROM media WHERE id = $1 RETURNING id',
    [id]
  )
  return result.rowCount > 0
}