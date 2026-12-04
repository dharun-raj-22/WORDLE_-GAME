import { useState, useEffect } from 'react';
import { formatStopwatch } from '../utils/turnScheduler';

function Leaderboard({ leaderboard, currentRound, totalRounds, setter, guesser, turnTimer, showStopwatch = false }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isActivelyTicking = Boolean(
    showStopwatch &&
    turnTimer?.running &&
    turnTimer?.startedAt &&
    (turnTimer.frozenSeconds === null || turnTimer.frozenSeconds === undefined)
  );

  useEffect(() => {
    if (!isActivelyTicking) return;
    const timerId = setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => clearInterval(timerId);
  }, [isActivelyTicking]);

  let displaySeconds = 0;
  if (showStopwatch && turnTimer) {
    if (turnTimer.frozenSeconds !== null && turnTimer.frozenSeconds !== undefined) {
      displaySeconds = Math.max(0, Math.floor(turnTimer.frozenSeconds));
    } else if (turnTimer.running && turnTimer.startedAt) {
      const nowAdjusted = nowMs + (turnTimer.serverOffset || 0);
      displaySeconds = Math.max(0, Math.floor((nowAdjusted - turnTimer.startedAt) / 1000));
    }
  }

  return (
    <div className="w-full mb-3 sm:mb-4 border-b border-wordle-border pb-3 sm:pb-4">
      <div className="flex flex-wrap justify-between items-center gap-1.5 mb-3 text-xs sm:text-sm font-bold text-gray-400">
        <div className="flex items-center gap-1.5">
          <div className="bg-wordle-border px-2 py-1 rounded whitespace-nowrap">
            Round {currentRound}/{totalRounds}
          </div>
          {showStopwatch && (
            <div
              aria-label="Guessing Stopwatch"
              className="bg-gray-900 border border-wordle-border text-white px-2 py-1 rounded font-mono tabular-nums whitespace-nowrap"
            >
              ⏱️ {formatStopwatch(displaySeconds)}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate max-w-[105px] sm:max-w-[150px]">
            Setter: <span className="text-wordle-highlight">{setter?.name}</span>
          </span>
          <span>|</span>
          <span className="truncate max-w-[105px] sm:max-w-[150px]">
            Guesser: <span className="text-wordle-highlight">{guesser?.name}</span>
          </span>
        </div>
      </div>
      
      <div className="flex justify-between gap-2 overflow-x-auto pb-1">
        {leaderboard.map((p, i) => (
          <div key={i} className="flex flex-col bg-gray-900 px-3 py-1 rounded flex-1 min-w-[70px] text-center shadow-md">
            <span className="text-xs font-bold truncate block w-full">{p.name}</span>
            <span className="text-sm font-bold text-wordle-green">{p.total_points} pts</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default Leaderboard;
