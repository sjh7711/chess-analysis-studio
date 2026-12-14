import {gameVariant, variantAt} from '../src/game-variants.js';
import {explainJanggiMove} from '../src/janggi-review.js';

const SEARCH_OPTIONS = {depth: 12, lineCount: 3, timeMs: 500};
const MINIMUM_REVIEW_DEPTH = 6;
const [SMALL_LOSS, MEDIUM_LOSS, LARGE_LOSS] = [45, 105, 210];

function checkAbort(signal) {
  if (signal?.aborted) throw new DOMException('전체 기보 분석을 중단했습니다.', 'AbortError');
}

function winningSide(outcome) {
  if (outcome?.result === '1-0') return 'w';
  if (outcome?.result === '0-1') return 'b';
  return null;
}

function forcedMove(game) {
  const moves = game.moves();
  return moves.length === 1 ? moves[0] : null;
}

function verifyLine(state, prefix, line, depth) {
  const position = variantAt({...state, moves: prefix});
  const moves = [];
  let firstWinner = null;
  for (const {uci} of line.moves ?? []) {
    try {
      moves.push({...position.move(uci), uci});
    } catch {
      break;
    }
    if (moves.length === 1) firstWinner = winningSide(position.outcome());
  }
  if (!moves.length) return null;
  const complete = moves.length === line.moves.length;
  return {
    moves, firstWinner, depth: line.depth ?? depth,
    score: complete ? line.score : null,
  };
}

function comparableLoss(best, other, opposite = false) {
  if (!best || !other || !Number.isFinite(best.depth) || !Number.isFinite(other.depth) ||
      Math.min(best.depth, other.depth) < MINIMUM_REVIEW_DEPTH ||
      Math.abs(best.depth - other.depth - (opposite ? 1 : 0)) > 2) return null;
  if (best.score?.type !== 'cp' || other.score?.type !== 'cp') return null;
  const clamp = value => Math.min(600, Math.max(-600, value));
  return clamp(best.score.value) - clamp((opposite ? -1 : 1) * other.score.value);
}

function gradeMove({move, forced, outcome, best, played, reply}) {
  if (winningSide(outcome) === move.color) return 'win';
  if (forced === move.uci) return 'forced';
  if (!best) return 'unavailable';
  if (best.moves[0].uci === move.uci) return 'best';
  if (best.firstWinner === move.color) {
    if (reply?.firstWinner && reply.firstWinner !== move.color) return 'blunder';
    if (reply?.score?.type === 'mate' && reply.score.value < 0) return 'inaccuracy';
    return 'mistake';
  }
  const loss = comparableLoss(best, played) ?? comparableLoss(best, reply, true);
  if (!Number.isFinite(loss)) return 'neutral';
  if (loss >= LARGE_LOSS) return 'blunder';
  if (loss >= MEDIUM_LOSS) return 'mistake';
  if (loss >= SMALL_LOSS) return 'inaccuracy';
  return 'good';
}

export async function reviewVariantGame(game, {analyzer, signal, onMove} = {}) {
  if (gameVariant(game) !== 'janggi') throw new Error('장기 기보만 분석할 수 있습니다.');
  const state = {...game, setup: game.setup && {...game.setup}, moves: [...game.moves]};
  const entries = [];
  if (!state.moves.length) return entries;
  const prefix = [];
  let engineReady = false;
  let failures = 0;

  async function inspect(position) {
    checkAbort(signal);
    if (position.outcome()) return {forced: null, lines: []};
    const forced = forcedMove(position);
    if (forced) {
      const line = verifyLine(state, prefix, {moves: [{uci: forced}]}, null);
      return {forced, lines: line ? [line] : []};
    }
    try {
      const report = await analyzer.analyze({game: position, ...SEARCH_OPTIONS, signal});
      checkAbort(signal);
      const lines = (report.lines ?? []).map(line => verifyLine(state, prefix, line, report.depth)).filter(Boolean);
      if (!lines.length) throw new Error('이 국면에서 분석할 수순을 찾지 못했습니다.');
      engineReady = true;
      failures = 0;
      return {forced, lines};
    } catch (error) {
      checkAbort(signal);
      if (error?.name === 'AbortError' || !engineReady || ++failures === 2) throw error;
      return {forced, lines: []};
    }
  }

  let before = variantAt({...state, moves: prefix});
  let preceding = await inspect(before);
  for (const uci of state.moves) {
    checkAbort(signal);
    const after = variantAt({...state, moves: prefix});
    const move = {...after.move(uci), uci};
    prefix.push(uci);
    const following = await inspect(after);
    const best = preceding.lines[0], reply = following.lines[0];
    const played = preceding.lines.find(line => line.moves[0].uci === uci);
    const outcome = after.outcome();
    const grade = gradeMove({move, forced: preceding.forced, outcome, best, played, reply});
    const alternative = grade === 'forced' || best?.moves[0].uci === uci ? [] : best?.moves ?? [];
    const response = reply?.moves ?? [];
    const explanation = explainJanggiMove({before, after, move, grade, alternative, response});
    const entry = {ply: prefix.length, grade, ...explanation, alternative, response};
    entries.push(entry);
    onMove?.(entry, entries.length - 1);
    before = after;
    preceding = following;
  }
  checkAbort(signal);
  return entries;
}
