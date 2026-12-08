// The data-access layer for reviews.
//
// A title can have many reviews from many people, and one person can review
// the same title again on a rewatch. So this is a one-to-many table.
//
// watched_at is formatted as a plain YYYY-MM-DD string in SQL. If it came
// back as a JavaScript Date, JSON would turn it into a timestamp with a time
// zone, and the day shown to the user could be off by one.

import { isId } from './mediaRepo.js'

const COLUMNS = `
  id,
  media_id AS "mediaId",
  reviewer_name AS "reviewerName",
  rating,
  thoughts,
  to_char(watched_at, 'YYYY-MM-DD') AS "watchedAt"`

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

export async function create(pool, mediaId, { reviewerName, rating, thoughts, watchedAt }) {
  const result = await pool.query(
    `INSERT INTO reviews (media_id, reviewer_name, rating, thoughts, watched_at)
     VALUES ($1, $2, $3, $4, COALESCE($5, CURRENT_DATE))
     RETURNING ${COLUMNS}`,
    [mediaId, reviewerName, rating, thoughts ?? '', watchedAt ?? null]
  )
  return result.rows[0]
}

export async function update(pool, id, { rating, thoughts, watchedAt }) {
  if (!isId(id)) return null
  // The reviewer's name is fixed once a review is posted. COALESCE keeps the
  // existing date when the request does not send one.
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