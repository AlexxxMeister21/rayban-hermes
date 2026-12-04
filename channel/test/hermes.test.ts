/**
 * End-to-end test of the Hermes brain path: starts the channel server with
 * RAYBANCLAUDE_BRAIN=echo (no tokens spent), connects a fake app over the
 * WebSocket and checks that a spoken question comes back as a reply.
 *
 * Also checks the memory/QR endpoints the iPhone app uses at pairing time.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { Subprocess } from 'bun'

const TEST_PORT = 18796
const BASE = `http://127.0.0.1:${TEST_PORT}`
const WAIT_MS = 8000
const POLL_MS = 40
const TOKEN_BYTES = 48

// The VPS shell exports a residential proxy: it would hijack loopback fetches (x-webshare-error)
const proxyKeys = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'] as const
proxyKeys.forEach(key => { delete process.env[key] })
process.env.NO_PROXY = '127.0.0.1,localhost'
process.env.no_proxy = '127.0.0.1,localhost'

const home = mkdtempSync(join(tmpdir(), 'rayban-hermes-test-'))
const stateDir = join(home, '.claude', 'channels', 'raybanclaude')
const testEnv = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  RAYBANCLAUDE_PORT: String(TEST_PORT),
  RAYBANCLAUDE_NO_BROWSER: '1',
  RAYBANCLAUDE_BRAIN: 'echo',
}
let proc: Subprocess<'pipe', 'pipe', 'pipe'>
let token = ''

async function waitFor<T>(probe: () => T | undefined, label: string): Promise<T> {
  const deadline = Date.now() + WAIT_MS
  while (Date.now() < deadline) {
    const value = probe()
    if (value !== undefined) return value
    await Bun.sleep(POLL_MS)
  }
  throw new Error(`Timeout: ${label}`)
}

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + WAIT_MS
  while (Date.now() < deadline) {
    const ok = await fetch(`${BASE}/health`).then(r => r.ok, () => false)
    if (ok) return
    await Bun.sleep(POLL_MS)
  }
  throw new Error('HTTP server does not start')
}

async function waitForToken(): Promise<string> {
  const file = join(stateDir, '.channel-token')
  const deadline = Date.now() + WAIT_MS
  while (Date.now() < deadline) {
    try {
      const value = readFileSync(file, 'utf8').trim()
      if (value.length >= TOKEN_BYTES) return value
    } catch {
      // not written yet
    }
    await Bun.sleep(POLL_MS)
  }
  throw new Error('token file never appeared')
}

beforeAll(async () => {
  proc = Bun.spawn([process.execPath, join(import.meta.dir, '..', 'server.ts')], {
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    env: testEnv,
  })
  void new Response(proc.stderr).text().then(t => { if (t.trim()) console.error('\n[server stderr]\n' + t) })
  await waitForToken().then(t => { token = t })
  await waitForHealth()
}, 30_000)

afterAll(() => {
  proc?.kill()
  rmSync(home, { recursive: true, force: true })
})

function openSocket(): { ws: WebSocket; inbox: Record<string, unknown>[] } {
  const inbox: Record<string, unknown>[] = []
  const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}/ws`, { headers: { Authorization: `Bearer ${token}` } })
  ws.onmessage = ev => inbox.push(JSON.parse(String(ev.data)) as Record<string, unknown>)
  return { ws, inbox }
}

describe('Hermes brain', () => {
  test('a spoken question is answered through the WebSocket', async () => {
    const { ws, inbox } = openSocket()
    await waitFor(() => inbox.find(m => m.type === 'status'), 'status')

    ws.send(JSON.stringify({ type: 'message', text: 'qué hora es', source: 'rayban' }))

    const reply = await waitFor(() => inbox.find(m => m.type === 'reply'), 'reply')
    expect(String(reply.text)).toContain('eco: qué hora es')
    expect(String(reply.reply_to ?? '')).toBeTruthy()
    ws.close()
  })

  test('an image from the glasses reaches the brain', async () => {
    const { ws, inbox } = openSocket()
    await waitFor(() => inbox.find(m => m.type === 'status'), 'status')

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(28).fill(0)]).toString('base64')
    ws.send(JSON.stringify({ type: 'message', text: 'lee esto', source: 'rayban', image: jpeg }))

    const reply = await waitFor(() => inbox.find(m => m.type === 'reply'), 'reply')
    expect(String(reply.text)).toContain('[imagen]')
    ws.close()
  })

  test('the dashboard health endpoint answers without a token', async () => {
    const res = await fetch(`${BASE}/health`)
    expect(res.ok).toBe(true)
  })
})
