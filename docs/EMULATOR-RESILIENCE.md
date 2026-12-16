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
