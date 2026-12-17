# Exam Day Stage 5 release candidate — deployment gate

Status: **Review only. Not yet approved for production deployment.**
Source branch: `feature/exam-day-resilience`.
Release candidate: `release/exam-day-stage5-rc1`.

## Included

- GM timeout messages and emergency countdown recovery.
- Emergency skip for missing interim leaderboard.
- Idempotent completed-finalization retries and persisted elimination claim.
- Conditional countdown updates.
- Exam Day branding (GM, player, projector, browser title, tagline).
- Emulator-only build mode and supporting local-test utilities.

## Excluded from production behavior

- `testFailAfterFinalizationClaim` parameter and its forced-failure hook
  have been removed from the callable Function.
- The one-off injected-failure runner is excluded from this branch.
- `firebase.emulator.json` and test scripts are **development artifacts**;
  production uses `firebase.json` and normal `npm run build`, never
  `npm run build:emulator`.

## Release blockers

1. **Projector rule verification**: `src/services/display.ts` subscribes
   anonymously to `games/game001/currentRound`, but the COMMITTED
   `database.rules.json` currently restricts that path to `auth != null`.
   A local, uncommitted correction reportedly exists; inspect it, review
   privacy/security tradeoffs, and qualify the exact rules intended for
   production. Do not overwrite the local rules file.
2. **Release candidate validation**: frontend lint, normal frontend build,
   Functions lint/build, and emulator smoke/regression on THIS branch have
   not been run yet.
3. **GM close race**: `closeVoting` checks current status and then performs
   an unconditional `currentRoundRef.update`. A competing round transition
   could theoretically race the check; fix only with dedicated tests.
4. **Production environment**: verify the real Firebase project/region,
   Nginx static document root and deployment scope. The website
   `champ.hslnet.my` uses Nginx `/var/www/html`, NOT Firebase Hosting.
5. **Event readiness**: confirm GM access, projector anonymous subscription,
   player registration/selfie, voting, leaderboard, tiebreak, video player
   integration, and an operations fallback on staging before release.

## Local validation (no deploy)

```bash
cd ~/champion-game-2026
git status --short
git fetch origin
git switch release/exam-day-stage5-rc1
git pull --ff-only
npm run lint && npm run build
(cd functions && npm run lint && npm run build)
```

If Git refuses the branch switch due to local `database.rules.json`
changes, **stop** and inspect the status. Do not `git reset --hard`,
`git checkout -- database.rules.json`, or silently stash changes.

Review the project identifiers compiled into the build, and verify that
`dist/` is production-mode and does not contain the demo Firebase project.
Do NOT copy `dist-emulator/` to Nginx. Keep emulator tooling on loopback.

## Review evidence (existing branch)

- Demo + scoring rounds reached `result`.
- Emergency leaderboard bypass advanced to next round.
- Completed finalization retry preserved scores and video ID.
- Interrupted-finalization fault test recovered without changing elimination.
- 50, 100, 250, 500 synthetic registered voters: accepted, no duplicates,
  same authoritative and live counts; GM closed and finalized at 500.
- This was an isolated local emulator test, not a production-load guarantee.
- Post-test LXC RAM was 12 GiB allocated with no additional OOM kills.

## Production sequence (separate approval required)

1. Backup production RTDB configuration/rules and capture current Function
   revisions and Nginx site content, with a tested rollback method.
2. Qualify and explicitly approve the real `database.rules.json` contents.
3. Deploy Functions to the intended Firebase project only after review.
4. Publish normal `dist/` to the dedicated Nginx root after safe backup.
5. Smoke test unauthenticated projector, GM controls, mobile registration,
   round lifecycle and scoreboard.
6. Keep the prior Nginx assets and Cloud Function revisions available for
   rollback. Never run emulator seeding/fault injection against production.

**No deployment, merge to main, or Firebase rules change is authorized by
this document.**

## Production Cloud Functions revision baseline (recorded 2026-12-16)

Project: `champion-2026-fcbd8`; region: `us-central1`.
User manually inspected the currently active (100%-traffic) Cloud Run revision for each function:

| Callable function | Baseline revision |
|---|---|
| buildLeaderboard | `buildleaderboard-00002-yan` |
| closeTiebreakVoting | `closetiebreakvoting-00002-gow` |
| closeVoting | `closevoting-00002-sej` |
| finalizeRound | `finalizeround-00002-guz` |
| finalizeTiebreak | `finalizetiebreak-00002-rox` |
| prepareFinalResult | `preparefinalresult-00002-sow` |
| resetGame | `resetgame-00002-cut` |
| startDemoRound | `startdemoround-00002-pay` |
| startNextRound | `startnextround-00002-koy` |
| startTiebreak | `starttiebreak-00002-wuv` |
| submitChampionChoice | `submitchampionchoice-00002-wek` |
| submitTiebreakChoice | `submittiebreakchoice-00002-roj` |

These names are inventory evidence, **not proof that rollback to these revisions will work**. Cloud Run functions deployment controls may differ from regular Cloud Run services; validate the supported restoration mechanism before production deployment. Reconfirm revision availability and compatibility at rollback time.

Verified local backups reported by operator:
- RTDB export `/home/hsl/champion-production-backups/database-20261216-054609.json` (JSON validation PASS, 7 KB; SHA-256 `65491c0ddd6979366e2bf61ffd7fb14ccb6f3a2ae830c5d52bb5ce33d1efd56e`).
- Nginx frontend archive `/home/hsl/champion-production-backups/frontend-20261216-054429.tar.gz` (gzip validation PASS, 627 KB).
- Published RTDB rules backup reported as saved by operator but checksum/readback **not independently verified**.

Keep backups restricted, off-repository and off the public web root.
