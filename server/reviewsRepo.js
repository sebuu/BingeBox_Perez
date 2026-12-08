// The data-access layer for reviews.
//
// A media item can have several reviews over time (rewatches), so this is a
// one-to-many table: getByMediaId returns every review for a title, newest
// watch first.
//
// watched_at is formatted as a plain YYYY-MM-DD string in SQL. If it came
// back as a JavaScript Date, JSON would turn it into a timestamp with a time
// zone, and the day shown to the user could be off by one.

const COLUMNS = `
id,
media_id AS "mediaId",
rating,
thoughts,
to_char(watched_at, 'YYYY-MM-DD') AS "watchedAt"`

function isId(value) {
return /^\d+$/.test(String(value))
}

export async function getByMediaId(pool, mediaId) {
if (!isId(mediaId)) return []
const result = await pool.query(
`SELECT ${COLUMNS} FROM reviews
  WHERE media_id = $1
  ORDER BY watched_at DESC, id DESC`,
[mediaId]
)
return result.rows
}

export async function create(pool, mediaId, { rating, thoughts, watchedAt }) {
const result = await pool.query(
`INSERT INTO reviews (media_id, rating, thoughts, watched_at)
  VALUES ($1, $2, $3, COALESCE($4, CURRENT_DATE))
  RETURNING ${COLUMNS}`,
[mediaId, rating, thoughts ?? '', watchedAt ?? null]
)
return result.rows[0]
}

export async function update(pool, id, { rating, thoughts, watchedAt }) {
if (!isId(id)) return null
// COALESCE keeps the existing date when the request does not send one,
// instead of trying to write NULL into a NOT NULL column.
const result = await pool.query(
`UPDATE reviews
  SET rating = $1, thoughts = $2, watched_at = COALESCE($3, watched_at)
  WHERE id = $4
  RETURNING ${COLUMNS}`,
[rating, thoughts ?? '', watchedAt ?? null, id]
)
return result.rows[0] ?? null
}

export async function remove(pool, id) {
if (!isId(id)) return false
const result = await pool.query(
'DELETE FROM reviews WHERE id = $1 RETURNING id',
[id]
)
return result.rowCount > 0
}
