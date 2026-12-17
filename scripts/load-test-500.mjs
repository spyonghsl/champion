/**
 * Exam Day load test: 500 emulator-only authenticated participants.
 * Tests vote submission, duplicates, GM close/finalize, and result consistency.
 * Creates a unique synthetic game under demo-exam-day-resilience.
 * Never calls production endpoints or modifies games/game001.
 */
import {mkdir, writeFile} from 'node:fs/promises'

const PROJECT = 'demo-exam-day-resilience'
const COUNT = Number(process.env.EXAM_DAY_LOAD_COUNT ?? 500)
if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 500) {
  throw new Error('EXAM_DAY_LOAD_COUNT must be an integer from 1 to 500.')
}
const WINDOW_MS = 30000
const RAMP_MS = 25000
const ROUND = 2
const CHAMPIONS = ['heracles', 'achilles', 'perseus', 'theseus']
const GAME = 'loadtest' + Date.now()
const PASSWORD = process.env.EXAM_DAY_TEST_GM_PASSWORD

if (!PASSWORD) {
  throw new Error('Set EXAM_DAY_TEST_GM_PASSWORD for the LOCAL test GM.')
}
if (process.env.GCLOUD_PROJECT &&
    process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error('Refusing to test a non-demo project.')
}

const authHost = 'http://127.0.0.1:9099'
const dbHost = 'http://127.0.0.1:9000'
const functionHost = 'http://127.0.0.1:5001'
const ns = PROJECT + '-default-rtdb'
const adminUrl = (path) =>
  `${dbHost}/games/${GAME}/${path}.json?ns=${ns}&access_token=owner`

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function jsonRequest(url, options = {}) {
  const started = performance.now()
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(60000),
  })
  const body = await response.json()
  return {http: response.status, body, ms: performance.now() - started}
}

async function admin(path, method = 'GET', value) {
  const result = await jsonRequest(adminUrl(path), {
    method,
    ...(method === 'GET' ? {} : {
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(value),
    }),
  })
  if (result.http !== 200) {
    throw new Error(`Local database ${method} failed: ${result.http} ${JSON.stringify(result.body)}`)
  }
  return result.body
}

async function signInGm() {
  const response = await jsonRequest(
    `${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`,
    {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        email: 'it_dept@rumeparkhotel.com.my',
        password: PASSWORD,
        returnSecureToken: true,
      }),
    }
  )
  if (response.http !== 200 || !response.body.idToken) {
    throw new Error('Local test GM sign-in failed; no test state was created.')
  }
  return response.body
}

async function createParticipant() {
  const response = await jsonRequest(
    `${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`,
    {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({returnSecureToken: true}),
    }
  )
  if (response.http !== 200 ||
      !response.body.idToken || !response.body.localId) {
    throw new Error(`Local anonymous registration failed: HTTP ${response.http}`)
  }
  return {uid: response.body.localId, token: response.body.idToken}
}

