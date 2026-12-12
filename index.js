/**
 * Host half of the desktop-quit-guard bundle.
 *
 * The patched Desktop shell reads one tiny preference file before it decides
 * what the window close button means: hide to the system tray, or quit the
 * application completely. That file lives outside any Session, so this Host
 * half owns it and exposes one exact route the General settings row uses to
 * read and change it.
 *
 * Only Node built-ins are imported: a bundle cannot resolve Harness packages.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Route the Client half reads and writes. */
const STATE_ROUTE = '/plugins/desktop-quit-guard/state'

/** Preference file read by the patched Electron shell (`lib/main.js`). */
const HOME = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
const STATE_FILE = join(HOME, 'desktop-quit-guard.json')

/** Largest accepted request body; one request carries one boolean. */
const MAX_BODY_BYTES = 1024

/** Services this plugin cannot work without. */
export const inject = ['webServer']

/**
 * Register the preference route and make sure the shell has a file to read
 * before its first close, even when the user never opens Settings.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  ensureStateFile()
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: STATE_ROUTE,
    handler: async (req, res) => { await handle(req, res) },
  }), 'desktop-quit-guard: state route')
}

/**
 * Answer one read or write request.
 * @param {import('node:http').IncomingMessage} req - request.
 * @param {import('node:http').ServerResponse} res - response.
 */
async function handle(req, res) {
  if (req.method === 'GET' || req.method === 'HEAD') {
    respond(res, 200, readState(), req.method === 'HEAD')
    return
  }
  if (req.method !== 'POST') {
    respond(res, 405, { ok: false, error: 'method-not-allowed', message: 'GET or POST only' })
    return
  }
  let request
  try {
    request = await readJson(req)
  } catch (error) {
    respond(res, error.status ?? 400, { ok: false, error: error.code ?? 'bad-request', message: describe(error) })
    return
  }
  if (typeof request.fullQuit !== 'boolean') {
    respond(res, 400, { ok: false, error: 'invalid-value', message: 'fullQuit must be a boolean' })
    return
  }
  try {
    writeState(request.fullQuit)
  } catch (error) {
    respond(res, 500, { ok: false, error: 'write-failed', message: describe(error) })
    return
  }
  respond(res, 200, readState())
}

/**
 * Read the preference, treating a missing or damaged file as the default.
 * @returns {{ ok: true, fullQuit: boolean }} the current choice.
 */
function readState() {
  try {
    const document = JSON.parse(readFileSync(STATE_FILE, 'utf8'))
    return { ok: true, fullQuit: document !== null && typeof document === 'object' && document.fullQuit === true }
  } catch {
    return { ok: true, fullQuit: false }
  }
}

/**
 * Create the preference file with the default choice when it does not exist
 * yet; an existing file is never replaced, so a saved choice survives.
 * @returns {void}
 */
function ensureStateFile() {
  try {
    const current = JSON.parse(readFileSync(STATE_FILE, 'utf8'))
    if (current !== null && typeof current === 'object' && typeof current.fullQuit === 'boolean') return
  } catch { /* missing or damaged: write the default below */ }
  try {
    writeState(false)
  } catch (error) {
    console.warn('desktop-quit-guard: could not create the preference file', error)
  }
}

/**
 * Replace the preference file atomically so the shell never reads a partial
 * document.
 * @param {boolean} fullQuit - whether the close button always asks to quit fully.
 * @returns {void}
 */
function writeState(fullQuit) {
  mkdirSync(dirname(STATE_FILE), { recursive: true })
  const temporary = `${STATE_FILE}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ fullQuit: fullQuit === true }, null, 2)}\n`, 'utf8')
  try {
    renameSync(temporary, STATE_FILE)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/**
 * Read one bounded JSON request body.
 * @param {import('node:http').IncomingMessage} req - request.
 * @returns {Promise<Record<string, unknown>>} the parsed body.
 */
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    let settled = false
    const stop = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > MAX_BODY_BYTES) {
        stop(fail('body-too-large', 'request body is too large', 413))
        req.destroy()
      }
    })
    req.on('error', (error) => { stop(fail('body-read-failed', describe(error), 400)) })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const parsed = body === '' ? {} : JSON.parse(body)
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body must be a JSON object')
        resolve(parsed)
      } catch (error) {
        reject(fail('body-invalid', `request body is not valid JSON: ${describe(error)}`, 400))
      }
    })
  })
}

/**
 * Write one JSON response.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - HTTP status.
 * @param {unknown} payload - JSON payload.
 * @param {boolean} [head] - send headers only.
 */
function respond(res, status, payload, head = false) {
  if (res.headersSent) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  if (head) res.end()
  else res.end(JSON.stringify(payload))
}

/** @param {string} code - stable failure code. @param {string} message - human-readable text. @param {number} status - HTTP status. */
function fail(code, message, status) {
  const error = new Error(message)
  error.code = code
  error.status = status
  return error
}

/** @param {unknown} error - thrown value. */
function describe(error) {
  return error instanceof Error ? error.message : String(error)
}
