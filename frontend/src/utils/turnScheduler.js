/**
 * Fisher-Yates in-place shuffle returning a new array copy.
 */
function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generates N randomized { setter, guesser } turns for a single round where:
 * - Every player is a setter exactly once
 * - Every player is a guesser exactly once
 * - No player is paired with themselves
 * - When possible (N >= 2), the first setter differs from prevFirstSetterKey
 */
export function generateRoundTurns(players, prevFirstSetterKey = null) {
  const n = players.length;
  if (n < 2) return [];

  const getKey = (p) => p?.id ?? p?.socketId ?? p?.name;

  let setters = shuffleArray(players);
  if (prevFirstSetterKey !== null && prevFirstSetterKey !== undefined) {
    for (let attempt = 0; attempt < 20 && getKey(setters[0]) === prevFirstSetterKey; attempt++) {
      setters = shuffleArray(players);
    }
    if (getKey(setters[0]) === prevFirstSetterKey) {
      const swapIdx = setters.findIndex((p) => getKey(p) !== prevFirstSetterKey);
      if (swapIdx > 0) {
        [setters[0], setters[swapIdx]] = [setters[swapIdx], setters[0]];
      }
    }
  }

  let guessers = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = shuffleArray(setters);
    const hasSelfPair = candidate.some((guesser, idx) => getKey(guesser) === getKey(setters[idx]));
    if (!hasSelfPair) {
      guessers = candidate;
      break;
    }
  }

  if (!guessers) {
    guessers = setters.map((_, idx) => setters[(idx + 1) % n]);
  }

  return setters.map((setter, idx) => ({
    setter,
    guesser: guessers[idx],
  }));
}

/**
 * Formats non-negative seconds as MM:SS.
 */
export function formatStopwatch(totalSeconds = 0) {
  const safeSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = String(Math.floor(safeSeconds / 60)).padStart(2, '0');
  const secs = String(safeSeconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}
