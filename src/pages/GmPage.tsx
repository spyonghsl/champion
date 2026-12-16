import { useCallback, useEffect, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'

import { auth } from '../firebase/config'
import { signInGm, signOutGm } from '../services/gmAuth'
import {
  buildLeaderboard,
  closeTiebreakVoting,
  closeVoting,
  recoverCountdown,
  finalizeRound,
  finalizeTiebreak,
  prepareFinalResult,
  resetGame,
  startDemoRound,
  startNextRound,
  startTiebreak,
} from '../services/gm'
import { subscribeToCurrentRound, subscribeToFinalResult, subscribeToLeaderboard, subscribeToTiebreak } from '../services/game'
import type { FinalResult } from '../types/finalResult'
import type { Leaderboard } from '../types/leaderboard'
import type { Round } from '../types/round'
import type { Tiebreak } from '../types/tiebreak'

type GmTab = 'controls' | 'reset'

function GmPage() {
  const [user, setUser] = useState<{ uid: string; email: string | null } | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser && currentUser.isAnonymous) {
        // Anonymous users on /gm route must sign out and login as GM
        await signOutGm()
        setUser(null)
        setIsLoading(false)
        return
      }

      if (currentUser) {
        // Non-anonymous authenticated user (email/password GM)
        setUser({ uid: currentUser.uid, email: currentUser.email })
      } else {
        // No authenticated user
        setUser(null)
      }
      setIsLoading(false)
    })

    return unsubscribe
  }, [])

  if (isLoading) {
    return (
      <main>
        <h1>BATTLE OF CHAMPIONS</h1>
        <p className="gm-page-subtitle">GM DASHBOARD</p>
        <p>Loading...</p>
      </main>
    )
  }

  if (!user) {
    return (
      <main>
        <h1>BATTLE OF CHAMPIONS</h1>
        <p className="gm-page-subtitle">GM DASHBOARD</p>
        <GmLoginForm />
      </main>
    )
  }

  return (
    <main>
      <h1>BATTLE OF CHAMPIONS</h1>
      <p className="gm-page-subtitle">GM DASHBOARD</p>
      <GmControls />
    </main>
  )
}

function GmLoginForm() {
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  const handleLogin = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      setIsLoading(true)
      setLoginError(null)

      try {
        await signInGm(password)
      } catch (err: unknown) {
        setLoginError(err instanceof Error ? err.message : 'Login failed.')
      } finally {
        setIsLoading(false)
        setPassword('')
      }
    },
    [password]
  )

  return (
    <form onSubmit={handleLogin}>
      <h2>GM Login</h2>
      <div>
        <label htmlFor="gm-password">Password:</label>
        <input
          id="gm-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          disabled={isLoading}
        />
      </div>
      {loginError && <p role="alert">{loginError}</p>}
      <button type="submit" disabled={isLoading}>
        {isLoading ? 'Logging in...' : 'Sign In'}
      </button>
    </form>
  )
}

