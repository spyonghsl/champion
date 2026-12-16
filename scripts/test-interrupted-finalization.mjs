/**
 * End-to-end interrupted finalization test, restricted to local emulators.
 * Prerequisite: Round 4 is CLOSED in demo-exam-day-resilience.
 */
const PROJECT = 'demo-exam-day-resilience'
const GAME = 'game001'
const ROUND = 4
const EMAIL = 'it_dept@rumeparkhotel.com.my'
const password = process.env.EXAM_DAY_TEST_GM_PASSWORD

if (!password) {
  throw new Error('Set EXAM_DAY_TEST_GM_PASSWORD for the local emulator.')
}
if (process.env.GCLOUD_PROJECT &&
    process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error('Refusing a non-demo project environment.')
}

const dbBase = 'http://127.0.0.1:9000'
const ns = PROJECT + '-default-rtdb'
const dbUrl = (path) =>
  `${dbBase}/games/${GAME}/${path}.json?ns=${ns}&access_token=owner`

async function read(path) {
  const response = await fetch(dbUrl(path))
  if (!response.ok) {
    throw new Error(`Local database read failed: HTTP ${response.status}`)
  }
  return response.json()
}

async function callable(token, testFailAfterFinalizationClaim) {
  const url = `http://127.0.0.1:5001/${PROJECT}/us-central1/finalizeRound`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      data: {gameId: GAME, testFailAfterFinalizationClaim},
    }),
  })
  return {status: response.status, data: await response.json()}
}

const initialRound = await read('currentRound')
if (initialRound?.roundNumber !== ROUND ||
    initialRound?.status !== 'closed' ||
    !Number.isFinite(initialRound?.closedAt)) {
  throw new Error('Test requires LOCAL Round 4 in closed state.')
}
const existingResult = await read(`roundResults/${ROUND}`)
if (existingResult !== null) {
  throw new Error('Refusing injection: Round 4 already has a result claim.')
}

const initialVideo = await read('display/video')
const initialScores = await read('scores')

const loginUrl = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo'
const login = await fetch(loginUrl, {
  method: 'POST',
  headers: {'content-type': 'application/json'},
  body: JSON.stringify({
    email: EMAIL, password, returnSecureToken: true,
  }),
})
const credentials = await login.json()
if (!login.ok || !credentials.idToken) {
  throw new Error(`Local GM sign-in failed: ${credentials?.error?.message ?? login.status}`)
}

// Inject a failure AFTER saving the authoritative elimination claim.
const first = await callable(credentials.idToken, true)
if (first.status < 400 || first.data?.result?.ok === true) {
  throw new Error(`Expected an injected failure, got HTTP ${first.status}: ${JSON.stringify(first.data)}`)
}

const claimed = await read(`roundResults/${ROUND}`)
const afterFailRound = await read('currentRound')
const afterFailVideo = await read('display/video')
const afterFailScores = await read('scores')
if (claimed?.status !== 'finalized' ||
    !claimed.eliminatedChampion || !claimed.videoCommandId) {
  throw new Error('FAIL: interrupted attempt did not save the result claim.')
}
if (afterFailRound.status !== 'closed' ||
    JSON.stringify(initialVideo) !== JSON.stringify(afterFailVideo) ||
    JSON.stringify(initialScores) !== JSON.stringify(afterFailScores)) {
  throw new Error('FAIL: interrupted attempt published partial changes.')
}
console.log('PASS: fault injected after recording the authoritative result.')
console.log('Claimed elimination:', claimed.eliminatedChampion)
console.log('Claimed video ID:', claimed.videoCommandId)

// Retry WITHOUT injection. It must reuse the previous claim.
const second = await callable(credentials.idToken, false)
if (second.status !== 200 || second.data?.result?.ok !== true) {
  throw new Error(`Finalization retry failed: HTTP ${second.status} ${JSON.stringify(second.data)}`)
}
const finalRound = await read('currentRound')
const finalClaim = await read(`roundResults/${ROUND}`)
const finalVideo = await read('display/video')
if (finalRound?.status !== 'result' ||
    finalRound?.eliminatedChampion !== claimed.eliminatedChampion ||
    JSON.stringify(finalClaim) !== JSON.stringify(claimed) ||
    finalVideo?.commandId !== claimed.videoCommandId ||
    second.data.result.eliminatedChampion !== claimed.eliminatedChampion) {
  throw new Error('FAIL: retry did not preserve the authoritative result.')
}
console.log('PASS: retry completed Round 4 with the identical elimination.')
console.log('PASS: authoritative video command ID reused.')
console.log('Final status:', finalRound.status)
