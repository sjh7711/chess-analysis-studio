import { parseGame, uciMove } from './chess-core.js';
import { gameVariant, isChessVariant } from './game-variants.js';

export const isOnlineGameId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);

async function readOnlineRecord(id, request, signal) {
  if (!isOnlineGameId(id)) throw new Error('올바른 대국 번호가 아닙니다.');
  const response = await request('/api/play/games/' + id, { cache: 'no-store', signal });
  const { game, error } = await response.json();
  if (!response.ok) throw new Error(error || '경기 기록을 불러오지 못했습니다.');
  if (!isChessVariant(gameVariant(game))) throw new Error('체스 대국만 이 페이지에서 분석할 수 있습니다.');
  if (game.status !== 'finished' || !game.pgn) throw new Error('끝난 대국만 분석할 수 있습니다.');
  return game;
}

// The authenticated seat can differ between viewers of the very same PGN.
// Only the game ID is persisted, never a previous viewer's orientation.
export async function loadOnlineGame(id, request = fetch) {
  const record = await readOnlineRecord(id, request);
  return { ...parseGame(record.pgn), onlineGameId: id, startFlipped: record.color === 'b' };
}

export async function loadSavedGame(snapshot, request = fetch) {
  const game = parseGame(snapshot.input, snapshot.kind);
  if (!isOnlineGameId(snapshot.onlineGameId)) return game;
  game.onlineGameId = snapshot.onlineGameId;
  try {
    const record = await readOnlineRecord(game.onlineGameId, request, AbortSignal.timeout(3000));
    if (record.pgn.trim() === game.input || matchingOnlineSnapshot(game, { input: record.pgn })) {
      game.startFlipped = record.color === 'b';
    }
  } catch { /* Local games remain available offline and after sign-out. */ }
  return game;
}

// Headers and engine comments can change when an online record is fetched
// again. Reuse analysis only for the exact starting position and full history;
// a matching final board alone loses repetition and fifty-move context.
// Search-policy validation remains with setGame's normal cache restoration.
export function matchingOnlineSnapshot(game, snapshot) {
  if (!snapshot || typeof snapshot.input !== 'string'
    || !['pgn', 'fen'].includes(snapshot.kind ?? 'pgn')) return null;
  try {
    const saved = parseGame(snapshot.input, snapshot.kind ?? 'pgn');
    if (game.startFen !== saved.startFen || game.moves.length !== saved.moves.length
      || !game.moves.every((move, index) => uciMove(move) === uciMove(saved.moves[index]))) return null;
    return snapshot;
  } catch {
    return null;
  }
}
