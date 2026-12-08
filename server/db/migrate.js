import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { pool } from './pool.js'

// Brings the database up to the shape this code expects. It runs schema.sql
// on every start. Every statement in that file is safe to repeat, so an
// up-to-date database is left alone and an older one is upgraded.
//
// This replaces the manual "run the schema" step, which was easy to forget
// and left old databases out of step with the code.

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url))

export async function migrate() {
  const sql = await readFile(schemaPath, 'utf8')
  await pool.query(sql)
}