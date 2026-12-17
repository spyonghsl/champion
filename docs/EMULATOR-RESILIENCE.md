# Exam Day — isolated emulator runbook

This runbook does not deploy or modify the production Firebase project.

## Isolation

- Emulator-only build: `npm run build:emulator` -> `dist-emulator/`.
- Normal production build: `npm run build` -> `dist/` (unchanged).
- Local emulator config: `firebase.emulator.json` serves only `dist-emulator/`.
- Demo project: `demo-exam-day-resilience`; never use `champion-2026-fcbd8` here.
- Run all emulators on 127.0.0.1. A remote browser requires an SSH tunnel for ports 4000, 5000, 5001, 9000, 9099, and 9199.
- Do not copy `dist-emulator/` to Nginx `/var/www/html`; do not deploy the emulator config.

## 1. Stop the old emulator

The previous invocation served production-mode files from `dist/`. Stop it with Ctrl+C in its terminal.

## 2. Build and launch

```bash
cd ~/champion-game-2026
git switch feature/exam-day-resilience
git pull
npm run lint && npm run build:emulator
(cd functions && npm run lint && npm run build)
npx firebase emulators:start --config firebase.emulator.json \
  --only auth,functions,database,hosting,storage \
  --project demo-exam-day-resilience
```

## 3. In a second terminal, seed a local-only GM

```bash
cd ~/champion-game-2026
read -rs -p "LOCAL emulator GM password: " EXAM_DAY_TEST_GM_PASSWORD; echo
export EXAM_DAY_TEST_GM_PASSWORD
node scripts/seed-emulator-gm.mjs
unset EXAM_DAY_TEST_GM_PASSWORD
```

The local test GM uses the application's fixed GM email, but only inside the Authentication Emulator. The script must connect successfully to loopback ports 9099 and 9000, and writes just the emulator GM allowlist at `games/game001/admin/gmUids/<uid>`.

## 4. Browser access

When testing directly on the server use `http://127.0.0.1:5000/gm`.

From a Windows computer, establish SSH forwarding before opening the local URL:

```bash
ssh -L 4000:127.0.0.1:4000 -L 5000:127.0.0.1:5000 \
  -L 5001:127.0.0.1:5001 -L 9000:127.0.0.1:9000 \
  -L 9099:127.0.0.1:9099 -L 9199:127.0.0.1:9199 hsl@<SERVER-IP>
```

Open `http://127.0.0.1:5000/gm` and use the local test password.

## 5. Preliminary checks

Confirm `curl -sS http://127.0.0.1:9000/.json?ns=demo-exam-day-resilience-default-rtdb` reports only demo data. Check that the browser's Network tab sends requests to loopback ports, not live `googleapis.com`, `firebaseio.com`, or `firebasedatabase.app` endpoints. Production Firebase configuration is compiled only by the normal Vite mode.

Never use the production GM password for emulator testing. All recovery and fault-injection tests must use this demo project.

## 6. Round 4 interrupted-finalization test

This controlled fault test runs only against the demo project and is hard-gated
inside the Function on BOTH the Firebase Authentication and Realtime Database
emulator environment variables, project ID, game ID, and Round 4.

1. Complete Round 3 and use **Emergency: Skip Leaderboard & Start Round 4**
   if needed. When Round 4 reaches voting, click **Close Voting**.
2. **Do not** click the dashboard's Finalize Result button yet.
3. Confirm Round 4 shows `closed`. The script will refuse to run if a Round 4
   elimination record already exists.
4. Pull the review branch and run Functions lint/build while emulators are
   running. Verify the Functions Emulator detects/reloads the updated build.
5. Run the script below in a separate terminal:

```bash
cd ~/champion-game-2026
read -rs -p "LOCAL emulator GM password: " EXAM_DAY_TEST_GM_PASSWORD; echo
export EXAM_DAY_TEST_GM_PASSWORD
node scripts/test-interrupted-finalization.mjs
unset EXAM_DAY_TEST_GM_PASSWORD
```

Expected outcomes: first callable request fails deliberately AFTER saving the
authoritative elimination and video ID; `currentRound` stays `closed`, and
scores/video remain untouched. A second request without the injection flag
completes Round 4 and uses the same elimination and video command ID.

The script and fault flag are emulator-test tools. They must not be used with
production accounts, data or endpoints. This tests a single interruption
scenario, not simultaneous competing finalization requests or a server crash
in every possible instruction boundary.

## 7. Five-hundred-participant vote load test

The script `scripts/load-test-500.mjs` uses **only** loopback ports
9099 (anonymous Authentication), 9000 (Realtime Database), and 5001
(Functions), with the fixed Firebase demo project ID.

It creates 500 anonymous emulator users, adds synthetic participant profiles
(no real photos or employee data), and starts Round 2 in a **unique**
`loadtest<timestamp>` game ID. It deliberately does not use `game001`.
It then schedules 500 requests across the first 25 seconds of a 30-second
window, attempts 10 duplicate submissions, and issues GM `closeVoting`
at the 30-second mark. After the requests finish, it finalizes the round
and compares recorded votes, live totals, and scores.

The harness bypasses the real selfie upload and registration UI to focus on
authenticated **vote submission and GM control load**; it is not a full
end-to-end registration or real-device browser load test.

Keep the emulator running and from a separate terminal run:

```bash
cd ~/champion-game-2026
git pull
node --check scripts/load-test-500.mjs
read -rs -p "LOCAL emulator GM password: " EXAM_DAY_TEST_GM_PASSWORD; echo
export EXAM_DAY_TEST_GM_PASSWORD
node scripts/load-test-500.mjs
unset EXAM_DAY_TEST_GM_PASSWORD
```

The report is written to the ignored local directory
`emulator-data/loadtest<timestamp>-report.json`. It contains aggregate
statistics, no access tokens or passwords. Test users and the synthetic game
remain in the emulator after completion, so repeated runs use new game IDs
and consume additional emulator memory. Restarting the emulator without an
import/export clears its data.

Interpretation:
- p95/p99 latency and observed success/failure describe client outcomes.
- Stored submissions can exceed reported successful calls if a client timed out
  after the server committed the vote.
- The tally comparison uses only submissions at/before server `closedAt`.
- A successful load test should complete GM close and finalization, show
  matching authoritative/live totals, and preserve exactly one submission
  per registered user.
- Because the GM close competes with in-flight requests, rejected or
  removed votes at the window boundary are **not automatically a bug**.
  Evaluate the reported failure codes and surviving submissions.

Do not use the harness against production or a live event. It is a
single-host emulator test, not a calibrated prediction of production
Firebase capacity, real client radio-network delays, or the performance
of 500 concurrent selfie uploads.