async function callable(name, token, payload) {
  const started = performance.now()
  try {
    const result = await jsonRequest(
      `${functionHost}/${PROJECT}/us-central1/${name}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({data: {gameId: GAME, ...payload}}),
      }
    )
    return {
      ok: result.http === 200 && result.body?.result?.ok === true,
      ms: result.ms,
      http: result.http,
      code: result.body?.error?.status ?? 'UNKNOWN',
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const cause = error instanceof Error && error.cause instanceof Error
      ? error.cause.message
      : null
    return {
      ok: false,
      ms: Math.round(performance.now() - started),
      http: null,
      code: error instanceof Error ? error.name : 'NETWORK_ERROR',
      reason,
      cause,
    }
  }
}

function percentile(values, p) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return Math.round(sorted[Math.ceil(sorted.length * p) - 1])
}

async function pool(total, limit, task) {
  let next = 0
  const workers = Array.from({length: limit}, async () => {
    while (next < total) {
      const index = next++
      await task(index)
    }
  })
  await Promise.all(workers)
}

const report = {
  project: PROJECT, gameId: GAME, round: ROUND,
  participants: COUNT, votingWindowMs: WINDOW_MS,
  rampMs: RAMP_MS, startedAt: new Date().toISOString(),
}
let prepared = false
try {
  console.log('Checking local GM and isolated emulator game...')
  const gm = await signInGm()
  if (await admin('') !== null) {
    throw new Error('Refusing to overwrite an existing synthetic game.')
  }

  console.log(`Creating ${COUNT} LOCAL anonymous authentication users...`)
  const participants = new Array(COUNT)
  await pool(COUNT, 20, async (i) => {
    participants[i] = await createParticipant()
  })
  if (new Set(participants.map((p) => p.uid)).size !== COUNT) {
    throw new Error('Test users were not unique.')
  }

  const registered = {}
  for (const [index, participant] of participants.entries()) {
    registered[participant.uid] = {
      uid: participant.uid,
      nickname: `LoadTest${index + 1}`,
      selfieUrl: 'emulator://synthetic-selfie',
      registeredAt: Date.now(),
    }
  }
  const now = Date.now()
  await admin('', 'PUT', {
    participants: registered,
    admin: {gmUids: {[gm.localId]: true}},
    live: {
      registeredCount: COUNT,
      currentRoundVotes: {
        heracles: 0, achilles: 0, perseus: 0, theseus: 0,
      },
    },
    currentRound: {
      roundNumber: ROUND, isDemo: false, status: 'voting',
      startedAt: now, endsAt: now + WINDOW_MS,
      closedAt: null, eliminatedChampion: null,
    },
  })
  prepared = true
  console.log('Synthetic Round 2 opened; starting the 30-second load window.')

  const votes = new Array(COUNT)
  const start = performance.now()
  const main = participants.map((participant, index) => (async () => {
    const when = start + Math.floor(index * RAMP_MS / COUNT)
    const delay = when - performance.now()
    if (delay > 0) await sleep(delay)
    const championId = CHAMPIONS[index % CHAMPIONS.length]
    votes[index] = await callable('submitChampionChoice',
      participant.token, {championId})
  })())

  // Duplicate submissions use the same participant identity, not a new user.
  await sleep(Math.max(0, start + 26000 - performance.now()))
  const pendingDuplicates = Promise.all(
    participants.slice(0, Math.min(10, COUNT)).map((participant, i) =>
      callable('submitChampionChoice', participant.token, {
        championId: CHAMPIONS[(i + 1) % CHAMPIONS.length],
      })
    )
  )

  // Never delay the GM close to wait for duplicate requests.
  await sleep(Math.max(0, start + WINDOW_MS - performance.now()))
  const closed = await callable('closeVoting', gm.idToken, {})
  console.log('GM Close Voting response:', JSON.stringify(closed))
  await Promise.all(main)
  const duplicates = await pendingDuplicates

  // Always collect participant outcomes, even if the GM request failed.
  const voteSummary = {}
  for (const vote of votes) {
    if (!vote?.ok) {
      const code = vote?.code ?? 'MISSING_RESULT'
      voteSummary[code] = (voteSummary[code] ?? 0) + 1
    }
  }
  report.voteOutcomes = {
    successful: votes.filter((v) => v?.ok).length,
    failed: COUNT - votes.filter((v) => v?.ok).length,
    failureCodes: voteSummary,
    sampleTransportFailures: votes.filter((v) => v?.http === null)
      .slice(0, 5),
  }
  report.gmClose = closed
  console.log('Vote outcomes:', JSON.stringify(report.voteOutcomes))

  // Do not retry a possibly committed GM action without checking state.
  let authoritativeRound
  try {
    authoritativeRound = await admin('currentRound')
    report.roundAfterClose = {
      roundNumber: authoritativeRound?.roundNumber,
      status: authoritativeRound?.status,
      closedAt: authoritativeRound?.closedAt,
    }
  } catch (error) {
    report.roundReadError = error instanceof Error
      ? error.message : String(error)
    throw new Error('Cannot verify synthetic round state after GM close.')
  }
  if (authoritativeRound.status !== 'closed') {
    throw new Error(
      `GM close incomplete: ${JSON.stringify(closed)}; ` +
      `database status=${authoritativeRound.status}`
    )
  }
  if (!closed.ok) {
    console.log(
      'GM call response was unsuccessful, but database shows closed.'
    )
  }

  const finalized = await callable('finalizeRound', gm.idToken, {})
  const finalRound = await admin('currentRound')
  const elimination = await admin(`roundResults/${ROUND}`)
  const submissions = await admin(`submissions/${ROUND}`) ?? {}
  const totals = await admin('live/currentRoundVotes') ?? {}
  const scores = await admin('scores') ?? {}
  const submissionsList = Object.values(submissions)
  const valid = submissionsList.filter((record) =>
    typeof record?.submittedAt === 'number' &&
    record.submittedAt <= authoritativeRound.closedAt
  )
  const computed = Object.fromEntries(CHAMPIONS.map((c) => [
    c, valid.filter((v) => v.championId === c).length,
  ]))
  const observedSuccess = votes.filter((v) => v?.ok).length
  const failures = {}
  for (const vote of votes) {
    if (!vote?.ok) {
      const code = vote?.code ?? 'MISSING_RESULT'
      failures[code] = (failures[code] ?? 0) + 1
    }
  }
  const latencies = votes.filter((v) => v?.ms !== null && v?.ms !== undefined)
    .map((v) => v.ms)
  report.results = {
    observedSuccessfulVotes: observedSuccess,
    observedFailedVotes: COUNT - observedSuccess,
    failures,
    latencyMs: {
      p50: percentile(latencies, .5),
      p95: percentile(latencies, .95),
      p99: percentile(latencies, .99),
      max: latencies.length ? Math.round(Math.max(...latencies)) : null,
    },
    duplicates: {
      attempted: duplicates.length,
      unexpectedlyAccepted: duplicates.filter((v) => v.ok).length,
      statuses: duplicates.map((v) => v.code),
    },
    gmClose: closed,
    gmFinalize: finalized,
    finalRoundStatus: finalRound.status,
    eliminatedChampion: elimination?.eliminatedChampion,
    authoritative: {
      storedSubmissions: submissionsList.length,
      eligibleByCloseTime: valid.length,
      tally: computed,
      liveTally: totals,
      scoredParticipants: Object.keys(scores).length,
    },
    checks: {
      duplicateProtection: duplicates.every((v) => !v.ok),
      finalizationSucceeded: finalized.ok &&
        finalRound.status === 'result',
      voteTotalsMatch: CHAMPIONS.every((c) => computed[c] === totals[c]),
      authoritativeResultMatches: finalRound.eliminatedChampion ===
        elimination?.eliminatedChampion,
      scoringParticipantsComplete: Object.keys(scores).length === COUNT,
    },
  }

  console.log(JSON.stringify(report.results, null, 2))
  console.log('NOTE: observed call errors can include committed votes.')
  console.log('Compare stored submissions and close time to interpret results.')
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error)
  console.error('LOAD TEST STOPPED:', report.error)
  process.exitCode = 1
} finally {
  report.finishedAt = new Date().toISOString()
  report.syntheticGameCreated = prepared
  await mkdir('emulator-data', {recursive: true})
  const output = `emulator-data/${GAME}-report.json`
  await writeFile(output, JSON.stringify(report, null, 2) + '\n')
  console.log('Local report:', output)
  console.log('No production data or games/game001 were modified.')
}
