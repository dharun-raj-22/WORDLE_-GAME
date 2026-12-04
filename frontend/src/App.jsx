import { useState, useEffect } from 'react';
import ModeSelect from './components/ModeSelect';
import Lobby from './components/Lobby';
import MultiplayerJoin from './components/MultiplayerJoin';
import Setup from './components/Setup';
import Handoff from './components/Handoff';
import SetWord from './components/SetWord';
import GameBoard from './components/GameBoard';
import Leaderboard from './components/Leaderboard';
import GameOver from './components/GameOver';
import { getLeaderboard, startTurnTimer, resetGameSession } from './api';
import { socket } from './socket';
import { generateRoundTurns, formatStopwatch } from './utils/turnScheduler';

function App() {
  const [view, setView] = useState('MODE_SELECT'); 
  const [mode, setMode] = useState(null); // 'LOCAL' or 'MULTIPLAYER'
  
  // Local Game State
  const [players, setPlayers] = useState([]);
  const [roundTurns, setRoundTurns] = useState([]);
  const [gameId, setGameId] = useState(null);
  const [currentRound, setCurrentRound] = useState(1);
  const [totalRounds, setTotalRounds] = useState(4);
  const [currentTurnIdx, setCurrentTurnIdx] = useState(0);
  const [turnId, setTurnId] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [roundResult, setRoundResult] = useState(null);
  const [turnTimer, setTurnTimer] = useState({ running: false, startedAt: null, serverOffset: 0, frozenSeconds: null });

  // Multiplayer Game State
  const [myPlayerId, setMyPlayerId] = useState(null);
  const [mpGameState, setMpGameState] = useState(null);
  
  const fetchLeaderboard = async () => {
    try {
      const data = await getLeaderboard();
      setLeaderboard(data);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    const nonGameViews = ['SETUP', 'MODE_SELECT', 'LOBBY', 'LOBBY_HOST', 'LOBBY_JOIN', 'MULTIPLAYER_JOIN'];
    if (!nonGameViews.includes(view)) {
      fetchLeaderboard();
    }
  }, [view]);

  // Handle Socket Events for Multiplayer
  useEffect(() => {
    socket.on('game_started', (state) => {
      setLeaderboard([]);
      setTurnId(null);
      setRoundResult(null);
      setTurnTimer({ running: false, startedAt: null, serverOffset: 0, frozenSeconds: null });
      setMpGameState(state);
      setMyPlayerId(socket.id);
      setView('MP_WAITING'); // Will evaluate actual screen below
      fetchLeaderboard();
    });

    socket.on('next_turn_started', (state) => {
      setMpGameState(state);
      setTurnId(null);
      setRoundResult(null);
      setTurnTimer({ running: false, startedAt: null, serverOffset: 0, frozenSeconds: null });
      setView('MP_WAITING');
      fetchLeaderboard();
    });

    socket.on('word_is_set', ({ turnId, turnStartedAt, serverNow }) => {
      const serverOffset = typeof serverNow === 'number' ? serverNow - Date.now() : 0;
      setTurnId(turnId);
      setTurnTimer({
        running: true,
        startedAt: turnStartedAt || Date.now(),
        serverOffset,
        frozenSeconds: null,
      });
      // Force re-render of spectator/board
      setMpGameState(prev => ({...prev, secretWord: 'SET'})); 
    });

    socket.on('turn_ended', (result) => {
      setTurnTimer(prev => ({
        running: false,
        startedAt: prev.startedAt,
        serverOffset: prev.serverOffset,
        frozenSeconds: typeof result?.elapsed_seconds === 'number' ? result.elapsed_seconds : prev.frozenSeconds,
      }));
      setRoundResult(result);
      setView('MP_ROUND_END');
    });

    socket.on('game_over', () => {
      setView('GAME_OVER');
    });

    return () => {
      socket.off('game_started');
      socket.off('next_turn_started');
      socket.off('word_is_set');
      socket.off('turn_ended');
      socket.off('game_over');
    };
  }, []);

  const getSetterGuesser = () => {
    if (mode === 'MULTIPLAYER' && mpGameState) {
      return { setter: mpGameState.activeSetter, guesser: mpGameState.activeGuesser };
    }
    if (roundTurns.length > 0 && roundTurns[currentTurnIdx]) {
      return roundTurns[currentTurnIdx];
    }
    if (players.length === 0) return { setter: null, guesser: null };
    const setter = players[currentTurnIdx];
    const guesser = players[(currentTurnIdx + 1) % players.length];
    return { setter, guesser };
  };

  const handleGameStart = (playersData, newGameId, rounds) => {
    setPlayers(playersData);
    setRoundTurns(generateRoundTurns(playersData, null));
    setGameId(newGameId);
    setTotalRounds(rounds);
    setCurrentRound(1);
    setCurrentTurnIdx(0);
    setTurnId(null);
    setRoundResult(null);
    setLeaderboard([]);
    setTurnTimer({ running: false, startedAt: null, serverOffset: 0, frozenSeconds: null });
    setView('HANDOFF_SETTER');
  };

  const handleWordSet = (word, newTurnId) => {
    setTurnId(newTurnId);
    if (mode === 'MULTIPLAYER') {
      socket.emit('word_set_multiplayer', { word, turnId: newTurnId });
    } else {
      setView('HANDOFF_GUESSER');
    }
  };

  const handleTurnStop = (elapsedSeconds) => {
    setTurnTimer(prev => {
      const computed = prev.startedAt
        ? Math.max(0, Math.round((Date.now() + (prev.serverOffset || 0) - prev.startedAt) / 1000))
        : 0;
      return {
        running: false,
        startedAt: prev.startedAt,
        serverOffset: prev.serverOffset,
        frozenSeconds: typeof elapsedSeconds === 'number' ? elapsedSeconds : computed,
      };
    });
  };

  const handleTurnEnd = (result) => {
    if (mode === 'MULTIPLAYER') {
      socket.emit('turn_ended_multiplayer', result);
    } else {
      setRoundResult(result);
      setView('ROUND_END');
    }
  };

  const handleNextTurn = () => {
    if (mode === 'MULTIPLAYER') {
      socket.emit('next_turn_multiplayer');
      return;
    }

    let nextTurn = currentTurnIdx + 1;
    let nextRound = currentRound;
    
    if (nextTurn >= players.length) {
      nextTurn = 0;
      nextRound += 1;
    }

    setTurnId(null);
    setRoundResult(null);
    setTurnTimer({ running: false, startedAt: null, serverOffset: 0, frozenSeconds: null });

    if (nextRound > totalRounds) {
      setView('GAME_OVER');
    } else {
      if (nextTurn === 0 && nextRound > currentRound) {
        const prevFirstSetterKey = roundTurns[0]?.setter?.id ?? roundTurns[0]?.setter?.name ?? null;
        setRoundTurns(generateRoundTurns(players, prevFirstSetterKey));
      }
      setCurrentTurnIdx(nextTurn);
      setCurrentRound(nextRound);
      setView('HANDOFF_SETTER');
    }
  };

  const handlePlayAgain = async () => {
    const wasMultiplayer = mode === 'MULTIPLAYER';
    setView('MODE_SELECT');
    setMode(null);
    setPlayers([]);
    setRoundTurns([]);
    setGameId(null);
    setCurrentRound(1);
    setTotalRounds(4);
    setCurrentTurnIdx(0);
    setTurnId(null);
    setLeaderboard([]);
    setRoundResult(null);
    setMpGameState(null);
    setMyPlayerId(null);
    setTurnTimer({ running: false, startedAt: null, serverOffset: 0, frozenSeconds: null });
    if (wasMultiplayer) {
      socket.disconnect();
    }
    try {
      await resetGameSession();
    } catch (err) {
      console.error('Failed to reset game session:', err);
    }
  };

  const { setter, guesser } = getSetterGuesser();

  // Resolve Multiplayer Views
  let activeMpView = view;
  if (mode === 'MULTIPLAYER' && view === 'MP_WAITING' && mpGameState) {
    // Look up my own player object from the mpGameState using my socket ID, 
    // or fallback to checking if I was assigned as a setter/guesser by socketId.
    // Using socket ID directly is best because names could theoretically be similar.
    const isSetter = (myPlayerId === setter?.socketId);
    const isGuesser = (myPlayerId === guesser?.socketId);

    if (!mpGameState.secretWord) {
      activeMpView = isSetter ? 'SET_WORD' : 'SPECTATOR_SETTING';
    } else {
      activeMpView = isGuesser ? 'GAME' : 'SPECTATOR_GUESSING';
    }
  }

  const renderHeader = () => {
    if (['MODE_SELECT', 'SETUP', 'LOBBY', 'LOBBY_HOST', 'LOBBY_JOIN', 'MULTIPLAYER_JOIN', 'GAME_OVER'].includes(view)) return null;
    const r = mode === 'MULTIPLAYER' ? mpGameState?.currentRound : currentRound;
    const tR = mode === 'MULTIPLAYER' ? mpGameState?.totalRounds : totalRounds;
    const isGuessingHeader = view === 'GAME' || activeMpView === 'GAME' || activeMpView === 'SPECTATOR_GUESSING';
    return (
      <div className="w-full shrink-0">
        <Leaderboard
          leaderboard={leaderboard}
          currentRound={r}
          totalRounds={tR}
          setter={setter}
          guesser={guesser}
          turnTimer={turnTimer}
          showStopwatch={isGuessingHeader}
        />
      </div>
    );
  };

  return (
    <div className="w-full max-w-lg mx-auto h-[100dvh] flex flex-col p-2 sm:p-4 bg-[#121213] text-white relative overflow-y-auto">
      {renderHeader()}

      <div className="flex-1 flex flex-col justify-center items-center w-full min-h-0">
        {view === 'MODE_SELECT' && (
          <ModeSelect onSelectMode={(m) => {
            if (m === 'LOCAL') {
              setMode('LOCAL');
              setView('SETUP');
            } else if (m === 'HOST') {
              setMode('MULTIPLAYER');
              setView('LOBBY_HOST');
            } else if (m === 'JOIN') {
              setMode('MULTIPLAYER');
              setView('MULTIPLAYER_JOIN');
            }
          }} />
        )}

        {view === 'SETUP' && (
          <Setup
            onStart={handleGameStart}
            onBack={() => {
              setMode(null);
              setView('MODE_SELECT');
            }}
          />
        )}
        
        {view === 'LOBBY_HOST' && (
          <Lobby 
            isHostMode={true} 
            onStartGame={(state) => {
              setMpGameState(state);
              setMyPlayerId(socket.id);
              setView('MP_WAITING');
            }} 
            onBack={() => setView('MODE_SELECT')} 
          />
        )}

        {view === 'LOBBY_JOIN' && (
          <Lobby 
            isHostMode={false} 
            prefilledName={myPlayerId} 
            onStartGame={(state) => {
              setMpGameState(state);
              setMyPlayerId(socket.id);
              setView('MP_WAITING');
            }} 
            onBack={() => setView('MODE_SELECT')} 
          />
        )}

        {view === 'MULTIPLAYER_JOIN' && (
          <MultiplayerJoin onJoinRoom={(name) => {
            setMyPlayerId(name); // Temporarily store name to pass to Lobby
            setView('LOBBY_JOIN');
          }} onBack={() => setView('MODE_SELECT')} />
        )}
        
        {/* LOCAL PASS & PLAY */}
        {view === 'HANDOFF_SETTER' && (
          <Handoff title="Setter Handoff" message={`Hand device to ${setter?.name}`} subMessage={`You will set the secret word for ${guesser?.name}`} buttonText={`I am ${setter?.name}`} onNext={() => setView('SET_WORD')} />
        )}
        
        {/* SHARED SET_WORD */}
        {(view === 'SET_WORD' || activeMpView === 'SET_WORD') && (
          <SetWord gameId={gameId || mpGameState?.gameId} setter={setter} guesser={guesser} onWordSet={handleWordSet} />
        )}

        {/* MULTIPLAYER SPECTATOR VIEWS */}
        {activeMpView === 'SPECTATOR_SETTING' && (
          <div className="text-center p-8 bg-gray-900 border-2 border-wordle-border rounded-xl w-full">
            <h2 className="text-3xl font-bold mb-4">Waiting...</h2>
            <p className="text-xl text-gray-400">Waiting for <span className="text-wordle-highlight">{setter?.name}</span> to set the word.</p>
          </div>
        )}

        {/* LOCAL PASS & PLAY */}
        {view === 'HANDOFF_GUESSER' && (
          <Handoff
            title="Word Set!"
            message={`Hand device to ${guesser?.name}`}
            subMessage="The secret word is ready to be guessed."
            buttonText="Start Guessing"
            onNext={() => {
              const localStart = Date.now();
              setTurnTimer({ running: true, startedAt: localStart, serverOffset: 0, frozenSeconds: null });
              setView('GAME');
              if (turnId) {
                startTurnTimer(turnId)
                  .then((res) => {
                    if (res?.guessing_started_at && typeof res?.server_now === 'number') {
                      setTurnTimer((prev) =>
                        prev.running
                          ? {
                              running: true,
                              startedAt: res.guessing_started_at,
                              serverOffset: res.server_now - Date.now(),
                              frozenSeconds: null,
                            }
                          : prev
                      );
                    }
                  })
                  .catch((err) => console.error('Failed to start turn timer:', err));
              }
            }}
          />
        )}
        
        {/* SHARED GAME BOARD */}
        {(view === 'GAME' || activeMpView === 'GAME') && (
          <GameBoard
            key={`guesser-${turnId || 'active'}`}
            turnId={turnId}
            turnStartedAt={turnTimer.startedAt}
            serverOffset={turnTimer.serverOffset}
            onTurnStop={handleTurnStop}
            onTurnEnd={handleTurnEnd}
            isSpectator={false}
          />
        )}

        {/* SPECTATOR GAME BOARD */}
        {activeMpView === 'SPECTATOR_GUESSING' && (
          <GameBoard
            key={`spectator-${turnId || 'active'}`}
            turnId={turnId}
            onTurnEnd={() => {}}
            isSpectator={true}
            guesserName={guesser?.name}
          />
        )}
        
        {/* SHARED ROUND END */}
        {(view === 'ROUND_END' || view === 'MP_ROUND_END') && roundResult && (
          <div className="text-center p-8 bg-gray-900 border-2 border-wordle-border rounded-xl w-full shadow-2xl z-50">
            <h2 className="text-4xl font-bold mb-6 text-wordle-highlight">{roundResult.is_solved ? 'Word Guessed!' : 'Out of Tries!'}</h2>
            {!roundResult.is_solved && roundResult.secret_word && (
              <div className="mb-6">
                <p className="text-sm uppercase tracking-wider text-gray-400 mb-2">The word was</p>
                <div className="inline-block bg-gray-800 border-2 border-wordle-highlight px-6 py-2 rounded-lg text-3xl font-bold tracking-[0.25em] text-wordle-highlight">
                  {roundResult.secret_word}
                </div>
              </div>
            )}
            <p className="text-2xl mb-4">
              {roundResult.is_solved ? 
                `${guesser?.name} scored ${roundResult.points_earned} pts!` : 
                `${setter?.name} gets a bonus point!`}
            </p>
            {typeof roundResult.elapsed_seconds === 'number' && (
              <p className="text-sm font-mono text-gray-400 mb-6">
                Time: {formatStopwatch(roundResult.elapsed_seconds)}
              </p>
            )}
            {(!mpGameState || myPlayerId === mpGameState?.hostId) ? (
              <button onClick={handleNextTurn} className="bg-wordle-green px-10 py-4 rounded text-xl font-bold hover:bg-green-600 active:scale-95 transition">
                Next Turn
              </button>
            ) : (
              <p className="text-gray-400">Waiting for host to proceed...</p>
            )}
          </div>
        )}

        {/* SHARED GAME OVER */}
        {view === 'GAME_OVER' && (
          <GameOver gameId={gameId || mpGameState?.gameId} onPlayAgain={handlePlayAgain} />
        )}
      </div>
    </div>
  );
}

export default App;
