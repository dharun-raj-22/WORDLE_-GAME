const express = require('express');
const cors = require('cors');
const pool = require('./db');
const initDB = require('./init-db');
const { isValidWord } = require('./dictionary');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Initialize Database on startup
initDB();

// Helper for Wordle guess evaluation
function evaluateGuess(guess, secret) {
    let result = Array(5).fill('gray');
    let secretArr = secret.split('');
    let guessArr = guess.split('');

    // First pass: Greens
    for (let i = 0; i < 5; i++) {
        if (guessArr[i] === secretArr[i]) {
            result[i] = 'green';
            secretArr[i] = null;
            guessArr[i] = null;
        }
    }

    // Second pass: Yellows
    for (let i = 0; i < 5; i++) {
        if (guessArr[i] !== null && secretArr.includes(guessArr[i])) {
            result[i] = 'yellow';
            secretArr[secretArr.indexOf(guessArr[i])] = null;
        }
    }
    return result;
}

// 1. POST /api/players/init -> Accept 4 player names, insert/update in DB, return IDs
app.post('/api/players/init', async (req, res) => {
  try {
    const { players } = req.body;
    if (!players || players.length < 2 || players.length > 8) {
      return res.status(400).json({ error: "Requires between 2 and 8 player names" });
    }
    
    // Erase all previous historical data before starting a new game session!
    await pool.query('TRUNCATE TABLE round_turns, game_sessions, players RESTART IDENTITY CASCADE');

    const results = [];
    for (const pName of players) {
      const result = await pool.query(
        'INSERT INTO players (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET games_played = players.games_played + 1, total_points = 0, rounds_won = 0 RETURNING id, name, total_points, games_played, rounds_won',
        [pName]
      );
      results.push(result.rows[0]);
    }
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. POST /api/games/start -> Create a new game session
app.post('/api/games/start', async (req, res) => {
  try {
    const { totalRounds = 4 } = req.body || {};
    // Ensure column exists first in case of live schema updates
    await pool.query(`ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS total_rounds INTEGER DEFAULT 4`);
    const result = await pool.query('INSERT INTO game_sessions (status, current_round, total_rounds) VALUES ($1, $2, $3) RETURNING *', ['IN_PROGRESS', 1, totalRounds]);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2.5 POST /api/games/reset -> Reset all session/round/player points cleanly
app.post('/api/games/reset', async (req, res) => {
  try {
    await pool.query('TRUNCATE TABLE round_turns, game_sessions, players RESTART IDENTITY CASCADE');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. POST /api/dictionary/validate -> Check if word exists in offline dictionary
app.post('/api/dictionary/validate', async (req, res) => {
  try {
    const { word } = req.body;
    if (!word) return res.status(400).json({ error: "Word is required" });

    res.json({ valid: isValidWord(word) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. POST /api/turns/set-word -> Save the masked secret word
app.post('/api/turns/set-word', async (req, res) => {
  try {
    const { game_id, setter_id, guesser_id, secret_word } = req.body;
    if (!game_id || !setter_id || !guesser_id || !secret_word) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const normalizedWord = secret_word.trim().toUpperCase();
    if (!isValidWord(normalizedWord)) {
      return res.status(400).json({ error: "Word not found in dictionary.", code: "INVALID_WORD" });
    }

    const result = await pool.query(
      'INSERT INTO round_turns (game_id, setter_id, guesser_id, secret_word) VALUES ($1, $2, $3, $4) RETURNING *',
      [game_id, setter_id, guesser_id, normalizedWord]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4.5 POST /api/turns/:id/start-timer -> Record when guesser actually starts guessing
app.post('/api/turns/:id/start-timer', async (req, res) => {
  try {
    const { id } = req.params;
    const now = Date.now();
    const result = await pool.query(
      'UPDATE round_turns SET guessing_started_at = COALESCE(guessing_started_at, $1) WHERE id = $2 RETURNING id, guessing_started_at',
      [now, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: "Turn not found" });
    res.json({
      turn_id: result.rows[0].id,
      guessing_started_at: Number(result.rows[0].guessing_started_at),
      server_now: Date.now(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. POST /api/turns/submit-guess -> Evaluate guess
app.post('/api/turns/submit-guess', async (req, res) => {
  try {
    const { turn_id, guess, attempt_number } = req.body;
    if (!turn_id || !guess || !attempt_number) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const guessWord = guess.trim().toUpperCase();
    if (!isValidWord(guessWord)) {
      return res.status(400).json({ error: "Not in word list", code: "INVALID_WORD" });
    }
    
    // Fetch turn
    const turnRes = await pool.query('SELECT * FROM round_turns WHERE id = $1', [turn_id]);
    if (turnRes.rows.length === 0) return res.status(404).json({ error: "Turn not found" });
    const turn = turnRes.rows[0];

    const evaluation = evaluateGuess(guessWord, turn.secret_word);
    const isSolved = guessWord === turn.secret_word;
    
    let points = 0;
    let elapsedSeconds = 0;
    const clientElapsed = Number.isFinite(Number(req.body.elapsed_seconds))
      ? Math.max(0, Math.round(Number(req.body.elapsed_seconds)))
      : 0;
    
    if (isSolved) {
      points = 7 - attempt_number;
      elapsedSeconds = turn.guessing_started_at
        ? Math.max(0, Math.round((Date.now() - Number(turn.guessing_started_at)) / 1000))
        : clientElapsed;
      await pool.query('UPDATE round_turns SET is_solved=true, attempts_used=$1, points_scored=$2, elapsed_seconds=$3 WHERE id=$4', [attempt_number, points, elapsedSeconds, turn_id]);
      await pool.query('UPDATE players SET total_points = total_points + $1, rounds_won = rounds_won + 1 WHERE id=$2', [points, turn.guesser_id]);
    } else if (attempt_number >= 6) {
      // Failed to guess within 6 attempts, setter gets 1 bonus point
      elapsedSeconds = turn.guessing_started_at
        ? Math.max(0, Math.round((Date.now() - Number(turn.guessing_started_at)) / 1000))
        : clientElapsed;
      await pool.query('UPDATE round_turns SET is_solved=false, attempts_used=$1, points_scored=0, elapsed_seconds=$2 WHERE id=$3', [attempt_number, elapsedSeconds, turn_id]);
      await pool.query('UPDATE players SET total_points = total_points + 1 WHERE id=$1', [turn.setter_id]);
    } else {
      // Update attempts, game continues
      await pool.query('UPDATE round_turns SET attempts_used=$1 WHERE id=$2', [attempt_number, turn_id]);
    }

    const responsePayload = {
      evaluation,
      is_solved: isSolved,
      points_earned: points,
      attempts_used: attempt_number,
    };

    if (isSolved || attempt_number >= 6) {
      responsePayload.secret_word = turn.secret_word;
      responsePayload.elapsed_seconds = elapsedSeconds;
    }

    res.json(responsePayload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. GET /api/leaderboard -> Return rankings
app.get('/api/leaderboard', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, name, total_points, games_played, rounds_won FROM players ORDER BY total_points DESC, rounds_won DESC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. GET /api/games/:id/summary -> Game summary
app.get('/api/games/:id/summary', async (req, res) => {
  try {
    const { id } = req.params;
    const gameRes = await pool.query('SELECT * FROM game_sessions WHERE id = $1', [id]);
    if (gameRes.rows.length === 0) return res.status(404).json({ error: "Game not found" });
    
    const turnsRes = await pool.query(`
      SELECT t.*, s.name as setter_name, g.name as guesser_name 
      FROM round_turns t 
      JOIN players s ON t.setter_id = s.id 
      JOIN players g ON t.guesser_id = g.id 
      WHERE game_id = $1
      ORDER BY t.id ASC
    `, [id]);
    
    res.json({
      game: gameRes.rows[0],
      turns: turnsRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const http = require('http');
const initSocket = require('./socketHandler');

const server = http.createServer(app);
const io = initSocket(server);

server.listen(PORT, () => {
  console.log(`Server and Socket.IO are running on port ${PORT}`);
});
