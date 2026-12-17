/**
 * Read-only/idempotent retry check against a completed LOCAL demo round.
 * Never targets production Firebase. Requires running Firebase emulators.
 */
const PROJECT = 'demo-exam-day-resilience'
const EMAIL = 'it_dept@rumeparkhotel.com.my'
const GAME = 'game001'
const ROUND = 3
const password = process.env.EXAM_DAY_TEST_GM_PASSWORD
if (!password) throw new Error('Set EXAM_DAY_TEST_GM_PASSWORD for the LOCAL emulator.')

const root = 'http://127.0.0.1:9000'
const ns = PROJECT + '-default-rtdb'
const dbUrl = (path) =>
  `${root}/games/${GAME}/${path}.json?ns=${ns}&access_token=owner`

async function read(path) {
  const response = await fetch(dbUrl(path))
  if (!response.ok) throw new Error(`Local database read failed: HTTP ${response.status}`)
  return response.json()
}

const round = await read('currentRound')
if (round?.roundNumber !== ROUND || round?.status !== 'result') {
  throw new Error('Refusing retry: local Round 3 is not finalized.')
}

const previous = await read(`roundResults/${ROUND}`)
const previousVideo = await read('display/video')
const previousScores = await read('scores')
if (previous?.status !== 'finalized' || !previous.eliminatedChampion ||
    !previous.videoCommandId) {
  throw new Error('Refusing retry: authoritative Round 3 result missing.')
}
if (round.eliminatedChampion !== previous.eliminatedChampion) {
  throw new Error('Refusing retry: published result does not match authoritative result.')
}

const login = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
  method: 'POST',
  headers: {'content-type': 'application/json'},
  body: JSON.stringify({email: EMAIL, password, returnSecureToken: true}),
})
const credentials = await login.json()
if (!login.ok || !credentials.idToken) {
  throw new Error(`Local GM sign-in failed: ${credentials?.error?.message ?? login.status}`)
}

const callable = await fetch(`http://127.0.0.1:5001/${PROJECT}/us-central1/finalizeRound`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    authorization: `Bearer ${credentials.idToken}`,
  },
  body: JSON.stringify({data: {gameId: GAME}}),
})
const reply = await callable.json()
if (!callable.ok || reply?.result?.ok !== true) {
  throw new Error(`Local finalizeRound retry failed: HTTP ${callable.status}, ${JSON.stringify(reply)}`)
}

const next = await read(`roundResults/${ROUND}`)
const nextVideo = await read('display/video')
const nextScores = await read('scores')
const nextRound = await read('currentRound')
if (JSON.stringify(previous) !== JSON.stringify(next) ||
    JSON.stringify(previousVideo) !== JSON.stringify(nextVideo) ||
    JSON.stringify(previousScores) !== JSON.stringify(nextScores) ||
    nextRound.status !== 'result' ||
    nextRound.eliminatedChampion !== previous.eliminatedChampion) {
  throw new Error('FAIL: repeat finalization changed persisted game data.')
}
console.log('PASS: completed Round 3 finalization retried safely.')
console.log('Eliminated champion:', next.eliminatedChampion)
console.log('Video command ID:', next.videoCommandId)
console.log('PASS: round result, scores, and video command unchanged.')
