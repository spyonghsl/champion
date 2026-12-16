/**
 * Seeds only the local Firebase demo emulator. Never contacts production.
 * Run with EXAM_DAY_TEST_GM_PASSWORD set and emulators running.
 */
const PROJECT = 'demo-exam-day-resilience'
const EMAIL = 'it_dept@rumeparkhotel.com.my'
const GAME = 'game001'
const password = process.env.EXAM_DAY_TEST_GM_PASSWORD

if (!password) {
  throw new Error('Set EXAM_DAY_TEST_GM_PASSWORD for the LOCAL emulator.')
}
if (process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_PROJECT_ID !== PROJECT) {
  throw new Error('Refusing to seed non-demo Firebase project.')
}

const authUrl = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo'
const authResponse = await fetch(authUrl, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    email: EMAIL,
    password,
    returnSecureToken: true,
  }),
})
let user = await authResponse.json()
let reused = false

if (!authResponse.ok && user?.error?.message === 'EMAIL_EXISTS') {
  // A previous emulator run already created this account. Authenticate with
  // the supplied LOCAL test password instead of deleting existing test data.
  const signInUrl = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo'
  const signInResponse = await fetch(signInUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: EMAIL,
      password,
      returnSecureToken: true,
    }),
  })
  user = await signInResponse.json()
  if (!signInResponse.ok || !user.localId) {
    const reason = typeof user?.error?.message === 'string' ? user.error.message : 'UNKNOWN_AUTH_ERROR'
    throw new Error(`LOCAL Authentication Emulator sign-in failed (HTTP ${signInResponse.status}, ${reason}). Verify the test account password and that the Emulator UI is using project ${PROJECT}.`)
  }
  reused = true
} else if (!authResponse.ok || !user.localId) {
  throw new Error(`Auth emulator registration failed: ${JSON.stringify(user)}`)
}

const permissionUrl = `http://127.0.0.1:9000/games/${GAME}/admin/gmUids/${encodeURIComponent(user.localId)}.json?ns=${PROJECT}-default-rtdb&access_token=owner`
const permissionResponse = await fetch(permissionUrl, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(true),
})
if (!permissionResponse.ok) {
  throw new Error(`Emulator GM allowlist failed: HTTP ${permissionResponse.status} ${await permissionResponse.text()}`)
}
console.log(reused ? 'Existing LOCAL test GM authorized. UID:' : 'LOCAL test GM created and authorized. UID:', user.localId)
console.log('Email:', EMAIL)
console.log('Game:', GAME, 'Project:', PROJECT)