function GmControls() {
  const [activeTab, setActiveTab] = useState<GmTab>('controls')
  const [round, setRound] = useState<Round | null>(null)
  const [leaderboard, setLeaderboard] = useState<Leaderboard | null>(null)
  const [finalResult, setFinalResult] = useState<FinalResult | null>(null)
  const [tiebreak, setTiebreak] = useState<Tiebreak | null>(null)
  const [isActing, setIsActing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [finalizationRetryNeeded, setFinalizationRetryNeeded] = useState(false)

  useEffect(() => subscribeToCurrentRound(setRound), [])
  useEffect(() => subscribeToLeaderboard(setLeaderboard), [])
  useEffect(() => subscribeToFinalResult(setFinalResult), [])
  useEffect(() => subscribeToTiebreak(setTiebreak), [])

  // A new round must not inherit the previous round's retry warning.
  useEffect(() => {
    setFinalizationRetryNeeded(false)
  }, [round?.roundNumber])

  // Auto-clear success message after 3 seconds
  useEffect(() => {
    if (!successMessage) return

    const timeout = setTimeout(() => setSuccessMessage(null), 3000)
    return () => clearTimeout(timeout)
  }, [successMessage])

  async function handleSignOut() {
    try {
      await signOutGm()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-out failed.')
    }
  }

  async function handleResetGame() {
    const confirmed = confirm(
      'Reset all game data? This will remove registrations, scores, rounds, and results.'
    )
    if (!confirmed) {
      return
    }

    setIsActing(true)
    setError(null)
    setSuccessMessage(null)
    try {
      await resetGame()
      setSuccessMessage('Game reset complete.')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset game.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleStartDemoRound() {
    setIsActing(true)
    setError(null)
    try {
      await startDemoRound()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to start demo round.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleRecoverCountdown() {
    if (!confirm('Open voting now? Use only if the countdown did not advance automatically.')) {
      return
    }
    setIsActing(true)
    setError(null)
    try {
      await recoverCountdown()
      setSuccessMessage('Voting opened.')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to recover countdown.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleCloseVoting() {
    setIsActing(true)
    setError(null)
    try {
      await closeVoting()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to close voting.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleFinalizeRound() {
    setIsActing(true)
    setError(null)
    try {
      await finalizeRound()
      setFinalizationRetryNeeded(false)
    } catch (err: unknown) {
      setFinalizationRetryNeeded(true)
      const detail = err instanceof Error ? err.message : 'Failed to finalize round.'
      setError(`${detail} If this round remains closed, retry finalization. The previous elimination decision will be reused.`)
    } finally {
      setIsActing(false)
    }
  }

  async function handleStartNextRound(skipLeaderboard = false) {
    if (skipLeaderboard && !confirm(
      'Skip this round\'s leaderboard and start the next round? The scoreboard may be incomplete. Registrations and scores will be preserved.'
    )) {
      return
    }
    setIsActing(true)
    setError(null)
    try {
      await startNextRound(skipLeaderboard)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to start next round.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleBuildLeaderboard() {
    setIsActing(true)
    setError(null)
    try {
      await buildLeaderboard()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to build leaderboard.')
    } finally {
      setIsActing(false)
    }
  }

  async function handlePrepareFinalResult() {
    setIsActing(true)
    setError(null)
    try {
      await prepareFinalResult()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to prepare final result.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleStartTiebreak() {
    setIsActing(true)
    setError(null)
    try {
      await startTiebreak()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to start tiebreak.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleCloseTiebreakVoting() {
    setIsActing(true)
    setError(null)
    try {
      await closeTiebreakVoting()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to close tiebreak voting.')
    } finally {
      setIsActing(false)
    }
  }

  async function handleFinalizeTiebreak() {
    setIsActing(true)
    setError(null)
    try {
      await finalizeTiebreak()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to finalize tiebreak.')
    } finally {
      setIsActing(false)
    }
  }

  function isScoringRound(roundNumber: number): boolean {
    return roundNumber === 2 || roundNumber === 3 || roundNumber === 4
  }

  function nextRoundLabel(roundNumber: number): string | null {
    if (roundNumber === 1) {
      return 'Start Round 2'
    }
    if (roundNumber === 2) {
      return 'Start Round 3'
    }
    if (roundNumber === 3) {
      return 'Start Round 4'
    }

    return null
  }

  function renderControls() {
    if (!round) {
      return (
        <button
          type="button"
          onClick={() => void handleStartDemoRound()}
          disabled={isActing}
        >
          Start Demo Round
        </button>
      )
    }

    if (round.status === 'countdown') {
      return (
        <>
          <p>Countdown in progress. Voting normally opens automatically.</p>
          <button
            type="button"
            onClick={() => void handleRecoverCountdown()}
            disabled={isActing}
          >
            Emergency: Open Voting Now
          </button>
        </>
      )
    }

    if (round.status === 'voting') {
      return (
        <button
          type="button"
          onClick={() => void handleCloseVoting()}
          disabled={isActing}
        >
          Close Voting
        </button>
      )
    }

    if (round.status === 'closed') {
      return (
        <button
          type="button"
          onClick={() => void handleFinalizeRound()}
          disabled={isActing}
        >
          {finalizationRetryNeeded ? 'Retry Finalization' : 'Finalize Result'}
        </button>
      )
    }

    if (round.status === 'result') {
      const buttonLabel = nextRoundLabel(round.roundNumber)
      const hasLeaderboardForRound = leaderboard?.roundNumber === round.roundNumber
      const needsLeaderboardBuild = isScoringRound(round.roundNumber) && !hasLeaderboardForRound

      if (!needsLeaderboardBuild && round.roundNumber === 4) {
        if (!finalResult) {
          return (
            <button
              type="button"
              onClick={() => void handlePrepareFinalResult()}
              disabled={isActing}
            >
              Prepare Final Result
            </button>
          )
        }

        if (finalResult.status === 'finalized') {
          return (
            <>
              <p>Final Result Ready</p>
              <p>Game Complete</p>
            </>
          )
        }

        if (finalResult.status === 'tiebreak_required') {
          return (
            <>
              <p>Tiebreak Required</p>
              {tiebreak?.status === 'countdown'
                ? <p>Tiebreak countdown in progress...</p>
                : null}
              {tiebreak?.status === 'voting'
                ? (
                  <button
                    type="button"
                    onClick={() => void handleCloseTiebreakVoting()}
                    disabled={isActing}
                  >
                    Close Tiebreak Voting
                  </button>
                )
                : null}
              {tiebreak?.status === 'closed' || tiebreak?.status === 'result'
                ? (
                  <button
                    type="button"
                    onClick={() => void handleFinalizeTiebreak()}
                    disabled={isActing}
                  >
                    Finalize Tiebreak
                  </button>
                )
                : null}
              {!tiebreak || tiebreak.status === 'idle'
                ? (
                  <button
                    type="button"
                    onClick={() => void handleStartTiebreak()}
                    disabled={isActing}
                  >
                    Start Tiebreak
                  </button>
                )
                : null}
            </>
          )
        }

        return (
          <button
            type="button"
            onClick={() => void handlePrepareFinalResult()}
            disabled={isActing}
          >
            Prepare Final Result
          </button>
        )
      }

      return (
        <>
          {needsLeaderboardBuild
            ? (
              <button
                type="button"
                onClick={() => void handleBuildLeaderboard()}
                disabled={isActing}
              >
                {round.roundNumber === 4 ? 'Build Final Leaderboard' : 'Build Leaderboard'}
              </button>
            ) : null}

          {needsLeaderboardBuild && buttonLabel
            ? (
              <button
                type="button"
                onClick={() => void handleStartNextRound(true)}
                disabled={isActing}
              >
                Emergency: Skip Leaderboard &amp; {buttonLabel}
              </button>
            ) : null}

          {!needsLeaderboardBuild && buttonLabel
            ? (
              <button
                type="button"
                onClick={() => void handleStartNextRound()}
                disabled={isActing}
              >
                {buttonLabel}
              </button>
            )
            : null}
        </>
      )
    }

    return <p>No control available for this round state yet.</p>
  }

  return (
    <section className="gm-dashboard-shell">
      <div className="gm-header-row">
        <button
          type="button"
          className="gm-signout-close"
          onClick={() => void handleSignOut()}
          aria-label="Sign out"
          title="Sign out"
        >
          ×
        </button>
      </div>

      <div className="gm-tabs" role="tablist" aria-label="GM dashboard sections">
        <button
          type="button"
          role="tab"
          id="gm-tab-controls"
          aria-selected={activeTab === 'controls'}
          aria-controls="gm-panel-controls"
          className={`gm-tab-button ${activeTab === 'controls' ? 'active' : ''}`}
          onClick={() => setActiveTab('controls')}
        >
          Controls
        </button>
        <button
          type="button"
          role="tab"
          id="gm-tab-reset"
          aria-selected={activeTab === 'reset'}
          aria-controls="gm-panel-reset"
          className={`gm-tab-button ${activeTab === 'reset' ? 'active' : ''}`}
          onClick={() => setActiveTab('reset')}
        >
          Reset
        </button>
      </div>

      {activeTab === 'controls' ? (
        <div
          id="gm-panel-controls"
          role="tabpanel"
          aria-labelledby="gm-tab-controls"
          className="gm-tab-panel"
        >
          <h2 className="gm-controls-title">GM Controls</h2>
          {error && <p role="alert">{error}</p>}
          <div>
            <h3>Current Round: {round?.roundNumber}</h3>
            <p>Status: {round?.status}</p>
            {round?.eliminatedChampion && <p>Eliminated: {round.eliminatedChampion}</p>}
          </div>
          <div>
            <h3>Controls</h3>
            {renderControls()}
          </div>
          {leaderboard && (
            <details>
              <summary>Leaderboard (Round {leaderboard.roundNumber})</summary>
              <ol>
                {leaderboard.entries.map((entry) => (
                  <li key={entry.uid}>
                    {entry.nickname}: {entry.totalScore} points
                  </li>
                ))}
              </ol>
            </details>
          )}
          {finalResult && (
            <details>
              <summary>Final Result (Status: {finalResult.status})</summary>
              <ol>
                {finalResult.topFive.map((entry) => (
                  <li key={entry.uid}>
                    {entry.nickname}: {entry.totalScore} points
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      ) : null}

      {activeTab === 'reset' ? (
        <div
          id="gm-panel-reset"
          role="tabpanel"
          aria-labelledby="gm-tab-reset"
          className="gm-tab-panel"
        >
          <div className="gm-reset-panel">
            <h2>RESET GAME</h2>
            <p>This will permanently clear the current game data, including:</p>
            <ul>
              <li>Registrations</li>
              <li>Submissions</li>
              <li>Scores</li>
              <li>Rounds and round results</li>
              <li>Leaderboard</li>
              <li>Final result</li>
            </ul>
            {error && <p role="alert">{error}</p>}
            {successMessage && <p className="gm-success-message">{successMessage}</p>}
            <button
              type="button"
              onClick={() => void handleResetGame()}
              disabled={isActing}
              className="gm-reset-button"
            >
              {isActing ? 'Resetting...' : 'RESET GAME'}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}

export default GmPage
