/**
 * Seeds only the local Firebase demo emulator. Never contacts production.
 * Run with EXAM_DAY_TEST_GM_PASSWORD set and emulators running.
 */
const PROJECT = 'demo-exam-day-resilience'
const EMAIL = 'it_dept@rumeparkhotel.com.my'
const GAME = 'game001'
const password = process.env.EXAM_DAY_TEST_GM_PASSWORD

if (!password || password.length < 8) {
  throw new Error('Set EXAM_DAY_TEST_GM_PASSWORD (at least 8 characters) for the LOCAL emulator.')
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
const user = await authResponse.json()
if (!authResponse.ok || !user.localId) {
  throw new Error(`Auth emulator registration failed: ${JSON.stringify(user)}`)
}

const permissionUrl = `http://127.0.0.1:9000/games/${GAME}/admin/gmUids/${encodeURIComponent(user.localId)}.json?ns=${PROJECT}-default-rtdb&auth=owner`
const permissionResponse = await fetch(permissionUrl, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(true),
})
if (!permissionResponse.ok) {
  throw new Error(`Emulator GM allowlist failed: HTTP ${permissionResponse.status} ${await permissionResponse.text()}`)
}
console.log('LOCAL test GM created and authorized. UID:', user.localId)
console.log('Email:', EMAIL)
console.log('Game:', GAME, 'Project:', PROJECT)
