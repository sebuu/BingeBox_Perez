import express from 'express'
import cors from 'cors'
import { pool } from './db/pool.js'
import * as media from './mediaRepo.js'
import * as reviews from './reviewsRepo.js'
import { migrate } from './db/migrate.js'

const app = express()

// CORS before the routes. Middleware registered after a route never sees that
// route's requests.
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: '100kb' }))

app.get('/', (request, response) => {
  response.json({
    message: 'BingeBox API is running.',
    endpoints: ['/healthz', '/readyz', '/api/media', '/api/media/:id/reviews'],
  })
})

app.get('/healthz', (request, response) => {
  response.json({ ok: true })
})

app.get('/readyz', async (request, response) => {
  try {
    await pool.query('SELECT 1')
    response.json({ ok: true, db: 'up' })
  } catch (error) {
    console.error('readyz failed:', error.message)
    response.status(503).json({ ok: false, db: 'down' })
  }
})

// ---- validation ----
// Every field is checked here, on the server. The browser checks are for
// comfort; these are the ones that count, because anyone can send a request.

const text = (value) => (typeof value === 'string' ? value.trim() : '')

function validateMedia(body) {
  const errors = []
  const title = text(body.title)
  const type = body.type
  const synopsis = text(body.synopsis)
  const posterUrl = text(body.posterUrl)
  const year = body.year === '' || body.year == null ? null : Number(body.year)

  if (!title) errors.push('title is required')
  if (title.length > 200) errors.push('title must be 200 characters or fewer')
  if (!['movie', 'tv'].includes(type)) errors.push('type must be "movie" or "tv"')
  if (year !== null && (!Number.isInteger(year) || year < 1888 || year > 2100)) {
    errors.push('year must be between 1888 and 2100, or left empty')
  }
  if (synopsis.length > 500) errors.push('synopsis must be 500 characters or fewer')
  if (posterUrl && !/^https?:\/\//.test(posterUrl)) {
    errors.push('poster URL must start with http:// or https://')
  }

  return { errors, value: { title, type, year, synopsis, posterUrl } }
}

function validateReview(body) {
  const errors = []
  const reviewerName = text(body.reviewerName)
  const rating = Number(body.rating)
  const thoughts = text(body.thoughts)
  const watchedAt = body.watchedAt || null

  if (!reviewerName) errors.push('your name is required')
  if (reviewerName.length > 40) errors.push('your name must be 40 characters or fewer')
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    errors.push('rating must be a whole number from 1 to 5')
  }
  if (thoughts.length > 2000) errors.push('thoughts must be 2000 characters or fewer')

  return { errors, value: { reviewerName, rating, thoughts, watchedAt } }
}

// Postgres reports a unique-index clash with code 23505. That is how a
// duplicate title is caught, even if two people add it at the same moment.
const isDuplicate = (error) => error?.code === '23505'
const DUPLICATE_MESSAGE = 'That title is already in BingeBox'

// ---- media routes ----

app.get('/api/media', async (request, response, next) => {
  try {
    response.json(await media.getAll(pool, { type: request.query.type }))
  } catch (error) {
    next(error)
  }
})

app.get('/api/media/:id', async (request, response, next) => {
  try {
    const row = await media.getById(pool, request.params.id)
    if (!row) return response.status(404).json({ error: 'Not found' })
    response.json(row)
  } catch (error) {
    next(error)
  }
})

app.post('/api/media', async (request, response, next) => {
  const { errors, value } = validateMedia(request.body ?? {})
  if (errors.length > 0) return response.status(400).json({ error: errors.join('; ') })

  try {
    response.status(201).json(await media.create(pool, value))
  } catch (error) {
    if (isDuplicate(error)) return response.status(409).json({ error: DUPLICATE_MESSAGE })
    next(error)
  }
})

app.put('/api/media/:id', async (request, response, next) => {
  const { errors, value } = validateMedia(request.body ?? {})
  if (errors.length > 0) return response.status(400).json({ error: errors.join('; ') })

  try {
    const row = await media.update(pool, request.params.id, value)
    if (!row) return response.status(404).json({ error: 'Not found' })
    response.json(row)
  } catch (error) {
    if (isDuplicate(error)) return response.status(409).json({ error: DUPLICATE_MESSAGE })
    next(error)
  }
})

app.delete('/api/media/:id', async (request, response, next) => {
  try {
    const removed = await media.remove(pool, request.params.id)
    if (!removed) return response.status(404).json({ error: 'Not found' })
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

// ---- review routes (nested under a title) ----

app.get('/api/media/:mediaId/reviews', async (request, response, next) => {
  try {
    response.json(await reviews.getByMediaId(pool, request.params.mediaId))
  } catch (error) {
    next(error)
  }
})

app.post('/api/media/:mediaId/reviews', async (request, response, next) => {
  const { errors, value } = validateReview(request.body ?? {})
  if (errors.length > 0) return response.status(400).json({ error: errors.join('; ') })

  try {
    const parent = await media.getById(pool, request.params.mediaId)
    if (!parent) return response.status(404).json({ error: 'Media not found' })
    response.status(201).json(await reviews.create(pool, request.params.mediaId, value))
  } catch (error) {
    next(error)
  }
})

app.put('/api/reviews/:id', async (request, response, next) => {
  const { errors, value } = validateReview(request.body ?? {})
  if (errors.length > 0) return response.status(400).json({ error: errors.join('; ') })

  try {
    const row = await reviews.update(pool, request.params.id, value)
    if (!row) return response.status(404).json({ error: 'Not found' })
    response.json(row)
  } catch (error) {
    next(error)
  }
})

app.delete('/api/reviews/:id', async (request, response, next) => {
  try {
    const removed = await reviews.remove(pool, request.params.id)
    if (!removed) return response.status(404).json({ error: 'Not found' })
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

app.use((request, response) => {
  response.status(404).json({ error: 'No such route' })
})

app.use((error, request, response, next) => {
  console.error(error)
  // While developing, send the real reason back so the page can show it. In
  // production the reason stays in the server log only.
  const reason = process.env.NODE_ENV === 'production' ? '' : `: ${error.message}`
  response.status(500).json({ error: `Something went wrong on the server${reason}` })
})

const port = process.env.PORT || 3000

// The database is brought up to date before the server accepts any requests.
// If that fails, the server stops with the reason in the log, rather than
// starting and returning errors for every request.
async function start() {
  try {
    await migrate()
    console.log('Database schema is up to date')
  } catch (error) {
    console.error('Database setup failed:', error.message)
    console.error('Check that DATABASE_URL is correct and the database is reachable.')
    process.exit(1)
  }

  app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`)
    console.log(`CORS allows: ${allowedOrigins.join(', ')}`)
  })
}

start()