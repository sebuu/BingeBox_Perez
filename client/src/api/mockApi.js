// The simulated backend.
//
// Same function names, same return types, same shape of failure as
// httpApi.js, so your components cannot tell the difference. Data lives in
// the visitor's own browser and goes no further.
//
// Titles come back with the same review statistics the server computes in
// SQL, and the same duplicate and validation rules, so the page behaves the
// same in both modes.

import seed from './seed.json'

// The key carries a version number. The first version of this app stored
// data in a different shape, and a new key means a clean start for everyone
// instead of a half-upgraded library.
const KEY = 'final-project:bingebox:v2'
const FRESH_AT = 4

const delay = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms))

function read() {
  const stored = localStorage.getItem(KEY)
  if (stored) {
    try {
      return JSON.parse(stored)
    } catch {
      localStorage.removeItem(KEY)
    }
  }
  localStorage.setItem(KEY, JSON.stringify(seed))
  return structuredClone(seed)
}

function write(store) {
  localStorage.setItem(KEY, JSON.stringify(store))
  return store
}

function uid(prefix) {
  return `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}`
}

function isDuplicate(store, title, type, exceptId) {
  const wanted = title.toLowerCase()
  return store.media.some(
    (m) =>
      String(m.id) !== String(exceptId) &&
      m.type === type &&
      m.title.toLowerCase() === wanted
  )
}

function checkDuplicate(store, title, type, exceptId) {
  if (isDuplicate(store, title, type, exceptId)) {
    throw new Error('That title is already in BingeBox')
  }
}

// Adds the statistics the server would have computed for this title.
function withStats(media, reviews) {
  const mine = reviews.filter((r) => String(r.mediaId) === String(media.id))
  const ratingSum = mine.reduce((sum, r) => sum + r.rating, 0)
  return {
    id: media.id,
    title: media.title,
    type: media.type,
    year: media.year ?? null,
    synopsis: media.synopsis ?? '',
    posterUrl: media.posterUrl || '',
    reviewCount: mine.length,
    freshCount: mine.filter((r) => r.rating >= FRESH_AT).length,
    ratingSum,
    avgRating: mine.length ? Math.round((ratingSum / mine.length) * 10) / 10 : null,
  }
}

// ---- media ----

export async function listMedia({ type } = {}) {
  await delay()
  const store = read()
  return store.media
    .filter((m) => !type || m.type === type)
    .slice()
    .reverse() // createMedia appends, so reversed is newest first, as on the server
    .map((m) => withStats(m, store.reviews))
}

export async function getMedia(id) {
  await delay()
  const store = read()
  const found = store.media.find((m) => String(m.id) === String(id))
  if (!found) throw new Error('Not found')
  return withStats(found, store.reviews)
}

export async function createMedia(input) {
  await delay()
  const store = read()
  checkDuplicate(store, input.title, input.type)
  const created = {
    id: uid('m'),
    title: input.title,
    type: input.type,
    year: input.year ?? null,
    synopsis: input.synopsis || '',
    posterUrl: input.posterUrl || '',
  }
  store.media.push(created)
  write(store)
  return withStats(created, store.reviews)
}

export async function updateMedia(id, input) {
  await delay()
  const store = read()
  const index = store.media.findIndex((m) => String(m.id) === String(id))
  if (index === -1) throw new Error('Not found')

  const current = store.media[index]
  const next = {
    id: current.id,
    title: input.title ?? current.title,
    type: input.type ?? current.type,
    year: input.year !== undefined ? input.year : current.year ?? null,
    synopsis: input.synopsis ?? current.synopsis ?? '',
    posterUrl: input.posterUrl ?? current.posterUrl ?? '',
  }
  checkDuplicate(store, next.title, next.type, id)
  store.media[index] = next
  write(store)
  return withStats(next, store.reviews)
}

export async function deleteMedia(id) {
  await delay()
  const store = read()
  store.media = store.media.filter((m) => String(m.id) !== String(id))
  store.reviews = store.reviews.filter((r) => String(r.mediaId) !== String(id))
  write(store)
}

// ---- reviews (many people, and many watches each) ----

export async function listReviews(mediaId) {
  await delay()
  return read()
    .reviews.filter((r) => String(r.mediaId) === String(mediaId))
    .sort((a, b) => b.watchedAt.localeCompare(a.watchedAt))
}

export async function createReview(mediaId, input) {
  await delay()
  const store = read()
  const created = {
    id: uid('r'),
    mediaId: String(mediaId),
    reviewerName: input.reviewerName,
    rating: input.rating,
    thoughts: input.thoughts || '',
    watchedAt: input.watchedAt || new Date().toISOString().slice(0, 10),
  }
  store.reviews.push(created)
  write(store)
  return created
}

export async function updateReview(id, input) {
  await delay()
  const store = read()
  const index = store.reviews.findIndex((r) => String(r.id) === String(id))
  if (index === -1) throw new Error('Not found')
  store.reviews[index] = { ...store.reviews[index], ...input }
  write(store)
  return store.reviews[index]
}

export async function deleteReview(id) {
  await delay()
  const store = read()
  store.reviews = store.reviews.filter((r) => String(r.id) !== String(id))
  write(store)
}