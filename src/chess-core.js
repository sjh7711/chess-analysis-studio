import { Chess, DEFAULT_POSITION, validateFen } from '../node_modules/chess.js/dist/esm/chess.js';
import { checkSequenceCost, compareInitiative } from './initiative.js';
import { tacticalContrast } from './tactical-contrast.js';
import { comparePressure, compareResources, concreteLoss, fileOrFork, knightCounterattack, openFileExchange, lostTempo, forcingConversion } from './pressure.js';
import { compareActivity } from './activity.js';
import { comparePiecePlans } from './piece-plans.js';
import { compareKingRoutes } from './king-routes.js';
import { compareCandidateLines } from './line-comparison.js';
import { isBookMove, openingPositionKey } from './opening-book.js';
import { additionalTheory } from './opening-supplement.js';
import { elementaryEndgameEvidence, loneKingComparison } from './endgame-evidence.js';
import { captureExchangeGain, certifiedTacticalLoss, certifyMaterialAttack } from './capture-proof.js';
import { SETUP_CHESS_PAWN_LIMIT, SETUP_CHESS_PIECE_LIMIT } from './setup-chess.js';
import {
  alternateTiming, attackAfterSacrifice, backedRookEntry, bishopLetsRookCheck, candidateCounterplay, capturesSecondQueen, checkCounterplay, closesRookEntry, contestedPawnAdvance,
  checkingTactic, checkTempo, checkWithFollowup, concreteConcession, createdMaterialTarget, criticalMovePurpose, defendsPasserAgainstRook, delayedKingSafety, forcingChoice,
  practicalChoice, slowerConversion, criticalResource, defensiveConsequences, delayedPassedPawnCounterplay, exposedKingAfterMove, kingAllowsPawnRun, kingAllowsRookChecks, knightsEnterNearKing, lostInitiative, missedFlankPawn,
  captureTiming, compareCandidatePlans, continuingThreat, convergingMoveOrders, exchangePlan, forcingTempo, initiativeTiming, matingNet, missedKnightInvasion, missedTrade, openingInitiative, openingPawnExchange, settledExchange,
  opensFileForOpponent, opensQueenDefense, opposingPawnRace, outsidePasser, pawnExchangeAdmitsQueenChecks, pawnThreatEscape, playAfterBlockade, preservesQueenChecks, queenBlockWithKing, refutedOffer,
  retreatsWithCounterattack, savesPieceWithTempo, sharedEndgameResource, stopsImmediatePromotion, supportedAdvanceNearKing, sustainedPlan, tacticalSetback, tacticalTurningPoint, tempoBlock,
} from './review-context.js';

export { Chess, DEFAULT_POSITION };

function materialFits(board, pieceLimit, pawnLimit) {
  return ['w','b'].every(color => {
    const men=board.filter(piece => piece?.color===color);
    return men.length<=pieceLimit && men.filter(piece=>piece.type==='p').length<=pawnLimit;
  });
}

function validateAnalysisPosition(fen) {
  if (fen.trim().split(/\s+/).length !== 6) throw new Error('FEN은 공백으로 구분된 6개 항목이 필요합니다.');
  const valid = validateFen(fen);
  if (!valid.ok) throw new Error(`올바르지 않은 FEN입니다. ${valid.error}`);
  const chess = new Chess(fen);
  const turn = chess.turn();
  const other = turn === 'w' ? 'b' : 'w';
  const king = chess.board().flat().find(p => p?.type === 'k' && p.color === other);
  if (chess.isAttacked(king.square, turn)) throw new Error('차례가 아닌 쪽의 왕이 체크 상태입니다. FEN을 확인해 주세요.');
  if (!materialFits(chess.board().flat(),SETUP_CHESS_PIECE_LIMIT,SETUP_CHESS_PAWN_LIMIT)) throw new Error('기물 또는 폰의 개수가 너무 많습니다.');
  const rights = fen.split(/\s+/)[2];
  for (const [right, kingSquare, rookSquare, color] of [['K','e1','h1','w'],['Q','e1','a1','w'],['k','e8','h8','b'],['q','e8','a8','b']]) {
    if (rights.includes(right) && (chess.get(kingSquare)?.type !== 'k' || chess.get(kingSquare)?.color !== color || chess.get(rookSquare)?.type !== 'r' || chess.get(rookSquare)?.color !== color)) throw new Error('캐슬링 권리와 왕·룩의 위치가 일치하지 않습니다.');
  }
  return chess;
}

export function validatePosition(fen,{setupChess=false}={}) {
  const chess=validateAnalysisPosition(fen);
  if(!setupChess&&!materialFits(chess.board().flat(),16,8))throw new Error('기물 또는 폰의 개수가 너무 많습니다.');
  return chess;
}

export function parseGame(input, kind = 'pgn') {
  const text = input.trim();
  if (!text) throw new Error('기보 또는 FEN을 입력해 주세요.');
  if (text.length > 250000) throw new Error('기보가 너무 큽니다. 한 대국만 불러와 주세요.');
  let chess;
  if (kind === 'fen') chess = validatePosition(text);
  else {
    chess = new Chess();
    try { chess.loadPgn(text); }
    catch (error) { throw new Error(`PGN을 읽지 못했습니다. 수와 표기를 확인해 주세요. (${error.message})`); }
  }
  const headers=chess.getHeaders();
  const variant=headers.Variant?.trim().toLowerCase();
  if(variant&&!['standard','chess','setup chess'].includes(variant))throw new Error('일반 체스와 Setup Chess 기보를 지원합니다.');
  const setupChess=variant==='setup chess'||!variant&&headers.Event==='Setup Chess'&&headers.SetUp==='1';
  if(setupChess)headers.Variant='Setup Chess';
  const moves = chess.history({ verbose: true });
  if (moves.length > 1000) throw new Error('최대 1,000개의 반수를 지원합니다.');
  const startFen = moves[0]?.before || chess.fen();
  const start=kind==='fen'?chess:validatePosition(startFen,{setupChess});
  const expandedSetup=setupChess&&!materialFits(start.board().flat(),16,8);
  return { input: text, kind, headers, startFen, moves, expandedSetup, positions: [startFen, ...moves.map(m => m.after)] };
}

export function gameAt(game, index) {
  const chess = new Chess(game.startFen);
  for (const move of game.moves.slice(0, index)) chess.move({ from: move.from, to: move.to, promotion: move.promotion });
  return chess;
}

export function positionCommand(chess) {
  const history = chess.history({ verbose: true });
  const start = history[0]?.before || chess.fen();
  return `position fen ${start}${history.length ? ` moves ${history.map(uciMove).join(' ')}` : ''}`;
}

export function uciMove(move) { return `${move.from}${move.to}${move.promotion || ''}`; }

export function parseInfo(line, turn) {
  if (!line.startsWith('info ') || /\b(?:lowerbound|upperbound)\b/.test(line)) return null;
  const score = line.match(/\bscore (cp|mate) (-?\d+)/);
  const pv = line.match(/\bpv (.+)$/);
  const depth = line.match(/\bdepth (\d+)/);
  if (!score || !pv || !depth) return null;
  return {
    score: { type: score[1], value: Number(score[2]) * (turn === 'w' ? 1 : -1), ...(score[1] === 'mate' ? { winner: Number(score[2]) > 0 ? turn : turn === 'w' ? 'b' : 'w' } : {}) },
    depth: Number(depth[1]), multipv: Number(line.match(/\bmultipv (\d+)/)?.[1] || 1), pv: pv[1].trim().split(/\s+/),
    nodes: Number(line.match(/\bnodes (\d+)/)?.[1] || 0),
  };
}

const repetitionClaim='3회 동형 반복 · 무승부 청구 가능';
const fiftyMoveClaim='50수 규칙 · 무승부 청구 가능';
export function isClaimableDrawResult(result) {
  return result?.terminal===repetitionClaim || result?.terminal===fiftyMoveClaim;
}

export function terminalResult(chess, {continueClaimableDraw=false} = {}) {
  let score, label;
  if (chess.isCheckmate()) { const winner = chess.turn() === 'w' ? 'b' : 'w'; score = { type: 'mate', value: 0, winner }; label = `${winner === 'w' ? '백' : '흑'} 체크메이트 승리`; }
  else if (chess.isStalemate()) { score = { type: 'cp', value: 0 }; label = '스테일메이트 · 무승부'; }
  else if (chess.isInsufficientMaterial()) { score = { type: 'cp', value: 0 }; label = '기물 부족 · 무승부'; }
  else if (continueClaimableDraw) {
    const positionKey=fen=>fen.split(' ').slice(0,4).join(' ');
    if (chess.isThreefoldRepetition()) {
      const history=chess.history({verbose:true}), current=positionKey(chess.fen());
      const repetitions=[history[0].before,...history.map(move=>move.after)].filter(fen=>positionKey(fen)===current).length;
      if(repetitions>=5)label='5회 동형 반복 · 무승부';
    }
    if(!label && chess.isDrawByFiftyMoves() && Number(chess.fen().split(' ')[4])>=150)label='75수 규칙 · 무승부';
    if(label)score={type:'cp',value:0};
  }
  else if (chess.isThreefoldRepetition()) { score = { type: 'cp', value: 0 }; label = repetitionClaim; }
  else if (chess.isDrawByFiftyMoves()) { score = { type: 'cp', value: 0 }; label = fiftyMoveClaim; }
  if (!score) return null;
  return { score, depth: 0, lines: [], bestmove: null, terminal: label };
}

// Engine results and PGN annotations stay white-relative; perspective only changes presentation.
export function scoreValue(score, perspective = 'w') {
  const sign = perspective === 'b' ? -1 : 1;
  if (score.type === 'cp') return score.value * sign;
  return sign * ((score.winner ? score.winner === 'w' : score.value > 0) ? 100000 - Math.abs(score.value) : -100000 + Math.abs(score.value));
}

export function formatScore(score, perspective = 'w') {
  if (!score) return '—';
  const value = scoreValue(score, perspective);
  if (score.type === 'mate') return `${value > 0 ? '+' : '−'}M${Math.abs(score.value)}`;
  return `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)}`;
}

export function scoreSummary(result) {
  if (!result) return '국면을 분석하면 평가가 표시됩니다.';
  if (result.terminal) return result.terminal;
  const score = result.score;
  if (score.type === 'mate') return `${scoreValue(score) > 0 ? '백' : '흑'}이 최선의 수를 두면 ${Math.abs(score.value)}수 안에 체크메이트`;
  const value = Math.abs(score.value);
  if (value < 30) return '팽팽한 국면입니다';
  return `${score.value > 0 ? '백' : '흑'}이 ${value < 100 ? '조금 유리합니다' : value < 300 ? '유리합니다' : '크게 유리합니다'}`;
}

export function pvToSan(fen, pv, limit = 12) {
  const chess = new Chess(fen);
  const tokens = [];
  for (const uci of pv.slice(0, limit)) {
    try {
      const number = chess.moveNumber();
      const prefix = chess.turn() === 'w' ? `${number}. ` : tokens.length === 0 ? `${number}... ` : '';
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      tokens.push(`${prefix}${move.san}`);
    } catch { break; }
  }
  return tokens.join(' ');
}

export const MOVE_GRADES = Object.freeze({
  brilliant:{label:'탁월수',symbol:'!!'}, great:{label:'훌륭한 수',symbol:'!'},
  best:{label:'최선의 수',symbol:'★'}, excellent:{label:'우수한 수',symbol:'✓'},
  good:{label:'좋은 수',symbol:'·'}, book:{label:'이론',symbol:'▤'}, forced:{label:'강제수',symbol:'→'},
  inaccuracy:{label:'부정확',symbol:'?!'}, mistake:{label:'실수',symbol:'?'},
  miss:{label:'놓친 기회',symbol:'×'}, blunder:{label:'블런더',symbol:'??'},
});
export const GRADING_BASIS = [
  '같은 시작 국면에서 실전과 대안을 비교합니다. 통과폰, 체크 대응, 놓친 전술이 확인되면 해당 수순의 결과를 판정과 해설에 함께 사용합니다.',
  '오프닝 자료에 등록된 전개에서도 상대에게 한 템포를 줄 수 있습니다. 실전 수와 수를 둔 뒤의 분석에서 같은 중앙 폰 전진이 확인되면 이론 수의 장점과 대가를 함께 설명합니다.',
  '수비 없는 기물을 바로 잡는 수와, 먼저 기물을 잡아 다음 공격이나 수비를 가능하게 하는 수를 구분합니다. 이미 기물 점수가 크게 앞선 국면에서는 실전 수순에서도 그 우세가 유지되는지 확인합니다.',
  '예상 승점 변화는 수의 영향을 비교하는 기본값입니다. 같은 깊이에서 평가가 비슷한 수라도 한쪽만 체크로 공격을 이어가거나 상대에게 통과폰을 허용할 수 있습니다. 두 수순에서 그 차이가 확인되면 별도로 반영합니다.',
  '실전 수를 지정한 분석과 수를 둔 뒤의 독립 분석이 함께 뒷받침하면, 접전에서는 작은 손실을 더 민감하게 보고 큰 우세가 남는 국면에서는 같은 점수 차이를 가볍게 봅니다. 두 수순 모두 열세인 상황에서 추가 손해를 입으면 놓친 승기와 구별합니다.',
  '이 앱은 경계값부터 다음 등급을 적용하며, 예상 승점 환산·특수 분류·승점이 포화된 국면의 전술 손실 보정은 자체 추정입니다. 최선보다 추가 주요 기물 손실이 검증되면 실수로 분류합니다. 이미 불리한 국면에서 나이트·비숍 이상의 추가 손실을 판정하려면 실제 이력과 두 예상 수순을 검증하고, 모든 합법 대응에서도 손실이 남는지 확인합니다. 같은 쪽의 메이트로 끝나는 두 수순에서도 완결된 승자·거리와 별도 기물 손실을 확인합니다.',
  '피할 수 있었던 상대의 즉시 메이트·체크 시작 메이트2 허용과, 모든 방어가 증명된 짧은 메이트 기회 누락은 별도 분류합니다. 자기 즉시 메이트를 놓치면 놓친 기회로 분류하되, 체크 후 상대의 유일한 합법 응수에 다음 수로 끝내는 수순이 검증되면 예외로 합니다.',
  '메이트2를 실전 제한검색의 메이트4·수후 검색의 메이트3으로 늦춰도 강제 메이트가 완결된 수순으로 유지되면 좋은 수로 분류합니다. 최선수의 모든 방어와 실전 수의 즉시 마무리 회피를 실제 이력으로 검증합니다. 체크·포획·승격이 아닌 수로 메이트5 이상까지 늦춘 경우에는 같은 검증을 거쳐 놓친 기회로 분류합니다. 한 수 더 걸리는 메이트나 연속 체크·교환이라는 이유만으로 심각한 실수로 분류하지 않습니다.',
  '수전·수후 검색은 같은 승자의 메이트인데 실전 제한검색만 CP인 경우, 실제 이력으로 최소 2단계 더 깊은 별도 검색의 완결 메이트가 확인되면 그 실전 수 평가에만 사용합니다. 이 증거나 실제 이력으로 확인한 안전한 왕·룩 대 왕 국면에서는 조용한 메이트2 기회도 모든 방어를 검증합니다.',
  '왕·룩 대 왕의 안전한 승패가 유지되면 CP와 메이트 표기 차이에서 생긴 손실을 보정합니다. 수비하는 왕의 CP 대 CP 평가 차이는 유지합니다. 원래 국면 점수와 최선 순위는 바꾸지 않습니다. Chess.com의 레이팅별 환산식과 CAPS2 정확도 계산식은 공개되지 않아 동일한 결과를 보장하지 않습니다.',
  '다른 기물을 내주면서 상대의 공격선을 새로 열거나 상대 퀸을 역공하는 수는 희생 수락과 보상이 검증되면 탁월수 후보가 됩니다. 체크로 기물을 내주는 최선수는 깊이를 완료한 두 검색에서 대등한 범위를 유지하고 수락 뒤 보상이 확인될 때 탁월수로 인정할 수 있습니다.',
  '훌륭한 수는 다른 유력 후보보다 균형을 잘 지키거나 우세를 유지하는 수입니다. 공격과 수비를 함께 하거나 결정적인 통과폰을 만드는 수는 대안에서도 같은 결과를 얻을 수 있는지 확인합니다. 놓친 기회는 그 차례에 실행할 수 있었던 전술이나 방어 수순을 근거로 설명합니다.',
  '단순한 퀸 승격과 폰으로 기물을 바로 따내는 교환, 다른 후보로도 크게 앞서는 국면은 후보 간 점수 차이만으로 훌륭한 수가 되지 않습니다. 여러 후보가 0.00이고 수를 둔 뒤에도 동등한 평가가 확인되면 공동 최선으로 볼 수 있습니다. 평가가 같다고 무승부가 확정되는 것은 아닙니다.',
].join(' ');

// Transparent approximation, not a claim to reproduce Chess.com's undisclosed rating model.
export function expectedPoints(score, color = 'w') {
  const sign = color === 'w' ? 1 : -1;
  if (score.type === 'mate') return scoreValue(score)*sign > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-score.value*sign/250));
}

const gradeCache = new WeakMap();
const sameScore=(a,b)=>a?.type===b?.type && a?.value===b?.value && a?.winner===b?.winner;
export function hasMoveReview(before, after, move) {
  const review=after?.moveReview;
  return !!(before && move && review?.version===1 && review.fen===move.before && review.uci===uciMove(move)
    && review.configKey===before.configKey && review.beforeDepth===before.depth && review.beforeBestmove===before.bestmove
    && sameScore(review.beforeScore,before.score) && ['cp','mate'].includes(review.score?.type) && Number.isFinite(review.score.value)
    && review.pv?.[0]===review.uci);
}

function rankingRoot(record) {
  if(typeof record.startFen!=='string' || !Array.isArray(record.historyMoves))return null;
  try {
    const chess=validateAnalysisPosition(record.startFen);
    for(const uci of record.historyMoves) {
      if(typeof uci!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || uciMove(chess.move(uci))!==uci)return null;
    }
    return chess.fen()===record.fen?chess:null;
  } catch { return null; }
}

function sameRankingHistory(record,chess) {
  if(!chess)return true;
  const history=chess.history({verbose:true});
  return chess.fen()===record.fen && record.startFen===(history[0]?.before||chess.fen())
    && record.historyMoves.length===history.length && record.historyMoves.every((uci,index)=>uci===uciMove(history[index]));
}

function replayRankingLine(chess,pv,steps) {
  if (!Array.isArray(pv) || !pv.length) return false;
  for (const uci of pv) {
    if (typeof uci!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || chess.isGameOver()) return false;
    const step=chess.move(uci);
    steps.push(step);
    if (uciMove(step)!==uci) return false;
  }
  return true;
}

function rankingPv(fen,pv,record) {
  if (!Array.isArray(pv) || !pv.length) return null;
  try {
    const chess=record?rankingRoot(record):validateAnalysisPosition(fen),steps=[];
    return chess && replayRankingLine(chess,pv,steps)?{chess,steps}:null;
  } catch { return null; }
}

function rankingEligible(before,after,move) {
  const review=after?.moveReview,first=before?.lines?.find(line=>line.multipv===1);
  return !!(hasMoveReview(before,after,move) && !before.drawClaim && !after.drawClaim
    && before.multipvComplete && Number.isInteger(before.depth) && before.depth>0
    && typeof before.configKey==='string' && before.configKey && before.score.type==='cp' && review.score.type==='cp'
    && review.source==='search' && review.depth===before.depth && before.bestmove!==uciMove(move)
    && first?.depth===before.depth && first.pv?.[0]===before.bestmove && sameScore(first.score,before.score)
    && scoreValue(review.score,move.color)>scoreValue(before.score,move.color) && legalMoveRecord(move)
    && rankingPv(move.before,first.pv) && rankingPv(move.before,review.pv));
}

function confidenceSearchBinding(record,before) {
  if(before.searchMode==='depth')return record.searchMode==='depth' && record.movetime===null
    && record.status==='complete' && record.result?.searchMode==='depth'
    && record.result.depth===record.requestedDepth;
  return !record.searchMode && Number.isFinite(record.movetime) && record.movetime>0 && record.movetime<=1200;
}
function rankingBinding(before,after,move,chess) {
  const review=after?.moveReview,record=review?.rankingReview;
  return !!(rankingEligible(before,after,move) && record?.version===1 && record.scope==='unrestricted-root'
    && record.fen===move.before && record.afterFen===move.after && record.uci===uciMove(move)
    && record.configKey===before.configKey && record.beforeDepth===before.depth && record.beforeBestmove===before.bestmove
    && sameScore(record.beforeScore,before.score) && sameScore(record.playedScore,review.score)
    && record.playedDepth===review.depth && record.playedSource===review.source
    && Array.isArray(record.playedPv) && record.playedPv.length===review.pv.length && record.playedPv.every((uci,index)=>uci===review.pv[index])
    && record.requestedDepth===before.depth && record.requestedMultipv===Math.min(3,before.lines.length)
    && confidenceSearchBinding(record,before)
    && record.searchMoves===null && ['complete','depth-limited','unverified'].includes(record.status)
    && rankingRoot(record) && sameRankingHistory(record,chess));
}

function legalRankingResult(record) {
  const result=record.result,lines=result?.lines;
  if(!result?.multipvComplete || !Number.isInteger(result.depth) || result.depth<1
    || !Array.isArray(lines) || lines.length!==record.requestedMultipv || !lines.length
    || new Set(lines.map(line=>line.pv?.[0])).size!==lines.length)return false;
  const first=lines.find(line=>line.multipv===1);
  if(!first || first.pv?.[0]!==result.bestmove || !sameScore(first.score,result.score))return false;
  try {
    for(let index=0;index<lines.length;index++) {
      const line=lines.find(item=>item.multipv===index+1);
      if(!line || line.depth!==result.depth || !['cp','mate'].includes(line.score?.type)
        || !Number.isFinite(line.score.value) || !Array.isArray(line.pv) || !line.pv.length)return false;
      const branch=rankingPv(record.fen,line.pv,record);
      if(!branch)return false;
      const {chess,steps}=branch;
      if(line.score.type==='mate') {
        const winner=line.score.winner||(line.score.value>0?'w':'b');
        if(!['w','b'].includes(winner) || !chess.isCheckmate() || chess.turn()===winner
          || steps.filter(step=>step.color===winner).length!==Math.abs(line.score.value))return false;
      }
    }
    return true;
  } catch { return false; }
}

// This optional evidence never changes the independently stored position score
// or the played move's original restricted-search assessment.
export function hasRankingReview(before,after,move,chess) {
  if(!rankingBinding(before,after,move,chess))return false;
  const record=after.moveReview.rankingReview;
  if(record.status==='unverified')return record.result===null;
  if(!rankingPv(record.fen,after.moveReview.pv,record)
    || !rankingPv(record.fen,before.lines.find(line=>line.multipv===1).pv,record))return false;
  if(!legalRankingResult(record))return false;
  return record.status==='complete' ? record.result.depth===record.requestedDepth : record.result.depth<record.requestedDepth;
}

export function needsRankingReview(before,after,move,chess) {
  return rankingEligible(before,after,move) && !hasRankingReview(before,after,move,chess);
}

function copyHistoryPosition(chess) {
  const history=chess.history({verbose:true}),copy=validateAnalysisPosition(history[0]?.before||chess.fen());
  for(const step of history){if(copy.isGameOver())return null;copy.move(uciMove(step));}
  return copy;
}

function playedMateBranch(chess,pv) {
  if(!chess || !Array.isArray(pv) || !pv.length)return null;
  try {
    const steps=[];
    for(const uci of pv){
      if(typeof uci!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || chess.isGameOver())return null;
      const step=chess.move(uci);if(uciMove(step)!==uci)return null;steps.push(step);
    }
    return {chess,steps};
  } catch { return null; }
}

function provesMate(branch,score,winner) {
  return !!(branch && score?.type==='mate' && score.winner===winner && Number.isInteger(score.value)
    && score.value!==0 && Math.sign(score.value)===(winner==='w'?1:-1)
    && branch.chess.isCheckmate() && branch.chess.turn()!==winner
    && branch.steps.filter(step=>step.color===winner).length===Math.abs(score.value));
}

function mateReviewEligible(before,after,move,chess) {
  const review=after?.moveReview,winner=move?.color;
  if(!hasMoveReview(before,after,move) || review.source!=='search' || review.score.type!=='cp'
    || review.depth!==before.depth || !before.multipvComplete || !after.multipvComplete
    || !Number.isInteger(before.depth) || before.depth<1 || !Number.isInteger(after.depth) || after.depth<before.depth
    || Math.min(22,before.depth+4)<before.depth+2
    || typeof before.configKey!=='string' || !before.configKey || after.configKey!==before.configKey
    || before.score.type!=='mate' || before.score.winner!==winner || after.score.type!=='mate' || after.score.winner!==winner
    || !legalMoveRecord(move) || missesMateInOne(move))return false;
  const first=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && line.pv?.[0]===before.bestmove && sameScore(line.score,before.score));
  const child=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
    && line.pv?.[0]===after.bestmove && sameScore(line.score,after.score));
  if(!first || !child || !chess || chess.fen()!==move.before || chess.isGameOver())return false;
  try {
    const root=copyHistoryPosition(chess),actual=copyHistoryPosition(chess),primary=copyHistoryPosition(chess);
    if(!root || !actual || !primary)return false;
    const best=playedMateBranch(root,first.pv);
    actual.move(uciMove(move));if(actual.fen()!==move.after || actual.isGameOver())return false;
    return provesMate(best,before.score,winner) && provesMate(playedMateBranch(actual,child.pv),after.score,winner)
      && !!playedMateBranch(primary,review.pv);
  } catch { return false; }
}

const mateReviewCache=new WeakMap();
function mateReviewValidation(before,after,move) {
  if(!before || !after || !move)return null;
  const review=after.moveReview,record=review?.mateReview;if(!record)return null;
  const signature=gradingEvidenceSignature(before,after,move),cached=mateReviewCache.get(move);
  if(cached?.before===before && cached.after===after && cached.signature===signature)return cached;
  let valid=false,consumable=null,history=[];
  try {
    const root=rankingRoot(record),first=before.lines?.find(line=>line.multipv===1),child=after.lines?.find(line=>line.multipv===1);
    const samePv=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((uci,index)=>uci===b[index]);
    if(record.version===1 && record.scope==='played-mate-proof' && record.fen===move.before && record.afterFen===move.after
      && record.uci===uciMove(move) && record.configKey===before.configKey
      && record.beforeDepth===before.depth && record.beforeBestmove===before.bestmove && sameScore(record.beforeScore,before.score)
      && samePv(record.beforePv,first?.pv) && record.childDepth===after.depth && record.childBestmove===after.bestmove
      && sameScore(record.childScore,after.score) && samePv(record.childPv,child?.pv)
      && record.playedDepth===review.depth && record.playedSource===review.source && sameScore(record.playedScore,review.score)
      && samePv(record.playedPv,review.pv) && record.requestedDepth===Math.min(22,before.depth+4)
      && record.minimumDepth===before.depth+2 && record.requestedMultipv===1
      && samePv(record.searchMoves,[uciMove(move)]) && confidenceSearchBinding(record,before)
      && ['complete','depth-limited','unverified'].includes(record.status) && root && mateReviewEligible(before,after,move,root)) {
      history=root.history({verbose:true});
      if(record.status==='unverified')valid=record.result===null;
      else {
        const result=record.result,line=result?.lines?.find(item=>item.multipv===1);
        if(Number.isInteger(result?.depth) && result.depth>0 && result.lines.length===1 && line
          && line.depth===result.depth && result.bestmove===uciMove(move) && line.pv?.[0]===uciMove(move)
          && sameScore(line.score,result.score) && ['cp','mate'].includes(result.score?.type) && Number.isFinite(result.score.value)) {
          const branch=playedMateBranch(root,line.pv),complete=!!result.multipvComplete && result.depth>=record.minimumDepth;
          const legal=!!branch && (result.score.type==='mate'?provesMate(branch,result.score,move.color):!branch.chess.isCheckmate());
          valid=legal && (record.status==='complete'?complete:!complete);
          if(valid && complete && provesMate(branch,result.score,move.color))consumable=result;
        }
      }
    }
  } catch { /* Stale, partial or history-inconsistent evidence is not consumed. */ }
  const result={before,after,signature,valid,consumable,history};mateReviewCache.set(move,result);return result;
}

function sameMateReviewHistory(entry,move,context) {
  if(!context)return true;
  const record=entry.after.moveReview.mateReview;
  if(typeof context.history==='function')return sameRankingHistory(record,context);
  if(context.moves===undefined && context.moveIndex===undefined)return true;
  const {moves,moveIndex}=context;
  return Array.isArray(moves) && Number.isInteger(moveIndex) && moveIndex>=0 && moveIndex<moves.length
    && record.startFen===(moves[0]?.before||move.before) && entry.history.length===moveIndex
    && moves[moveIndex]?.before===move.before && moves[moveIndex]?.after===move.after && uciMove(moves[moveIndex])===uciMove(move)
    && entry.history.every((step,index)=>moves[index]?.before===step.before && moves[index]?.after===step.after
      && uciMove(moves[index])===uciMove(step));
}

// The original position and played-only records remain immutable. Optional
// deeper proof repairs a mate/CP horizon conflict only for this played root.
export function hasMateReview(before,after,move,chess) {
  const entry=mateReviewValidation(before,after,move);
  return !!(entry?.valid && sameMateReviewHistory(entry,move,chess));
}

export function validatedMateReview(before,after,move,chess) {
  const entry=mateReviewValidation(before,after,move);
  return entry?.valid && sameMateReviewHistory(entry,move,chess)?entry.consumable:null;
}

export function needsMateReview(before,after,move,chess) {
  if(hasMateReview(before,after,move,chess))return false;
  try {return mateReviewEligible(before,after,move,chess||validateAnalysisPosition(move.before));}
  catch {return false;}
}

// A root-restricted search includes the played move. Convert its PV and mate
// distance to the resulting position before building explanations/replays.
export function assessedMoveResult(before, after, move, context) {
  if (!hasMoveReview(before,after,move)) return after;
  const proof=validatedMateReview(before,after,move,context),review=proof?{...proof,pv:proof.lines[0].pv}:after.moveReview;
  let score=review.score;
  if (score.type==='mate' && score.winner===move.color) score={...score,value:Math.sign(scoreValue(score))*Math.max(0,Math.abs(score.value)-1)};
  const pv=review.pv.slice(1);
  return {...after,score,depth:review.depth,bestmove:pv[0]||null,lines:pv.length?[{multipv:1,score,depth:review.depth,pv}]:[]};
}
const values = {p:1,n:3,b:3,r:5,q:9,k:0};
const capturedSquare=move=>move.flags.includes('e') ? move.to[0]+move.from[1] : move.to;
const promotionGain=move=>move.promotion ? values[move.promotion]-values.p : 0;

// Legal same-square exchanges, with either side free to stop exchanging. This
// measures the initial material offered, not the eventual compensation in a PV.
function exchangeGain(chess, square, memo) {
  const victim=chess.get(square);
  if (!victim || victim.color===chess.turn() || victim.type==='k') return 0;
  const key=chess.fen()+'|'+square;
  if (memo.has(key)) return memo.get(key);
  let best=0;
  for (const capture of chess.moves({verbose:true})) {
    if (!capture.captured || capturedSquare(capture)!==square) continue;
    chess.move(uciMove(capture));
    const gain=values[capture.captured]+promotionGain(capture)-exchangeGain(chess,capture.to,memo);
    chess.undo();
    best=Math.max(best,gain);
  }
  memo.set(key,best);
  return best;
}

const sacrificeCache=new WeakMap();
export function sacrificeCandidates(move) {
  if (!move?.before || !move.after) return [];
  const signature=[move.before,move.after,move.from,move.to,move.color,move.piece,move.captured,move.promotion].join('|');
  const cached=sacrificeCache.get(move);
  if (cached?.signature===signature) return cached.candidates;
  const candidates=[];
  try {
    const original=new Chess(move.before),after=new Chess(move.after),enemy=move.color==='w'?'b':'w';
    const source=original.get(move.from),memo=new Map();
    if (source?.color!==move.color || source.type!==move.piece || after.turn()!==enemy) return [];
    const played=original.move(uciMove(move));
    if (played.after!==move.after || (played.captured||null)!==(move.captured||null)) return [];
    original.undo();
    const captures=after.moves({verbose:true}).filter(reply=>reply.captured);
    const moveGain=(values[move.captured]||0)+promotionGain(move);
    const fen=move.before.split(' ');fen[1]=enemy;fen[3]='-';
    const prior=new Chess(fen.join(' '));
    for (const square of new Set(captures.map(capturedSquare))) {
      const offered=after.get(square);
      if (!offered || offered.color!==move.color || offered.type==='k') continue;
      // Quiet pawn offers are common opening/positional play. Limit this
      // special classification to a moved pawn with a forcing continuation.
      if (offered.type==='p' && (square!==move.to || !after.isCheck() && !move.captured && !move.promotion)) continue;
      const offeredLoss=exchangeGain(after,square,memo);
      if (offeredLoss<=moveGain) continue;
      const sourceSquare=square===move.to ? move.from : square;
      const existingLoss=original.get(sourceSquare)?.color===move.color && original.isAttacked(sourceSquare,enemy)
        ? exchangeGain(prior,sourceSquare,memo) : 0;
      candidates.push({square,piece:offered.type,sourceSquare,cost:offeredLoss-moveGain,offeredLoss,existingLoss,moveGain,
        captures:captures.filter(capture=>capturedSquare(capture)===square).map(uciMove)});
    }
  } catch { /* Malformed positions cannot establish a sacrifice. */ }
  sacrificeCache.set(move,{signature,candidates});
  return candidates;
}

export function sacrificeEvidence(move) {
  if (move?.piece==='k') return null;
  const candidate=sacrificeCandidates(move).find(offer=>offer.square===move.to && offer.cost>offer.existingLoss);
  return candidate ? {...candidate,cost:candidate.cost-candidate.existingLoss} : null;
}

// Other-piece offers and an already exposed piece need actual engine evidence
// of compensation after the opponent accepts. Never replace the primary root
// score with this illustrative, capture-restricted counterfactual branch.
export function reviewedSacrificeEvidence(before, after, move) {
  if (!hasMoveReview(before,after,move)) return null;
  const review=after.moveReview.sacrificeReview;
  if (review?.version!==1 || review.status!=='verified' || review.fen!==move.after || review.rootFen!==move.before
    || review.uci!==uciMove(move) || review.configKey!==before.configKey
    || !Number.isInteger(before.depth) || before.depth<1
    || review.requestedDepth!==Math.min(16,Math.max(1,before.depth-1))
    || !Array.isArray(review.branches) || review.branches.length!==1) return null;
  const offers=sacrificeCandidates(move),captures=[...new Set(offers.flatMap(offer=>offer.captures))].sort();
  const restricted=Array.isArray(review.restrictedMoves) ? [...new Set(review.restrictedMoves)].sort() : [];
  if (!captures.length || captures.length!==restricted.length || captures.some((capture,index)=>capture!==restricted[index])) return null;
  for (const branch of review.branches||[]) {
    if (!branch.verified || branch.status!=='verified' || !branch.multipvComplete || !Number.isInteger(branch.depth)
      || branch.depth<review.requestedDepth || !['cp','mate'].includes(branch.score?.type) || !Number.isFinite(branch.score.value)
      || branch.score.type==='mate' && !['w','b'].includes(branch.score.winner)
      || !Array.isArray(branch.pv) || branch.pv[0]!==branch.capture || !captures.includes(branch.capture)
      || !['candidate','search'].includes(branch.source) || branch.bestResponse!==false
      || expectedPoints(branch.score,move.color)<0.50) continue;
    try {
      const chess=new Chess(move.after);
      for (const uci of branch.pv) chess.move(uci);
      return {offer:offers.find(offer=>offer.captures.includes(branch.capture)),branch};
    } catch { /* A partial/illegal PV cannot establish tactical compensation. */ }
  }
  return null;
}

// Acceptances can be absent from MultiPV when taking the piece is a
// tactical mistake. Only use a board proof if the entire defense is covered.
// The check sequence here requires a single legal reply at every step.
function forcedChecksAfterOffer(position) {
  let budget=64;
  function find(board,left) {
    if (--budget<0 || board.isGameOver())return null;
    const moves=board.moves();
    const mate=moves.find(s=>s.endsWith('#'));
    if (mate)return [board.move(mate,{strict:true})];
    if (left===1)return null;
    for (const check of moves.filter(s=>s.endsWith('+'))) {
      if (budget<=0)return null;
      const child=new Chess(board.fen()),start=child.move(check,{strict:true}),answers=child.moves();
      if (answers.length!==1)continue;
      const only=child.move(answers[0],{strict:true}),tail=find(child,left-1);
      if (tail)return [start,only,...tail];
    }
    return null;
  }
  return find(position,3);
}

// A pawn on its penultimate rank can still be stopped by a check, a block,
// or a capture. For each defense require either safe immediate promotion,
// a profitable capture of the checker or a proven king escape. This is a
// short material proof, never a claim that the whole game is won.
function promotionAfterOffer(move,position) {
  const color=move.color,baseline=materialValue(move.before,color);
  if (move.from[1]!== (color==='w'?'7':'2') || position.isGameOver())return null;
  const push=position.moves({verbose:true}).find(s=>s.piece==='p' && s.to===move.from && !s.captured);
  if (!push)return null;
  const promote=push.to+push.to[0]+(color==='w'?'8':'1')+'q';
  let budget=256;
  function defend(board,remaining) {
    if (board.isGameOver() || budget<=0)return null;
    const choices=board.moves({verbose:true});
    let example=null;
    // Try checks first. A single refutation invalidates the entire proof.
    for (const step of choices.sort((a,b)=>Number(checkMove(b))-Number(checkMove(a)))) {
      if (--budget<0)return null;
      const next=new Chess(step.after);
      if (next.isGameOver())return null;
      const answers=next.moves({verbose:true});
      const queen=answers.find(a=>uciMove(a)===promote);
      if (queen && materialValue(queen.after,color)>baseline) {
        const end=new Chess(queen.after);
        if (end.isDraw() || end.moves({verbose:true}).some(c=>c.captured && c.to===queen.to))return null;
        if (!example)example=[step,queen];
        continue;
      }
      if (!checkMove(step))return null;
      const retake=answers.find(a=>a.captured && a.to===step.to && !a.promotion
        && materialValue(a.after,color)>baseline
        && captureExchangeGain(next,uciMove(a))===values[a.captured] && !new Chess(a.after).isDraw());
      if (retake)continue;
      if (!remaining)return null;
      let escape=null;
      for (const king of answers.filter(a=>a.piece==='k' && !a.captured)) {
        const tail=defend(new Chess(king.after),remaining-1);
        if (tail) {escape=[step,king,...tail];break;}
        if (budget<=0)return null;
      }
      if (!escape)return null;
      if (!example || escape.length>example.length)example=escape;
    }
    return example;
  }
  const line=defend(new Chess(push.after),2);
  return line?[push,...line]:null;
}

const tacticalOfferCache=new WeakMap();
function tacticalOffer(before,after,move) {
  if (!move || after?.moveReview?.sacrificeReview?.status!=='not-eligible' || !before)return null;
  const signature=gradingEvidenceSignature(before,after,move);
  const saved=tacticalOfferCache.get(move);
  if (saved?.signature===signature)return saved.value;
  const value=inspectTacticalOffer(before,after,move);
  tacticalOfferCache.set(move,{signature,value});
  return value;
}

// A restricted search may have been skipped when two strong winning moves
// differed in score. Never pass off another engine score as the value of an
// unsearched acceptance. Reuse an actual child line or prove a local tactic.
function inspectTacticalOffer(before,after,move) {
  const actual=after?.moveReview,record=actual?.sacrificeReview;
  const equal=actual?.source==='best' && before.bestmove===uciMove(move)
    && before.score?.type==='cp' && scoreValue(before.score,move.color)<0
    && scoreValue(before.score,move.color)>=-25 && sameScore(before.score,actual.score)
    && after.depth===before.depth && scoreValue(after.score,move.color)>=0;
  if (record?.status!=='not-eligible' || record.version!==1 || record.rootFen!==move.before || record.fen!==move.after
    || !before.configKey || !Array.isArray(before.lines) || !Array.isArray(after.lines)
    || record.configKey!==before?.configKey || record.uci!==uciMove(move) || record.branches?.length!==0
    || record.restrictedMoves?.length!==0 || record.requestedDepth!==Math.min(16,Math.max(1,before.depth-1))
    || !hasMoveReview(before,after,move) || (!equal && actual.source!=='search') || actual.depth!==before.depth
    || !before.multipvComplete || !after.multipvComplete || before.drawClaim || after.drawClaim
    || after.configKey!==before.configKey || !Number.isInteger(after.depth) || after.depth<before.depth-2
    || !Number.isInteger(before.depth) || before.depth<3 || checkMove(move) || move.promotion
    || ![before,actual,after].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value)
      && (equal || expectedPoints(l.score,move.color)>=0.85))
    || expectedPoints(before.score,move.color)-expectedPoints(actual.score,move.color)>=0.10)return null;
  const top=before.lines?.find(l=>l.multipv===1),main=after.lines?.find(l=>l.multipv===1);
  if (top?.depth!==before.depth || top.pv?.[0]!==before.bestmove || !sameScore(top.score,before.score)
    || main?.depth!==after.depth || main.pv?.[0]!==after.bestmove || !sameScore(main.score,after.score)
    || !actual.pv[2])return null;
  const agrees=actual.pv[1]===main.pv[0] && actual.pv[2]===main.pv[1];
  const offers=sacrificeCandidates(move);
  if (offers.length!==1 || offers[0].captures.length!==1)return null;
  const [offer]=offers,[capture]=offer.captures;
  if (capture===after.bestmove || !rankingPv(move.before,actual.pv) || !rankingPv(move.after,main.pv)
    || !rankingPv(move.before,top.pv))return null;
  const position=new Chess(move.after),take=position.move(capture);
  if (take.promotion || take.to!==offer.square || take.captured!==offer.piece)return null;
  const targets={n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'};
  if (equal) {
    if (!agrees || offer.square!==move.to || offer.existingLoss || !targets[offer.piece]
      || !sacrificeEvidence(move) || alreadyWinningWithoutSacrifice(before,move)
      || !top.pv.every((step,i)=>step===actual.pv[i]) || top.pv.length<3)return null;
    const line=forcedChecksAfterOffer(position);
    if (!line)return null;
    const pv=[capture,...line.map(uciMove)];
    const path=line.map(s=>s.san).join(' ');
    return {offer,kind:'acceptance-forces-mate',end:pv.length,branch:{capture,pv,materialProof:true},
      reason:`${take.san}로 ${targets[offer.piece]} 잡으면 ${path} 순으로 체크메이트합니다.${line.length>1?' 각 체크를 피하는 방법은 하나뿐입니다.':''}`};
  }
  if (offer.square===move.to && offer.cost>offer.existingLoss && values[move.captured]>=3 && !offer.existingLoss) {
    if (!agrees)return null;
    // The root continuation already identified a checking resource. Test it
    // on the accepted board, including EVERY defense, before naming a fork.
    const check=position.moves({verbose:true}).find(m=>uciMove(m)===top.pv[0] && checkMove(m));
    if (!check || !['q','b','r','n'].includes(check.piece))return null;
    const proof=certifyMaterialAttack(position,uciMove(check),offer.cost+1);
    const witness=proof?.certificates[0];
    if (!witness || proof.kind!=='checking-capture' || !targets[witness.captured]
      || !proof.certificates.every(s=>s.finish===witness.finish && s.captured===witness.captured)
      || witness.finish.slice(0,2)!==check.to || witness.finish.slice(2,4)===take.to)return null;
    const target=witness.finish.slice(2,4);
    return {offer,kind:'offer-with-proven-fork',end:4,
      branch:{capture,pv:[capture,proof.first,witness.reply,witness.finish],materialProof:true},
      reason:`${move.san}로 ${targets[move.captured]} 잡습니다. ${take.san}로 ${targets[offer.piece]} 잡으면 ${check.san}로 킹과 ${target}의 ${targets[witness.captured]} 동시에 공격하는 포크를 겁니다. 체크를 어떻게 막아도 그 기물을 잡을 수 있습니다.`};
  }
  if (move.captured || offer.square===move.to || offer.cost!==offer.existingLoss || !targets[offer.piece])return null;
  if (!agrees) {
    // The independent search shows the promotion plan while its runner-up
    // confirms the actual refusal. Do not rely on a partial acceptance PV.
    const refusal=after.lines.find(l=>l.multipv>1 && l.depth===after.depth && l.pv?.[0]===actual.pv[1]
      && l.pv?.[1]===actual.pv[2] && l.score?.type==='cp' && Number.isFinite(l.score.value)
      && lineScore(l,move.color)>=lineScore(main,move.color));
    if (!refusal || after.depth!==before.depth || !rankingPv(move.after,refusal.pv)
      || main.pv[1]?.slice(2,4)!==move.from || main.pv[3]?.slice(4)!=='q')return null;
    const path=promotionAfterOffer(move,position);
    if (!path || uciMove(path[0])!==main.pv[1] || uciMove(path.at(-1))!==main.pv[3])return null;
    const pv=[capture,...path.map(uciMove)];
    return {offer,kind:'promotion-after-checks',end:pv.length,branch:{capture,pv,materialProof:true},
      reason:`${move.san}로 ${move.from} 칸을 비웁니다. ${take.san}로 ${targets[offer.piece]} 잡으면 ${path[0].san}로 승격을 위협합니다. ${path.length>3?'체크를 피한 뒤 승격하거나 체크한 기물을 잡을 수 있습니다.':'이 수순에서는 다음 수에 퀸으로 승격할 수 있습니다.'}`};
  }
  const candidate=after.lines.find(l=>l.multipv>1 && l.depth===after.depth && l.pv?.[0]===capture
    && l.score?.type==='cp' && Number.isFinite(l.score.value) && lineScore(l,move.color)>=lineScore(main,move.color));
  if (!candidate)return null;
  const line=rankingPv(move.after,candidate.pv)?.steps;
  const pawn=line?.[1],promote=line?.[3];
  if (pawn?.piece!=='p' || pawn.captured || pawn.to!==move.from || promote?.from!==pawn.to
    || promote.promotion!=='q' || promote.captured || !line[4] || line[4].to===promote.to
    || !targets[take.piece] || !new Chess(promote.after).attackers(take.to,move.color).includes(promote.to)
    || line[5]?.from!==promote.to || line[5].to!==take.to || line[5].captured!==take.piece
    || materialValue(line[5].after,move.color)<=materialValue(move.before,move.color))return null;
  return {offer,kind:'offer-clears-promotion',end:6,branch:{...candidate,capture},
    reason:`${move.san}로 ${move.from} 칸을 비워 폰이 전진할 길을 엽니다. 상대가 ${take.san}로 ${targets[offer.piece]} 잡는 수순에서는 ${pawn.san} ${line[2].san} ${promote.san}로 승격하고, 새 퀸으로 ${take.to}의 ${targets[take.piece]} 잡습니다.`};
}

export function illustrativeOffer(before,after,move) {
  return reviewedSacrificeEvidence(before,after,move)||tacticalOffer(before,after,move);
}

function tacticalOfferDecision(before,after,move,key,second) {
  if (!['good','excellent','inaccuracy','miss','great','best'].includes(key))return null;
  const fact=tacticalOffer(before,after,move);
  if (!fact)return null;
  const {kind,reason,end,branch}=fact;
  const choice=before.bestmove===uciMove(move)?second:before.lines.find(l=>l.multipv===1);
  if (!choice)return null;
  const decision=contextDecision(kind,'brilliant',reason,{afterMoveEnd:2,alternativeEnd:1},
    after.moveReview,choice);
  if (decision)decision.evidence.branches.sacrifice={...decisionBranch(branch,end),materialProof:!!branch.materialProof};
  return decision;
}

function newSacrificeDecision(move, evidence, previousMove) {
  const offer=evidence?.offer;
  if (!offer) return false;
  // Moving an exposed piece to a new square can renew the sacrifice. Leaving
  // another piece en prise can also open a new attack by moving the blocker.
  if (offer.square===move.to && offer.sourceSquare===move.from) return true;
  if (offer.existingLoss===0 && opensSacrificeCapture(move,offer,evidence.branch.pv)) return true;
  if (offer.existingLoss>0 && counterattacksSacrificeTaker(move,evidence.branch.pv)) return true;
  if (!previousMove || previousMove.color===move.color || previousMove.after!==move.before || offer.existingLoss<=0) return false;
  try {
    const prior=new Chess(previousMove.before),piece=prior.get(offer.square);
    if (prior.turn()!==previousMove.color || piece?.color!==move.color || piece.type!==offer.piece
      || prior.isAttacked(offer.square,previousMove.color)) return false;
    const played=prior.move(uciMove(previousMove));
    if (played.after!==move.before) return false;
    return new Chess(move.before).isAttacked(offer.square,previousMove.color);
  } catch { return false; }
}

export function counterattacksSacrificeTaker(move,pv) {
  if(!pv?.length)return false;
  const source=pv[0].slice(0,2),before=new Chess(move.before),after=new Chess(move.after);
  const queen=before.get(source);
  if(queen?.type!=='q' || queen.color===move.color
    || before.attackers(source,move.color).includes(move.from)
    || !after.attackers(source,move.color).includes(move.to))return false;
  const threatFen=move.after.split(' ');
  threatFen[1]=move.color;threatFen[3]='-';
  if(!new Chess(threatFen.join(' ')).moves({square:move.to,verbose:true}).some(step=>step.to===source))return false;
  // Follow the queen that can take the offered piece. A new attack alone
  // does not establish compensation without an actual winning response.
  let queenSquare=source;
  for(const uci of pv.slice(0,5)) {
    const step=after.move(uci);
    if(step.color===queen.color && step.from===queenSquare)queenSquare=step.to;
    if(step.color===move.color && step.captured==='q' && step.to===queenSquare)return true;
  }
  return false;
}

function opensSacrificeCapture(move,offer,pv) {
  const [capture,reply]=pv;
  if(!reply)return false;
  const original=new Chess(move.before),attackerSquare=capture.slice(0,2);
  const attacker=original.get(attackerSquare);
  if(!attacker || attacker.color===move.color || !['b','r','q'].includes(attacker.type)
    || original.attackers(offer.square,attacker.color).includes(attackerSquare))return false;
  original.remove(move.from);
  if(!original.attackers(offer.square,attacker.color).includes(attackerSquare))return false;
  // A reciprocal capture of equal value on the very next move can be a
  // cross-board exchange. Check the actual reply before treating it as an offer.
  const position=new Chess(move.after);
  position.move(capture);
  const response=position.move(reply);
  return (values[response.captured]||0)+promotionGain(response)<values[offer.piece];
}

function alreadyWinningWithoutSacrifice(before, move) {
  const fallback=()=>expectedPoints(before.score,move.color)>=0.90;
  if (!before.multipvComplete || !Number.isFinite(before.depth) || before.depth<1 || !move.before) return fallback();
  const first=before.lines?.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove && line.depth===before.depth);
  if (!first || !sameScore(first.score,before.score)) return fallback();
  let verified=0;
  for (const line of before.lines) {
    if (line.depth!==before.depth || !line.score || !line.pv?.[0] || line.pv[0]===uciMove(move)) continue;
    try {
      const chess=new Chess(move.before),alternative=chess.move(line.pv[0]);
      verified++;
      if (expectedPoints(line.score,move.color)>=0.90) {
        const offers=sacrificeCandidates(alternative);
        if (!offers.length) return true;
        // A proven mate that only preserves an earlier offer is already a
        // winning continuation; it does not demand a new sacrifice decision.
        if (line.score.type==='mate' && offers.every(offer=>offer.cost<=offer.existingLoss)) return true;
      }
    } catch { /* An illegal/stale alternative cannot establish an easy win. */ }
  }
  // Completed alternatives can themselves require a sacrifice. Their scores
  // do not prove a comfortable win without one. With no comparable candidate,
  // retain the conservative root-score fallback rather than inventing a line.
  return verified ? false : fallback();
}

const rootEvidenceCache=new WeakMap();
function gradingEvidenceSignature(before,after,move) {
  const review=after?.moveReview;
  return JSON.stringify({move:[move.before,move.after,uciMove(move),move.color,move.piece,move.captured,move.promotion,move.san],
    before:[before.score,before.depth,before.bestmove,before.configKey,before.searchMode,before.requestedDepth,before.multipvComplete,before.drawClaim,before.lines],
    child:[after.score,after.depth,after.bestmove,after.configKey,after.searchMode,after.requestedDepth,after.multipvComplete,after.drawClaim,after.lines],
    review:review&&[review.version,review.fen,review.uci,review.configKey,review.beforeScore,review.beforeDepth,
      review.beforeBestmove,review.score,review.depth,review.pv,review.source,review.rankingReview,review.mateReview,review.sacrificeReview,
      review.contextReview]});
}

function rootEvidence(before,after,move,signature=gradingEvidenceSignature(before,after,move)) {
  const cached=rootEvidenceCache.get(move);
  if(cached?.before===before && cached.after===after && cached.signature===signature)return cached.result;
  let result=null;
  const review=after?.moveReview,first=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && line.pv?.[0]===before.bestmove && sameScore(line.score,before.score));
  if(before.multipvComplete && Number.isInteger(before.depth) && before.depth>0 && first
    && hasMoveReview(before,after,move) && review.depth===before.depth
    && ['candidate','search'].includes(review.source) && legalMoveRecord(move)) {
    try {
      const replay=pv=>{
        const chess=validateAnalysisPosition(move.before),moves=[];
        for(const uci of pv) {
          if(chess.isGameOver())throw new Error('A continuation cannot extend a completed game.');
          moves.push(chess.move(uci));
        }
        return {moves,final:chess};
      };
      const played=replay(review.pv),best=replay(first.pv);
      if(played.moves[0]?.after===move.after)result={played,best};
    } catch { /* Partial or illegal root continuations are not grading evidence. */ }
  }
  rootEvidenceCache.set(move,{before,after,signature,result});
  return result;
}

const rankingEvidenceCache=new WeakMap();
function confirmedTopCandidate(before,after,move,signature) {
  const cached=rankingEvidenceCache.get(move);
  if(cached?.before===before && cached.after===after && cached.signature===signature)return cached.result;
  const record=after?.moveReview?.rankingReview;
  let result=false;
  if(record?.status==='complete' && hasRankingReview(before,after,move)) {
    const confirmation=record.result,actual=confirmation.lines.find(line=>line.pv[0]===uciMove(move));
    result=!!actual && (confirmation.bestmove===uciMove(move) || sameScore(actual.score,confirmation.score));
  }
  rankingEvidenceCache.set(move,{before,after,signature,result});
  return result;
}

function verifiedTopCandidate(before, move, after, signature=gradingEvidenceSignature(before,after,move)) {
  if (before.bestmove===uciMove(move)) return true;
  // An actual finish requires no search. A depth-zero terminal review
  // may be the third (or later) mate and absent from the MultiPV list.
  if (move?.san?.endsWith('#') && legalMoveRecord(move)?.san.endsWith('#'))return true;
  // Expected points saturate in won/lost positions. Only an actual equal root
  // score at the same completed depth establishes a second best move.
  if (!before.multipvComplete || !Number.isFinite(before.depth) || before.depth<1) return false;
  const first=before.lines?.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove && line.depth===before.depth);
  if (!first || !sameScore(first.score,before.score)) return false;
  if (before.lines.some(line=>line.depth===before.depth && line.pv?.[0]===uciMove(move) && sameScore(line.score,first.score))) return true;
  // A separate played-only score cannot establish a centipawn tie or a new
  // best move. Only a bound, complete unrestricted search can confirm either.
  if(confirmedTopCandidate(before,after,move,signature))return true;
  // A third (or later) tied move can be absent from the overview's MultiPV.
  // Reuse its bound, equally deep root search only after checking the entire
  // recorded continuation. The separate child-position score is not evidence.
  const review=after?.moveReview;
  if (!hasMoveReview(before,after,move) || review.score.type!=='mate' || review.depth!==before.depth || !sameScore(review.score,before.score))return false;
  const evidence=rootEvidence(before,after,move,signature),played=evidence?.played;
  // A mate equality uses a completed mating line, not a truncated prefix
  // whose nominal distance has not yet been demonstrated on the board.
  return !!played && played.final.isCheckmate() && played.final.turn()!==review.score.winner
    && played.moves.filter(step=>step.color===review.score.winner).length===Math.abs(review.score.value);
}

function earlierExchangeCapturer(moves,end,capture) {
  let square=capturedSquare(capture),type=capture.captured;
  for(let index=end-1;index>=0;index--) {
    const step=moves[index];
    if(step.color===capture.color || step.to!==square || (step.promotion||step.piece)!==type)continue;
    if(step.captured)return true;
    square=step.from;type=step.piece;
  }
  return false;
}

const materialValue=(fen,color)=>new Chess(fen).board().flat().filter(Boolean)
  .reduce((sum,piece)=>sum+values[piece.type]*(piece.color===color?1:-1),0);
function nearbyExchangeLoss(move,line,majorOnly=false) {
  const moves=line.moves,initial=materialValue(move.before,move.color),snapshots=[];
  // A shared six-ply starting window makes the alternatives comparable.
  // Finish the capture, promotion, check reply and delayed recapture rather
  // than taking material from arbitrary remote PV endpoints.
  for(let index=0;index<Math.min(6,moves.length);index++) {
    if(!moves[index].captured && !moves[index].promotion)continue;
    let end=index+1;
    while(end<moves.length && (moves[end-1].san.endsWith('+')
      || (moves[end-1].captured||moves[end-1].promotion) && (moves[end].captured||moves[end].promotion||moves[end].san.endsWith('+'))
      || moves[end].captured && earlierExchangeCapturer(moves,end,moves[end])))end++;
    if(end>12)continue;
    const last=moves[end-1],position=new Chess(last.after);
    if(end===moves.length && !position.isGameOver() && (position.isCheck() || position.moves({verbose:true}).some(reply=>reply.captured
      && (last.captured && capturedSquare(reply)===last.to || earlierExchangeCapturer(moves,end,reply)))))continue;
    snapshots.push({start:index+1,end,loss:initial-materialValue(last.after,move.color),
      majorLost:moves.slice(index,end).some(step=>step.color!==move.color && ['r','q'].includes(step.captured))});
  }
  // A later pawn-only window can have a larger cumulative deficit without
  // containing the earlier major-piece capture. It must not mask the actual
  // major-loss window when that is the event being assessed.
  return snapshots.filter(snapshot=>!majorOnly || snapshot.majorLost)
    .sort((a,b)=>b.loss-a.loss || a.end-b.end)[0]||{start:0,end:0,loss:0,majorLost:false};
}

function materialLossScope(before,review,move) {
  if(!before?.score || !review?.score || !['cp','mate'].includes(before.score.type)
    || !['cp','mate'].includes(review.score.type))return null;
  const points=expectedPoints(before.score,move.color),next=expectedPoints(review.score,move.color);
  const cpSaturation=before.score.type==='cp' && review.score.type==='cp'
    && (points<=.15 || points>=.85) && next<points
    && scoreValue(before.score,move.color)-scoreValue(review.score,move.color)>=50;
  const losingMate=before.score.type==='mate' && review.score.type==='mate'
    && ['w','b'].includes(review.score.winner) && review.score.winner!==move.color
    && before.score.winner===review.score.winner;
  return cpSaturation || losingMate ? {points,cpSaturation,losingMate}:null;
}

function saturatedTacticalLoss(before,after,move,signature,moves,moveIndex) {
  const review=after.moveReview,scope=materialLossScope(before,review,move);
  if(!scope)return null;
  const {points,cpSaturation}=scope;
  const evidence=rootEvidence(before,after,move,signature);
  if(!evidence || cpSaturation && (evidence.played.final.isCheckmate() || evidence.best.final.isCheckmate()))return null;
  // Matching mate signs alone do not establish a branch: require the full
  // completed lines to reach that winner's mate at the reported distance.
  // The bounded material helper then replays both from the actual history.
  if(scope.losingMate) {
    const winner=review.score.winner;
    const child=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
      && line.pv?.[0]===after.bestmove && sameScore(line.score,after.score));
    if(!after.multipvComplete || after.configKey!==before.configKey || !Number.isInteger(after.depth)
      || after.depth<before.depth || !child || after.score.type!=='mate' || after.score.winner!==winner
      || !provesMate(playedMateBranch(new Chess(move.before),review.pv),review.score,winner)
      || !provesMate(playedMateBranch(new Chess(move.before),evidence.best.moves.map(uciMove)),before.score,winner)
      || !provesMate(playedMateBranch(new Chess(move.after),child.pv),after.score,winner))return null;
  }
  const played=nearbyExchangeLoss(move,evidence.played,true),best=nearbyExchangeLoss(move,evidence.best);
  const bestLoss=Math.max(0,best.loss),additional=played.loss-bestLoss;
  // No near exchange in the best line is absent evidence, not a proved zero
  // against a delayed loss. Keep the clear exception of a major piece taken
  // on the opponent's very next move, with its exchange already settled.
  // Capturing a pawn first must not hide an immediate queen/rook loss merely
  // because that same exchange starts at ply one. For this added case, defer
  // when the complete legal line contains a promotion as possible compensation.
  const immediateMajor=evidence.played.moves[1]?.color!==move.color
    && ['r','q'].includes(evidence.played.moves[1]?.captured);
  const capturedThenLost=played.start===1 && move.captured
    && !evidence.played.moves.some(step=>step.color===move.color && step.promotion);
  const immediateException=immediateMajor && (played.start===2 || capturedThenLost);
  // Four points is a rook given for a pawn. Smaller differences can reflect
  // deliberate exchanges and promotion timing; do not promote them to errors.
  if(cpSaturation && (best.start!==0 || immediateException) && played.majorLost && additional>=4)
    return {version:1,additional,played:{start:played.start,end:played.end,loss:played.loss},
      best:{start:best.start,end:best.end,loss:bestLoss},nearPlies:6,maxPlies:12};
  // A material concession in an already winning position can be a sound
  // simplification. The new minor-piece certificate only repairs saturation
  // on the losing side; the existing major-piece rule above is unchanged.
  if(points>.15)return null;
  const ordinaryPlayed=nearbyExchangeLoss(move,evidence.played);
  if(ordinaryPlayed.loss-bestLoss<3 || !Array.isArray(moves) || !Number.isInteger(moveIndex)
    || moveIndex<0 || moveIndex>=moves.length || moveIndex>512)return null;
  const root=reviewProofRoot(move,moves,moveIndex);
  return root&&certifiedTacticalLoss({root,move,bestUci:before.bestmove,
    playedPv:evidence.played.moves.map(uciMove),bestPv:evidence.best.moves.map(uciMove),
    playedSnapshot:ordinaryPlayed,bestSnapshot:best,minimum:3,allowLosingMates:scope.losingMate});
}

function reviewProofRoot(move,moves,moveIndex) {
  if (!Array.isArray(moves) || !Number.isInteger(moveIndex) || moveIndex<0 || moveIndex>=moves.length || moveIndex>512) return null;
  try {
    if(moves[moveIndex]?.before!==move.before || moves[moveIndex]?.after!==move.after
      || uciMove(moves[moveIndex])!==uciMove(move))return null;
    const root=validateAnalysisPosition(moves[0]?.before||move.before);
    for(const step of moves.slice(0,moveIndex)) {
      if(root.isGameOver() || root.fen()!==step.before || root.move(uciMove(step)).after!==step.after)return null;
    }
    return root.fen()===move.before && !root.isGameOver()?root:null;
  } catch {return null;}
}

function directRecapture(move, previousMove) {
  return !!(previousMove && previousMove.color!==move.color && previousMove.after===move.before
    && previousMove.captured && move.captured && !move.promotion
    && previousMove.to===move.to && move.captured===(previousMove.promotion||previousMove.piece));
}

const legalRecordCache=new WeakMap();
function legalMoveRecord(move) {
  if (!move?.before || !move.after) return null;
  const signature=[move.before,move.after,uciMove(move),move.color,move.piece,move.captured,move.promotion].join('|');
  const cached=legalRecordCache.get(move);
  if (cached?.signature===signature) return cached.result;
  let result=null;
  try {
    const chess=validateAnalysisPosition(move.before),beforeCheck=chess.isCheck();
    const pieces=()=>new Map(chess.board().flat().filter(Boolean).map(piece=>[piece.square,piece]));
    const beforePieces=pieces(),played=chess.move(uciMove(move));
    if (played.after===move.after && played.color===move.color && played.piece===move.piece
      && (played.captured||null)===(move.captured||null) && (played.promotion||null)===(move.promotion||null)) {
      result={...played,beforeCheck,beforePieces,afterPieces:pieces()};
    }
  } catch { /* Incomplete or illegal records cannot prove a recapture. */ }
  legalRecordCache.set(move,{signature,result});
  return result;
}

function delayedRecapture(move, moves, moveIndex) {
  if (!move?.captured || move.promotion || !Array.isArray(moves) || !Number.isInteger(moveIndex)
    || moveIndex<1 || moveIndex>=moves.length) return false;
  const current=moves[moveIndex];
  if (current?.before!==move.before || current.after!==move.after || uciMove(current)!==uciMove(move)) return false;
  const actual=legalMoveRecord(current);
  if (!actual || actual.color!==move.color || actual.piece!==move.piece || actual.captured!==move.captured) return false;
  const target=capturedSquare(actual),opponent=move.color==='w'?'b':'w';
  let boundary=move.before;
  for (let index=moveIndex-1;index>=0;index-=2) {
    const reply=moves[index];
    if (reply?.color!==opponent || reply.after!==boundary) return false;
    const actualReply=legalMoveRecord(reply);
    if (!actualReply) return false;
    if (reply.captured && reply.to===target && (reply.promotion||reply.piece)===actual.captured) return true;
    const middle=moves[index-1];
    if (middle?.color!==move.color || middle.after!==reply.before) return false;
    const actualMiddle=legalMoveRecord(middle);
    if (!actualMiddle) return false;
    // Only a checking intermezzo and its legal reply can delay the recapture.
    // A quiet move starts a separate decision, regardless of elapsed moves.
    if (!actualReply.beforeCheck) return false;
    for (const step of [actualMiddle,actualReply]) {
      if (step.from===target || step.to===target) return false;
      for (const board of [step.beforePieces,step.afterPieces]) {
        const piece=board.get(target);
        if (piece?.color!==opponent || piece.type!==actual.captured) return false;
      }
    }
    boundary=middle.before;
  }
  return false;
}

export function isRecapture(move, {previousMove,moves,moveIndex} = {}) {
  return directRecapture(move,previousMove) || delayedRecapture(move,moves,moveIndex);
}

function onlyLegalMove(move) {
  if (!move.before) return false;
  try { return new Chess(move.before).moves().length===1; }
  catch { return false; }
}

const mateMissCache=new WeakMap();
function missesMateInOne(move) {
  if (!move?.before || !move.after) return false;
  const signature=[move.before,move.after,uciMove(move),move.color,move.piece,move.captured,move.promotion].join('|');
  const cached=mateMissCache.get(move);
  if (cached?.signature===signature) return cached.result;
  let result=false;
  const actual=legalMoveRecord(move);
  if (actual && !actual.san.endsWith('#')) {
    try {
      const chess=new Chess(actual.before);
      result=!chess.isGameOver() && chess.moves().some(san=>san.endsWith('#'));
    } catch { /* An invalid board cannot prove a missed mating move. */ }
  }
  mateMissCache.set(move,{signature,result});
  return result;
}

const forcingMateCache=new WeakMap();
function verifiedForcingMateContinuation(before,after,move,moves,moveIndex,signature) {
  const review=after?.moveReview,winner=move?.color,sign=winner==='w'?1:-1;
  // Only a next-turn finish is exempt. A longer checking sequence, a quiet
  // move, or a selected mating line among multiple replies is still a miss.
  if(before?.score?.type!=='mate' || before.score.winner!==winner || before.score.value!==sign
    || !before.multipvComplete || !Number.isInteger(before.depth) || before.depth<1
    || typeof before.configKey!=='string' || !before.configKey
    || !hasMoveReview(before,after,move) || review.depth!==before.depth
    || !['candidate','search'].includes(review.source) || review.score.type!=='mate'
    || review.score.winner!==winner || review.score.value!==sign*2 || review.pv.length!==3
    || !Array.isArray(moves) || !Number.isInteger(moveIndex) || moveIndex<0 || moveIndex>=moves.length)return false;
  const first=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && line.pv?.[0]===before.bestmove && sameScore(line.score,before.score));
  if(!first || first.pv.length!==1 || !legalMoveRecord(move))return false;
  const historySignature=JSON.stringify(moves.slice(0,moveIndex+1).map(step=>
    [step?.before,step?.after,step?.from,step?.to,step?.promotion]));
  const cached=forcingMateCache.get(move);
  if(cached?.before===before && cached.after===after && cached.moves===moves && cached.moveIndex===moveIndex
    && cached.signature===signature && cached.historySignature===historySignature)return cached.result;
  const result=(()=>{
    try {
      const current=moves[moveIndex];
      if(current?.before!==move.before || current.after!==move.after || uciMove(current)!==uciMove(move))return false;
      const chess=validateAnalysisPosition(moves[0]?.before||move.before);
      for(const step of moves.slice(0,moveIndex)) {
        if(chess.isGameOver() || chess.fen()!==step.before)return false;
        if(chess.move(uciMove(step)).after!==step.after)return false;
      }
      if(chess.fen()!==move.before || chess.isGameOver())return false;
      // Full history is retained for both alternatives, so a repetition or
      // fifty-move draw cannot be mistaken for an inevitable finish.
      chess.move(before.bestmove);
      if(!chess.isCheckmate() || chess.turn()===winner)return false;
      chess.undo();
      let ownMoves=0;
      for(const [index,uci] of review.pv.entries()) {
        if(chess.isGameOver())return false;
        const turn=chess.turn();
        if(turn!==winner) {
          const replies=chess.moves({verbose:true});
          if(replies.length!==1 || uciMove(replies[0])!==uci)return false;
        }
        const played=chess.move(uci);
        if(index===0 && played.after!==move.after)return false;
        if(turn===winner) {
          ownMoves++;
          if(!chess.isCheck())return false;
        }
      }
      return chess.isCheckmate() && chess.turn()!==winner && ownMoves===Math.abs(review.score.value);
    } catch { return false; }
  })();
  forcingMateCache.set(move,{before,after,moves,moveIndex,signature,historySignature,result});
  return result;
}

function missedOpportunity(before, move, previous, previousMove, previousGrade) {
  if (!previousMove || previousMove.color===move.color || previousMove.after!==move.before
    || !hasMoveReview(previous,before,previousMove)) return false;
  const opponent=previousMove.color, assessed=assessedMoveResult(previous,before,previousMove);
  const opponentLoss=verifiedTopCandidate(previous,previousMove,before) ? 0
    : Math.max(0,expectedPoints(previous.score,opponent)-expectedPoints(assessed.score,opponent));
  // A clear opponent error can offer a win, a tactic, or a defensive recovery.
  // A specific missed plan only describes the previous player's window.
  // Assess a fresh opportunity on the current board before extending it.
  return opponentLoss>=0.10 || opponentLoss>=0.05 && (previousGrade?.key==='miss' && !previousGrade.evidence
    || previousGrade?.evidence?.kind==='loses-further-ground');
}

function freePawnOpportunity(before,after,move,moves,moveIndex) {
  const review=after?.moveReview,sign=move.color==='w'?1:-1,actual=legalMoveRecord(move);
  if(move.captured || move.promotion || before.score.type!=='cp' || review?.score?.type!=='cp'
    || before.score.value*sign<0 || review.score.value*sign>=0 || !hasMoveReview(before,after,move)
    || !before.multipvComplete || !Number.isInteger(before.depth) || before.depth<1 || review.depth!==before.depth
    || !['candidate','search'].includes(review.source) || !actual || /[+#]$/.test(actual.san)
    || !Array.isArray(moves) || !Number.isInteger(moveIndex) || moveIndex<0 || moveIndex>=moves.length
    || moveIndex>512 || moves[moveIndex]?.before!==move.before || moves[moveIndex]?.after!==move.after
    || uciMove(moves[moveIndex])!==uciMove(move))return null;
  const first=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && line.pv?.[0]===before.bestmove && sameScore(line.score,before.score));
  if(!first || first.pv.length<6 || review.pv?.length<6 || first.pv.length>64 || review.pv.length>64)return null;
  try {
    const root=validateAnalysisPosition(moves[0]?.before||move.before);
    for(const step of moves.slice(0,moveIndex)) {
      if(root.isGameOver() || root.fen()!==step.before || root.move(uciMove(step)).after!==step.after)return null;
    }
    if(root.isGameOver() || root.fen()!==move.before)return null;
    const initial=materialValue(root.fen(),move.color),best=root.move(before.bestmove);
    // This is a concrete capture opportunity, not a claim that every later
    // defense loses a pawn. A legal immediate recapture rejects "free".
    if(best.captured!=='p' || best.promotion || best.flags.includes('e') || root.isGameOver()
      || root.moves({verbose:true}).some(reply=>reply.captured && reply.to===best.to))return null;
    root.undo();
    const replay=pv=>{
      const gains=[];
      for(const uci of pv) {
        if(root.isGameOver())throw Error('A terminal line cannot prove a capture opportunity.');
        const step=root.move(uci);
        if(uciMove(step)!==uci || step.promotion || step.flags.includes('e'))throw Error('Unsupported capture continuation.');
        gains.push(materialValue(root.fen(),move.color)-initial);
      }
      for(const _ of gains)root.undo();
      return gains;
    };
    const bestGains=replay(first.pv),playedGains=replay(review.pv);
    // Both the recorded six-ply example and the full recorded endpoint must
    // retain the difference; a transient capture or equal compensation is
    // insufficient to relabel an ordinary positional mistake.
    if(bestGains[5]<1 || playedGains[5]>=1 || bestGains.at(-1)<1 || playedGains.at(-1)>=1
      || bestGains.at(-1)-playedGains.at(-1)<1)return null;
    return {version:1,kind:'missed-free-pawn',fen:move.before,uci:uciMove(move),configKey:before.configKey,
      beforeDepth:before.depth,first:before.bestmove,square:best.to,
      best:{samplePlies:6,gain:bestGains[5],finalGain:bestGains.at(-1)},
      played:{samplePlies:6,gain:playedGains[5],finalGain:playedGains.at(-1)}};
  } catch {return null;}
}

function verifiedChildPoints(before,after,move) {
  // Keep the original root score. Use the independent child search as a
  // second opinion only when its completed line belongs to the played board.
  if(!hasMoveReview(before,after,move) || !after.multipvComplete || after.configKey!==before.configKey
    || !Number.isInteger(after.depth) || after.depth<before.depth
    || !['cp','mate'].includes(after.score?.type) || !Number.isFinite(after.score.value))return null;
  const first=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
    && line.pv?.[0]===after.bestmove && sameScore(line.score,after.score));
  if(!first?.pv?.length || !legalMoveRecord(move))return null;
  try {
    const chess=validateAnalysisPosition(move.after),steps=[];
    for(const uci of first.pv) {
      if(chess.isGameOver())return null;
      steps.push(chess.move(uci));
    }
    if(after.score.type==='mate') {
      const winner=after.score.winner||(after.score.value>0?'w':'b');
      if(!chess.isCheckmate() || chess.turn()===winner
        || steps.filter(step=>step.color===winner).length!==Math.abs(after.score.value))return null;
    }
    return expectedPoints(after.score,move.color);
  } catch { return null; }
}

// Some ECO lines illustrate mistakes. Require two completed assessments
// and keep the primary opening guide independent of this broader index.
function supplementalBookMove(before,after,move) {
  if (!move.after || move.promotion || before.drawClaim || after.drawClaim || !before.multipvComplete
    || !Number.isInteger(before.depth) || before.depth<12 || before.depth!==after.moveReview?.depth) return false;
  const theory=additionalTheory[openingPositionKey(move.after)],review=after.moveReview;
  if (!theory || ![before,review,after].every(r=>r.score?.type==='cp' && Number.isFinite(r.score.value))
    || !hasMoveReview(before,after,move) || !rankingPv(move.before,review.pv)) return false;
  const first=before.lines?.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  if (!first || !rankingPv(move.before,first.pv)) return false;
  // A different move order can reach the same position. Require the
  // actual move to be independently present in the unrestricted search.
  if (!theory.includes(review.uci) && !before.lines.some(l=>[1,2].includes(l.multipv)
    && l.depth===before.depth && l.pv?.[0]===review.uci && sameScore(l.score,review.score)
    && rankingPv(move.before,l.pv))) return false;
  const child=verifiedChildPoints(before,after,move);
  return child!==null && expectedPoints(before.score,move.color)
    -Math.min(child,expectedPoints(review.score,move.color))<0.05;
}

// Enable capture verification for a fresh checking offer close to equality.
// Small differences around 0.00 must be supported by two completed searches.
export function nearEqualCheckingOffer(before,after,move) {
  if(before?.searchMode!=='depth' || after?.searchMode!=='depth' || after.terminal || before.score.type!=='cp'
    || before.bestmove!==uciMove(move) || move.piece==='p' || !move.san?.endsWith('+'))return false;
  const advantage=scoreValue(before.score,move.color);
  if(advantage<-25 || advantage>=0 || !sacrificeEvidence(move))return false;
  const child=verifiedChildPoints(before,after,move);
  return child!==null && child>=expectedPoints({type:'cp',value:-25});
}

export function needsCheckingOfferReview(before,after,move) {
  if(!move || before?.score?.type!=='cp' || scoreValue(before.score,move.color)>=0 || isBookMove(move))return false;
  const saved=after?.moveReview?.sacrificeReview;
  return (!saved || saved.status==='not-eligible' && !saved.nearEqualChecked) && nearEqualCheckingOffer(before,after,move);
}

function exposedCapture(before,move) {
  if (!move.captured || move.promotion || move.san.endsWith('#')) return null;
  const played=legalMoveRecord(move);
  if (!played || played.beforeCheck) return null;
  const position=new Chess(move.after);
  if (position.attackers(move.to,position.turn()).length) return null;
  const first=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && line.pv?.[0]===uciMove(move) && sameScore(line.score,before.score));
  const steps=first&&rankingPv(move.before,first.pv)?.steps;
  if (!steps || steps[0]?.after!==move.after) return null;
  const followIndex=steps.findIndex((step,index)=>index>0 && (step.from===move.to || step.to===move.to));
  const follow=followIndex>0?steps[followIndex]:null;
  const next=followIndex<=4 && follow?.color===move.color && follow.from===move.to
    && values[follow.captured]>values[move.captured]?follow:null;
  return {first,follow:next,followIndex};
}

function decisiveBestMove(before,after,move,second,rootPoints,secondPoints,{recapture,previousMove}) {
  const gap=rootPoints-secondPoints;
  if(gap<0.05 || onlyLegalMove(move))return false;
  if(recapture && (gap<0.20 || rootPoints<0.35 || secondPoints>0.25 || directRecapture(move,previousMove)))return false;
  const childPoints=verifiedChildPoints(before,after,move);
  const review=after.moveReview;
  if (review?.source==='terminal' && move.san.endsWith('#') && new Chess(move.after).isCheckmate())return false;
  if (review?.source==='best' && review.depth===before.depth && hasMoveReview(before,after,move)
    && sameScore(review.score,before.score) && legalMoveRecord(move)) {
    if (move.san.endsWith('#')) return false;
    if (before.score.type==='cp' && second.score.type==='cp') {
      // Following through on an existing fork is distinct from finding
      // the check that created it. The position already contains the fork.
      if (move.piece==='n' && ['q','r'].includes(move.captured) && !checkMove(move)
        && previousMove?.piece==='k' && previousMove.after===move.before && !previousMove.captured
        && legalMoveRecord(previousMove)?.beforeCheck && legalMoveRecord(move)?.beforeCheck===false
        && new Chess(previousMove.before).attackers(previousMove.from,move.color).includes(move.from)
        && captureExchangeGain(new Chess(move.before),uciMove(move))>=2) return false;
      // The best way to convert an already decisive advantage need not be
      // the only winning idea. Do not suppress an actual forced mate.
      if (rootPoints>=0.88 && secondPoints>=0.73 && (childPoints??0)>=0.80) return false;
      if (move.promotion==='q' && !move.captured && rootPoints>=0.80
        && !new Chess(move.after).moves({verbose:true}).some(reply=>reply.to===move.to && reply.captured==='q')) return false;
      if (move.captured && values[move.captured]>=3 && !move.promotion && !recapture) {
        const record=legalMoveRecord(move);
        if (move.piece==='p' && !record.beforeCheck && !checkMove(move)
          && captureExchangeGain(new Chess(move.before),uciMove(move))>=2) return false;
        if (rootPoints>=0.70 && values[move.captured]>values[move.piece]
          && !record.beforeCheck && !checkMove(move)
          && captureExchangeGain(new Chess(move.before),uciMove(move))>=3) return false;
        if (record.beforeCheck && rootPoints>=0.80 && !new Chess(move.after).isAttacked(move.to,move.color==='w'?'b':'w')) return false;
      }
    }
  }
  if (before.score.type==='cp' && second.score.type==='cp' && rootPoints<=0.35 && (childPoints??rootPoints)<=0.35) return false;
  // Taking an exposed piece alone doesn't establish a difficult choice.
  // In a combination, the capture can be the first move towards a larger gain.
  const capture=!recapture && (childPoints!==null || hasMoveReview(before,after,move) && values[move.captured]>=3)
    ?exposedCapture(before,move):null;
  if (capture && !capture.follow) return false;
  if(recapture)return childPoints!==null && childPoints-secondPoints>=0.20;
  if(gap>=0.10)return childPoints===null || rootPoints-childPoints<0.02
    || rootPoints-childPoints<0.04 && childPoints-secondPoints>=0.08;
  if(before.searchMode!=='depth' || after.searchMode!=='depth' || childPoints===null || !rankingPv(move.before,second.pv))return false;
  if(gap>=0.08 && rootPoints-childPoints<0.02 && childPoints-secondPoints>=0.07)return true;
  if(isBookMove(move) || before.score.type!=='cp' || after.score.type!=='cp' || second.score.type!=='cp')return false;
  const keptPoints=Math.min(rootPoints,childPoints);
  const heldBalance=keptPoints>=0.46 && secondPoints<=0.43;
  const heldAdvantage=keptPoints>=0.56 && secondPoints<=0.53;
  if(keptPoints-secondPoints>=0.045 && (heldBalance || heldAdvantage))return true;
  // When the child sees beyond the root's horizon, both searches must see
  // the same defense. A large gain from a different reply can be search noise.
  const reply=before.lines[0]?.pv?.[1];
  return !!reply && reply===after.bestmove && childPoints>=0.85 && childPoints-rootPoints>=0.12
    && rootPoints>=0.60 && secondPoints<=0.65;
}

function confirmedMissLoss(before,after,move,loss,rootPoints) {
  if(loss>=0.05)return true;
  if(loss<0.02 || before.score.type!=='cp' || after.score?.type!=='cp' || after.moveReview?.score?.type!=='cp')return false;
  const childPoints=verifiedChildPoints(before,after,move);
  return childPoints!==null && rootPoints-childPoints>=0.07;
}

// When the opponent was already losing, their imprecise move may create a
// concrete opportunity without crossing the normal mistake boundary. Do not
// inherit their label. Require their played line and the fresh position to
// point to the same checking idea and its payoff on the board.
function missedCheckingOpportunity(before,after,move,key,signature,previous,previousMove) {
  const prior=before.moveReview,played=after.moveReview;
  if (!['blunder','miss'].includes(key) || !previousMove || previousMove.after!==move.before
    || !hasMoveReview(previous,before,previousMove) || previous.configKey!==before.configKey
    || previous.depth!==before.depth || before.depth<14 || prior.depth!==before.depth
    || prior.pv[1]!==before.bestmove || ![previous,before,played,after].every(line=>line?.score?.type==='cp')
    || lineScore(before,move.color)<200 || lineScore(played,move.color)>100 || lineScore(after,move.color)>100
    || !hasMoveReview(before,after,move) || verifiedTopCandidate(previous,previousMove,before)) return null;
  const opening=expectedPoints(prior.score,move.color)-expectedPoints(previous.score,move.color);
  if (opening<0.05 || opening>=0.10 || verifiedChildPoints(before,after,move)===null) return null;
  const proof=rootEvidence(before,after,move,signature),parent=rootEvidence(previous,before,previousMove);
  if (!proof || !parent || !checkMove(proof.best.moves[0])) return null;
  const line=proof.best.moves,earlier=parent.played.moves.slice(1),actual=proof.played.moves.slice(1);
  if (prior.score.type==='mate' && (prior.score.winner!==move.color || !parent.played.final.isCheckmate()
    || parent.played.final.turn()===move.color || earlier.filter(m=>m.color===move.color).length!==Math.abs(prior.score.value))) return null;
  const alternative=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
  const outcome=Math.min(5,line.length,earlier.length);
  if (outcome<3 || actual.length<3) return null;
  const materialEnd=[4,2,0].find(i=>i<outcome && line[i].captured && !line[i].promotion
    && line[i].captured===earlier[i].captured && uciMove(line[i])===uciMove(earlier[i])
    && line.slice(0,i+1).every((m,j)=>uciMove(m)===uciMove(earlier[j]) && (j===i || j%2===1 || checkMove(m)))
    && materialValue(line[i].after,move.color)>materialValue(move.before,move.color));
  const names={p:'폰을',n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'};
  let reason,alternativeEnd;
  if (materialEnd!==undefined) {
    const take=line[materialEnd],target=names[take.captured];
    if (materialEnd===0) {
      const position=new Chess(take.after);
      if (position.moves({verbose:true}).some(m=>m.captured && m.to===take.to))return null;
      reason=`${take.san}로 ${take.to}의 ${target} 잡으면서 체크할 기회를 놓쳤습니다. 상대는 그 자리에서 바로 되잡을 수 없습니다.`;
    } else {
      const sequence=line.slice(1,materialEnd).map(m=>m.san).join(' ');
      const discovered=materialEnd===2 && take.from!==line[0].to && ['r','q','b'].includes(take.piece)
        && !new Chess(move.before).attackers(take.to,move.color).includes(take.from)
        && new Chess(line[0].after).attackers(take.to,move.color).includes(take.from);
      reason=discovered
        ? `${line[0].san}로 체크하며 ${line[0].from} 칸을 비우면 ${take.from}에서 ${take.to}까지 공격길이 열립니다. ${sequence} 뒤 ${take.san}로 ${target} 잡을 기회를 놓쳤습니다.`
        : `${line[0].san}로 먼저 체크할 기회를 놓쳤습니다. 예상 수순에서는 ${sequence} 뒤 ${take.san}로 ${take.to}의 ${target} 잡을 수 있었습니다.`;
    }
    const reply=actual[0];
    if (reply.captured && reply.to===move.to && reply.captured===move.piece)
      reason+=` 실전 수에는 상대가 ${reply.san}로 ${names[reply.captured]} 잡을 수 있습니다.`;
    else if (!reply.captured && take.captured==='p' && reply.from===take.to)
      reason+=` 실전 수에는 그 폰이 ${reply.to}까지 전진할 수 있습니다.`;
    alternativeEnd=Math.min(5,line.length);
    if (line[alternativeEnd]?.captured && line[alternativeEnd].to===line[alternativeEnd-1].to)alternativeEnd++;
  } else {
    const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove);
    if (outcome<5 || ![0,2,4].every(i=>checkMove(line[i]) && uciMove(line[i])===uciMove(earlier[i]))
      || !checkMove(actual[0]) || !(values[actual[2].captured]>=3)
      || !actual.slice(0,3).every((m,i)=>uciMove(m)===child.pv[i]))return null;
    reason=`${line[0].san}로 먼저 체크하면 ${line[1].san}에 ${line[2].san}로 공격을 이어갈 수 있었습니다. 실전 수에는 상대가 ${actual[0].san}로 먼저 체크하고 ${actual[1].san} 뒤 ${actual[2].san}로 ${names[actual[2].captured]} 잡을 수 있습니다.`;
    alternativeEnd=5;
  }
  return contextDecision('missed-checking-chance','miss',reason,{afterMoveEnd:3,alternativeEnd},played,alternative);
}

function confirmedBoundaryGrade(key,before,after,move,loss,rootPoints,playedPoints) {
  if(before.score.type!=='cp' || after.score?.type!=='cp' || after.moveReview?.score?.type!=='cp')return key;
  const lostEquality=key==='inaccuracy' && loss>=0.075 && rootPoints>=0.50 && playedPoints<=0.43;
  const borderlineBlunder=key==='blunder' && loss<0.225;
  const lostClearEdge=key==='mistake' && loss>=0.175 && rootPoints>=0.70 && playedPoints<=0.55;
  if(!lostEquality && !borderlineBlunder && !lostClearEdge)return key;
  const childPoints=verifiedChildPoints(before,after,move);
  if(childPoints===null)return key;
  if(lostEquality && childPoints<=0.43)return 'mistake';
  const childLoss=rootPoints-childPoints;
  if(borderlineBlunder && childLoss>=0.15 && childLoss<0.20)return 'mistake';
  if(lostClearEdge && childPoints<=0.55 && childLoss>=0.175)return 'blunder';
  return key;
}

const checkMove=move=>move?.san?.endsWith('+');
const lineScore=(line,color)=>scoreValue(line.score,color);
const boardSide=color=>color==='w'?'백':'흑';
const otherSide=color=>color==='w'?'흑':'백';

export function contextualReviewPlan(before,after,move) {
  if (before?.searchMode!=='depth' || !before.multipvComplete || !Array.isArray(before.lines)
    || !Number.isInteger(before.depth) || before.depth<12 || before.depth>22
    || before.drawClaim || after?.drawClaim || after?.terminal || !hasMoveReview(before,after,move)) return null;
  const actual=after.moveReview;
  if (actual.depth!==before.depth || before.score.type!=='cp' || actual.score.type!=='cp'
    || Math.max(0,expectedPoints(before.score,move.color)-expectedPoints(actual.score,move.color))>=0.10) return null;
  const defense=move.piece==='p' && !move.captured && legalMoveRecord(move)?.beforeCheck===true;
  const offer=actual.sacrificeReview?.status==='verified';
  const mayNeedChoice=before.depth<20 && actual.source==='best' && !isBookMove(move)
    && (move.piece==='q' || move.piece==='r') && !move.captured && !checkMove(move);
  if (!checkMove(move) && !defense && !offer && !mayNeedChoice) return null;
  const candidates=before.lines.filter(line=>line.depth===before.depth && line.pv?.length && line.score?.type==='cp').slice(0,3);
  if (candidates.length<2) return null;
  const played=rankingPv(move.before,actual.pv)?.steps;
  if (!played) return null;
  const otherLines=candidates.filter(line=>line.pv[0]!==actual.uci)
    .map(line=>rankingPv(move.before,line.pv)?.steps).filter(Boolean);
  const board=new Chess(move.before);
  let kind, roots, depth=Math.min(22,before.depth+6);
  if (defense && tempoBlock(played[0])) {
    roots=board.moves({verbose:true}).map(uciMove);
    if (roots.length<2 || roots.length>8) return null;
    kind='countercheck-defense';
  } else if (move.piece==='q' && checkMove(move) && otherLines.some(line=>!checkMove(line[0]))
    && new Chess(move.after).moves({verbose:true}).some(tempoBlock)) {
    kind='check-allows-counterplay';
    if (board.board().flat().filter(Boolean).length<=12
      && otherLines.some(line=>line[0].piece==='b' && !line[0].captured && !checkMove(line[0]))) depth=23;
  } else if (checkMove(move) && otherLines.some(line=>preservesQueenChecks(played,line))) {
    kind='keeps-queen-checks';
  } else if (checkMove(move) && otherLines.some(line=>capturesSecondQueen(move,played,line))) {
    kind='missed-capture-order';
  } else if (checkMove(move) && otherLines.some(line=>openingPawnExchange(played,line))) {
    kind='check-instead-of-pawn-break';
  } else if (offer && refutedOffer(move,reviewedSacrificeEvidence(before,after,move),actual.pv[1])) {
    kind='queen-tempo';
  } else if (mayNeedChoice) {
    const second=candidates.find(line=>line.pv[0]!==actual.uci);
    if (!second) return null;
    const advantage=expectedPoints(actual.score,move.color)-expectedPoints(second.score,move.color);
    const alternative=otherLines.find(line=>uciMove(line[0])===second.pv[0]);
    if (advantage>0 && advantage<0.035 && alternative && Math.abs(actual.score.value)<200
      && criticalMovePurpose(played[0],played,alternative)) {
      kind='critical-choice';
      roots=[actual.uci,second.pv[0]];
      depth=20;
    }
  }
  if (!kind) return null;
  roots=roots||[...new Set([actual.uci,...candidates.map(line=>line.pv[0])])];
  return {kind,depth,roots};
}

function boundContextReview(before,after,move,plan,context) {
  const record=after.moveReview.contextReview;
  if (record?.version!==1 || record.kind!==plan.kind || record.fen!==move.before || record.uci!==uciMove(move)
    || record.baseDepth!==before.depth || record.depth!==plan.depth || record.configKey!==before.configKey
    || !['complete','unverified'].includes(record.status)
    || !Array.isArray(record.roots) || record.roots.length!==plan.roots.length
    || record.roots.some((root,index)=>root!==plan.roots[index]) || !Array.isArray(record.historyMoves)
    || typeof record.startFen!=='string' || record.historyMoves.length>1000) return null;
  if (typeof context?.history==='function' && !sameRankingHistory(record,context)) return null;
  if (context?.moves!==undefined || context?.moveIndex!==undefined) {
    const {moves,moveIndex}=context;
    if (!Array.isArray(moves) || !Number.isInteger(moveIndex) || moveIndex<0 || moves[moveIndex]?.before!==move.before
      || moves[moveIndex]?.after!==move.after || record.startFen!==(moves[0]?.before||move.before)
      || record.historyMoves.length!==moveIndex || record.historyMoves.some((uci,index)=>!moves[index] || uci!==uciMove(moves[index]))) return null;
  }
  return record;
}

export function needsContextualReview(before,after,move) {
  const plan=contextualReviewPlan(before,after,move);
  return !!plan && !boundContextReview(before,after,move,plan);
}

const contextResultCache=new WeakMap();
function completedContextReview(before,after,move,context,signature) {
  const supplied=after.moveReview?.contextReview;
  if (!supplied) return null;
  const cached=contextResultCache.get(move);
  const plan=cached?.signature===signature?cached.plan:contextualReviewPlan(before,after,move);
  const record=plan&&boundContextReview(before,after,move,plan,context);
  if (!record || record.status!=='complete') return null;
  if (cached?.signature===signature) return cached.review;
  const result=record.result;
  let review=null;
  if (result?.multipvComplete && result.searchMode==='depth' && result.depth===plan.depth
    && Array.isArray(result.lines) && result.lines.length===plan.roots.length && plan.roots.every(root=>result.lines.some(line=>line?.pv?.[0]===root))
    && result.lines.every((line,index)=>line?.multipv===index+1 && line.depth===plan.depth
      && line.score?.type==='cp' && Number.isFinite(line.score.value))
    && result.lines.every((line,index)=>index===0 || lineScore(result.lines[index-1],move.color)>=lineScore(line,move.color))) {
    const root=rankingRoot(record);
    const lines=root?result.lines.map(line=>{
      const steps=[];
      let valid=false;
      try { valid=replayRankingLine(root,line.pv,steps); }
      catch { /* A single illegal branch invalidates the comparison. */ }
      finally { for (const _ of steps) root.undo(); }
      return {...line,steps:valid?steps:null};
    }):[];
    if (lines.length && lines.every(line=>line.steps) && lines[0].pv[0]===result.bestmove && sameScore(lines[0].score,result.score)) {
      review={kind:plan.kind,first:lines[0],played:lines.find(line=>line.pv[0]===record.uci),
        other:lines.find(line=>line.pv[0]!==record.uci),lines};
    }
  }
  contextResultCache.set(move,{signature,plan,review});
  return review;
}

function decisionBranch(line, end, skip=0) {
  const pv=line.pv.slice(skip);
  if (!pv.length || end>pv.length) return null;
  return {pv,score:line.score,depth:line.depth,end};
}

function contextDecision(kind, key, reason, facts, played, alternative) {
  const {afterMoveEnd,alternativeEnd}=facts;
  const response=decisionBranch(played,afterMoveEnd,1);
  const other=decisionBranch(alternative,alternativeEnd);
  return response && other ? {key,reason,evidence:{kind,reason,branches:{response,alternative:other}}} : null;
}

// A hanging piece need not be a fresh sacrifice. If an alternative also
// leaves exactly that capture available and wins comfortably, retain the
// mating trap for playback without awarding a new sacrifice.
function winningCheck(before,after,move,key,sacrifice,second) {
  if(key!=='brilliant' || !second || !sacrifice || !checkMove(move)
    || before.bestmove!==uciMove(move) || before.drawClaim || after.drawClaim
    || !hasMoveReview(before,after,move) || after.moveReview.source!=='best'
    || !['cp','mate'].includes(second.score?.type) || !Number.isFinite(second.score.value)
    || after.moveReview.depth!==before.depth || !sameScore(before.score,after.moveReview.score)
    || expectedPoints(second.score,move.color)<0.95 || materialValue(move.before,move.color)<5
    || verifiedChildPoints(before,after,move)<0.95)return null;
  const {offer,branch}=sacrifice;
  if(offer.square===move.to || !offer.existingLoss || offer.cost>offer.existingLoss
    || branch.pv.length!==2 || branch.pv[0]===after.bestmove)return null;
  const alternative=rankingPv(move.before,second.pv);
  const alt=alternative?.steps[0];
  if(!alt || second.score.type==='mate' && !provesMate(alternative,second.score,move.color)
    || !sacrificeCandidates(alt).some(o=>o.square===offer.square && o.piece===offer.piece
      && o.captures.includes(branch.capture) && o.existingLoss>=o.cost))return null;
  const [take,finish]=rankingPv(move.after,branch.pv)?.steps||[];
  if(!finish?.san.endsWith('#') || take.to!==offer.square || take.captured!==offer.piece)return null;
  const reason=`${move.san}로 체크합니다. 이미 공격받던 ${offer.square}의 ${({n:'나이트를',b:'비숍을',q:'퀸을',r:'룩을'})[offer.piece]||'기물을'} ${take.san}로 잡으면 ${finish.san}로 바로 체크메이트입니다. ${alt.san}로도 큰 우세를 지킬 수 있었습니다.`;
  return {key:'best',reason,evidence:{kind:'winning-check-with-trap',reason,branches:{
    alternative:decisionBranch(second,1),sacrifice:decisionBranch(branch,2)}}};
}

function simpleKingRetreat(before,after,move,second) {
  if(move.piece!=='k' || move.captured || checkMove(move) || !second || !hasMoveReview(before,after,move)
    || !legalMoveRecord(move)?.beforeCheck || before.score.type!=='cp' || !before.configKey
    || !['r','q'].includes(rankingPv(move.before,second.pv)?.steps[0]?.piece)
    || verifiedChildPoints(before,after,move)===null)return false;
  const position=new Chess(move.before);
  const attacks=position.attackers(move.from,move.color==='w'?'b':'w');
  return attacks.length===1 && position.get(attacks[0]).type==='b'
    && position.moves({verbose:true}).filter(m=>m.piece==='k').length===1
    && !new Chess(move.after).attackers(attacks[0],move.color).length;
}

function activeKnightDecision(before,after,move,key,second) {
  const played=after.moveReview;
  if(key!=='best' || move.piece!=='n' || move.captured || !second || move.san?.endsWith('+')
    || !before.configKey || before.drawClaim || after.drawClaim || !hasMoveReview(before,after,move)
    || before.bestmove!==uciMove(move) || played.source!=='best' || played.depth!==before.depth
    || !sameScore(before.score,played.score) || before.depth<12
    || ![before,after,second].every(x=>x.score?.type==='cp' && Number.isFinite(x.score.value))
    || lineScore(before,move.color)<50 || lineScore(before,move.color)>350
    || lineScore(before,move.color)-lineScore(second,move.color)<40
    || verifiedChildPoints(before,after,move)<=expectedPoints(second.score,move.color))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth && sameScore(l.score,before.score));
  if(!first?.pv || first.pv.length!==played.pv.length || !first.pv.every((u,i)=>u===played.pv[i]))return null;
  const actual=rankingPv(move.before,played.pv)?.steps,alternative=rankingPv(move.before,second.pv)?.steps;
  const independent=rankingPv(move.after,after.lines.find(l=>l.multipv===1).pv)?.steps;
  if(!actual || actual[0].after!==move.after || !alternative || !independent)return null;
  const fact=knightCounterattack(actual,alternative,[actual[0],...independent]);
  return fact && contextDecision(fact.kind,fact.key,fact.reason,fact,played,second);
}

// Compare the acceptance, actual move and a distinct root choice.
function comparedOfferDecision(before,after,move,key,proof,second,ordinaryGrade) {
  if (!proof || !second || !['brilliant','best','great'].includes(key))return null;
  const {offer,branch}=proof,actual=after.moveReview,top=before.lines.find(l=>l.multipv===1);
  if (!top || top.depth!==before.depth || top.pv?.[0]!==before.bestmove || !sameScore(top.score,before.score)
    || actual.depth!==before.depth || before.drawClaim || after.drawClaim
    || !['candidate','search','best'].includes(actual.source))return null;
  const alternative=before.bestmove===uciMove(move)?second:top;
  if (![actual,alternative].every(line=>line.score?.type==='cp' && Number.isFinite(line.score.value)
    && line.pv?.length>=2))return null;
  const played=rankingPv(move.before,actual.pv)?.steps,other=rankingPv(move.before,alternative.pv)?.steps;
  if (played?.[0]?.after!==move.after || !other)return null;
  const direct=actual.pv[1]===branch.capture;
  const accepted=direct?played.slice(1):rankingPv(move.after,branch.pv)?.steps;
  if (!accepted || accepted.length<2)return null;
  const [take,reply,next]=accepted,[alt,altTake,altReply]=other;
  if (take.to!==offer.square || take.captured!==offer.piece || take.promotion)return null;
  const result=(kind,reason,end,altEnd,grade,primaryEnd=1)=>{
    const decision=contextDecision(kind,grade||ordinaryGrade(),reason,
      {afterMoveEnd:Math.max(primaryEnd,direct?end:1),alternativeEnd:altEnd},actual,alternative);
    if (decision && !direct)decision.evidence.branches.sacrifice=decisionBranch(branch,end);
    return decision;
  };
  const root=new Chess(move.before),position=new Chess(move.after);
  const checkers=root.isCheck()?root.attackers(root.board().flat().find(p=>p?.type==='k' && p.color===move.color).square,take.color):[];
  const names={p:'폰을',n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'};
  const exposed=names[offer.piece],won=names[reply.captured];
  const alternativeOffers=sacrificeCandidates(alt);
  const shared=alternativeOffers.some(o=>o.square===offer.square && o.piece===offer.piece
    && o.cost>=offer.cost && o.captures.includes(branch.capture));
  // A defender can leave without uncovering a new attack ray. A strong
  // alternative is not a way to avoid the offer if it transposes into it.
  if (key!=='brilliant') {
    if (offer.existingLoss || offer.square===move.to || move.captured || move.promotion
      || !root.attackers(offer.square,move.color).includes(move.from)
      || position.attackers(offer.square,move.color).includes(move.to)
      || !root.attackers(take.to,take.color).includes(take.from)
      || !position.attackers(take.to,take.color).includes(take.from)
      || before.lines.length!==2 || before.bestmove!==uciMove(move)
      || !sameScore(actual.score,top.score) || expectedPoints(actual.score,move.color)<0.5
      || !new Chess(reply.after).attackers(take.to,move.color).includes(reply.to))return null;
    const joined=played.findIndex((s,i)=>i>=3 && i<6 && other[i]
      && openingPositionKey(s.after)===openingPositionKey(other[i].after)
      && other.slice(1,i+1).some(step=>uciMove(step)===uciMove(move)
        && sacrificeCandidates(step).some(o=>o.square===offer.square && o.captures.includes(branch.capture))));
    if (joined<0 || reply.captured || reply.promotion || checkMove(reply))return null;
    const win=accepted.findIndex((step,i)=>i>=3 && i<8 && step.color===move.color
      && step.captured && !step.promotion && values[step.captured]>=values[offer.piece]
      && materialValue(step.after,move.color)>=materialValue(move.before,move.color)
      && captureExchangeGain(new Chess(step.before),uciMove(step))>=values[step.captured]);
    const checks=accepted.slice(2,win).filter(s=>s.color===move.color && checkMove(s));
    if (win<0 || !checks.length)return null;
    const finish=accepted[win],depart=move.flags.includes('k')||move.flags.includes('q')
      ?'캐슬링하면서 킹이':move.from+'의 기물이';
    return result('withdraw-guard-with-counterplay',
      `${depart} 지키던 ${offer.square} ${exposed} 내줍니다. ${take.san}에는 ${reply.san}로 그 ${names[take.piece]} 공격합니다. 이 수순에서는 ${checks.map(s=>s.san).join('와 ')}로 체크한 뒤 ${finish.san}로 ${names[finish.captured]} 잡아 손해를 만회합니다.`,
      win+1,joined+1,'brilliant',joined);
  }

  // A discovered attack with check wins the other target outright. Do not
  // erase a sacrifice whose apparent payoff can itself be recaptured.
  if (direct && offer.square===move.to && checkMove(move) && !move.promotion
    && won && reply.to!==take.to && values[reply.captured]>values[take.captured]
    && ['q','b','r'].includes(reply.piece) && reply.from!==move.to
    && !root.attackers(reply.to,move.color).includes(reply.from)
    && position.attackers(reply.to,move.color).includes(reply.from)
    && captureExchangeGain(new Chess(reply.before),uciMove(reply))===values[reply.captured]) {
    return result('discovered-gain-with-check',
      `${move.san}로 체크하면서 ${move.from} 칸을 비워 ${reply.from}에서 ${reply.to}까지 공격길을 엽니다. ${take.san}로 ${exposed} 잡으면 ${reply.san}로 더 비싼 ${won} 잡습니다.`,2,2);
  }
  if (offer.cost<offer.existingLoss && !move.captured && !move.promotion && !reply.promotion && reply.to===take.to && reply.captured===take.piece && !checkMove(reply)) {
    if (next?.to===reply.to && next.captured===reply.piece && next.captured==='p'
      && altTake?.to===offer.sourceSquare && altTake.captured===offer.piece
      && altReply?.from===alt.to && altReply.captured===take.piece && values[take.piece]===values[offer.piece]
      && materialValue(altReply.after,move.color)===materialValue(move.before,move.color)
      && captureExchangeGain(new Chess(next.before),uciMove(next))>0
      && other[3] && !other[3].captured
      && captureExchangeGain(new Chess(altReply.before),uciMove(altReply))>0) {
      return result('exchange-drops-pawn',
        `${take.san} ${reply.san}로 기물을 교환한 뒤 ${next.san}로 폰까지 잃습니다. 먼저 ${alt.san}로 ${altReply.to}의 ${names[altReply.captured]} 공격하면 ${altTake.san}에 ${altReply.san}로 맞잡는 방법도 있습니다.`,3,4,'good');
    }
    const block=root.isCheck() && !move.captured && move.piece!=='k';
    const action=block?`${move.san}로 체크를 막습니다.`:move.to===offer.square
      ?`${move.san}로 공격받던 ${exposed} 옮깁니다.`:`${move.san}로 ${offer.square}의 ${exposed} 지킵니다.`;
    return result('limits-existing-loss',`${action} ${take.san}에 ${reply.san}로 되잡아 기물 손해를 ${offer.existingLoss}점에서 ${offer.cost}점으로 줄입니다.`,2,2);
  }
  if (shared && offer.cost<offer.existingLoss && checkMove(move) && move.captured
    && altTake && uciMove(altTake)===branch.capture && checkMove(reply) && reply.captured) {
    return result('take-with-check-before-loss',
      `${move.san}로 ${names[move.captured]} 잡으면서 체크합니다. ${alt.san} 뒤에도 가능한 ${take.san}로 상대가 ${exposed} 잡으면 ${reply.san}로 다시 체크할 수 있습니다.`,2,2);
  }
  if (offer.square!==move.to && offer.cost===offer.existingLoss && !checkMove(reply) && !checkMove(move)) {
    if (shared && root.isCheck() && uciMove(altTake)===branch.capture && !move.captured) {
      const checker=checkers.find(s=>position.attackers(s,move.color).includes(move.to));
      const opening=move.piece==='k'?`킹을 ${move.to}로 옮겨 체크를 피합니다.`:
        checker?`${move.san}로 체크를 막으면서 ${checker}의 ${names[root.get(checker).type]} 공격합니다.`:`${move.san}로 체크를 막습니다.`;
      const chase=!reply.captured && new Chess(reply.after).attackers(take.to,move.color).includes(reply.to);
      return result('shared-loss-after-check',
        `${opening} ${alt.san} 뒤에도 ${take.san}로 ${exposed} 잡을 수 있습니다.${chase?` 실전 수에는 ${take.san} 뒤 ${reply.san}로 그 ${names[take.piece]} 노립니다.`:''}`,chase?2:1,2);
    }
    if (altTake.piece===take.piece && altTake.from===take.from && altTake.to!==take.to
      && altTake.captured===take.captured && root.attackers(altTake.to,take.color).includes(take.from)
      && alternativeOffers.some(o=>o.square===altTake.to && o.existingLoss>0)
      && reply.from===move.to && won && reply.to!==take.to && values[reply.captured]>=3
      && !root.attackers(reply.to,move.color).includes(move.from)) {
      return result('counterattack-after-fork',
        `${take.from}의 ${{n:'나이트가',b:'비숍이',r:'룩이',q:'퀸이',p:'폰이',k:'킹이'}[take.piece]} ${take.to}·${altTake.to}의 ${exposed} 동시에 노립니다. ${alt.san}에는 ${altTake.san}로 잡힙니다. ${move.san}로 ${reply.to}의 ${won} 공격하면 ${take.san}에 ${reply.san}로 맞잡을 수 있습니다.`,2,2);
    }
    const delayed=other.slice(1,4).find(s=>s.color===take.color && s.piece===take.piece
      && s.to===take.to && s.captured===take.captured);
    if (shared && delayed && reply.piece==='p' && !reply.captured && !reply.promotion && reply.to[1]===(move.color==='w'?'7':'2')
      && move.piece==='r' && move.to[0]===reply.to[0] && position.attackers(reply.from,move.color).includes(move.to)
      && new Chess(reply.after).attackers(reply.to,move.color).includes(move.to)) {
      return result('rook-behind-advanced-pawn',
        `${move.san}로 폰을 뒤에서 지킵니다. ${take.san}로 ${exposed} 내줘도 ${reply.san}로 전진하면 승격까지 한 칸만 남고, ${move.to}의 룩이 계속 폰을 지킵니다.`,2,other.indexOf(delayed)+1);
    }
  }
  // Converting a large existing material lead by trading off the checking
  // piece or queens, with another clear win available even after a capture.
  if (direct && offer.square===move.to && materialValue(move.before,move.color)>=values.r
    && expectedPoints(alternative.score,move.color)>=0.87 && expectedPoints(actual.score,move.color)>=0.90
    && !checkMove(move) && !alt.promotion && !checkMove(alt)) {
    if (position.attackers(take.from,move.color).includes(move.to) && take.piece==='q' && reply.captured==='q' && reply.piece==='q' && next?.captured==='q'
      && reply.to===take.to && next.to===take.to && materialValue(next.after,move.color)>0) {
      return result('simplify-with-queen-trade',
        `${move.san}로 퀸을 공격합니다. ${take.san} ${reply.san} ${next.san}로 양쪽 퀸이 사라지면 ${exposed} 내주고도 기물 점수에서 앞섭니다.`,3,2);
    }
    if (move.captured && checkers.includes(move.to)
      && materialValue(take.after,move.color)>=values.n && !checkMove(take)) {
      return result('trade-off-checker',
        `${move.san}로 체크를 건 ${names[move.captured]} 잡습니다. ${take.san}로 ${exposed} 내줘도 기물 점수에서 ${materialValue(take.after,move.color)}점 앞섭니다.`,1,2);
    }
  }
  return null;
}

// Read the preceding choice from the actual reviewed board. A high score on
// the current board alone cannot establish that a new opportunity arose.
function priorChoice(previous,before,previousMove,move) {
  const prior=before.moveReview;
  if (!previousMove || previousMove.after!==move.before || previous?.configKey!==before.configKey
    || !previous?.multipvComplete || previous.drawClaim || previous.terminal
    || !hasMoveReview(previous,before,previousMove) || !Number.isInteger(previous.depth)
    || previous.depth<12 || prior.depth<previous.depth-1 || prior.depth>previous.depth
    || !Number.isInteger(prior.depth) || prior.pv.length<2 || !legalMoveRecord(previousMove))return null;
  const first=previous.lines?.find(l=>l.multipv===1 && l.depth===previous.depth
    && l.pv?.[0]===previous.bestmove && sameScore(l.score,previous.score));
  if (!first || !Number.isFinite(first.score.value))return null;
  const selected=previous.lines.find(l=>l.pv?.[0]===prior.uci);
  if (selected ? prior.source!==(selected===first?'best':'candidate')
    || selected.depth!==prior.depth || !sameScore(selected.score,prior.score)
    || selected.pv.length!==prior.pv.length || selected.pv.some((u,i)=>u!==prior.pv[i])
    : prior.source!=='search')return null;
  const main=rankingPv(previousMove.before,first.pv)?.steps;
  const line=first===selected?main:rankingPv(previousMove.before,prior.pv)?.steps;
  if (!main || !line || line[0].after!==move.before)return null;
  return {first,prior,main,line,forecast:prior.pv[1]===uciMove(move),preferred:first===selected};
}

function newMatingAttack(before,after,move,first,second,reply,prior,moves,moveIndex) {
  const side=move.color,n=Math.abs(first.score.value);
  if (!prior.forecast || prior.preferred || prior.prior.depth!==prior.first.depth
    || !sameScore(prior.prior.score,first.score) || prior.first.score.type!=='cp'
    || lineScore(prior.first,side)>100 || first.score.winner!==side || n<2
    || reply.score.type!=='mate' || Math.abs(reply.score.value)!==n-1
    || first.pv[1]!==reply.pv[0] || !checkMove(move))return null;
  const position=reviewProofRoot(move,moves,moveIndex);
  if (!position)return null;
  const play=pv=>playedMateBranch(copyHistoryPosition(position),pv);
  const line=play(first.pv),forecast=play(prior.prior.pv.slice(1)),other=play(second.pv);
  if (!other || !provesMate(line,first.score,side) || !provesMate(forecast,first.score,side)
    || second.score.type==='mate' && !provesMate(other,second.score,side))return null;
  position.move(first.pv[0]);
  const follow=playedMateBranch(copyHistoryPosition(position),reply.pv);
  if (!provesMate(follow,reply.score,side))return null;
  const responses=position.moves(),finish=line.steps.at(-1);
  const lead=`${prior.line[0].san} 뒤에 ${move.san}로 체크하면`;
  const [option,defense]=other.steps;
  if (!defense)return null;
  const result=(kind,reason,alt=other.steps.length)=>contextDecision(kind,'great',reason,
    {afterMoveEnd:first.pv.length-1,alternativeEnd:alt},first,second);
  if (n===2 && responses.length>1 && second.score.type==='mate' && Math.abs(second.score.value)>n) {
    const sameFinish=responses.every(san=>{
      position.move(san,{strict:true});
      try { return !position.isGameOver() && position.moves().includes(finish.san); }
      finally { position.undo(); }
    });
    if (sameFinish)return result('common-mating-finish',
      `${lead} ${responses.length===2?responses.join(', ')+' 중 어느 쪽으로 막아도':'상대가 어떻게 응수해도'} ${finish.san}로 끝납니다. ${option.san}로 시작하면 예상 수순에서 메이트까지 ${Math.abs(second.score.value)}수가 걸립니다.`);
  }
  // Two pieces can implement the very same mating idea. Show both.
  if (n<=3 && sameScore(first.score,second.score) && option.to===move.to && option.piece===move.piece
    && line.steps.slice(1).every((m,i)=>m.san===other.steps[i+1]?.san)
    && forcedShortMate(position,side,n-1,null)) {
    return result('same-mating-file',
      `${lead} ${line.steps.slice(1).map(m=>m.san).join(' ')} 순으로 메이트할 수 있습니다. ${option.san}로 체크해도 이 수순이 가능합니다. 핵심은 ${move.to} 칸에서 체크하는 것입니다.`);
  }
  if (second.score.type==='cp' && responses.length===1
    && [line,follow,forecast].every(p=>p.steps.every(m=>m.color!==side || /[+#]$/.test(m.san)))
    && follow.steps.at(-1).san===finish.san && line.steps[2]?.san===follow.steps[1]?.san) {
    return result('new-checking-sequence',
      `${lead} ${responses[0]}만 가능합니다. ${line.steps[2].san}부터 계속 체크하는 예상 수순은 ${finish.san}로 끝납니다. ${option.san}에는 ${defense.san}로 맞설 시간이 생깁니다.`,2);
  }
  return null;
}

function resourceDecision(before,after,move,key,second,previous,previousMove,moves,moveIndex) {
  const actual=after.moveReview;
  if (!second || !['best','great','excellent','good'].includes(key) || before.drawClaim || after.drawClaim
    || after.terminal || !before.multipvComplete || !after.multipvComplete || !before.configKey
    || before.configKey!==after.configKey || !hasMoveReview(before,after,move)
    || !Number.isInteger(before.depth) || before.depth<12 || actual.depth!==before.depth
    || !Number.isInteger(after.depth) || after.depth<12 || second.depth!==before.depth
    || !previousMove || !previous || !before.moveReview || actual.rankingReview?.status==='complete')return null;
  const leading=actual.uci===before.bestmove;
  if (leading ? actual.source!=='best' || !['best','great'].includes(key)
    : actual.source!=='candidate' || second.pv[0]!==actual.uci || !['good','excellent'].includes(key))return null;
  const mate=before.score.type==='mate';
  if (mate ? !leading || !checkMove(move) || before.score.winner!==move.color || key!=='best'
    : key!=='great' && (!['b','r','n','q','p'].includes(move.piece)
      || ![before,after,actual].every(l=>l.score?.type==='cp') || before.moveReview.score?.type!=='cp'
      || previous.score?.type!=='cp' || lineScore(previous,move.color)>200
      || lineScore(actual,move.color)<-100 || lineScore(before.moveReview,move.color)-lineScore(previous,move.color)<40))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const child=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth
    && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  const selected=leading?first:second,other=leading?second:first;
  if (!first || !child || !Array.isArray(child.pv) || !Array.isArray(actual.pv) || !Array.isArray(selected.pv)
    || !Array.isArray(other.pv) || !sameScore(selected.score,actual.score) || selected.pv.length!==actual.pv.length
    || selected.pv.some((s,i)=>s!==actual.pv[i]) || !legalMoveRecord(move)
    || ![other,child,actual].every(l=>Number.isFinite(l.score?.value)))return null;
  const prior=priorChoice(previous,before,previousMove,move);
  if (!prior)return null;
  if (mate)return newMatingAttack(before,after,move,first,second,child,prior,moves,moveIndex);
  if (child.score.type!=='cp' || prior.prior.score.type!=='cp' || !['cp','mate'].includes(other.score.type))return null;
  const played=rankingPv(move.before,actual.pv)?.steps,alternative=rankingPv(move.before,other.pv)?.steps;
  const replies=rankingPv(move.after,child.pv)?.steps;
  if (!played || !alternative || !replies || played[0].after!==move.after)return null;
  const score=l=>lineScore(l,move.color);
  if (leading?score(actual)<score(other):score(actual)>score(other))return null;
  const plan=criticalResource(played,alternative,[played[0],...replies],prior,{
    key,leading,played:score(actual),other:score(other),child:score(child),earlier:score(previous),anticipated:score(prior.prior)
  });
  if (!plan)return null;
  return contextDecision(plan.kind,plan.key,plan.reason,plan,actual,other);
}

function continuedCaptureDecision(before,move,second) {
  if (!second) return null;
  const capture=exposedCapture(before,move);
  if (!capture?.follow) return null;
  const {follow,followIndex,first}=capture;
  const target={n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'}[follow.captured];
  return contextDecision('capture-starts-combination','great',
    `${move.san} 뒤에도 같은 기물이 공격을 이어갑니다. 이 수순에서는 ${follow.san}로 ${follow.to}의 ${target} 잡습니다.`,
    {afterMoveEnd:followIndex,alternativeEnd:Math.min(4,second.pv.length)},first,second);
}

function legalDecisionEvidence(evidence,move,moves,moveIndex) {
  if(!evidence)return null;
  try {
    // The exact endgame comparison already replayed the complete history,
    // including clocks and repetition. Only its short suffix needs replay.
    const recorded=!evidence.branches.response?.exactMate && Array.isArray(moves) && Number.isInteger(moveIndex) && moveIndex>=0
      && moves[moveIndex]?.before===move.before && moves[moveIndex]?.after===move.after;
    const root=validateAnalysisPosition(recorded?moves[0].before:move.before);
    if(recorded) {
      for(const step of moves.slice(0,moveIndex)) {
        if(step.before!==root.fen() || root.isGameOver() || root.move(uciMove(step)).after!==step.after)return null;
      }
    }
    if(root.fen()!==move.before || root.isGameOver())return null;
    const branches={};
    for(const [name,branch] of Object.entries(evidence.branches)) {
      if(!branch)return null;
      // Reuse the verified prefix. Undo restores the repetition counters,
      // castling rights and en passant square before the next branch.
      const pv=[];
      if(name!=='alternative')root.move(uciMove(move));
      for(const step of branch.pv) {
        if(root.isGameOver())break;
        if(uciMove(root.move(step))!==step)return null;
        pv.push(step);
      }
      if(pv.length<branch.end || branch.exactMate && (!root.isCheckmate() || root.turn()===branch.score.winner))return null;
      branches[name]={...branch,pv};
      for(let n=pv.length+(name==='alternative'?0:1);n>0;n--)root.undo();
      if(root.fen()!==move.before)return null;
    }
    return {...evidence,branches};
  } catch {return null;}
}

function criticalChoiceGrade(key,kind,advantage) {
  const witnessedOutcome=['creates-outside-passer','opens-checking-line','active-rook-saves-tempo','checks-and-stops-passed-pawn',
    'sidesteps-knight-check','preserves-rook-attack','bishop-check-tempo','break-before-blockade','supports-knight-with-tempo','pawn-clears-rook-check',
    'clears-rook-to-defend','queen-frees-rook-and-defends'].includes(kind);
  return key==='great' || advantage>0 && (witnessedOutcome || advantage>=0.035)?'great':'best';
}

function defendedQueenBlock(before,after,move,key,second) {
  if (move.piece!=='q' || move.captured || !second || !['good','excellent','best','great'].includes(key)
    || !legalMoveRecord(move)?.beforeCheck || !hasMoveReview(before,after,move)
    || before.score.type!=='cp' || after.score.type!=='cp' || before.drawClaim || after.drawClaim) return null;
  const played=after.moveReview,other=before.bestmove===played.uci?second:before.lines.find(l=>l.multipv===1);
  if (played.depth!==before.depth || played.score.type!=='cp' || other?.score?.type!=='cp'
    || other.depth!==before.depth || played.pv[1]!==after.bestmove && before.bestmove!==played.uci
    || lineScore(after,move.color)<-10 || lineScore(other,move.color)>=lineScore(after,move.color)
    || verifiedChildPoints(before,after,move)===null) return null;
  const first=after.lines.find(l=>l.multipv===1);
  const actual=rankingPv(move.after,first.pv)?.steps,alternative=rankingPv(move.before,other.pv)?.steps;
  const block=actual && alternative && queenBlockWithKing(move,[move,...actual],alternative);
  if (!block) return null;
  return contextDecision(block.kind,'great',block.reason,{afterMoveEnd:block.end,alternativeEnd:block.alternativeEnd},
    {...first,pv:[played.uci,...first.pv]},other);
}

function forcingChoiceDecision(before,after,move,key,second) {
  const actual=after.moveReview;
  if (!['best','great'].includes(key) || !before.multipvComplete || !second || before.drawClaim || after.drawClaim
    || !hasMoveReview(before,after,move) || actual.source!=='best' || actual.uci!==before.bestmove
    || actual.depth!==before.depth || second.depth!==before.depth || move.promotion
    || before.score.type!=='cp' || after.score.type!=='cp' || second.score.type!=='cp'
    || !sameScore(actual.score,before.score) || actual.pv[1]!==after.bestmove || !second.pv?.length
    || second.pv[0]===actual.uci || !before.lines?.some(l=>l.multipv===1 && l.depth===before.depth
      && sameScore(l.score,actual.score) && l.pv?.length===actual.pv.length && l.pv.every((m,i)=>m===actual.pv[i]))) return null;
  const root=lineScore(actual,move.color),independent=lineScore(after,move.color);
  const edge=Math.min(root,independent)-lineScore(second,move.color);
  if (Math.max(root,independent)-lineScore(second,move.color)<40 || edge<30
    || verifiedChildPoints(before,after,move)===null)return null;
  const played=rankingPv(move.before,actual.pv)?.steps,other=rankingPv(move.before,second.pv)?.steps;
  const first=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove && l.depth===after.depth);
  const child=rankingPv(move.after,first.pv)?.steps;
  if (!played || !other || !child || played[0].after!==move.after || other.length<2) return null;
  const [step,reply]=played;
  if (key==='great') {
    // A simple liquidation with no follow-up check isn't an exceptional
    // tactic just because declining the trade is much worse.
    if (['q','r','b','n'].includes(step.piece) && step.captured===step.piece && reply.to===step.to
      && reply.captured===step.piece && !checkMove(reply) && !checkMove(played[2]??reply)
      && !checkMove(child[1]??reply) && other[0].piece===step.piece
      && !other[0].captured && !legalMoveRecord(move).beforeCheck && !other[1].captured) {
      const name={q:'퀸',r:'룩',b:'비숍',n:'나이트'}[step.piece];
      return contextDecision('simple-liquidation','best',
        `${step.san} ${reply.san}로 ${step.to}에서 ${name}${step.piece==='n'?'를':'을'} 하나씩 맞바꿉니다. ${other[0].san}로 교환을 미루면 상대는 ${other[1].san}로 대응할 수 있습니다.`,
        {afterMoveEnd:1,alternativeEnd:2},actual,second);
    }
    if (!step.captured && !checkMove(step) && root<=-100 && independent<=-90 &&
      legalMoveRecord(move).beforeCheck && !checkMove(reply)) {
      const action=step.piece==='k'?`왕을 ${step.to}로 옮겨 체크를 피합니다.`:`${step.to}에서 체크를 막습니다.`;
      return contextDecision('limits-damage-in-check','best',
        `${action} ${other[0].san}로 대응하면 상대가 ${other[1].san}로 압박해 더 불리합니다. 실전 수순에서도 ${reply.san} 뒤에는 여전히 수비가 필요합니다.`,
        {afterMoveEnd:1,alternativeEnd:2},actual,second);
    }
  }
  if (Math.min(root,independent)<-50 || Math.max(root,independent)>400 && !checkMove(step))return null;
  const idea=forcingChoice(played,other,child);
  if (!idea || edge<45 && !['trades-threatened-piece-with-check','queen-chase-before-pawn-capture'].includes(idea.kind))return null;
  return contextDecision(idea.kind,'great',idea.reason,idea,actual,second);
}

function criticalChoiceDecision(before,after,move,key,second,recapture) {
  const actual=after.moveReview;
  if (!['best','great','brilliant'].includes(key) || recapture || !second || before.searchMode!=='depth'
    || before.score.type!=='cp' || second.score.type!=='cp' || !hasMoveReview(before,after,move)
    || actual.source!=='best' || actual.depth!==before.depth || !sameScore(actual.score,before.score)
    || move.promotion || move.san.endsWith('#') || before.drawClaim || after.drawClaim) return null;
  const gap=lineScore(actual,move.color)-lineScore(second,move.color);
  if (gap<=0 || Math.abs(lineScore(actual,move.color))>250) return null;
  const played=rankingPv(move.before,actual.pv)?.steps, alternative=rankingPv(move.before,second.pv)?.steps;
  if (!played || !alternative || played[0].after!==move.after) return null;
  if (move.captured==='p' && Math.abs(lineScore(actual,move.color))<=50 && expectedPoints(second.score,move.color)<=0.15) {
    const promotion=stopsImmediatePromotion(move,played,alternative);
    const child=verifiedChildPoints(before,after,move);
    if (promotion && child!==null && child>=0.46) return contextDecision('stops-immediate-promotion','great',
      `${move.san}로 승격 직전의 폰을 없앱니다. 상대가 ${promotion.recapture}로 기물을 되잡아도 승격 위협은 사라집니다. 대안 수순에서는 상대가 바로 ${promotion.promotion}로 승격합니다.`,
      promotion,actual,second);
  }
  if (key==='brilliant') return null;
  const purpose=criticalMovePurpose(played[0],played,alternative);
  if (!purpose) return null;
  const child=verifiedChildPoints(before,after,move);
  const otherPoints=expectedPoints(second.score,move.color);
  // The motivation describes both a best and a great move. Promote it only
  // when the independent search of the played position also favors the plan.
  const advantage=Math.min(expectedPoints(actual.score,move.color),child??otherPoints)-otherPoints;
  if (advantage>0 && purpose.kind==='doubles-rooks') {
    const first=after.lines.find(line=>line.multipv===1 && line.pv[0]===after.bestmove);
    const steps=rankingPv(move.after,first.pv)?.steps;
    const entry=steps&&backedRookEntry(move,purpose.front,[move,...steps]);
    if (entry) return contextDecision('doubled-rooks-enter-with-check','great',
      `${purpose.front}의 룩이 ${entry.entry}로 들어가 체크합니다. 상대가 ${entry.capture}로 잡으면 ${move.to}의 룩이 같은 파일을 따라 ${entry.retake}로 되잡습니다.`,
      {afterMoveEnd:entry.end,alternativeEnd:Math.min(4,alternative.length)},{...first,pv:[uciMove(move),...first.pv]},second);
  }
  const grade=criticalChoiceGrade(key,purpose.kind,advantage);
  // Compare the follow-up pawn push and castling when the first attack
  // alone does not explain why the two candidates are so close.
  if (purpose.kind==='pawn-attacks-knight' && grade==='best') {
    const order=orderComparison(before,after,move,key,second);
    if (order) return order;
  }
  return contextDecision(purpose.kind,grade,purpose.reason,
    {afterMoveEnd:purpose.end,alternativeEnd:purpose.alternativeEnd??Math.min(4,alternative.length)},actual,second);
}

function passedPawnDefenseDecision(before,after,move,key,signature) {
  const played=after.moveReview;
  if (key!=='excellent' || move.piece!=='r' || move.captured || before.score.type!=='cp' || played?.score?.type!=='cp'
    || after.score.type!=='cp' || played.pv?.[1]!==after.bestmove) return null;
  const difference=lineScore(before,move.color)-lineScore(played,move.color);
  if (difference<0 || difference>12 || (verifiedChildPoints(before,after,move)??0)-expectedPoints(before.score,move.color)<0.025) return null;
  const root=rootEvidence(before,after,move,signature);
  const purpose=root&&defendsPasserAgainstRook(move,root.played.moves,root.best.moves);
  if (!purpose) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv[0]===before.bestmove);
  return contextDecision(purpose.kind,'great',purpose.reason,{afterMoveEnd:purpose.end,alternativeEnd:purpose.alternativeEnd},played,best);
}

function kingSafetyDecision(before,after,move,key,signature) {
  const played=after.moveReview;
  if (!['good','excellent','inaccuracy'].includes(key) || before.drawClaim || after.drawClaim
    || ![before,after,played].every(l=>l?.score?.type==='cp' && Number.isFinite(l.score.value))
    || lineScore(before,move.color)>-400 || lineScore(before,move.color)-lineScore(after,move.color)<40
    || played.pv?.[1]!==after.bestmove || verifiedChildPoints(before,after,move)===null)return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || proof.best.moves[0].piece!=='k')return null;
  const independent=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
  const child=rankingPv(move.after,independent.pv)?.steps;
  const issue=child && delayedKingSafety(proof.played.moves,proof.best.moves,child);
  const best=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
  return issue && contextDecision(issue.kind,'mistake',issue.reason,issue,played,best);
}

function separateTacticalLoss(before,after,move,key,pointsLoss,signature) {
  const played=after.moveReview;
  if (key!=='miss' || pointsLoss<0.20 || before.drawClaim || after.drawClaim
    || ![before,after,played].every(l=>l?.score?.type==='cp' && Number.isFinite(l.score.value)))return null;
  const high=Math.max(lineScore(after,move.color),lineScore(played,move.color));
  if (high>100 || lineScore(before,move.color)<-150 || lineScore(before,move.color)-high<230
    || expectedPoints(before.score,move.color)-expectedPoints(after.score,move.color)<0.20
    || verifiedChildPoints(before,after,move)===null)return null;
  const root=rootEvidence(before,after,move,signature);
  if (!root || root.played.moves.length<4 || root.best.moves.length<3)return null;
  const best=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
  const independent=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
  const child=rankingPv(move.after,independent.pv)?.steps;
  const setback=child && tacticalSetback(root.played.moves,root.best.moves,child);
  if (!setback)return null;
  return contextDecision(setback.kind,'blunder',setback.reason,setback,played,best);
}

function materialConcessionDecision(before,after,move,key,severity,pointsLoss,signature,moves,moveIndex) {
  const played=after.moveReview;
  if (before.score.type!=='cp' || played?.score?.type!=='cp') return null;
  const significantError=key==='miss' && severity===3 && pointsLoss>=0.20;
  const relativeLoss=lineScore(before,move.color)-lineScore(played,move.color);
  const alreadyLosing=['excellent','good','inaccuracy'].includes(key) && lineScore(before,move.color)<=-180 && relativeLoss>=20;
  if (!significantError && !alreadyLosing) return null;
  const root=rootEvidence(before,after,move,signature);
  if (!root) return null;
  const reply=root.played.moves[1];
  if (!reply || alreadyLosing && !['n','b'].includes(reply.captured)) return null;
  const defense=root.best.moves[0];
  const ignoresAttack=significantError && ['n','b','r','q'].includes(reply.captured) && reply.to!==move.to
    && (defense?.captured && capturedSquare(defense)===reply.from || defense?.from===reply.to);
  const actualExchange=nearbyExchangeLoss(move,root.played),bestExchange=nearbyExchangeLoss(move,root.best);
  const minimum=alreadyLosing || move.captured==='p' && (checkMove(reply) || ignoresAttack)?2:3;
  if (actualExchange.loss-Math.max(0,bestExchange.loss)<minimum) return null;
  const target=createdMaterialTarget(move,root.played.moves,actualExchange.end)||(ignoresAttack?reply:null);
  if (!target) return null;
  // The defender that moved away may only have been able to take back a
  // pawn. An equally profitable capture that already existed is not a new
  // material concession just because fewer pieces protect the square.
  if (alreadyLosing && target.to!==move.to) {
    const original=new Chess(move.before);
    if (original.attackers(target.to,target.color).includes(target.from)) {
      const fen=move.before.split(' ');
      fen[1]=target.color;fen[3]='-';
      const prior=captureExchangeGain(new Chess(fen.join(' ')),uciMove(target));
      const current=captureExchangeGain(new Chess(move.after),uciMove(target));
      if (prior!==null && (current===null || current-prior<minimum)) return null;
    }
  }
  const position=reviewProofRoot(move,moves,moveIndex);
  if (!position) return null;
  const proof=certifiedTacticalLoss({root:position,move,bestUci:before.bestmove,playedPv:played.pv,
    bestPv:root.best.moves.map(uciMove),playedSnapshot:actualExchange,bestSnapshot:bestExchange,minimum});
  if (!proof) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  const immediate=proof.proof.kind==='immediate-capture',example=immediate?reply:target;
  const victim={n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'}[example.captured];
  const capture=immediate
    ?ignoresAttack?`상대가 ${reply.san}로 ${reply.to}의 ${victim} 잡습니다. ${defense.san}로 두면 그 포획을 막을 수 있었습니다.`
      :`${reply.san}로 ${reply.to}의 ${victim} 바로 잡을 수 있게 됩니다.`
    :`상대가 ${reply.san}로 공격을 시작해 이 수순에서는 ${target.san}로 ${target.to}의 ${victim} 잡습니다.`;
  return contextDecision('concedes-material',significantError?'blunder':'mistake',
    `${capture} 교환이 끝났을 때 ${defense.san}로 시작한 수순보다 기물 점수가 최소 ${proof.additional}점 낮습니다.`,
    {afterMoveEnd:Math.max(root.played.moves.indexOf(target),actualExchange.end-1),
      alternativeEnd:Math.max(1,bestExchange.end)},played,best);
}

function retainedMaterialLead(before,after,move,key,signature,second) {
  const played=after.moveReview;
  if (key!=='good' || before.score.type!=='cp' || played?.score?.type!=='cp' || after.score.type!=='cp'
    || lineScore(before,move.color)<600 || lineScore(played,move.color)<475
    || lineScore(after,move.color)<475 || verifiedChildPoints(before,after,move)===null) return null;
  if (legalMoveRecord(move)?.beforeCheck) return null;
  const initial=materialValue(move.before,move.color);
  if (initial<3) return null;
  const root=rootEvidence(before,after,move,signature);
  if (!root?.played.moves[1] || !root.best.moves[1]) return null;
  const [defense]=root.best.moves,reply=root.played.moves[1];
  if (defense.san.startsWith('O-O') && !move.san.startsWith('O-O')) return null;
  if (defense.piece==='k' && reply.piece==='k'
    && new Chess(defense.after).attackers(reply.to,move.color).includes(defense.to)) return null;
  const actual=nearbyExchangeLoss(move,root.played),alternative=nearbyExchangeLoss(move,root.best);
  if (!actual.end && root.played.moves.slice(0,6).some(step=>step.captured || step.promotion)) return null;
  const end=Math.max(2,actual.end);
  const remaining=materialValue(root.played.moves[end-1].after,move.color);
  if (remaining<3 || initial-remaining>alternative.loss) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  const reason=actual.end>2
    ?`${reply.san}부터 이어지는 수순에서 교환을 마쳐도 기물 점수 ${remaining}점 우세를 유지합니다.`
    :`이 수순에서 상대가 ${reply.san}로 응수해도 기물 점수 ${remaining}점 우세를 유지합니다.`;
  if(checkMove(move)){
    const forcing=comparePlayableChoices(before,after,move,'excellent',second);
    if(forcing)return forcing;
  }
  return contextDecision('retains-material-lead','excellent',reason,
    {afterMoveEnd:end-1,alternativeEnd:Math.max(2,alternative.end)},played,best);
}

// Compare settled exchanges from the same board. A different recapturing
// piece or move order can preserve the same material outcome in a position
// that both searches still regard as clearly won or lost.
function stableExchangeDecision(before,after,move,key,signature) {
  if (key!=='good' || before.depth<14 || move.promotion || before.drawClaim || after.drawClaim) return null;
  const played=after.moveReview;
  if (![before,after,played].every(r=>r?.score?.type==='cp' && Number.isFinite(r.score.value)
    && Math.sign(r.score.value)===Math.sign(before.score.value) && Math.abs(r.score.value)>=350)
    || verifiedChildPoints(before,after,move)===null) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || proof.best.moves.length<4 || proof.played.moves.length<5) return null;
  const best=before.lines.find(l=>l.multipv===1),child=after.lines.find(l=>l.multipv===1);
  const actual=proof.played.moves,option=proof.best.moves;
  const replies=rankingPv(move.after,child.pv)?.steps;
  if (!replies || replies.length<4) return null;
  const independent=[move,...replies];
  const seen=nearbyExchangeLoss(move,proof.played),again=nearbyExchangeLoss(move,{moves:independent});
  const other=nearbyExchangeLoss(move,proof.best);
  if (!seen.end || !again.end || seen.loss!==again.loss || seen.loss>other.loss
    || [actual,independent,option].some(line=>line.slice(0,6).some(s=>s.promotion))) return null;
  const sameTake=move.captured && option[0].captured===move.captured && option[0].to===move.to;
  const gain=seen.loss<0 && (sameTake || seen.end>=4 || move.captured && checkMove(move));
  const sameLoss=seen.loss>=3 && seen.loss===other.loss && other.end>0 && seen.end>=2;
  if (!gain && !sameLoss) return null;
  const end=Math.min(seen.end,again.end);
  if (actual.slice(end,seen.end).some(s=>s.captured || s.promotion)
    || independent.slice(end,again.end).some(s=>s.captured || s.promotion)
    || actual.slice(1,end).some((s,i)=>uciMove(s)!==uciMove(replies[i]))) return null;
  const last=actual[end-1];
  // A check can put the very same capture beyond the normal exchange
  // window. Compare through the reply to it before crediting the gain.
  if (gain && last.captured && last.color!==move.color && end>=3) {
    const taken=actual[end-2];
    const delayed=option.findIndex((s,i)=>i>=other.end && i>1 && i<11
      && taken.captured && taken.to===last.to && s.color===move.color && s.captured===taken.captured
      && uciMove(s)===uciMove(taken) && checkMove(option[i-2]) && option[i-1].piece==='k');
    if (delayed>0 && option[delayed+1] && !option[delayed+1].captured && !checkMove(option[delayed+1])
      && !option.slice(0,delayed+2).some(s=>s.promotion)
      && materialValue(option[delayed+1].after,move.color)>materialValue(last.after,move.color)) {
      const check=option[delayed-2],answer=option[delayed-1];
      return contextDecision('check-before-exchange',key,
        `${move.san} 뒤 ${taken.san}에는 ${last.san}로 되잡힙니다. 반면 ${option[0].san}로 시작해 ${check.san} ${answer.san} 뒤 ${taken.san}로 잡는 수순에서는 상대가 바로 되잡지 않습니다.`,
        {afterMoveEnd:end-1,alternativeEnd:delayed+2},played,best);
    }
  }
  const target={p:'폰',b:'비숍',n:'나이트',r:'룩',q:'퀸'}[move.captured];
  let reason;
  if (sameTake && gain && seen.end===1) {
    const board=new Chess(move.after);
    const doubled=move.piece==='p' && board.board().flat().some(p=>p?.color===move.color && p.type==='p'
      && p.square!==move.to && p.square[0]===move.to[0]);
    const diff=doubled?`다만 ${move.san}로 잡으면 ${move.to[0]}파일에 폰이 겹칩니다. 겹친 폰은 서로 지키지 못합니다.`
      :option[0].piece==='k'?`${move.san}로 잡으면 왕을 ${option[0].from}에 그대로 둘 수 있습니다.`
        :`${move.san} 뒤 상대가 ${actual[1].san}로 응수하는 수순입니다.`;
    reason=`${move.san}, ${option[0].san} 모두 ${move.to}의 ${target}${move.captured==='n'?'를':'을'} 잡습니다. ${diff}`;
  } else if (gain && checkMove(move) && end===2 && move.captured) {
    reason=`${move.san}로 ${move.to}의 ${target}${move.captured==='n'?'를':'을'} 잡으며 체크합니다. ${last.san}로 체크를 피하는 수순에서는 ${boardSide(move.color)}이 기물 점수 ${-seen.loss}점을 얻습니다.`;
  } else {
    const route=actual.slice(1,end).map(s=>s.san).join(' ');
    if (!route || (!last.captured && !actual[end-2].captured)) return null;
    reason=gain?`${move.san} 뒤 ${route}로 이어지면 ${boardSide(move.color)}이 이 교환에서 기물 점수 ${-seen.loss}점을 얻습니다.`
      :`${move.san} 뒤 ${route}로 이어지면 기물 점수 ${seen.loss}점을 내줍니다. ${option[0].san}로 시작하는 대안에서도 이 구간의 손실은 같습니다.`;
  }
  return contextDecision('stable-exchange','excellent',reason,
    {afterMoveEnd:Math.max(1,end-1),alternativeEnd:Math.max(2,other.end)},played,best);
}

// A nearly lost game can have almost zero expected-point loss even after
// dropping a minor piece. Compare how the two lines deal with the threat.
// A static attack alone is insufficient: both searches must play the capture.
function failedMinorDefense(before,after,move,key,signature,moves,moveIndex) {
  const played=after.moveReview;
  if (key!=='excellent' || before.score.type!=='cp' || lineScore(before,move.color)>-300
    || !played?.score || before.depth<12 || before.drawClaim || after.drawClaim
    || played.pv?.[1]!==after.bestmove || lineScore(before,move.color)-lineScore(played,move.color)<20
    || verifiedChildPoints(before,after,move)===null) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || proof.best.moves.length<4 || proof.best.final.isGameOver()) return null;
  const [actual,take,answer,next]=proof.played.moves,option=proof.best.moves[0];
  const child=after.lines.find(line=>line.multipv===1 && line.pv[0]===after.bestmove);
  const follow=rankingPv(move.after,child.pv)?.steps;
  if (!follow || !take || !answer || !next) return null;
  const loss=nearbyExchangeLoss(move,proof.played),other=nearbyExchangeLoss(move,proof.best);
  const independent=nearbyExchangeLoss(move,{moves:[actual,...follow]});
  if (Math.min(loss.loss,independent.loss)<2) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv[0]===before.bestmove);
  const minor=type=>type==='n'?'나이트':'비숍';
  let reason,kind,end=loss.end-1;
  if (played.score.type==='mate' || after.score.type==='mate') {
    // A check drives the king away from the piece it was defending.
    // Verify the mate itself as well as the intermediate capture.
    if (played.score.type!=='mate' || !sameScore(played.score,after.score)
      || !checkMove(take) || take.captured || answer.piece!=='k' || next.to!==actual.to
      || !['n','b'].includes(next.captured) || next.captured!==move.piece || other.loss>0
      || !played.pv.slice(1,4).every((uci,i)=>uci===child.pv[i])
      || !new Chess(actual.after).attackers(actual.to,move.color).includes(answer.from)
      || new Chess(answer.after).attackers(actual.to,move.color).includes(answer.to)
      || !provesMate(playedMateBranch(reviewProofRoot(move,moves,moveIndex),played.pv),played.score,take.color)) return null;
    kind='check-diverts-king';
    end=played.pv.length-1;
    reason=`${take.san}에 ${answer.san}로 왕이 피하면 ${actual.to}의 ${minor(actual.piece)}${actual.piece==='n'?'가':'이'} 왕의 보호를 잃습니다. 예상 수순에서는 ${next.san}로 잡힌 뒤 체크메이트까지 이어집니다. ${option.san}로 두면 이 포획을 피할 수 있었습니다.`;
  } else {
    if (!['n','b'].includes(take.captured) || proof.played.final.isGameOver()
      || lineScore(after,move.color)>lineScore(before,move.color)+20) return null;
    const gain=captureExchangeGain(new Chess(move.after),uciMove(take));
    if (gain===null || gain<2) return null;
    const target=take.to,unit=minor(take.captured)+(take.captured==='n'?'를':'을');
    if (!move.captured && target===actual.to && option.from===actual.from && gain===3
      && !proof.best.moves[1].captured && !new Chess(option.after).isAttacked(option.to,take.color)) {
      kind='unsafe-minor-retreat';
      const delayed=proof.best.moves.slice(1,other.end).find(step=>step.color===take.color
        && step.to===option.to && step.captured===actual.piece);
      reason=`${target}로 옮긴 ${unit} 상대가 ${take.san}로 바로 잡을 수 있습니다. ${option.san}로 두면`
        +(delayed?` 당장 잡히지는 않지만 예상 수순에서는 결국 ${delayed.san}로 잃습니다.`:' 당장은 이 공격을 피할 수 있습니다.');
    } else if (checkMove(take) && next.captured===actual.piece && ['n','b'].includes(actual.piece)
      && next.to===actual.to && next.to!==target && other.loss<=0 && loss.end>=4
      && follow.slice(2,independent.end-1).some(step=>step.color===take.color && uciMove(step)===uciMove(next) && step.captured===next.captured)) {
      const defended=new Chess(option.after);
      const sameTake=defended.moves({verbose:true}).find(step=>uciMove(step)===uciMove(take) && step.captured===take.captured);
      if (!sameTake || !new Chess(sameTake.after).moves({verbose:true}).some(step=>step.from===option.to
        && step.to===take.to && step.captured===take.piece)) return null;
      kind='checking-capture-before-retake';
      reason=`상대는 먼저 ${take.san}로 ${target}의 ${unit} 잡으며 체크합니다. ${answer.san}로 대응하면 ${next.san}로 ${actual.to}의 ${minor(actual.piece)}까지 잡힙니다. ${option.san}로 ${target} 칸을 지키면 같은 포획에 바로 되잡을 수 있습니다.`;
    } else if (!actual.captured && ['n','b'].includes(actual.piece) && take.piece==='p' && target!==actual.to
      && answer.to===target && answer.captured==='p' && other.loss<Math.min(loss.loss,independent.loss)
      && option.captured && child.pv[1]===uciMove(answer)
      && [actual.from,target].every(square=>new Chess(move.before).attackers(square,take.color).includes(take.from))) {
      kind='unanswered-pawn-fork';
      reason=`${take.from}의 폰이 ${actual.from}과 ${target}의 기물을 동시에 공격하는 포크를 걸고 있었습니다. ${move.san} 뒤 ${take.san} ${answer.san}로 이어지면 ${unit} 폰 하나와 바꾸게 됩니다. ${option.san}로 먼저 잡으면 손실을 줄일 수 있었습니다.`;
    }
  }
  return reason?contextDecision(kind,'mistake',reason,
    {afterMoveEnd:end,alternativeEnd:Math.max(4,other.end)},played,best):null;
}

// Both probes must show the same tactic and loss. The replies need not
// be identical when the opponent inserts a check before the capture.
function convergingTactics(before,after,move,key,signature) {
  const played=after.moveReview;
  if (!['good','excellent','inaccuracy'].includes(key) || before.depth<14 || before.drawClaim || after.drawClaim
    || ![before,after,played].every(l=>l?.score?.type==='cp' && Number.isFinite(l.score.value))
    || lineScore(before,move.color)>-150 || lineScore(before,move.color)
      -Math.max(lineScore(played,move.color),lineScore(after,move.color))<60) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || proof.best.moves.length<4 || verifiedChildPoints(before,after,move)===null) return null;
  const best=before.lines.find(l=>l.multipv===1),child=after.lines.find(l=>l.multipv===1);
  const actual=proof.played.moves.slice(1),independent=rankingPv(move.after,child.pv)?.steps;
  if (!independent || independent.length<4 || actual.length<4) return null;
  const option=proof.best.moves[0];
  const decide=(text,end)=>contextDecision('converging-tactics','mistake',
    text+` 대안은 ${option.san}입니다.`,{afterMoveEnd:end,alternativeEnd:4},played,best);
  // An exchange can be interrupted by a threat elsewhere. Follow a
  // pinned queen through that intermediate move to the actual recapture.
  function queenPin(steps) {
    const i=steps.slice(0,5).findIndex(s=>s.color!==move.color && s.piece==='r' && !s.captured
      && !s.promotion && !checkMove(s));
    if (i<0) return null;
    const rook=steps[i],j=steps.findIndex((s,n)=>n>i && n<=i+3 && s.piece==='q' && s.to===rook.to && s.captured==='r');
    if (j<0 || steps[j+1]?.captured!=='q' || steps[j+1].to!==rook.to || steps[j+1].promotion
      || steps.slice(i+1,j).some(s=>s.captured || s.promotion || s.from===rook.to || s.piece==='k')) return null;
    const board=new Chess(rook.after),queen=steps[j].from,king=board.board().flat().find(p=>p?.color===move.color && p.type==='k');
    if (board.get(queen)?.type!=='q' || !board.attackers(queen,rook.color).includes(rook.to)) return null;
    board.remove(queen);
    if (!board.attackers(king.square,rook.color).includes(rook.to)) return null;
    const net=materialValue(move.before,move.color)-materialValue(steps[j+1].after,move.color);
    if (net<4 || steps.slice(0,j+1).some(s=>s.promotion)) return null;
    return {rook,queen,king:king.square,end:j+2};
  }
  const pin=queenPin(actual),otherPin=pin && queenPin(independent);
  if (pin && otherPin && pin.queen===otherPin.queen && uciMove(pin.rook)===uciMove(otherPin.rook)
    && !queenPin(proof.best.moves.slice(1))) {
    const sequence=actual.slice(0,pin.end).map(s=>s.san).join(' ');
    return decide(`상대가 ${pin.rook.san}로 ${pin.queen}의 퀸을 ${pin.king}의 왕 앞에 핀으로 묶을 수 있습니다. ${sequence}로 이어지면 룩을 잡는 대신 퀸을 잃습니다.`,pin.end);
  }
  // The checking piece itself must take the victim after the king moves.
  function fork(steps) {
    for (const i of [0,2]) {
      const [check,king,take]=steps.slice(i,i+3);
      if (!take?.captured || take.promotion || !checkMove(check) || check.captured || check.promotion
        || king.piece!=='k' || king.captured || take.from!==check.to || take.piece!==check.piece
        || steps.slice(0,i).some(s=>s.captured || s.promotion)
        || steps[i+3]?.captured || steps[i+3]?.promotion || !steps[i+3]) continue;
      const board=new Chess(check.after);
      if (!board.attackers(king.from,check.color).includes(check.to)) continue;
      const simultaneous=board.attackers(take.to,check.color).includes(check.to);
      return {check,king,take,end:i+3,simultaneous};
    }
    return null;
  }
  const main=fork(actual);
  if (!main || move.captured || move.promotion) return null;
  const {check,king,take,end}=main;
  const confirmed=independent[end-1];
  if (!confirmed || confirmed.captured!==take.captured || uciMove(confirmed)!==uciMove(take)
    || independent[end-3].to!==check.to || independent.slice(0,end-1).some(s=>s.captured || s.promotion)
    || proof.best.moves.slice(1,6).some(s=>s.to===take.to && s.captured===take.captured)) return null;
  const loss=nearbyExchangeLoss(move,proof.played);
  const other=nearbyExchangeLoss(move,{moves:[move,...independent]});
  if (Math.min(loss.loss,other.loss)<values[take.captured] || loss.end!==end+1 || other.end!==end+1
    || nearbyExchangeLoss(move,proof.best).loss>=loss.loss) return null;
  const victim={p:'폰을',n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'}[take.captured];
  const setup=end>3?`${actual[0].san} ${actual[1].san} 뒤 `:'';
  const attack=main.simultaneous?`왕과 ${take.to}의 ${victim} 동시에 공격하는 포크를 겁니다.`
    :`체크해 왕 뒤의 ${take.to} ${victim} 노리는 스큐어를 겁니다.`;
  return decide(`${setup}상대가 ${check.san}로 ${attack} ${king.san}로 체크를 피하면 ${take.san}로 잡힙니다.`,end);
}

function exchangeRecovery(before,after,move,root,independent) {
  if(before.depth<12 || before.drawClaim || after.drawClaim || after.terminal
    || lineScore(before,move.color)>-250 || !root || verifiedChildPoints(before,after,move)===null)return null;
  const best=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
  const plan=settledExchange(root.played.moves,root.best.moves,independent,
    {deepDeficit:lineScore(before,move.color)<=-500});
  return plan && contextDecision(plan.kind,plan.key,plan.reason,plan,after.moveReview,best);
}

function delayedMajorExchange(before,after,move,signature) {
  if(after.score.type!=='cp' || before.score.type!=='cp' || after.moveReview.pv[1]!==after.bestmove
    || !after.multipvComplete || before.configKey!==after.configKey || after.depth<before.depth)return null;
  const child=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  const replies=child && rankingPv(move.after,child.pv)?.steps;
  if(!replies)return null;
  return exchangeRecovery(before,after,move,rootEvidence(before,after,move,signature),[move,...replies]);
}

function extraMaterialLossDecision(before,after,move,key,signature,moves,moveIndex) {
  const played=after.moveReview;
  if (!['good','inaccuracy','miss'].includes(key) || before.score.type!=='cp' || played?.score?.type!=='cp'
    || after.score.type!=='cp' || played.pv?.[1]!==after.bestmove) return null;
  const collapse=key==='miss',initial=lineScore(before,move.color);
  const high=Math.max(lineScore(played,move.color),lineScore(after,move.color));
  if (collapse ? initial < -100 || high > -200 || initial-high<250 || before.depth<12
      || before.depth!==played.depth || before.drawClaim || after.drawClaim
    : initial > -250 || initial-high<50) return null;
  const root=rootEvidence(before,after,move,signature);
  const child=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
    && line.pv?.[0]===after.bestmove && sameScore(line.score,after.score));
  if (!root || !child || !after.multipvComplete || before.configKey!==after.configKey || after.depth<before.depth) return null;
  const position=reviewProofRoot(move,moves,moveIndex),continuation=[];
  if (!position || root.played.final.isGameOver() || root.best.final.isGameOver()) return null;
  try {
    if (!replayRankingLine(position,[uciMove(move),...child.pv],continuation) || position.isGameOver()) return null;
  } catch { return null; }
  const actual=nearbyExchangeLoss(move,root.played),independent=nearbyExchangeLoss(move,{moves:continuation}),other=nearbyExchangeLoss(move,root.best);
  const additional=Math.min(actual.loss,independent.loss)-other.loss;
  if (additional<2 || Math.min(actual.loss,independent.loss)<1) return null;
  const recovery=!collapse && exchangeRecovery(before,after,move,root,continuation);
  if(recovery)return recovery;
  // A missed win and a new material loss can occur on the same turn.
  // Override the miss only when the damage on the board outweighs the
  // foregone gain, with the same victim in two completed continuations.
  if (collapse && (Math.min(actual.loss,independent.loss)<=Math.max(1,-other.loss)
    || verifiedChildPoints(before,after,move)===null || root.best.moves.length<4)) return null;
  const takes=continuation.slice(1,independent.end).filter(step=>step.color!==move.color && step.captured);
  const consequence=root.played.moves.slice(1,actual.end).find(step=>step.color!==move.color && step.captured
    && takes.some(reply=>uciMove(reply)===uciMove(step) && reply.captured===step.captured));
  if (!consequence || !root.best.moves[1] || !other.end && root.best.moves.slice(0,6).some(step=>step.captured || step.promotion)) return null;
  if (move.captured==='p' && root.best.moves[0].from===consequence.to
    && new Chess(move.before).attackers(consequence.to,consequence.color).includes(consequence.from)) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv[0]===before.bestmove);
  const target={p:'폰을',n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'}[consequence.captured];
  if (collapse) {
    const exchanges=root.played.moves.slice(1,actual.end);
    const victims=exchanges.filter(step=>step.color!==move.color && step.captured);
    const main=victims.reduce((a,b)=>values[a.captured]>=values[b.captured]?a:b);
    const describe=step=>capturedSquare(step)+'의 '+({p:'폰',n:'나이트',b:'비숍',r:'룩',q:'퀸'}[step.captured]);
    const last=victims.at(-1);
    const setup=checkMove(exchanges[0]) && !exchanges[0].captured && victims[0]===exchanges[2]
      ?`${exchanges[0].san}로 체크하고 ${exchanges[1].san}에 `:'';
    const detail=victims.length===1
      ? `${main.san}로 ${describe(main)}${main.captured==='n'?'를':'을'} 잡습니다.`
      : `${describe(victims[0])}에 이어 ${describe(main===victims[0]?last:main)}까지 잡습니다.`;
    const option=root.best.moves[0].san;
    return contextDecision('material-collapse','blunder',
      `${move.san} 뒤 상대가 ${setup}${detail} 이 수순에서 교환을 마치면 ${actual.loss}점 손해입니다. ${option}로 시작하는 대안과는 기물 점수 ${actual.loss-other.loss}점 차이가 납니다.`,
      {afterMoveEnd:actual.end-1,alternativeEnd:Math.max(2,other.end)},played,best);
  }
  const option=root.best.moves[0],sequence=root.played.moves.slice(1,actual.end);
  const index=sequence.indexOf(consequence);
  const lead=index>0 && index<=3 ? sequence.slice(0,index).map(m=>m.san).join(' ')+' 뒤 ':'';
  const retake=sequence[index+1];
  const trade=retake?.captured && capturedSquare(retake)===consequence.to
    ?`${retake.san}로 되잡아도`:'교환을 마치면';
  return contextDecision('extra-material-loss','mistake',
    `${lead}상대가 ${consequence.san}로 ${capturedSquare(consequence)}의 ${target} 잡습니다. ${trade} ${option.san}로 시작한 수순보다 기물 점수가 최소 ${additional}점 낮습니다.`,
    {afterMoveEnd:actual.end-1,alternativeEnd:Math.max(2,other.end)},played,best);
}

function drawContinuation(position,pv) {
  if (!Array.isArray(pv) || !pv.length) return null;
  const positions=new Map();
  const moves=[];
  const key=()=>position.fen().split(' ').slice(0,4).join(' ');
  try {
    positions.set(key(),0);
    for (const uci of pv.slice(0,18)) {
      if (position.isGameOver()) return null;
      const step=position.move(uci);
      moves.push(step);
      if (position.isInsufficientMaterial()) return {kind:'material',moves};
      if (position.isStalemate()) return {kind:'stalemate',moves};
      const snapshot=key(),earlier=positions.get(snapshot);
      if (earlier!==undefined && moves.slice(earlier).filter(checkMove).length>=2) return {kind:'checks',moves};
      positions.set(snapshot,moves.length);
    }
  } catch { /* A move from another position cannot demonstrate a draw. */ }
  return null;
}

function equalDrawDecision(before,after,move,key,moves,moveIndex) {
  const played=after.moveReview;
  const zero=score=>score?.type==='cp' && score.value===0;
  const near=score=>score?.type==='cp' && Number.isFinite(score.value) && Math.abs(score.value)<=2;
  if (key!=='excellent' || !near(before.score) || !near(played?.score) || !zero(after.score)
    || !hasMoveReview(before,after,move) || before.depth!==played.depth || after.depth<before.depth
    || !before.multipvComplete || !after.multipvComplete || after.configKey!==before.configKey) return null;
  const best=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && sameScore(line.score,before.score) && line.pv?.[0]===before.bestmove);
  const child=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
    && zero(line.score) && line.pv?.[0]===after.bestmove);
  if (!best?.pv?.length || !child?.pv?.length || !played.pv[1]) return null;
  const position=reviewProofRoot(move,moves,moveIndex);
  if (!position) return null;
  const branch=[uciMove(move),...child.pv];
  const playedDraw=drawContinuation(copyHistoryPosition(position),branch);
  if (!playedDraw || playedDraw.moves.length<2 || playedDraw.moves[0].after!==move.after) return null;
  const agreement=drawContinuation(copyHistoryPosition(position),played.pv);
  const other=drawContinuation(position,best.pv);
  if (!agreement && !other) return null;
  // Engines sometimes continue with bare kings. Only use the legal prefix
  // through the draw, and require both searches to reach that very position
  // before treating a tiny rounding difference as immaterial.
  if (!zero(before.score) || !zero(played.score)) {
    if (before.depth<16 || before.drawClaim || after.drawClaim || !['material','stalemate'].includes(playedDraw.kind)
      || agreement?.kind!==playedDraw.kind || agreement.moves.at(-1).after!==playedDraw.moves.at(-1).after
      || best.pv.length<3 || (!other && !rankingPv(move.before,best.pv))) return null;
  }
  const end=playedDraw.moves.at(-1);
  const sequence=playedDraw.moves.slice(-4).map(m=>m.san).join(' ');
  const reason=playedDraw.kind==='material'?`예상 수순에서 ${sequence}까지 두면 체크메이트에 필요한 기물이 남지 않아 무승부입니다.`
    :playedDraw.kind==='stalemate'?`예상 수순에서 ${sequence}까지 두면 ${boardSide(end.color)}은 체크를 주지 않았지만 ${otherSide(end.color)}이 둘 수 있는 수가 없어 스테일메이트입니다.`
    :`이 수순에서는 ${end.san}로 앞서 나온 국면이 반복됩니다. 실전과 대안 모두 동등한 평가를 유지합니다.`;
  const line={pv:branch.slice(0,playedDraw.moves.length),score:child.score,depth:child.depth};
  const alternative=other?{...best,pv:best.pv.slice(0,other.moves.length)}:best;
  return contextDecision('maintains-draw','best',reason,
    {afterMoveEnd:line.pv.length-1,alternativeEnd:Math.min(6,alternative.pv.length)},line,alternative);
}

// Both continuations must send the developed piece back to its home rank.
function lostDevelopment(before,after,move,key,signature) {
  const played=after.moveReview;
  if (key!=='excellent' || !['n','b'].includes(move.piece) || move.captured || before.depth<14
    || move.from[1] !== (move.color==='w'?'1':'8') || move.to[1]===move.from[1]
    || played?.source!=='search' || move.before.split(' ')[5]>10 || before.drawClaim || after.drawClaim
    || ![before,played,after].every(l=>l.score?.type==='cp' && Math.abs(l.score.value)<150)
    || lineScore(before,move.color)-lineScore(played,move.color)<10
    || verifiedChildPoints(before,after,move)===null) return null;
  const root=rootEvidence(before,after,move,signature);
  if (!root || root.best.moves.length<4 || root.played.moves.length<7) return null;
  const child=after.lines.find(l=>l.multipv===1),first=before.lines.find(l=>l.multipv===1);
  const [piece,push,retreat]=root.played.moves;
  if (push.piece!=='p' || !['e4','e5','d4','d5'].includes(push.to) || retreat.from!==piece.to
    || !new Chess(push.after).attackers(piece.to,push.color).includes(push.to)) return null;
  const end=root.played.moves.findIndex((s,i)=>i>2 && s.from===retreat.to && s.color===move.color);
  if (end<4 || end>8 || root.played.moves[end].to[1]!==piece.from[1]
    || root.played.moves.slice(1,end+1).some((s,i)=>s.captured || checkMove(s) || uciMove(s)!==child.pv[i])
    || root.best.moves[0].to===piece.to) return null;
  const type=piece.piece==='n'?'나이트':'비숍';
  const decision=contextDecision('lost-development','good',
    `${piece.san} 뒤 상대가 ${push.san}로 중앙을 넓히며 ${type}${type==='비숍'?'을':'를'} 공격합니다. 이 수순에서는 ${retreat.san}로 피한 뒤 ${root.played.moves[end].san}로 첫 줄까지 물러나 전개가 늦어집니다. 대안은 ${root.best.moves[0].san}입니다.`,
    {afterMoveEnd:end,alternativeEnd:4},played,first);
  if (decision) decision.outcomeLoss=expectedPoints(before.score,move.color)-expectedPoints(played.score,move.color);
  return decision;
}

// Some registered moves develop or support the centre at the cost of a
// tempo. Keep both the numerical cost and the reply that demonstrates it.
// This is not a general exemption for dubious gambits or pawn weakening.
function openingTempoDecision(before,after,move,key,pointsLoss,signature) {
  const played=after.moveReview;
  if (!['book','inaccuracy','mistake'].includes(key) || pointsLoss>=0.10 || move.captured
    || !['n','p'].includes(move.piece) || !isBookMove(move) || before.depth<14
    || ![before,played,after].every(result=>result?.score?.type==='cp' && Math.abs(result.score.value)<100)
    || played.pv?.[1]!==after.bestmove || verifiedChildPoints(before,after,move)===null) return null;
  const record=legalMoveRecord(move);
  if (!record || record.beforeCheck || record.beforePieces.size!==32) return null;
  const proof=rootEvidence(before,after,move,signature);
  const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove);
  const reply=rankingPv(move.after,child.pv)?.steps;
  if (!proof || !reply || proof.best.moves.length<3) return null;
  const actual=proof.played.moves,alternative=proof.best.moves;
  const advance=actual[1],best=alternative[0];
  if (advance?.piece!=='p' || advance.captured || !['d4','d5','e4','e5'].includes(advance.to)
    || checkMove(advance) || ![actual.slice(1),reply].every(line=>line.length>=5
      && materialValue(line[4].after,move.color)>=0 && line.slice(0,5).every(m=>!m.captured || m.captured==='p'))) return null;
  const position=new Chess(move.after),home=move.color==='w'?'1':'8';
  const side=otherSide(move.color);
  let reason;
  if (move.piece==='n' && move.from[1]===home && best.captured==='p' && best.to===advance.from
    && new Chess(advance.after).attackers(move.to,advance.color).includes(advance.to)
    && actual[2].from===move.to && reply[1].from===move.to) {
    const defended=[...record.afterPieces.values()].find(p=>p.type==='p' && p.color===move.color
      && position.attackers(p.square,move.color).includes(move.to)
      && position.moves({square:advance.from,verbose:true}).some(m=>m.to===p.square && m.captured));
    if (!defended) return null;
    reason=`나이트를 전개해 ${defended.square} 폰을 지킵니다. 다만 ${side}이 ${advance.san}로 쫓을 때 ${actual[2].san}로 피하면 나이트를 두 번 움직이게 됩니다. ${best.san}로 먼저 잡으면 그 전진을 막을 수 있습니다.`;
  } else if (move.piece==='p' && ['d','e'].includes(move.from[0]) && move.from[1]===(move.color==='w'?'2':'7')
    && Math.abs(Number(move.from[1])-Number(move.to[1]))===1) {
    const guarded=[...record.afterPieces.values()].find(p=>p.type==='p' && p.color===move.color
      && ['d4','d5','e4','e5'].includes(p.square) && position.attackers(p.square,move.color).includes(move.to)
      && position.moves({verbose:true}).some(m=>m.to===p.square && m.captured));
    const bishop=(move.from[0]==='e'?'f':'c')+home;
    const canDevelop=record.afterPieces.get(bishop);
    if (!guarded || canDevelop?.type!=='b' || canDevelop.color!==move.color
      || !position.attackers(move.from,move.color).includes(bishop)) return null;
    const plan=best.captured==='p' && best.to===advance.from
      ? `${best.san}로 먼저 교환하는 방법도 있습니다.`
      : best.piece==='n' && new Chess(best.after).attackers(advance.to,move.color).includes(best.to)
        ? `${best.san}로 나이트를 전개하면 ${advance.to} 칸을 미리 겨냥할 수 있습니다.`:'';
    if (!plan) return null;
    reason=`${guarded.square} 폰을 지키며 ${bishop} 비숍의 길을 엽니다. ${side}은 ${advance.san}로 중앙에 공간을 확보할 수 있습니다. ${plan}`;
  }
  if (!reason) return null;
  const first=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
  const decision=contextDecision('opening-tempo','book',reason,{afterMoveEnd:2,alternativeEnd:3},played,first);
  if (decision) decision.outcomeLoss=pointsLoss;
  return decision;
}

// A run of checks can explain a level score well before the bare-piece
// ending. Verify both alternatives and the independent reply. Two checks
// alone do not prove perpetual check, a draw claim or a forced line.
function balancedChecks(move,proof,steps,child,alternative) {
  const played=proof.played.moves,other=proof.best.moves;
  const attacking=checkMove(played[0]);
  const offset=attacking?0:1;
  if (!attacking && !legalMoveRecord(move)?.beforeCheck) return null;
  const checks=line=>checkMove(line[offset]) && checkMove(line[offset+2]);
  if (!checks(played) || !checks(other) || !checks([played[0],...steps])) return null;
  let reason;
  if (attacking) {
    reason=`${played[0].san}로 체크합니다. 상대가 ${steps[0].san}로 대응하면 ${steps[1].san}로 다시 체크할 수 있습니다. ${other[0].san}로 시작하는 수순도 평가가 대등합니다.`;
  } else {
    if (steps.length<4 || played[0].piece!=='k' || steps[1].piece!=='k' || steps[3].piece!=='k') return null;
    reason=`왕을 ${move.to}로 옮겨 체크를 피합니다. 예상 수순에서는 ${steps[0].san}에 ${steps[1].san}, ${steps[2].san}에 ${steps[3].san}로 대응해 균형을 지킵니다.`;
  }
  return contextDecision('balanced-checks','best',reason,
    {afterMoveEnd:attacking?2:4,alternativeEnd:offset+3},
    {...child,pv:[uciMove(move),...child.pv]},alternative);
}

// A narrow first place is less convincing if the search before the opponent's
// move chose a different plan and the independent reply overturns the order.
// Keep the root ranking for forcing moves, draws and mere changes of move order.
function competingPlans(before,after,move,key,second,previous,previousMove) {
  const prior=before.moveReview,played=after.moveReview;
  if (key!=='best' || !second || played?.source!=='best' || checkMove(move)
    || move.promotion || before.depth<16 || !before.multipvComplete || before.drawClaim || after.drawClaim
    || played.uci!==before.bestmove || !second.pv?.length
    || ![played,second].every(l=>l.depth===before.depth)
    || ![before,played,second,after].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value))
    || !sameScore(played.score,before.score) || played.rankingReview?.status==='complete')return null;
  const top=lineScore(before,move.color),runner=lineScore(second,move.color),reply=lineScore(after,move.color);
  if (runner>=top || reply>=runner || !reply || !runner
    || !before.lines.some(l=>l.multipv===1 && l.depth===before.depth && sameScore(l.score,before.score)
      && l.pv?.length===played.pv.length && l.pv.every((m,i)=>m===played.pv[i]))
    || verifiedChildPoints(before,after,move)===null)return null;
  const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove && l.depth===after.depth);
  if ([played.pv,second.pv,child.pv].some(pv=>pv.length<4))return null;
  const root=rankingPv(move.before,played.pv)?.steps,other=rankingPv(move.before,second.pv)?.steps;
  if (!root || !other)return null;
  if (played.pv.slice(1,4).every((m,i)=>m===child.pv[i])) {
    const facts=alternateTiming(root,other);
    return facts?contextDecision(facts.kind,facts.key,facts.reason,facts,{...child,pv:[played.uci,...child.pv]},second):null;
  }
  if (!previous || !prior || move.captured || top-runner>30 || previousMove?.after!==move.before
    || previous.configKey!==before.configKey || prior.pv?.[1]!==second.pv[0]
    || !hasMoveReview(previous,before,previousMove) || prior.score.type!=='cp'
    || previous.depth!==before.depth || prior.depth!==before.depth
    || [played.pv[2],child.pv[1]].includes(second.pv[0]) || second.pv[2]===played.uci
    || !legalMoveRecord(previousMove) || !rankingPv(previousMove.before,prior.pv))return null;
  return contextDecision('competing-plans','excellent','',{afterMoveEnd:3,alternativeEnd:3},
    {...child,pv:[played.uci,...child.pv]},second);
}

function concessionDecision(before,after,move,key,signature,second) {
  const actual=after.moveReview,leading=key==='best';
  if (!['excellent','best','good'].includes(key) || !actual || move.promotion || before.drawClaim || after.drawClaim
    || !before.multipvComplete || before.depth<14 || actual.depth!==before.depth
    || ![before,actual,after].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value)))return null;
  const other=leading?second:before.lines?.find(l=>l.multipv===1 && l.depth===before.depth && l.pv?.[0]===before.bestmove);
  if(!other || other.score?.type!=='cp' || !other.pv?.length || other.pv[0]===actual.uci
    || !Array.isArray(actual.pv) || actual.pv.length<4 || other.pv.length<3 || !hasMoveReview(before,after,move))return null;
  // Skip replays for families of moves that cannot produce these tactics.
  if (leading ? move.captured || !['b','n','k','r'].includes(move.piece)
    : !['n','p','b'].includes(move.piece) && move.captured!=='p')return null;
  if (!leading && actual.pv[1]!==after.bestmove && !(move.piece==='n' && move.captured==='p'))return null;
  const top=lineScore(before,move.color),reply=lineScore(after,move.color);
  if (leading) {
    if (actual.source!=='best' || !sameScore(actual.score,before.score) || actual.uci!==before.bestmove
      || !before.lines.some(l=>l.multipv===1 && l.depth===before.depth && sameScore(l.score,before.score)
        && l.pv?.length===actual.pv.length && l.pv.every((s,i)=>actual.pv[i]===s))
      || top-lineScore(other,move.color)>50 || top<lineScore(other,move.color))return null;
  } else if (!['candidate','search'].includes(actual.source) || confirmedTopCandidate(before,after,move,signature)
    || top<=Math.min(reply,lineScore(actual,move.color)))return null;
  if (verifiedChildPoints(before,after,move)===null)return null;
  const played=rankingPv(move.before,actual.pv)?.steps,alternative=rankingPv(move.before,other.pv)?.steps;
  const child=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
  const replies=rankingPv(move.after,child.pv)?.steps;
  if(!played || !alternative || !replies)return null;
  const facts=concreteConcession(played,alternative,replies,leading);
  if(!facts)return null;
  return contextDecision(facts.kind,facts.key,facts.reason,facts,
    facts.useChild?{...child,pv:[actual.uci,...child.pv]}:actual,other);
}

function kingTempoDecision(before,after,move,key,signature) {
  const actual=after.moveReview;
  if (!['best','excellent'].includes(key) || move.piece!=='k' || move.captured || before.depth<16
    || before.drawClaim || after.drawClaim || !actual || !['search','candidate'].includes(actual.source)
    || actual.uci===before.bestmove || ![before,after,actual].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value))
    || verifiedChildPoints(before,after,move)===null)return null;
  const tied=key==='best' && actual.source==='candidate' && sameScore(actual.score,before.score)
    && before.lines.some(l=>l.multipv>1 && l.depth===before.depth && sameScore(l.score,before.score)
      && l.pv?.length===actual.pv.length && l.pv.every((s,i)=>s===actual.pv[i]));
  if(key==='best' && !tied)return null;
  const proof=rootEvidence(before,after,move,signature);
  if(!proof)return null;
  const child=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
  const facts=checkTempo(proof.played.moves,proof.best.moves,rankingPv(move.after,child.pv)?.steps??[],tied);
  return facts?contextDecision(facts.kind,facts.key,facts.reason,facts,actual,before.lines.find(l=>l.multipv===1)):null;
}

// A move missing from the short list may have a fully competitive plan.
// Require a second, unrestricted search of its reply, not just a high
// score in the played-only search. Preserve the engine's actual ranking.
function sustainedPlanDecision(before,after,move,key,signature) {
  const actual=after.moveReview;
  if (key!=='excellent' || !actual || move.promotion || before.drawClaim || after.drawClaim || before.depth<16
    || !before.multipvComplete || actual.uci===before.bestmove || actual.depth!==before.depth
    || ![before,actual,after].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value)))return null;
  const top=lineScore(before,move.color),played=lineScore(actual,move.color),reply=lineScore(after,move.color);
  if (reply<top || top-played>20)return null;
  if (move.piece==='r' && !move.captured && legalMoveRecord(move)?.beforePieces.size===5
    && hasMoveReview(before,after,move) && actual.pv.length>=3) {
    const end=drawContinuation(new Chess(move.before),actual.pv.slice(0,3));
    if(end?.kind==='material' && end.moves.length===3) {
      const child=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && sameScore(l.score,after.score));
      if (!child || !actual.pv.slice(1,3).every((s,i)=>s===child.pv[i]))return null;
      // Stop at insufficient material even when the engine emits more plies.
      after={...after,lines:[{...child,pv:child.pv.slice(0,2)}],moveReview:{...actual,pv:actual.pv.slice(0,3)}};
      signature=gradingEvidenceSignature(before,after,move);
    }
  }
  if(verifiedChildPoints(before,after,move)===null)return null;
  const proof=rootEvidence(before,after,move,signature);
  if(!proof)return null;
  const first=before.lines.find(l=>l.multipv===1);
  const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove && l.depth===after.depth);
  const replies=rankingPv(move.after,child.pv)?.steps;
  if (!replies)return null;
  const facts=sustainedPlan(proof.played.moves,proof.best.moves,replies,played>top && reply>top);
  return facts?contextDecision(facts.kind,'best',facts.reason,facts,{...child,pv:[actual.uci,...child.pv]},first):null;
}

function counterplayDecision(before,after,move,key,signature) {
  const actual=after.moveReview;
  if (!['good','excellent'].includes(key) || before.depth<12 || after.depth<14 || before.drawClaim || after.drawClaim || move.promotion
    || !['candidate','search'].includes(actual?.source) || actual.uci===before.bestmove
    || ![before,actual,after].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value))
    || confirmedTopCandidate(before,after,move,signature))return null;
  const gap=lineScore(before,move.color)-lineScore(after,move.color);
  const close=key==='excellent' && before.depth>=14 && after.depth>=16
    && expectedPoints(before.score,move.color)-expectedPoints(after.score,move.color)>=0.02
    && lineScore(after,move.color)<lineScore(actual,move.color);
  const minimum=key==='good' && ['n','q'].includes(move.piece)?30:100;
  if ((!close && gap<minimum) || verifiedChildPoints(before,after,move)===null)return null;
  const first=before.lines?.find(l=>l.multipv===1 && l.depth===before.depth && sameScore(l.score,before.score)
    && l.pv?.[0]===before.bestmove);
  if (!first || !before.multipvComplete)return null;
  const child=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
  const replies=rankingPv(move.after,child.pv)?.steps;
  if (!replies)return null;
  const proof=rootEvidence(before,after,move,signature);
  // A bounded search of the played move can finish a ply early. Never use
  // its lower-depth score. Accept only a fully reproduced check and capture
  // from the independent, full-depth reply against a full-depth alternative.
  const corroborated=!proof && gap>=100 && actual.depth===before.depth-1 && actual.depth>=14
    && replies[0]?.san.endsWith('+') && replies[2]?.captured && actual.pv?.length>=4
    && replies.slice(0,3).every((m,i)=>actual.pv[i+1]===uciMove(m) || i===1 && m.piece==='k'
      && actual.pv[i+1]?.slice(0,2)===m.from);
  if(!proof && !corroborated)return null;
  const played=proof?.played.moves??rankingPv(move.before,actual.pv)?.steps;
  const best=proof?.best.moves??rankingPv(move.before,first.pv)?.steps;
  if(!played || !best)return null;
  const facts=candidateCounterplay(played,best,replies,{gap,close:close && !!proof});
  if(!facts)return null;
  return contextDecision(facts.kind,facts.key,facts.reason,facts,{...child,pv:[actual.uci,...child.pv]},first);
}

// Check whether a narrow second choice repeats a concrete plan from the
// preceding position. An isolated search score cannot establish this.
function corroboratedChoice(before,after,move,key,signature,previous,previousMove) {
  const played=after.moveReview,prior=before.moveReview;
  if (key!=='excellent' || before.depth<16 || before.drawClaim || after.drawClaim || move.promotion
    || played?.source!=='candidate' || !previous || previousMove?.after!==move.before
    || previous.depth!==before.depth || prior?.depth!==before.depth || previous.configKey!==before.configKey
    || !hasMoveReview(previous,before,previousMove) || prior.pv[1]!==played.uci || prior.pv[2]!==played.pv[1]
    || ![before,played,after,prior].every(line=>line.score?.type==='cp' && Number.isFinite(line.score.value))) return null;
  const gap=lineScore(before,move.color)-lineScore(played,move.color);
  if (gap<=0 || gap>10 || lineScore(after,move.color)<lineScore(before,move.color)-2) return null;
  const runner=before.lines?.find(l=>l.multipv===2 && l.depth===before.depth && sameScore(l.score,played.score)
    && l.pv?.length===played.pv.length && l.pv.every((uci,i)=>uci===played.pv[i]));
  if (!runner || !legalMoveRecord(previousMove) || !rankingPv(previousMove.before,prior.pv)
    || verifiedChildPoints(before,after,move)===null) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || proof.played.moves.length<4 || proof.best.moves.length<4) return null;
  const first=before.lines.find(l=>l.multipv===1);
  const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove);
  if (child.pv.length<3) return null;
  const [step,reply,follow]=proof.played.moves;
  const sameReply=played.pv[1]===child.pv[0];
  const trade=step.captured && (step.piece===step.captured || checkMove(step))
    && reply.captured===step.piece && reply.to===step.to && sameReply;
  const push=step.piece==='p' && !step.captured && prior.pv[3]===played.pv[2]
    && (sameReply || (checkMove(step) && reply.piece==='k' && follow.piece==='k' && child.pv[1]===played.pv[2]));
  if (!trade && !push) return null;
  return contextDecision('corroborated-choice','best','',
    {afterMoveEnd:3,alternativeEnd:3},{...child,pv:[played.uci,...child.pv]},first);
}

// Small endgames often reorder when the two searches take different routes
// to the same exchange. Do not infer a forced draw from a score near zero.
function levelResources(before,after,move,key) {
  const review=after.moveReview;
  if (key!=='excellent' || before.depth<16 || before.drawClaim || after.drawClaim
    || move.captured || move.promotion || !before.multipvComplete || !hasMoveReview(before,after,move)
    || !['search','candidate'].includes(review.source) || review.depth!==before.depth) return null;
  const second=before.lines?.find(l=>l.multipv===2 && l.depth===before.depth);
  if (![before,review,second,after].every(l=>l?.score?.type==='cp' && Math.abs(l.score.value)<=8)
    || second.pv?.[0]===before.bestmove || !legalMoveRecord(move)) return null;
  const size=legalMoveRecord(move).beforePieces.size;
  if (size>12) return null;
  // Stockfish sometimes continues a line after the last material capable
  // of mating disappears. Stop precisely there without mutating the cache.
  function prefix(fen,line) {
    if (!line) return null;
    const draw=drawContinuation(new Chess(fen),line.pv);
    const pv=draw?.kind==='material'?line.pv.slice(0,draw.moves.length):line.pv;
    const result=rankingPv(fen,pv);
    return result?{...line,pv,steps:result.steps}:null;
  }
  const first=prefix(move.before,before.lines.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score)));
  const runner=prefix(move.before,second),played=prefix(move.before,review);
  const child=prefix(move.after,after.lines?.find(l=>l.multipv===1 && l.depth===after.depth
    && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score)));
  if (!first || !runner || !played || !child || played.pv.length<5 || child.pv.length<3
    || first.pv.length<2 || verifiedChildPoints(before,{...after,lines:[child]},move)===null) return null;
  const steps=child.steps,actual=played.steps.slice(1);
  const explain=(end,text,line=child)=>contextDecision('level-resources','best',text,
    {afterMoveEnd:end,alternativeEnd:Math.min(first.pv.length,4)},{...line,pv:[uciMove(move),...line.pv]},first);
  const route=end=>steps.slice(0,end).map(m=>m.san).join(' ');
  // A check cycle returning to the same position, including rights and
  // player to move, can be shown directly in the played branch.
  if (played.source==='candidate' && runner.pv[0]===played.uci && sameScore(played.score,runner.score)
    && !played.score.value && !after.score.value && checkMove(actual[0]) && checkMove(actual[2])
    && drawContinuation(new Chess(move.after),child.pv)?.kind==='checks') {
    const cycle=drawContinuation(new Chess(move.after),child.pv).moves;
    return explain(cycle.length,`예상 수순에서 ${cycle.slice(-4).map(m=>m.san).join(' ')}까지 이어지면 앞서 나온 국면이 반복됩니다. 이 수순에서는 균형을 지킬 수 있습니다.`);
  }
  if (size<=6 && steps[0].from===actual[0].from && steps[0].to===actual[0].to
    && !steps.slice(0,3).some(m=>m.promotion)) {
    const exchange=steps.slice(1,8).findIndex((step,i)=>step.captured && steps[i].captured
      && steps[i].to===step.to && step.piece==='k' && step.captured==='r' && ['b','n'].includes(steps[i].captured));
    if (exchange>=0) {
      const end=exchange+2;
      const minor=steps[end-2].captured==='b'?'비숍을':'나이트를';
      const rest=new Chess(steps[end-1].after).board().flat().filter(Boolean);
      if (rest.every(p=>p.type==='k' || p.type==='p') && rest.some(p=>p.type==='p'))
        return explain(end,`${move.san} 뒤 ${route(end)}로 이어지면 ${steps[end-1].to}에서 룩과 ${minor} 교환해 왕과 폰만 남습니다. 이 수순의 평가는 대등합니다.`);
    }
    if (played.score.value===0 && after.score.value===0 && steps[0].piece==='r' && actual[2].piece==='r'
      && steps[2].piece==='r' && actual[2].to===steps[2].to && !steps.slice(0,3).some(m=>m.captured))
      return explain(3,`${move.san} 뒤 상대가 ${steps[0].san}로 룩을 돌리면 ${steps[1].san}로 대응할 수 있습니다. ${steps[2].san}까지 이어져도 균형을 유지합니다.`);
  }
  if (before.score.value!==0 || (runner.score.value!==0 && after.score.value!==0)) return null;
  if (size===4 && steps[0].captured==='p' && actual[0].captured==='p' && steps[0].to===actual[0].to
    && steps[1].piece==='k' && !after.score.value && !steps[1].captured)
    return explain(2,`${move.san}로 왕을 옮깁니다. 상대가 ${steps[0].san}로 폰을 잡아도 ${steps[1].san}로 대응해 균형을 지킬 수 있습니다.`);
  const pair=steps.slice(1,6).findIndex((m,i)=>m.captured==='p' && steps[i].captured==='p'
    && !m.promotion && !steps[i].promotion && !steps.slice(0,i).some(s=>s.captured || s.promotion));
  if (pair<0) return null;
  const end=pair+2,one=steps[pair],two=steps[pair+1];
  const sameCapture=(a,b)=>a?.piece===b.piece && a.color===b.color && a.to===b.to && a.captured===b.captured;
  const common=actual.some((m,i)=>sameCapture(m,one) && sameCapture(actual[i+1],two));
  if (!common && (!(checkMove(one) || checkMove(two)) || (played.score.value && after.score.value))) return null;
  const intro=checkMove(move)?`${move.san}로 체크합니다.`:`${move.san} 뒤`;
  return explain(end,`${intro} ${route(end)}로 이어지면 ${one.to}와 ${two.to}에서 서로 폰을 하나씩 잡아 균형을 유지합니다.`);
}

function equalEndgameDecision(before,after,move,key,signature) {
  const played=after.moveReview;
  const zero=score=>score?.type==='cp' && score.value===0;
  if (key!=='excellent' || before.depth<16 || !zero(before.score) || !zero(after.score)
    || played?.score?.type!=='cp' || Math.abs(played.score.value)>2 || before.drawClaim || after.drawClaim
    || move.promotion) return null;
  const runner=before.lines?.find(l=>l.multipv===2 && l.depth===before.depth);
  if (!runner || runner.pv?.[0]===before.bestmove || runner.score?.type!=='cp'
    || !Number.isFinite(runner.score.value) || Math.abs(runner.score.value)>2
    || (!rankingPv(move.before,runner.pv) && !(zero(runner.score)
      && drawContinuation(new Chess(move.before),runner.pv)?.kind==='material'))
    || verifiedChildPoints(before,after,move)!==0.5) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || proof.played.moves.length<4 || proof.best.moves.length<4) return null;
  const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove);
  const steps=rankingPv(move.after,child.pv)?.steps;
  if (!steps || steps.length<3) return null;
  const alternative=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  if (zero(played.score) && zero(runner.score)) {
    const decision=balancedChecks(move,proof,steps,child,alternative);
    if (decision) return decision;
  }
  // For a named second candidate, a fresh 0.00 and the same continuation
  // through five further plies can resolve a two-centipawn ordering margin.
  const sameLine=played.source==='candidate' && runner.pv[0]===played.uci && sameScore(played.score,runner.score)
    && child.pv.length>=5 && child.pv.slice(0,5).every((uci,i)=>played.pv[i+1]===uci && runner.pv[i+1]===uci);
  if (sameLine) return contextDecision('level-confirmed-line','best','',
    {afterMoveEnd:5,alternativeEnd:Math.min(5,alternative.pv.length)},
    {...child,pv:[uciMove(move),...child.pv]},alternative);
  if (move.captured || legalMoveRecord(move)?.beforePieces.size>12) return null;
  // A rounded zero after the move is not enough. For a nonzero played
  // score, also require the same forcing reply or a repeated check cycle.
  if (!zero(played.score) && !(played.pv[1]===after.bestmove && (checkMove(move) || checkMove(steps[0])))
    && !drawContinuation(new Chess(move.after),child.pv)) return null;
  return contextDecision('equal-endgame-candidates','best','',
    {afterMoveEnd:Math.min(6,child.pv.length),alternativeEnd:Math.min(6,alternative.pv.length)},
    {...child,pv:[uciMove(move),...child.pv]},alternative);
}

// A recapture may leave a different piece hanging. Check whether that
// piece itself could have made the recapture, independently of how the
// previous move was graded.
function missedRecaptureTarget(before,after,move,key,signature,moves,moveIndex) {
  if (!['mistake','miss'].includes(key) || move.captured || checkMove(move) || before.depth<12
    || before.drawClaim || after.drawClaim || !Array.isArray(moves) || !Number.isInteger(moveIndex)
    || ![before,after,after.moveReview].every(line=>line?.score?.type==='cp')
    || !directRecapture(moves[moveIndex-1],moves[moveIndex-2]))return null;
  const previous=moves[moveIndex-1];
  if (previous.after!==move.before || previous.color===move.color || before.bestmove===uciMove(move)
    || verifiedChildPoints(before,after,move)===null)return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof)return null;
  const [take]=proof.best.moves,[,check,escape]=proof.played.moves;
  if (!escape || !['n','b','r','q'].includes(take.captured) || take.to===previous.to || !checkMove(check)
    || after.bestmove!==uciMove(check) || take.promotion || escape.piece!=='k')return null;
  const alternate=legalMoveRecord(previous) && new Chess(previous.before).moves({verbose:true})
    .find(m=>m.from===take.to && m.to===previous.to && m.captured===previous.captured);
  if(!alternate || new Chess(take.after).moves({verbose:true}).some(m=>m.captured && m.to===take.to))return null;
  const name={n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을'}[take.captured];
  const best=before.lines.find(l=>l.multipv===1);
  return contextDecision('missed-recapture-target','miss',
    `상대가 ${previous.to}에서 되잡은 뒤 ${take.to}의 ${name} 잡을 기회가 생겼습니다. ${take.san}로 잡으면 바로 되잡히지 않습니다. ${move.san} 뒤에는 오히려 ${check.san}로 체크를 받습니다.`,
    {afterMoveEnd:2,alternativeEnd:1},after.moveReview,best);
}

// Keep a move's original verdict unless the comparison is reproducible
// in two completed analyses and the alternative is directly playable.
function planComparison(before,after,move,key,second,signature) {
  if(!['good','inaccuracy','mistake','miss','excellent'].includes(key) || !second || before.depth<12
    || before.drawClaim || after.drawClaim || after.terminal || before.bestmove===uciMove(move))return null;
  const actual=after.moveReview;
  if(![before,second,actual,after].every(line=>line?.score?.type==='cp' && Number.isFinite(line.score.value))
    || !['search','candidate'].includes(actual.source) || actual.depth!==before.depth)return null;
  const [top,played,childScore]=[before,actual,after].map(line=>lineScore(line,move.color));
  const low=Math.min(Math.abs(played),Math.abs(childScore));
  const holds=top*played>0 && top*childScore>0 && low>=200;
  const checking=checkMove(move) && ['inaccuracy','good'].includes(key) && holds;
  const close=key==='excellent' && actual.source==='candidate' && Math.abs(top-childScore)<=35
    && (Math.abs(top)<=20 && Math.abs(played)<=20 || Math.min(top,played,childScore)>=500);
  const trading=move.captured && (close || key!=='excellent' && holds);
  const onlyPawns=/^[kKpP1-8/]+$/.test(move.before.split(' ')[0]);
  const quiet=!move.captured && !checkMove(move) && key!=='miss' && top*played>0 && top*childScore>0
    && (onlyPawns && Math.abs(top)>=150 && low>=150 || key!=='excellent' && top>=300
      && played>=200 && childScore>=300 && childScore>=top-75 && childScore>played);
  const tempo=(['excellent','good','mistake'].includes(key) || key==='inaccuracy' && move.piece==='p')
    && top>played && top>childScore
    && actual.pv?.[1]===after.bestmove && after.depth>=before.depth && !move.promotion && !checkMove(move)
    && !actual.rankingReview && (top<0 || top<=200 && move.piece==='n');
  // Small CP swings do not say whether development actually cost a tempo.
  // Compare completed lines only, and leave a deeper ranking review intact.
  const opening=(key==='excellent' || key==='good') && !actual.rankingReview && !move.promotion
    && before.depth>=14 && after.depth>=before.depth && top>played && top-played<=50
    && top-childScore<=55 && Math.abs(top)<=200 && lineScore(second,move.color)<=top
    && move.before.split(' ')[0].replace(/[^a-z]/gi,'').length>=22
    && (actual.source==='candidate' || actual.uci!==second.pv?.[0]);
  if(!checking && !trading && !quiet && !tempo && !opening)return null;
  // With timed search an independent reply may finish up to three plies
  // earlier. Use it only to corroborate the board pattern, never to rank
  // close candidates or replace an equal-depth score.
  if(after.depth<before.depth) {
    const corroboratesPawn=onlyPawns && quiet && childScore>=played && top>0;
    if(!(corroboratesPawn || checking && low>=450) || after.depth<13 || before.depth-after.depth>3
      || after.requestedDepth!==before.requestedDepth || !Number.isInteger(before.requestedDepth)
      || !after.multipvComplete || after.configKey!==before.configKey)return null;
  } else if(verifiedChildPoints(before,after,move)===null)return null;
  const proof=rootEvidence(before,after,move,signature);
  if(!proof)return null;
  const best=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove && l.depth===before.depth);
  const child=after.lines?.find(l=>l.multipv===1 && l.pv?.[0]===after.bestmove && l.depth===after.depth && sameScore(l.score,after.score));
  if(!child)return null;
  const other=rankingPv(move.before,second.pv)?.steps;
  const replies=rankingPv(move.after,child.pv)?.steps;
  if(!other || !replies || other.length<2 || replies.length<3
    || proof.played.moves.length<4 || proof.best.moves.length<4
    || actual.source==='candidate' && (!sameScore(second.score,actual.score) || second.pv.length!==actual.pv.length
      || second.pv.some((u,i)=>u!==actual.pv[i])))return null;
  const lines=[proof.played.moves,proof.best.moves,replies];
  const plan=(tempo && forcingTempo(...lines,key,top,played,childScore))
    || (checking && checkWithFollowup(...lines,other,low>=350 && Math.abs(top)>=350))
    || (trading && exchangePlan(...lines,key,{leading:top>0,trailing:top<0,close}))
    || (quiet && continuingThreat(...lines,other,{winning:top>0,secure:Math.abs(top)>=300 && Math.abs(childScore)>=300,onlyPawns}))
    || (opening && openingInitiative(...lines,key,top-played,top-childScore));
  if(!plan)return null;
  const branch=plan.independent?{...child,pv:[actual.uci,...child.pv]}:actual;
  return contextDecision(plan.kind,plan.key,plan.reason,plan,branch,best);
}

// Use the same witnessed branch for the grade, explanation and playback.
// A different reply in the child search may expose the tactical consequence
// sooner. In that case bind its own PV and score, not the root's score.
function compareDefenses(before,after,move,key,second,signature) {
  const actual=after.moveReview;
  if (!second || !['excellent','good','inaccuracy','mistake','best','blunder'].includes(key)
    || !hasMoveReview(before,after,move) || before.drawClaim || after.drawClaim || after.terminal
    || !before.configKey || before.configKey!==after.configKey || actual.rankingReview?.status==='complete'
    || !after.multipvComplete || !Number.isInteger(before.depth) || before.depth<12 || !Number.isInteger(actual.depth)
    || actual.depth<12 || actual.depth>before.depth
    || !Number.isInteger(after.depth) || after.depth<before.depth-1 || actual.pv?.length<3
    || ![before,second,after,actual].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value)))return null;
  const score=l=>lineScore(l,move.color),top=score(before),played=score(actual),child=score(after);
  const leading=before.bestmove===actual.uci;
  if (top<score(second) || top<played || leading!==(key==='best'))return null;
  if (leading && !(top>=300 && move.piece==='q' || top<= -300 && ['b','r'].includes(move.piece)))return null;
  if (!leading && top>0 && key!=='inaccuracy')return null;
  if (!leading && (top> -300 ? !(move.piece==='b' || move.piece==='k' || move.piece==='p' && move.captured)
    : !['b','r','n','k'].includes(move.piece)))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const response=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth
    && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  if (!first || !response || !Array.isArray(actual.pv) || !Array.isArray(second.pv)
    || actual.source!==(leading?'best':actual.uci===second.pv[0]?'candidate':'search'))return null;
  const option=leading?second:first,bound=leading?first:actual.source==='candidate'?second:actual;
  if (!sameScore(bound.score,actual.score) || !Array.isArray(bound.pv) || bound.pv.length!==actual.pv.length
    || bound.pv.some((s,i)=>s!==actual.pv[i]) || !legalMoveRecord(move))return null;
  // A time-limited search may stop early. Never publish the shorter line.
  // Only change a grade if a full child search reproduces its first four replies.
  const shorter=actual.depth<before.depth;
  if (shorter && (actual.source!=='search' || after.depth<before.depth || !Array.isArray(response.pv)))return null;
  const proof=leading || shorter?null:rootEvidence(before,after,move,signature);
  const line=leading || shorter?rankingPv(move.before,actual.pv)?.steps:proof?.played.moves;
  const other=leading || shorter?rankingPv(move.before,option.pv)?.steps:proof?.best.moves;
  if (!line || !other || line[0]?.after!==move.after || other[0]?.before!==move.before)return null;
  const replies=rankingPv(move.after,response.pv)?.steps;
  if (!replies)return null;
  const plan=defensiveConsequences(line,other,[line[0],...replies],{key,leading,top,played,child});
  if (!plan || shorter && (!plan.independent || plan.key!==key &&
    (actual.pv.length<5 || actual.pv.slice(1,5).some((s,i)=>s!==response.pv[i]))))return null;
  const witness=plan.independent?{...response,pv:[actual.uci,...response.pv]}:actual;
  return contextDecision(plan.kind,plan.key,plan.reason,plan,witness,option);
}

function continuationTiming(before,after,move,key,second,recapture) {
  const actual=after.moveReview;
  if (!second || !['best','excellent'].includes(key) || !hasMoveReview(before,after,move)
    || !Number.isInteger(before.depth) || !Number.isInteger(after.depth)
    || before.depth<14 || actual.depth!==before.depth || after.depth<before.depth-1
    || before.drawClaim || after.drawClaim || after.terminal || !after.multipvComplete
    || actual.rankingReview?.status==='complete' || !before.configKey || before.configKey!==after.configKey
    || ![before,second,after,actual].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value))
    || !Array.isArray(actual.pv) || actual.pv.length<3 || !Array.isArray(second.pv))return null;
  const leading=actual.uci===before.bestmove;
  const trade=move.captured && !checkMove(move) && (leading || recapture);
  const tempo=!leading && (!move.captured || move.piece==='r' && move.captured==='p');
  if (!(trade || tempo) || leading!==(key==='best') || move.promotion)return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const response=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  if (!first || !response || first.pv.length<3 || second.pv.length<3 || typeof second.pv[0]!=='string'
    || typeof first.pv[0]!=='string' || typeof first.pv[2]!=='string' || typeof second.pv[2]!=='string')return null;
  const other=leading?second:first;
  // Avoid replaying three full lines when the routes cannot share
  // a capture, a recapture square, or a tactical follow-up.
  if (leading && move.to!==other.pv[0].slice(2,4) && move.from!==other.pv[0].slice(0,2)
    && move.to!==other.pv[2].slice(2,4) && move.captured!=='r')return null;
  if (!leading && !trade && (move.piece==='k' || (move.piece==='q' && !checkMove(move))
    || (move.piece==='r' && !move.captured && !checkMove(move) && actual.pv[2]?.slice?.(0,2)!==move.to)))return null;
  const source=leading?'best':actual.uci===second.pv[0]?'candidate':'search';
  const root=source==='search'?actual:leading?first:second;
  const score=l=>lineScore(l,move.color),gap=Math.abs(score(actual)-score(other));
  if (gap>(tempo?110:50) || score(first)<score(second) || actual.source!==source || !sameScore(root.score,actual.score)
    || root.pv.length!==actual.pv.length || root.pv.some((s,i)=>s!==actual.pv[i]) || !legalMoveRecord(move))return null;
  const played=rankingPv(move.before,root.pv)?.steps,alternative=rankingPv(move.before,other.pv)?.steps;
  const replies=rankingPv(move.after,response.pv)?.steps;
  if (!played || !alternative || !replies || played[0].after!==move.after)return null;
  const view={key,leading,recapture,gap,score:score(root),replyScore:score(response)};
  const plan=(trade && captureTiming(played,alternative,[move,...replies],view))
    || (tempo && initiativeTiming(played,alternative,[move,...replies],view));
  const actualBranch=plan?.independent?{...response,pv:[actual.uci,...response.pv]}:root;
  return plan && contextDecision(plan.kind,plan.key,plan.reason,plan,actualBranch,other);
}

function orderComparison(before,after,move,key,second) {
  const actual=after.moveReview;
  if (!['best','excellent'].includes(key) || !second || !hasMoveReview(before,after,move)
    || !Number.isInteger(before.depth) || !Number.isInteger(after.depth)
    || before.depth<14 || actual.depth!==before.depth || after.depth<before.depth-1
    || before.drawClaim || after.drawClaim || after.terminal || !after.multipvComplete
    || actual.rankingReview?.status==='complete' || !before.configKey || before.configKey!==after.configKey
    || ![before,second,after,actual].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value))
    || (!['p','k','r'].includes(move.piece) && !checkMove(move)) || !Array.isArray(actual.pv) || actual.pv.length<3)return null;
  const leading=actual.uci===before.bestmove, option=leading?second.pv[0]:before.bestmove;
  if (leading ? key!=='best' || actual.source!=='best' : actual.source!=='candidate' || actual.uci!==second.pv[0])return null;
  // The other move can occur later, or start from the same square. If the
  // target moves to interpose, the independent reply can still show its capture.
  if (typeof option!=='string' || (option.slice(0,2)!==move.from && !actual.pv.slice(2,6).includes(option)
    && !(leading && checkMove(move) && option.slice(2,4)===actual.pv[1]?.slice(0,2))))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const response=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  if (!first || !response || !Array.isArray(second.pv) || first.pv.length<3 || second.pv.length<3)return null;
  const gap=lineScore(first,move.color)-lineScore(second,move.color);
  const root=leading?first:second,other=leading?second:first;
  if (gap<0 || gap>30 || !sameScore(root.score,actual.score) || root.pv.length!==actual.pv.length
    || root.pv.some((s,i)=>s!==actual.pv[i]) || !legalMoveRecord(move))return null;
  const played=rankingPv(move.before,root.pv)?.steps,alternative=rankingPv(move.before,other.pv)?.steps;
  const replies=rankingPv(move.after,response.pv)?.steps;
  if (!played || !alternative || !replies || played[0].after!==move.after)return null;
  const plan=convergingMoveOrders(played,alternative,[move,...replies],{
    key,leading,gap,score:lineScore(root,move.color),replyScore:lineScore(response,move.color)
  });
  return plan && contextDecision(plan.kind,plan.key,plan.reason,plan,root,other);
}

// Compare plans only when the previous review, both root candidates and the
// independent reply can all be replayed from their respective positions.
function candidatePlanDecision(before,after,move,key,second,previous,previousMove) {
  const actual=after.moveReview,prior=before.moveReview;
  if (!['best','excellent'].includes(key) || move.promotion || !second || !previous || !prior
    || previousMove?.after!==move.before || before.depth<14 || !before.multipvComplete
    || before.drawClaim || after.drawClaim || after.terminal || actual?.rankingReview?.status==='complete'
    || previous.configKey!==before.configKey || previous.depth!==before.depth || prior.depth!==before.depth
    || actual?.depth!==before.depth || after.depth<before.depth || !prior.pv?.[1]
    || !hasMoveReview(previous,before,previousMove) || !hasMoveReview(before,after,move)
    || ![before,second,actual,after,prior].every(l=>l.score?.type==='cp' && Number.isFinite(l.score.value)))return null;
  const [top,runner,played,reply]=[before,second,actual,after].map(l=>lineScore(l,move.color));
  const leading=actual.uci===before.bestmove,anticipated=prior.pv[1]===actual.uci;
  if (top<runner || (key==='best' ? top-runner>5 && !move.san.startsWith('O-O') : leading || !anticipated && top-played>5))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const matches=l=>sameScore(l.score,actual.score) && l.pv.length===actual.pv.length
    && actual.pv.every((u,i)=>u===l.pv[i]);
  if (!first || (leading ? actual.source!=='best' || !matches(first)
    : actual.source==='candidate' ? !matches(second)
    : actual.source!=='search' || actual.uci===second.pv[0] || key==='best'))return null;
  if (!legalMoveRecord(previousMove) || !rankingPv(previousMove.before,prior.pv)
    || verifiedChildPoints(before,after,move)===null)return null;
  const response=after.lines.find(l=>l.multipv===1 && l.depth===after.depth
    && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  const alternative=leading?second:first;
  const line=rankingPv(move.before,actual.pv)?.steps,other=rankingPv(move.before,alternative.pv)?.steps;
  const replies=response && rankingPv(move.after,response.pv)?.steps;
  if (!line || !other || !replies || line[0]?.after!==move.after || [line,other,replies].some(l=>l.length<3)
    || (actual.source==='search' && !rankingPv(move.before,second.pv)))return null;
  const plan=compareCandidatePlans(line,other,[move,...replies],{
    key,leading,top,runner,played,reply,prior:prior.pv.slice(1),previousMove,ranked:actual.source==='candidate'
  });
  return plan && contextDecision(plan.kind,plan.key,plan.reason,plan,
    plan.independent?{...response,pv:[actual.uci,...response.pv]}:actual,alternative);
}

function turningPointDecision(before,after,move,key,second,signature) {
  const record=after.moveReview;
  if(!['mistake','blunder','inaccuracy','miss'].includes(key) || before.depth<12 || before.drawClaim || after.drawClaim
    || after.terminal || !second || before.bestmove===uciMove(move)
    || ![before,second,record,after].every(l=>l?.score?.type==='cp' && Number.isFinite(l.score.value))
    || before.depth!==record.depth || after.depth<before.depth || !after.multipvComplete || before.configKey!==after.configKey)return null;
  const [top,runner,played,independent]=[before,second,record,after].map(s=>lineScore(s,move.color));
  const low=Math.min(played,independent),high=Math.max(played,independent);
  if(top<=high || top<runner || !rankingPv(move.before,second.pv)
    || record.source==='candidate' && (!sameScore(second.score,record.score) || second.pv.length!==record.pv.length
      || second.pv.some((s,i)=>s!==record.pv[i])))return null;
  const proof=rootEvidence(before,after,move,signature);
  if(!proof)return null;
  const child=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  const replies=child && rankingPv(move.after,child.pv)?.steps;
  if(!replies)return null;
  const option=proof.best.moves[0];
  const winningCapture=key==='blunder' && option.captured && !move.captured && top>=250
    && captureExchangeGain(new Chess(move.before),uciMove(option))>=values[option.captured];
  const plan=tacticalTurningPoint(proof.played.moves,proof.best.moves,[move,...replies],{key,top,low,high,runner,winningCapture});
  const best=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
  const branch=plan?.independent?{...child,pv:[record.uci,...child.pv]}:record;
  return plan && contextDecision(plan.kind,plan.key,plan.reason,plan,branch,best);
}

// A claim that an opportunity disappeared needs a concrete difference
// in the lines. Compare plans only for non-forcing moves with a verified
// independent search, and leave a demonstrated immediate finish alone.
function retainedResource(before,after,move,key,second,signature) {
  const actual=after.moveReview;
  if (!['miss','mistake','inaccuracy','excellent'].includes(key) || !second || move.captured || move.promotion
    || checkMove(move) || before.drawClaim || after.drawClaim || before.depth<12 || after.depth<before.depth-2
    || before.configKey!==after.configKey || !after.multipvComplete || before.bestmove===uciMove(move)
    || actual?.depth!==before.depth || ![actual,after].every(s=>s.score?.type==='cp' && Number.isFinite(s.score.value)))return null;
  const main=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  if (!main?.pv || main.pv.length<2 || !actual.pv || actual.pv.length<3)return null;
  const side=move.color,low=Math.min(lineScore(actual,side),lineScore(after,side));
  const quietEnding=legalMoveRecord(move)?.beforePieces.size<=16;
  if (key==='excellent' && (!quietEnding || move.piece!=='k') || key!=='excellent' && !quietEnding && low<300)return null;
  const root=rootEvidence(before,after,move,signature),child=rankingPv(move.after,main.pv)?.steps;
  if (!root || !child || root.played.final.isGameOver())return null;
  const [option,counter,follow]=root.best.moves,[,reply,next]=root.played.moves;
  const best=before.lines.find(l=>l.multipv===1);
  if (!follow || !reply || !next || !best)return null;
  const choice=(kind,grade,reason,end,altEnd,useChild=false)=>contextDecision(kind,grade,reason,
    {afterMoveEnd:end,alternativeEnd:altEnd},useChild?{...main,pv:[uciMove(move),...main.pv]}:actual,best);
  if (quietEnding && before.score.type==='cp' && ['excellent','miss'].includes(key)) {
    const plan=sharedEndgameResource(root.played.moves,root.best.moves,child);
    if (plan && (plan.grade===null?key==='excellent':key==='miss' && Math.abs(lineScore(before,side)-low)<200
      && Math.abs(lineScore(actual,side)-lineScore(after,side))<50 && actual.source==='search')) {
      return choice(plan.kind,plan.grade||key,plan.reason,plan.afterMoveEnd,plan.alternativeEnd,plan.useChild);
    }
  }
  if (!['miss','mistake','inaccuracy'].includes(key) || low<300 || actual.source!=='search')return null;
  // The faster win takes a hanging major piece immediately. The played
  // and child lines retain a decisive advantage even though that piece
  // can now escape. Show both the escape and the actual finish.
  if (key==='miss' && low>=500 && before.score.type==='mate' && before.score.winner===side
    && Math.abs(before.score.value)>3 && values[option.captured]>=5 && reply.from===option.to
    && !reply.captured && !checkMove(reply) && after.depth===before.depth
    && captureExchangeGain(new Chess(move.before),uciMove(option))===values[option.captured]
    && root.best.final.isCheckmate() && root.best.final.turn()!==side
    && root.best.moves.filter(s=>s.color===side).length===Math.abs(before.score.value)) {
    const name=option.captured==='r'?'룩':'퀸';
    return choice('win-after-allowing-escape','good',
      `${move.san} 뒤에는 ${reply.san}로 상대 ${name}이 빠져나갑니다. 여전히 유리하지만 ${option.san}로 ${option.to}의 ${name}을 바로 잡으면 ${root.best.moves.at(-1).san}까지 체크메이트로 이어지는 수순이 있었습니다.`,
      2,best.pv.length);
  }
  if (before.score.type!=='cp' || uciMove(reply)!==uciMove(child[0]) || uciMove(next)!==uciMove(child[1]))return null;
  const [,,,capture,promotion]=root.best.moves;
  if (low>=400 && move.piece==='q' && option.piece==='q' && option.from===move.from && checkMove(option)
    && checkMove(follow) && follow.from===option.to && capture?.captured==='q' && capture.to===follow.to
    && promotion?.promotion==='q' && promotion.to===capture.to && checkMove(promotion)
    && new Chess(move.after).attackers(promotion.from,side).includes(move.to)
    && checkMove(reply) && checkMove(root.played.moves[3])) {
    return choice('keeps-promotion-threat','good',
      `${move.san}로 ${promotion.from} 폰을 지키지만 ${reply.san}부터 상대가 체크를 이어갑니다. 먼저 ${option.san} ${counter.san} ${follow.san}로 체크를 이어가면 ${capture.san}에 ${promotion.san}로 새 퀸을 만들며 다시 체크합니다.`,3,5);
  }
  if (move.piece==='r' && !new Chess(move.before).isCheck() && after.depth>=before.depth
    && reply.piece==='p' && !reply.captured && ['n','b'].includes(next.piece) && !next.captured
    && new Chess(reply.after).attackers(next.from,reply.color).includes(reply.to)
    && option.piece==='q' && !option.captured && root.played.moves[4] && uciMove(root.played.moves[4])===uciMove(option)
    && follow.captured && new Chess(follow.after).attackers(follow.to,side).includes(option.to)) {
    return choice('delayed-queen-pressure','good',
      `${move.san} 뒤에도 유리하지만 ${reply.san}로 ${next.piece==='b'?'비숍을':'나이트를'} 공격받아 ${next.san}로 피한 뒤에야 퀸을 옮깁니다. 바로 ${option.san}로 두면 ${counter.san}에 ${follow.san}로 잡을 때 퀸이 ${follow.to} 칸을 지킵니다.`,4,3);
  }
  return null;
}

function sameReplyDecision(before,after,move,key,pointsLoss,signature,second,recapture) {
  const actual=after.moveReview;
  if (!['good','inaccuracy'].includes(key) || before.score.type!=='cp' || actual?.score?.type!=='cp'
    || after.score.type!=='cp' || actual.depth!==before.depth || actual.pv?.[1]!==after.bestmove) return null;
  const childPoints=verifiedChildPoints(before,after,move);
  if (childPoints===null) return null;
  const rootPoints=expectedPoints(before.score,move.color),loss=rootPoints-childPoints;
  // Require the two searches to agree on the reply and keep a narrow margin
  // when confirming that a move is on the other side of a neighboring band.
  let confirmed;
  if (key==='good' && loss>=0 && loss<0.02 && pointsLoss<0.04 && Math.abs(rootPoints-0.5)>0.04) confirmed='excellent';
  if (key==='good' && loss>=0.05 && loss<0.10 && pointsLoss>=0.035 && lineScore(after,move.color)<450) confirmed='inaccuracy';
  if (key==='inaccuracy' && loss>=0.10 && loss<0.20 && pointsLoss>=0.075) confirmed='mistake';
  if (!confirmed) return null;
  const root=rootEvidence(before,after,move,signature);
  const first=before.lines?.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  const child=after.lines?.find(line=>line.multipv===1 && line.pv?.[0]===after.bestmove);
  if (!root || !first || !child) return null;
  // Where the independent search restores the upper band, check whether
  // removing an opposing pawn immediately creates a passed pawn.
  if (confirmed==='excellent' && move.piece==='r' && move.captured==='p' && !recapture) {
    const plan=continuationTiming(before,after,move,confirmed,second,recapture);
    if (plan)return plan;
  }
  if (confirmed==='mistake' && move.piece==='r' && !move.captured) {
    const concrete=compareDefenses(before,after,move,confirmed,second,signature);
    if (concrete?.key===confirmed)return concrete;
  }
  const played={...child,pv:[uciMove(move),...child.pv]};
  return contextDecision('confirmed-same-reply',confirmed,'',
    {afterMoveEnd:Math.min(6,child.pv.length),alternativeEnd:Math.min(6,first.pv.length)},played,first);
}

// In the opening a tempo spent developing, castling or chasing a piece
// should not automatically cost a whole extra grade. Look for an actual
// concession first, including the loss of castling in a king recapture.
function openingAdjustment(move,proof,child) {
  const record=legalMoveRecord(move);
  if (!record || record.beforePieces.size<28 || record.beforeCheck || move.promotion) return false;
  const home=move.color==='w'?'1':'8';
  const develops=['b','n'].includes(move.piece) && move.from[1]===home;
  const exchange=move.captured && !checkMove(move) && ['n','b'].includes(move.captured) && ['n','b'].includes(move.piece)
    && proof.played.moves[1]?.to===move.to && proof.played.moves[1].captured===move.piece;
  const board=new Chess(move.before),enemy=board.turn()==='w'?'b':'w';
  const retreats=['b','n'].includes(move.piece) && board.isAttacked(move.from,enemy);
  const after=new Chess(move.after);
  const wing=move.piece==='p' && 'abgh'.includes(move.to[0]) && (record.flags.includes('b')
    || [...record.afterPieces.values()].some(piece=>piece.color===enemy && ['n','b','r','q'].includes(piece.type)
      && after.attackers(piece.square,move.color).includes(move.to)));
  const castles=record.flags.includes('k') || record.flags.includes('q');
  const checking=checkMove(move) && !move.captured && proof.played.moves[2]?.from===move.to;
  if (!(exchange || !move.captured && (develops || retreats || wing || castles || checking))) return false;
  const reply=rankingPv(move.after,child.pv);
  if (!reply || reply.steps.length<3 || proof.played.moves.length<4) return false;
  const lines=[proof.played,{moves:[move,...reply.steps]}];
  if (lines.some(line=>line.moves.slice(1,6)
    .some(step=>step.promotion || step.color===move.color && step.piece==='k' && step.captured))) return false;
  const losses=lines.map(line=>nearbyExchangeLoss(move,line).loss);
  if (Math.max(...losses)>=2 || Math.min(...losses)>0) return false;
  // Do not discount a pawn taken immediately, or a developing check
  // that helps the opponent launch a central break with the same pawn.
  const [,answer,follow,breakthrough]=proof.played.moves;
  if (answer.captured==='p' || retreats && follow.captured && follow.from!==move.to
    || checkMove(move) && answer.piece==='p' && breakthrough.from===answer.to
      && 'cdef'.includes(breakthrough.to[0]) && '45'.includes(breakthrough.to[1])) return false;
  const first=proof.best.moves[0];
  if (['n','b'].includes(first.piece) && first.from[1]===home) {
    const alternative=new Chess(first.after);
    if (exchange && alternative.attackers(move.to,move.color).includes(first.to)) return false;
    const clearsShortCastle=position=>position.getCastlingRights(move.color).k
      && !position.get('g'+home) && !position.get('f'+home);
    if (develops && clearsShortCastle(alternative) && !clearsShortCastle(after)) return false;
  }
  return !develops || retreats || first.piece!=='p' || !!first.captured || !'cde'.includes(first.to[0]);
}

// A missed combination has a concrete payoff, already visible from the
// opponent's move and confirmed at the new root. A quiet engine preference
// or a repeated check by itself is not proof of a missed tactic.
function missedForcingLine(proof,move,before,previous,previousMove,played,best) {
  const prior=before.moveReview;
  if (!previousMove || previousMove.after!==move.before || !previous || previous.configKey!==before.configKey
    || previous.depth!==before.depth || prior?.depth!==before.depth || prior.pv?.[1]!==before.bestmove
    || !hasMoveReview(previous,before,previousMove)) return null;
  const [first,response,second,answer,third]=proof.best.moves;
  const common=i=>best.pv.slice(0,i).every((step,n)=>prior.pv[n+1]===step);
  if (!third || !common(3) || rankingPv(previousMove.before,prior.pv)?.steps[0]?.after!==move.before) return null;
  const major=first.captured && !response.captured && second.from===first.to
    && ['b','r','q'].includes(first.piece) && ['r','q'].includes(second.captured)
    && values[first.piece]<values[second.captured] && answer.to===second.to && answer.captured===first.piece;
  const checks=checkMove(first) && !first.captured && !response.captured && !second.captured
    && checkMove(second) && !answer.captured && third.captured && common(5);
  if (!major && !checks) return null;
  const end=major?4:5;
  const position=new Chess(proof.best.moves[end-1].after);
  const gain=materialValue(position.fen(),move.color)-materialValue(move.before,move.color);
  if (gain<=0 || position.isCheck() || position.isGameOver() || position.moves({verbose:true})
    .some(step=>step.captured && capturedSquare(step)===proof.best.moves[end-1].to)) return null;
  if (major && (!new Chess(first.after).attackers(response.from,move.color).includes(first.to)
    || !new Chess(response.after).attackers(second.to,move.color).includes(first.to)
    || new Chess(first.after).attackers(second.to,move.color).includes(first.to))) return null;
  const payoff=major?second:third;
  if (proof.played.moves.slice(1,6).some(step=>step.color===move.color && step.captured===payoff.captured
    && capturedSquare(step)===payoff.to)) return null;
  const units={p:'폰을',n:'나이트를',b:'비숍을',r:'룩을',q:'퀸을',k:'왕을'};
  const target=units[payoff.captured];
  const text=major
    ?`${first.san}로 ${response.from}의 ${units[response.piece]} 공격할 기회를 놓쳤습니다. ${response.san}로 피하면 그 뒤에 있던 ${payoff.to}의 ${target} ${payoff.san}로 잡을 수 있었습니다.`
    :`${first.san}에 ${response.san}로 대응하면 ${second.san}로 다시 체크할 수 있었습니다. ${answer.san}에 이어 ${third.san}로 ${third.to}의 ${target} 잡는 수순입니다.`;
  return contextDecision('missed-forcing-line','miss',text,
    {afterMoveEnd:Math.min(4,played.pv.length-1),alternativeEnd:end},played,best);
}

// Use a steeper outcome curve only to resolve a boundary between ordinary
// grades. It is not an engine score, a ranking tie or a mate certificate.
// A played-only search and the fresh search after the move must independently
// support the change. The two lines shown to the player remain root lines.
function outcomeBoundaryDecision(before,after,move,key,signature,previous,previousMove) {
  const played=after.moveReview;
  if (!['excellent','good','inaccuracy','miss','blunder'].includes(key) || before.depth<12
    || before.score.type!=='cp' || played?.score?.type!=='cp' || after.score.type!=='cp'
    || before.depth!==played.depth || before.drawClaim || after.drawClaim
    || before.bestmove===uciMove(move)) return null;
  const root=lineScore(before,move.color), actual=lineScore(played,move.color), child=lineScore(after,move.color);
  const low=Math.min(actual,child), high=Math.max(actual,child);
  if (root<=high) return null;
  const outcome=cp=>1/(1+Math.exp(-cp/160));
  const smaller=outcome(root)-outcome(high), larger=outcome(root)-outcome(low);
  let grade,kind;
  if (key==='blunder' && root>=350 && low>=100) {
    // Both evaluations still favour the mover, even after the opponent's
    // reply. Distinguish a smaller advantage from giving up the game.
    kind='advantage-narrows';
    grade='mistake';
  } else if (key==='blunder' && root>=200 && low>=-100 && high<100) {
    kind='advantage-to-balance';
    grade='mistake';
  } else if (key==='blunder' && Math.abs(root)<=100 && low>=-400 && high<=-150) {
    kind='positional-setback';
    grade='mistake';
  } else if (root>=350 && low>=250) {
    kind='keeps-clear-advantage';
    if (key==='inaccuracy' && larger<0.05) grade=larger<0.02?'excellent':'good';
    if (key==='miss' && smaller>=0.02 && larger<0.05) grade='good';
    if (key==='good' && larger<0.02) {
      // In a sparse ending even an apparently safe waiting move can
      // lengthen the conversion. Require active play or a concrete exchange.
      const sparse=legalMoveRecord(move)?.beforePieces.size<=10;
      if (!sparse || move.captured || checkMove(move) || legalMoveRecord(move)?.beforeCheck) grade='excellent';
    }
  } else if (Math.abs(root)<=200 && low>=-300 && high<=300) {
    kind='contested-position';
    if (key==='excellent' && smaller>=0.02 && larger<0.05) grade='good';
    if (key==='good' && smaller>=0.05 && larger<0.10) grade='inaccuracy';
    if (key==='inaccuracy' && smaller>=0.10 && larger<0.20) grade='mistake';
  } else if (key==='miss' && root<=-150 && high<=-350 && root-high>=150) {
    kind='loses-further-ground';
    grade='mistake';
  } else if (key==='inaccuracy' && root<=-350 && low>=-900 && smaller>=0.02 && larger<0.05
    && legalMoveRecord(move)?.beforePieces.size>10) {
    // A small difference between two poor defences in a crowded position.
    // Leave sparse endings, mates and confirmed material losses alone.
    kind='similar-defences';
    grade='good';
  }
  if (!grade || verifiedChildPoints(before,after,move)===null) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof?.played.moves[1] || !proof.best.moves[1]) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv[0]===before.bestmove);
  const childLine=after.lines.find(line=>line.multipv===1 && line.pv?.[0]===after.bestmove);
  if (kind==='contested-position' && grade!=='good' && openingAdjustment(move,proof,childLine)) return null;
  if (kind==='advantage-to-balance' || kind==='positional-setback') {
    const continuation=rankingPv(move.after,childLine.pv);
    if (!continuation || continuation.steps.length<4 || proof.played.moves.length<5 || proof.best.moves.length<4) return null;
    const recorded=nearbyExchangeLoss(move,proof.played);
    const independent=nearbyExchangeLoss(move,{moves:[move,...continuation.steps]});
    if (Math.max(recorded.loss,independent.loss)>0 || [proof.played.moves,continuation.steps,proof.best.moves]
      .some(line=>line.slice(0,6).some(step=>step.promotion || step.san.endsWith('#')))) return null;
    // A neutral trade or a quiet weakening can be a serious positional
    // error. Don't soften a lost tactical opportunity to win a whole piece.
    const other=nearbyExchangeLoss(move,proof.best);
    if (other.loss<=-3 || kind==='positional-setback' && (played.pv[1]!==after.bestmove
      || [proof.played.moves.slice(1),continuation.steps].some(steps=>checkMove(steps[0]) && checkMove(steps[2])))) return null;
    const opportunity=missedForcingLine(proof,move,before,previous,previousMove,played,best);
    if (opportunity) return opportunity;
    return contextDecision(kind,grade,'',
      {afterMoveEnd:Math.max(4,recorded.end-1),alternativeEnd:Math.max(4,other.end)},played,best);
  }
  if (kind==='loses-further-ground') {
    // An immediate, safe capture is a real missed opportunity even when
    // it would only have reduced the deficit.
    const [take]=proof.best.moves;
    if (take.captured && !take.promotion && !move.captured
      && captureExchangeGain(new Chess(move.before),uciMove(take))>=values[take.captured]
      && !new Chess(take.after).moves({verbose:true}).some(step=>step.captured && capturedSquare(step)===take.to)) {
      return contextDecision('missed-safe-capture','miss','',
        {afterMoveEnd:Math.min(4,played.pv.length-1),alternativeEnd:Math.min(4,best.pv.length)},played,best);
    }
  }
  if (kind==='similar-defences') {
    const tactic=checkingTactic(proof.played.moves,proof.best.moves);
    const exchange=nearbyExchangeLoss(move,proof.played);
    if (tactic && exchange.loss>=2 && exchange.end>tactic.end) {
      if (!played.pv.slice(1,exchange.end).every((uci,i)=>uci===childLine.pv[i])) return null;
      return contextDecision(tactic.kind,'mistake',tactic.reason,
        {afterMoveEnd:exchange.end-1,alternativeEnd:Math.min(4,best.pv.length)},played,best);
    }
  }
  const decision=contextDecision(kind,grade,'',
    {afterMoveEnd:Math.min(4,played.pv.length-1),alternativeEnd:Math.min(4,best.pv.length)},played,best);
  if (decision && !['loses-further-ground','advantage-narrows'].includes(kind)) decision.outcomeLoss=outcome(root)-outcome(actual);
  return decision;
}

function knightPressureDecision(before,after,move,key,signature) {
  if (key!=='blunder' || before.score.type!=='cp' || after.moveReview?.score?.type!=='cp'
    || after.score.type!=='cp' || lineScore(before,move.color)>-75) return null;
  const root=rootEvidence(before,after,move,signature);
  const facts=root&&knightsEnterNearKing(move,root.played.moves,root.best.moves);
  if (!facts) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  return contextDecision('allows-paired-knight-attack','mistake',
    `상대 나이트 두 개가 ${facts.first}, ${facts.second}로 왕 주변에 들어옵니다. 두 번째 나이트가 ${facts.target}까지 노립니다.`,
    facts,after.moveReview,best);
}

function bishopVacatesRookEntryDecision(before,after,move,key,pointsLoss,signature) {
  if (key!=='inaccuracy' || move.piece!=='b' || move.captured || before.score.type!=='cp'
    || Math.abs(before.score.value)>75 || pointsLoss<0.05) return null;
  const childPoints=verifiedChildPoints(before,after,move);
  if (childPoints===null || expectedPoints(before.score,move.color)-childPoints<0.03) return null;
  const root=rootEvidence(before,after,move,signature);
  if (!root) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv[0]===before.bestmove);
  let response=after.moveReview;
  let entry=bishopLetsRookCheck(move,root.played.moves,root.best.moves);
  if (!entry) {
    const child=after.lines.find(line=>line.multipv===1 && line.pv[0]===after.bestmove);
    const childMoves=rankingPv(move.after,child.pv)?.steps;
    if (!childMoves) return null;
    entry=bishopLetsRookCheck(move,[move,...childMoves],root.best.moves);
    if (!entry) return null;
    response={...child,pv:[uciMove(move),...child.pv]};
  }
  return contextDecision('bishop-vacates-rook-entry','mistake',
    `비숍이 ${move.from}을 떠나면서 ${entry.square} 칸을 비숍으로 지킬 수 없게 됐습니다. 상대 룩이 ${entry.rook}로 그 칸에 들어와 체크합니다. ${entry.trade}로 먼저 교환하면 상대 룩은 ${entry.retake}로 되잡는 데 한 수를 씁니다.`,
    entry,response,best);
}

function missedRookEntryDecision(before,after,move,key,signature,previousMove,previousGrade) {
  const prior=previousGrade?.evidence,alternative=prior?.branches?.response,played=after.moveReview;
  if (prior?.kind!=='bishop-vacates-rook-entry' || previousMove?.after!==move.before
    || !['excellent','good','inaccuracy'].includes(key) || move.piece!=='p' || move.captured || move.promotion
    || alternative?.pv[0]!==before.bestmove || alternative.depth<before.depth || before.score.type!=='cp'
    || played?.score?.type!=='cp' || lineScore(before,move.color)<=0 || lineScore(played,move.color)>=lineScore(before,move.color)) return null;
  const child=verifiedChildPoints(before,after,move);
  if (child===null || child>=expectedPoints(before.score,move.color)) return null;
  const root=rootEvidence(before,after,move,signature);
  const entry=rankingPv(move.before,alternative.pv)?.steps[alternative.end-1];
  if (!root || !entry || entry.color!==move.color || entry.piece!=='r' || !checkMove(entry)) return null;
  const closed=closesRookEntry(move,entry,root.played.moves);
  if (!closed) return null;
  const result=closed.trade?`상대가 ${closed.close}로 그 룩을 잡습니다.`
    :`상대가 ${closed.close}로 비숍을 옮겨 ${entry.to} 칸을 다시 지킵니다.`;
  return contextDecision('missed-open-rook-entry','miss',
    `상대 비숍이 자리를 비운 뒤에는 ${entry.san}로 룩을 ${entry.to}에 들여보내 체크할 수 있었습니다. 실전 수순에서는 ${result}`,
    {afterMoveEnd:closed.end,alternativeEnd:alternative.end},played,alternative);
}

// A bounded proof of mate by checks. When both sides have legal choices,
// require a continuation against every reply by the defending side.
function forcedShortMate(position,winner,remaining,first,checksOnly=true,nodeLimit=1600) {
  const firstSan=first && position.moves({verbose:true}).find(move=>uciMove(move)===first)?.san;
  if (first && !firstSan) return false;
  const escapePriority=san=>(san.endsWith('+')?20:0)+(san.includes('x')?6:0)+(san.startsWith('K')?5:0);
  let visited=0;
  const search=(plies,firstMove)=>{
    if (++visited>nodeLimit) throw new Error('Checking-mate proof budget exhausted.');
    const attacker=position.turn()===winner;
    const legal=position.moves();
    if (!legal.length) return !attacker && position.isCheck();
    if (!plies || position.isDrawByFiftyMoves() || position.isInsufficientMaterial()
      || position.isThreefoldRepetition()) return false;
    if (!attacker && !checksOnly) legal.sort((a,b)=>escapePriority(b)-escapePriority(a));
    const choices=attacker?legal.filter(san=>(!firstMove || san===firstMove)
      && (plies===1 || !checksOnly || /[+#]$/.test(san))):legal;
    if (plies===1 && attacker) return choices.some(san=>san.endsWith('#'));
    const wins=step=>{
      position.move(step,{strict:true});
      try {return search(plies-1);} finally {position.undo();}
    };
    return attacker?choices.some(wins):choices.every(wins);
  };
  try {return search(2*remaining-(position.turn()===winner?1:0),firstSan);} catch {return null;}
}


// A second, independent search may confirm the idea without choosing
// exactly the same continuation. Keep each PV and its own depth together.
function comparePlayableChoices(before,after,move,key,second,previousMove,refineOnly=false) {
  const review=after.moveReview,leading=before.bestmove===uciMove(move);
  const candidates=key===(leading?'best':'excellent');
  const kingRoute=['best','excellent','good'].includes(key) && (move.piece==='k' || checkMove(move)
    || checkMove(previousMove) || !previousMove && new Chess(move.before).isCheck());
  const piecePlan=['best','excellent','good'].includes(key) && ['r','p'].includes(move.piece) && !kingRoute;
  const activity=['best','excellent','good'].includes(key) && ['b','q','n'].includes(move.piece);
  const resource=(activity || kingRoute || piecePlan) && !checkMove(move);
  if((refineOnly ? !(activity || resource || checkMove(move)) : !(candidates || kingRoute || piecePlan || activity)) || !second || !hasMoveReview(before,after,move)
    || !before.configKey || before.configKey!==after.configKey || before.drawClaim || after.drawClaim
    || after.terminal || !after.multipvComplete
    || !Number.isInteger(before.depth) || !Number.isInteger(after.depth) || Math.min(before.depth,after.depth)<12
    || before.depth!==review.depth || ![before,review].every(x=>x.score?.type==='cp')
    || ![before,second,review,after].every(x=>['cp','mate'].includes(x.score?.type) && Number.isFinite(x.score.value)))return null;
  const [top,runner,actual,child]=[before,second,review,after].map(x=>lineScore(x,move.color));
  const scores=[top,actual,child];
  const compare=candidates && (Math.min(...scores)>=350 || Math.max(...scores)<=-350 || scores.every(x=>Math.abs(x)<=60));
  if(top<runner || !(compare || kingRoute || piecePlan || activity))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const reply=after.lines?.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  if(!first || !reply || !Array.isArray(review.pv) || !Array.isArray(first.pv) || !Array.isArray(second.pv) || !Array.isArray(reply.pv))return null;
  if(review.rankingReview){
    // A played-only search may outscore an unrestricted search. Require
    // both unrestricted rankings to agree before comparing the new line.
    if(!(checkMove(move) || piecePlan || activity) || leading || actual<top || review.rankingReview.status!=='complete'
      || !hasRankingReview(before,after,move))return null;
    const repeated=review.rankingReview.result.lines;
    if(![first,second].every(l=>repeated.some(x=>x.multipv===l.multipv && sameScore(x.score,l.score)
      && x.pv.length===l.pv.length && x.pv.every((u,i)=>u===l.pv[i]))))return null;
  }
  const ranked=leading?first:second.pv[0]===review.uci?second:null;
  if(review.source!==(leading?'best':ranked?'candidate':'search')
    || ranked && (!sameScore(ranked.score,review.score) || ranked.pv.length!==review.pv.length
      || !review.pv.every((m,i)=>m===ranked.pv[i])))return null;
  const other=leading?second:first;
  // Some engine PVs extend beyond a dead position. The final history
  // verification will reject any claimed detail after the draw.
  const steps=(start,line,limit=8)=>{
    const board=new Chess(start),path=[];
    for(const uci of line.slice(0,limit)){
      if(board.isGameOver())break;
      const m=board.move(uci);
      if(uciMove(m)!==uci)return null;
      path.push(m);
    }
    return path;
  };
  let p,b,c;
  try {
    // Keep the following capture when a check sequence ends at ply eight.
    p=steps(move.before,review.pv,9);
    b=steps(move.before,other.pv);
    c=steps(move.after,reply.pv);
  } catch { return null; }
  if(!p || p[0]?.after!==move.after || !b || !c || !legalMoveRecord(move))return null;
  const independent=[p[0],...c],options={leading,top,runner,actual,child,key};
  const plan=forcingConversion(p,b,independent,options) || (!refineOnly && (
    (compare && (!review.rankingReview || checkMove(move)) && compareCandidateLines(p.slice(0,8),b,independent,options))
    || (kingRoute && compareKingRoutes(p,b,independent,options))
    || (piecePlan && comparePiecePlans(p,b,independent,options))))
    || (activity && compareActivity(p,b,independent,options))
    || (resource && compareResources(p,b,independent,options));
  if(!plan)return null;
  if(after.score.type==='mate' && verifiedChildPoints(before,after,move)===null)return null;
  const response=plan.independent?{...reply,pv:[review.uci,...reply.pv]}:review;
  return contextDecision(plan.kind,plan.key,plan.reason,plan,response,other);
}

// Compare a concrete resource only where a completed independent child search exists.
function practicalChoiceDecision(before,after,move,key,signature) {
  const actual=after.moveReview;
  if(!['good','excellent','inaccuracy'].includes(key) || before.drawClaim || after.drawClaim
    || before.score.type!=='cp' || actual?.score?.type!=='cp' || after.score.type!=='cp'
    || before.bestmove===uciMove(move) || !before.configKey || before.configKey!==after.configKey
    || before.depth<12 || !Number.isInteger(after.depth) || after.depth<12 || !after.multipvComplete)return null;
  const root=lineScore(before,move.color),score=lineScore(actual,move.color),independent=lineScore(after,move.color);
  const won=Math.min(root,score,independent)>=350;
  if(key==='excellent' && !won || key==='inaccuracy' && !won && move.piece!=='p')return null;
  const child=after.lines?.find(l=>l.multipv===1 && l.pv?.[0]===after.bestmove
    && l.depth===after.depth && sameScore(l.score,after.score));
  const proof=child && rootEvidence(before,after,move,signature);
  if(!proof || ![before,actual,child].every(l=>Number.isFinite(l.score.value)))return null;
  // The supporting search only confirms the immediate motif. Stockfish may
  // continue a line after K+N vs K, while the user-facing PV must stop there.
  const steps=rankingPv(move.after,child.pv?.slice(0,8))?.steps;
  if(!steps)return null;
  const replies=[proof.played.moves[0],...steps];
  const slower=won && slowerConversion(proof.played.moves,proof.best.moves,replies);
  const plan=slower || (key!=='excellent' && practicalChoice(proof.played.moves,proof.best.moves,replies,{root,actual:score,independent}));
  if(!plan)return null;
  const first=before.lines.find(l=>l.multipv===1 && l.pv?.[0]===before.bestmove && l.depth===before.depth && sameScore(l.score,before.score));
  return contextDecision(plan.kind,slower?'good':'excellent',plan.reason,plan,actual,first);
}

// In three-piece endings a CP-to-mate boundary can be just a change of
// search horizon. Compare real resistance and conversion time separately.
function elementaryRoutes(before,after,move,key,second,moves,moveIndex) {
  if (!['excellent','best','good','inaccuracy'].includes(key) || !second
    || move.captured || move.promotion || !/^[kqr]$/.test(move.piece)
    || move.before.split(' ')[0].replace(/[1-8/]/g,'').length!==3
    || !before.multipvComplete || !before.configKey || !Number.isInteger(before.depth) || before.depth<12
    || before.drawClaim || after.drawClaim || after.terminal || !hasMoveReview(before,after,move)
    || after.moveReview.depth!==before.depth || verifiedChildPoints(before,after,move)===null
    || !['best','candidate','search'].includes(after.moveReview.source))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  if(!first || !rankingPv(move.before,first.pv) || !rankingPv(move.before,after.moveReview.pv))return null;
  const preferred=first.pv[0]===uciMove(move)?second.pv[0]:first.pv[0];
  const p=loneKingComparison(move,moves,moveIndex,preferred);
  if(!p)return null;
  const {defending,fastest,played,alternative,actual,option}=p;
  const winner=defending?(move.color==='w'?'b':'w'):move.color;
  const count=Math.ceil((played.length+1)/2),other=Math.ceil(alternative.length/2);
  const gap=Math.abs(count-fastest);
  const kind=defending?'lone-king-resistance':'lone-king-conversion';
  const branch=pv=>({pv,end:pv.length,exactMate:true,
    score:{type:'mate',winner,value:(winner==='w'?1:-1)*Math.ceil(pv.length/2)}});
  const proof={kind,branches:{response:branch(played),alternative:branch(alternative)}};
  const openCenter=!defending && gap && option.piece==='r' && (() => {
    const replies=new Chess(option.after).moves();
    return new Chess(actual.after).moves().find(s=>/^K[de][45]$/.test(s) && !replies.includes(s));
  })();
  // A result is still a forced win or loss. These changes describe technique,
  // not a swing in expected points. Existing mate-in-one/two proof takes priority.
  let grade=key,reason;
  if(!gap){
    const searchDistance=after.moveReview.score;
    const confirmed=searchDistance.type==='mate' && searchDistance.winner===winner
      && Math.abs(searchDistance.value)===count && after.score.type==='mate'
      && Math.abs(after.score.value)===Math.ceil(played.length/2);
    // Tied fastest play can be hidden by a CP/mate split or by two
    // incomplete winning searches. A one-ply PV alone isn't confirmation.
    const competing=before.score.type==='mate' && after.score.type==='mate' && !defending
      && searchDistance.type==='mate' && Math.abs(searchDistance.value)<Math.abs(before.score.value)
      && Math.abs(after.score.value)<=count;
    const stronger=other!==count && before.score.type==='mate';
    if(confirmed || competing || stronger || !defending && (before.score.type!==searchDistance.type
      || before.score.type==='cp' && other===count))grade='best';
    const equal=other===count;
    if(defending){
      reason=equal?`${actual.san}와 ${option.san} 모두 가장 오래 버티는 수입니다. 상대가 정확히 두면 어느 쪽이든 ${count}수 만에 메이트를 당합니다.`
        :`${actual.san}로 왕을 옮기면 상대가 메이트까지 ${count}수를 써야 합니다. ${option.san}로 피하면 ${other}수 만에 메이트를 당합니다.`;
    } else {
      reason=equal?`${actual.san}와 ${option.san} 모두 최단 수순입니다. 상대가 가장 오래 버텨도 ${count}수 안에 메이트할 수 있습니다.`
        :`${actual.san}로 시작하면 ${count}수 안에 메이트할 수 있습니다. ${option.san}로 시작하면 상대가 ${other}수까지 버틸 수 있습니다.`;
    }
  } else if(defending){
    if(key==='best')grade='excellent';
    // In a still open ending, distinguish a lost opportunity to resist from
    // moving around the edge of a mating net that is already closing.
    if(before.score.type==='cp' && count>=9 && (gap>=2 || p.unique && legalMoveRecord(move)?.beforeCheck))grade='inaccuracy';
    reason=`${actual.san} 뒤에는 상대가 ${count}수 안에 메이트할 수 있습니다. ${option.san}로 왕을 옮기면 ${other}수까지 버틸 수 있어 ${gap}수를 더 벌 수 있습니다.`;
  } else {
    if(key==='best')grade='excellent';
    if(grade==='excellent' && (fastest<=3 && count>=2*fastest || openCenter))grade='good';
    reason=`${actual.san} 뒤에도 이길 수 있지만 상대가 ${count}수까지 버틸 수 있습니다. ${option.san}로 시작하면 ${other}수 안에 메이트할 수 있어 ${gap}수가 빠릅니다.`;
  }
  if(openCenter)reason=`${option.san}로 룩을 옮기면 상대 왕의 ${openCenter.slice(1)} 진입을 막습니다. ${actual.san} 뒤에는 그 길이 열리고, 최선의 수비를 만나면 메이트까지 ${other}수 대신 ${count}수가 걸립니다.`;
  proof.reason=reason;
  return {key:grade,reason,evidence:proof};
}

// Separate a genuinely lost win from a slower conversion. Never infer
// forced mate just from a mate score, or from one cooperative PV.
function finishTechnique(before,after,move,key,signature,moves,moveIndex) {
  if (!before.multipvComplete || before.score.type!=='mate' || before.score.winner!==move.color
    || !['excellent','inaccuracy','blunder'].includes(key) || before.depth<12
    || before.bestmove===uciMove(move) || before.drawClaim || after.drawClaim
    || !hasMoveReview(before,after,move) || !legalMoveRecord(move))return null;
  const n=Math.abs(before.score.value),actual=after.moveReview;
  const stale=n===2 && key==='blunder' && actual.source==='terminal' && after.terminal
    && after.score.type==='cp' && after.score.value===0 && new Chess(move.after).isStalemate();
  const slower=n===2 && key==='excellent' && actual.score.type==='mate'
    && actual.score.winner===move.color && Math.abs(actual.score.value)>=4;
  const stillWins=key==='excellent' && n>=3 && actual.score.type==='cp' && after.score.type==='cp'
    && Math.min(lineScore(actual,move.color),lineScore(after,move.color))>=500;
  const childMate=key==='inaccuracy' && actual.score.type==='cp' && lineScore(actual,move.color)>=500
    && after.score.type==='mate' && after.score.winner===move.color;
  if(!stale && !slower && !stillWins && !childMate)return null;
  const first=before.lines?.find(l=>l.multipv===1 && l.depth===before.depth
    && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const position=first && reviewProofRoot(move,moves,moveIndex);
  if(!position)return null;
  const best=playedMateBranch(copyHistoryPosition(position),first.pv);
  if(!provesMate(best,first.score,move.color))return null;
  const [option,counter,end]=best.steps;
  if(!end)return null;
  const san=steps=>steps.map(m=>m.san).join(' ');
  const upper=best.steps.at(-1);
  if(stale) {
    const proof=mateTwoCertificates(position,before.bestmove,false);
    if(!proof || actual.pv.length!==1)return null;
    const reason=`${move.san} 뒤에는 상대가 체크를 받지 않는데도 둘 수 있는 수가 없어 무승부입니다. ${option.san}로 시작하면 어떤 응수에도 다음 수에 메이트입니다. 예를 들면 ${san(best.steps)}입니다.`;
    return {key:'miss',reason,evidence:{kind:'stalemate-instead-of-mate',reason,
      branches:{alternative:decisionBranch(first,first.pv.length)}}};
  }
  const proof=rootEvidence(before,after,move,signature);
  if(!proof || verifiedChildPoints(before,after,move)===null)return null;
  const [played,reply,follow]=proof.played.moves;
  if(!reply || !follow)return null;
  const report=(kind,grade,text,length,source=actual)=>contextDecision(kind,grade,text,
    {afterMoveEnd:length,alternativeEnd:first.pv.length},source,first);
  position.move(actual.uci);
  const child=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
  if(slower) {
    const count=position.moves().length;
    if(!((count===1 && after.score.type==='cp' && lineScore(after,move.color)>=500
        && child.pv[0]===actual.pv[1] && child.pv[1]===actual.pv[2])
      || (played.captured && after.score.type==='mate' && after.score.winner===move.color
        && Math.abs(after.score.value)===3)))return null;
    position.undo();
    const mates=mateTwoCertificates(position,before.bestmove,false);
    if(!mates || !provesMate(playedMateBranch(copyHistoryPosition(position),actual.pv),actual.score,move.color))return null;
    position.move(actual.uci);
    position.move(actual.pv[1]);
    if(position.moves().some(m=>m.endsWith('#')))return null;
    const setup=mates.length===1?`${option.san}에 ${counter.san}만 가능해 ${end.san}로 끝낼 수 있었습니다.`
      :`${option.san} 뒤에는 상대의 응수 ${mates.length}가지 모두에 다음 수로 메이트할 수 있었습니다. 예를 들면 ${san(best.steps)}입니다.`;
    return report('slower-mating-attack','good',
      `${setup} ${played.san} 뒤에는 ${reply.san}로 한 수 메이트를 피합니다. 그래도 예상 수순은 ${proof.played.moves.at(-1).san}로 끝납니다.`,
      actual.pv.length-1);
  }
  if(childMate && played.piece==='k' && option.piece==='k'
    && child.pv[0]===actual.pv[1] && child.pv[1]===actual.pv[2]) {
    const mate=playedMateBranch(copyHistoryPosition(position),child.pv);
    if(!provesMate(mate,child.score,move.color))return null;
    const take=mate.steps.find(m=>m.color===move.color && m.captured);
    const direct=take && best.steps.find(m=>m.color===move.color && m.captured===take.captured);
    if(!take || !direct || best.steps.length>=mate.steps.length+1 || !proof.played.moves.some(m=>m.color===move.color && m.captured===take.captured))return null;
    const name={n:'나이트',b:'비숍',r:'룩',q:'퀸'}[take.captured];
    if(!name)return null;
    return report('retained-mate-after-capture','excellent',
      `${played.san} 뒤에도 ${reply.san} ${follow.san} 순으로 왕을 끌어옵니다. 이 예시에서는 ${take.san}로 ${name}${take.captured==='n'?'를':'을'} 잡고 ${mate.steps.at(-1).san}로 끝냅니다. ${option.san}로 바로 다가가면 ${direct.san}로 잡는 수순이 더 짧습니다.`,
      child.pv.length,{...child,pv:[actual.uci,...child.pv]});
  }
  if(!stillWins || !checkMove(option) || checkMove(played))return null;
  if(n<=4 && checkMove(reply) && best.steps.filter(m=>m.color===move.color).every(m=>/[+#]$/.test(m.san))
    && new Chess(move.before).moves().every(m=>!m.endsWith('#'))) {
    position.undo();
    if(forcedShortMate(position,move.color,n,first.pv[0])!==true)return null;
    return report('check-race-before-mate','good',
      `${option.san}부터 연속 체크로 ${n}수 안에 메이트할 수 있었습니다. 예를 들면 ${san(best.steps)}입니다. ${played.san}도 유리하지만 상대가 ${reply.san}로 먼저 체크할 수 있습니다.`,2);
  }
  // Taking a pawn immediately allows a rook to intervene. The alternative
  // takes the same pawn with check, then wins that rook before it can move.
  const take=best.steps.find(m=>m.captured==='r' && m.color===move.color && m.to===reply.from);
  if(played.captured==='p' && reply.piece==='r' && follow.captured==='r' && follow.to===reply.to
    && end.captured==='p' && end.to===played.to && checkMove(end) && take
    && child.pv.some(u=>u.slice(2,4)===reply.from) && first.pv.length<=21){
    return report('capture-with-check-before-mate','good',
      `${played.san} 뒤에도 유리하지만 ${option.san} ${counter.san} ${end.san} 순으로 같은 폰을 체크와 함께 잡을 수 있었습니다. 이 예시에서는 ${take.san}로 룩까지 잡고 ${upper.san}로 마무리합니다.`,2);
  }
  return null;
}

// An engine line is an example, not a proof of forced mate. Only the
// exhaustive short-mate check below can make the stronger assertion.
// Re-evaluate competing mating lines only if the played move, unrestricted
// reply and alternative actually reach mate at their reported distances.
// A PV alone is never a proof against every legal defense.
function compareMateRoutes(before,after,move,key,second,moves,moveIndex) {
  const winner=before.score.winner,actual=after.moveReview;
  if(key!=='excellent' || !['w','b'].includes(winner) || !second || !hasMoveReview(before,after,move)
    || ![before,actual,after].every(l=>l.score.type==='mate' && l.score.winner===winner)
    || !['candidate','search'].includes(actual.source) || before.depth<12 || actual.depth!==before.depth
    || actual.uci===before.bestmove || before.drawClaim || after.drawClaim || after.terminal)return null;
  const [top,played,response]=[before,actual,after].map(l=>Math.abs(l.score.value));
  const defending=winner!==move.color;
  const instant=defending && top>=4 && played===1 && response===1;
  const delay=!defending && top===3 && played>2*top && response>2*top && !move.captured && !checkMove(move);
  const closeDefense=defending && top>=4 && played===top-1 && response>=top && actual.source==='candidate'
    && sameScore(second.score,actual.score) && second.pv[0]===actual.uci;
  const quicker=!defending && top>=3 && response+1<=top && (played<=top || response+1<top || move.captured)
    && (sameScore(before.score,second.score) || checkMove(move) || move.captured);
  // A shorter mate in an already lost position is not a reason in itself
  // to penalize the defender. Look for two longer defences and a concrete
  // failure in both searches, such as a tempo attack met by checks.
  const lostDefense=defending && played>=3 && played<top && played===response && actual.source==='search'
    && sameScore(before.score,second.score) && second.pv[0]!==actual.uci && !checkMove(move);
  if ((!instant && !delay && !closeDefense && !quicker && !lostDefense) || verifiedChildPoints(before,after,move)===null)return null;
  const first=before.lines.find(l=>l.multipv===1 && l.pv?.[0]===before.bestmove
    && l.depth===before.depth && sameScore(l.score,before.score));
  const child=after.lines.find(l=>l.multipv===1 && l.pv[0]===after.bestmove && l.depth===after.depth);
  const position=reviewProofRoot(move,moves,moveIndex);
  if (!position || !first)return null;
  const replay=l=>playedMateBranch(copyHistoryPosition(position),l.pv);
  const best=replay(first),line=replay(actual),another=replay(second);
  if(!provesMate(best,first.score,winner) || !provesMate(line,actual.score,winner)
    || !provesMate(another,second.score,winner) || line.steps[0].after!==move.after)return null;
  const current=copyHistoryPosition(position);
  current.move(actual.uci);
  const reply=playedMateBranch(copyHistoryPosition(current),child.pv);
  if (!provesMate(reply,child.score,winner))return null;
  const [option,counter]=best.steps,finish=reply.steps.at(-1);
  const route=(kind,grade,text,end=child.pv.length,alt=first.pv.length)=>contextDecision(kind,grade,text,
    {afterMoveEnd:end,alternativeEnd:alt},{...child,pv:[actual.uci,...child.pv]},first);
  if (lostDefense && option.piece==='k' && !option.captured && !move.promotion) {
    const [answer]=reply.steps;
    const attack=move.piece==='p' && answer.piece==='q' && !answer.captured
      && current.attackers(answer.from,move.color).includes(move.to);
    const continuous=branch=>branch.steps.filter(m=>m.color===winner).every(m=>/[+#]$/.test(m.san));
    if (attack && continuous(reply) && continuous(line) && actual.pv[1]===child.pv[0]
      && new Chess(reply.steps.at(-3).after).moves().length===1) {
      const escape=reply.steps.at(-2);
      return route('queen-escapes-with-check','mistake',
        `${move.san}로 ${answer.from} 퀸을 공격했지만 ${answer.san}로 퀸이 피하면서 체크합니다. 연속 체크 끝에 ${reply.steps.at(-3).san}에는 ${escape.san}밖에 없어 ${finish.san}로 끝납니다. ${option.san}로 왕을 먼저 옮기는 예상 수순에서는 ${top-response}수 더 버팁니다.`);
    }
    const promotion=reply.steps.find(m=>m.color===winner && m.promotion==='q');
    const rookLoss=reply.steps.find(m=>m.color===winner && m.captured==='r');
    if (move.piece==='r' && move.captured==='p' && promotion && rookLoss && finish.piece==='q'
      && reply.steps.at(-2).piece==='k' && line.steps.at(-1).to===finish.to
      && line.steps.some(m=>m.promotion==='q' && m.to===promotion.to && m.color===winner)
      && line.steps.some(m=>m.color===winner && m.captured==='r' && m.to===rookLoss.to)
      && new Chess(finish.after).attackers(finish.to,winner).includes(promotion.to)
      && reply.steps[0]===promotion && reply.steps[1].from===move.to && reply.steps[2]===rookLoss) {
      return route('promotion-covers-mating-queen','mistake',
        `${move.san}로 폰을 잡는 사이 ${promotion.san}로 새 퀸이 생깁니다. ${reply.steps[1].san}로 체크해도 ${rookLoss.san}로 룩을 잃고, 예상 수순의 마지막에는 ${promotion.to} 퀸이 ${finish.to} 칸을 지켜 ${finish.san}가 됩니다. ${option.san}로 두면 예상 수순에서 ${top-response}수 더 버팁니다.`);
    }
  }
  if (instant) {
    const defense=new Chess(option.after);
    if (defense.moves().some(san=>san.endsWith('#')))return null;
    const start=`${move.san} 뒤에는 상대가 ${finish.san}로 바로 체크메이트합니다.`;
    const knight=option.promotion==='n' && move.promotion==='q' && move.to===option.to
      && defense.attackers(finish.to,move.color).includes(option.to);
    const why=knight?`${option.san}로 나이트를 만들었다면 ${finish.to} 칸을 지켜 이 메이트를 막을 수 있었습니다.`
      :checkMove(option)?`${option.san}로 먼저 체크했다면 상대는 체크부터 풀어야 합니다.`
      :`${option.san}로 두었다면 적어도 다음 수에 바로 메이트를 당하지는 않습니다.`;
    return route('accelerated-mate','inaccuracy',start+' '+why,1,Math.min(4,first.pv.length));
  }
  if (delay) {
    if (forcedShortMate(position,winner,3,before.bestmove,false)!==true
      || forcedShortMate(current,winner,2,undefined,false)!==false)return null;
    return route('slower-proven-finish','good',
      `${move.san} 뒤에도 메이트 수순은 남지만, ${option.san}로 시작하면 상대가 어떻게 받아도 세 수 안에 끝낼 수 있습니다. 예를 들어 ${best.steps.slice(1).map(m=>m.san).join(' ')}입니다.`);
  }
  if(closeDefense && move.piece==='k' && !move.captured && option.piece==='k'
    && second.pv.length===actual.pv.length && second.pv.every((s,i)=>s===actual.pv[i])) {
    return route('sustained-mate-defense','best',
      `${move.san}로 왕을 옮겨 버팁니다. ${option.san} ${counter.san}로 시작하는 대안에서도 패배가 예상됩니다. 실전 수를 택한 예상 수순에서는 상대가 ${response}번째 수에 ${finish.san}로 마무리합니다.`);
  }
  if(!quicker)return null;
  const [answer,next]=reply.steps;
  if (move.captured && option.promotion && uciMove(next)===uciMove(option)
    && line.steps[1].san===answer.san && line.steps[2].san===next.san) {
    return route('capture-then-promote','best',
      `바로 ${option.san}로 승격할 수도 있지만 ${move.san}로 먼저 잡아도 됩니다. 예상 수순에서는 ${answer.san} ${next.san}로 승격하고 ${finish.san}로 마무리합니다.`);
  }
  if (!move.captured && ((sameScore(before.score,second.score) && played<=top)
    || (checkMove(move) && response+1<top && played<=top+2 && answer.piece==='k'))) {
    return route('competitive-mate-route','best',
      [`${move.san}에 ${answer.san}로 응수하면 ${next.san}로 이어 갑니다. 예상 수순의 마무리는 ${finish.san}입니다.`,matingNet(finish)].filter(Boolean).join(' '));
  }
  return null;
}

function exposedMateLine(before,after,move,key,signature) {
  const played=after.moveReview;
  // Two different rooks can start the mating attack. Require both lines
  // to reach checkmate, then play back the independent search.
  if(key==='excellent' && before.score.type==='cp' && lineScore(before,move.color)<-500
    && played?.score?.type==='mate' && played.score.winner!==move.color && played.score.winner===after.score?.winner
    && played.pv?.[1]!==after.bestmove
    && after.score.type==='mate' && after.score.winner && !move.captured && !move.promotion && !checkMove(move)
    && !before.drawClaim && !after.drawClaim && verifiedChildPoints(before,after,move)!==null) {
    const proof=rootEvidence(before,after,move,signature);
    const first=before.lines?.find(l=>l.multipv===1),reply=after.lines.find(l=>l.multipv===1);
    const child=rankingPv(move.after,reply.pv);
    if(proof && !proof.best.final.isGameOver() && provesMate(child,reply.score,reply.score.winner)
      && provesMate({steps:proof.played.moves,chess:proof.played.final},played.score,played.score.winner)
      && checkMove(child.steps[0]) && checkMove(proof.played.moves[1])
      && child.steps[0].piece==='r' && proof.played.moves[1].piece==='r'
      && child.steps[0].from!==proof.played.moves[1].from) {
      const reason=`${move.san} 뒤에는 상대 룩 두 개가 모두 체크를 시작할 수 있습니다. ${child.steps[0].san}로 시작해 ${child.steps.at(-1).san}로 끝나는 메이트 수순이 있습니다. ${proof.best.moves[0].san} 뒤에도 불리하지만 같은 깊이에서 메이트가 확인되지는 않았습니다.`;
      return contextDecision('allows-mating-sequence','inaccuracy',reason,
        {afterMoveEnd:reply.pv.length,alternativeEnd:1},{...reply,pv:[played.uci,...reply.pv]},first);
    }
  }
  // The child search can confirm the tactical entry without seeing mate.
  // Bind the example to the completed line, never to the centipawn score.
  if (key==='excellent' && move.piece==='q' && move.captured==='r' && played?.score?.type==='mate'
    && before.score.type==='cp' && after.score.type==='cp' && before.depth>=14
    && played.score.winner===(move.color==='w'?'b':'w') && lineScore(after,move.color)<lineScore(before,move.color)
    && !before.drawClaim && !after.drawClaim && verifiedChildPoints(before,after,move)!==null) {
    const proof=rootEvidence(before,after,move,signature);
    const child=after.lines.find(l=>l.multipv===1);
    const first=before.lines.find(l=>l.multipv===1);
    if (proof && provesMate({steps:proof.played.moves,chess:proof.played.final},played.score,played.score.winner)
      && !proof.best.final.isGameOver() && played.pv.slice(1,4).every((p,i)=>child.pv[i]===p)) {
      const [,check,block,attack]=proof.played.moves,option=proof.best.moves[0];
      if (check?.piece==='b' && check.captured && checkMove(check) && block?.from===move.to && !block.captured
        && new Chess(block.after).attackers(block.to,check.color).includes(check.to)
        && attack?.piece==='r' && option.to===check.from && option.captured==='b'
        && new Chess(attack.after).attackers(block.to,check.color).includes(attack.to)) {
        return contextDecision('queen-drawn-into-pin','mistake',
          `${move.san}로 룩을 잡지만 ${check.san}에 ${block.san}로 막으면 퀸이 왕 앞에서 핀에 걸립니다. ${attack.san}로 그 퀸을 공격하는 예상 수순은 ${proof.played.moves.at(-1).san}로 끝납니다. ${option.san}로 ${check.from} 비숍을 먼저 잡으면 이 체크를 없앨 수 있었습니다.`,
          {afterMoveEnd:played.pv.length-1,alternativeEnd:Math.min(5,first.pv.length)},played,first);
      }
    }
  }
  if (key==='miss' && before.score.type==='cp' && before.score.value===0
    && played?.score?.type==='mate' && played.score.winner===(move.color==='w'?'b':'w')
    && sameScore(after.score,played.score) && after.bestmove===played.pv[1]
    && !before.drawClaim && !after.drawClaim && verifiedChildPoints(before,after,move)!==null) {
    const proof=rootEvidence(before,after,move,signature);
    const first=before.lines.find(l=>l.multipv===1 && l.pv[0]===before.bestmove);
    const checks=proof?.best.moves.slice(0,5);
    // A king can return to its square without its original castling rights.
    // Show the checking resource without claiming a repetition or forced draw.
    if (checks?.length===5 && checks.every((m,i)=>i%2 ? m.piece==='k' && !m.captured : checkMove(m))
      && proof.played.final.isCheckmate() && checkMove(proof.played.moves[1])
      && proof.played.moves.filter(m=>m.color!==move.color).length===Math.abs(played.score.value)) {
      const example=proof.played.moves;
      return contextDecision('allows-mate-instead-of-checks','blunder',
        `${move.san} 뒤 상대가 ${example[1].san}로 먼저 체크합니다. 예상 수순은 ${example.at(-1).san} 체크메이트로 끝납니다. 대신 ${checks.map(m=>m.san).join(' ')} 수순으로 계속 체크할 수 있었습니다.`,
        {afterMoveEnd:example.length-1,alternativeEnd:checks.length},played,first);
    }
  }
  if (key!=='good' || before.score.type!=='cp' || before.depth<12 || after.depth<14 || played?.score?.type!=='mate'
    || after.score.type!=='mate' || played.score.winner===move.color || after.score.winner!==played.score.winner
    || before.drawClaim || after.drawClaim || ![played,after].every(r=>[4,5,6].includes(Math.abs(r.score.value)))
    || verifiedChildPoints(before,after,move)===null) return null;
  const proof=rootEvidence(before,after,move,signature);
  if (!proof || !proof.played.final.isCheckmate() || proof.best.final.isGameOver() || proof.best.moves.length<5
    || proof.played.moves.filter(s=>s.color!==move.color).length!==Math.abs(played.score.value)) return null;
  const first=before.lines.find(l=>l.multipv===1),reply=proof.played.moves[1],finish=proof.played.moves.at(-1);
  return contextDecision('exposed-mate-line','inaccuracy',
    `${move.san} 뒤 상대에게 메이트 수순이 생깁니다. 예를 들어 ${reply.san}로 시작해 ${finish.san}로 끝납니다. ${proof.best.moves[0].san}로 시작하는 대안에서는 이 메이트가 나오지 않습니다.`,
    {afterMoveEnd:proof.played.moves.length-1,alternativeEnd:Math.min(6,first.pv.length)},played,first);
}

function capturesCheckingQueen(move,bestmove,opponent){
  const target=bestmove.slice(2,4);
  if(!/^[a-h][1-8]$/.test(target))return false;
  const board=new Chess(move.before);
  return board.get(target)?.type==='q' && board.attackers(move.from,opponent).includes(target);
}

function newlyAllowedMateDecision(before,after,move,key,severity,pointsLoss,signature,moves,moveIndex) {
  const played=after.moveReview, winner=move.color==='w'?'b':'w';
  const distance=played?.score?.type==='mate'?Math.abs(played.score.value):0;
  // Capturing a checking queen can be the missed win regardless of
  // the previous move's grade. Verify the threat on this board; the
  // independent reply and legal mate proof are both required below.
  const checkingQueen=key==='blunder' && distance===1 && move.piece==='k'
    && before.score.type==='cp' && expectedPoints(before.score,move.color)>=0.85
    && typeof before.bestmove==='string' && before.moveReview?.pv?.[1]===before.bestmove
    && capturesCheckingQueen(move,before.bestmove,winner);
  const blunder=(key==='miss' || checkingQueen) && severity===3 && pointsLoss>=0.20;
  const mistake=(['excellent','good','inaccuracy'].includes(key) || key==='miss' && distance===1)
    && before.score.type==='cp' && expectedPoints(before.score,move.color)<=0.15;
  if ((!blunder && !mistake) || before.score.type!=='cp' || ![1,2,3].includes(distance)
    || played.score.winner!==winner || !sameScore(played.score,after.score) || !after.multipvComplete
    || after.depth<before.depth || after.configKey!==before.configKey) return null;
  const child=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
    && sameScore(line.score,after.score) && line.pv?.[0]===after.bestmove);
  if (!child) return null;
  const root=rootEvidence(before,after,move,signature);
  const best=root?.best.moves[0];
  // A check that just postpones the opponent's attack is insufficient to
  // elevate another defence in an already lost position.
  if (!best || mistake && checkMove(best)) return null;
  const position=root&&reviewProofRoot(move,moves,moveIndex);
  if (!position) return null;
  const actual=copyHistoryPosition(position);
  actual.move(uciMove(move));
  const alternative=copyHistoryPosition(position);
  alternative.move(before.bestmove);
  const fromPlayed=playedMateBranch(copyHistoryPosition(actual),played.pv.slice(1));
  const fromChild=playedMateBranch(copyHistoryPosition(actual),child.pv);
  const first=fromPlayed?.steps[0],quiet=first && !checkMove(first) && !first.san.endsWith('#');
  if (quiet && (!mistake || actual.board().flat().filter(Boolean).length>10)) return null;
  if (!provesMate(fromPlayed,played.score,winner) || !provesMate(fromChild,after.score,winner)
    || forcedShortMate(actual,winner,distance,played.pv[1],!quiet)!==true
    || (quiet && played.pv[1]!==child.pv[0] && forcedShortMate(actual,winner,distance,child.pv[0],false)!==true)
    || forcedShortMate(alternative,winner,distance,undefined,!quiet)!==false) return null;
  const start=fromPlayed.steps[0],finish=fromPlayed.steps.at(-1);
  const alternativeLine=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  const conversion=blunder && expectedPoints(before.score,move.color)>=0.85
    && (best.captured==='q' || best.promotion==='n' && checkMove(best));
  const mateReason=distance===1?`상대에게 ${finish.san} 한 수로 끝내는 체크메이트를 허용합니다.`
    :`상대가 ${start.san}${quiet?'로 시작하면':'로 체크하면'} ${distance}수 안에 메이트를 강제할 수 있습니다. 이 수순에서는 ${finish.san}로 끝납니다.`;
  const opportunity=best.captured==='q'?`${best.san}로 상대 퀸을 잡을 수 있었습니다.`
    :`${best.san}로 나이트로 승격하면서 먼저 체크할 수 있었습니다.`;
  const reason=conversion?`${opportunity} ${mateReason}`:`${mateReason} ${best.san}로 두면 ${quiet?`같은 ${distance}수 안의 메이트를 막습니다.`:'같은 길이의 연속 체크 메이트를 피합니다.'}`;
  return contextDecision('allows-verified-short-mate',conversion?'miss':blunder?'blunder':'mistake',
    reason,
    {afterMoveEnd:fromPlayed.steps.length,alternativeEnd:Math.min(4,root.best.moves.length)},played,alternativeLine);
}

function missedShortMateDecision(before,after,move,key,signature,moves,moveIndex) {
  const winner=move.color,played=after.moveReview;
  const distance=Math.abs(before.score.value);
  if (!['excellent','good','inaccuracy'].includes(key) || before.score.type!=='mate' || before.score.winner!==winner
    || ![3,4].includes(distance) || played?.score?.type!=='cp' || after.score.type!=='cp'
    || !after.multipvComplete || after.depth<before.depth || after.configKey!==before.configKey) return null;
  const queenOffer=distance===4;
  if (queenOffer && (move.piece!=='q' || !checkMove(move) || played.pv?.[1]!==after.bestmove
    || Math.min(lineScore(played,winner),lineScore(after,winner))<=0)) return null;
  const root=rootEvidence(before,after,move,signature);
  if (root?.best.moves.length!==2*distance-1) return null;
  const first=root.best.moves[0],finish=root.best.moves.at(-1),reply=root.played.moves[1];
  if (queenOffer && (!checkMove(first) || reply?.captured!=='q' || reply.to!==move.to)) return null;
  const position=reviewProofRoot(move,moves,moveIndex);
  if (!position || position.board().flat().filter(Boolean).length>(queenOffer?15:10)) return null;
  const best=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  if (!provesMate(playedMateBranch(copyHistoryPosition(position),best.pv),before.score,winner)
    || forcedShortMate(position,winner,distance,before.bestmove,queenOffer)!==true) return null;
  position.move(uciMove(move));
  // The opponent only needs one reply that survives the short finish.
  if (queenOffer) position.move(uciMove(reply));
  if (forcedShortMate(position,winner,distance-1,undefined,false,queenOffer?6000:1600)!==false) return null;
  const mate=`${first.san}부터 두면 상대가 어떻게 응수해도 ${distance}수 안에 체크메이트할 수 있었습니다. 이 대안 수순에서는 ${finish.san}로 끝납니다.`;
  const reason=queenOffer?`${reply.san}로 퀸을 내주면서 그 길이의 강제 메이트가 사라집니다. ${mate}`:mate;
  return contextDecision(queenOffer?'queen-offer-loses-short-mate':'missed-verified-mate-in-three','miss',reason,
    {afterMoveEnd:queenOffer?1:Math.min(4,root.played.moves.length-1),alternativeEnd:root.best.moves.length},played,best);
}

function captureWindowClosed(move,root,moves,moveIndex) {
  const [take]=root.best.moves,reply=root.played.moves[1];
  if (move.captured || /[+#]$/.test(move.san) || !reply || reply.captured || !take?.captured
    || take.promotion || take.flags.includes('e')) return null;
  const target=capturedSquare(take),initial=new Chess(take.before),next=new Chess(reply.after);
  if (reply.from!==target && (!next.attackers(target,reply.color).includes(reply.to)
    || initial.attackers(target,reply.color).includes(reply.from))) return null;
  const position=reviewProofRoot(move,moves,moveIndex);
  if (!position) return null;
  const capture=uciMove(take),gain=captureExchangeGain(position,capture);
  if (!(gain>=1)) return null;
  position.move(uciMove(move));
  position.move(uciMove(reply));
  if (position.isGameOver()) return null;
  const later=captureExchangeGain(position,capture);
  if (reply.from!==target && !(later!==null && later<gain)) return null;
  const bestEnd=Math.min(6,root.best.moves.length),playedEnd=Math.min(6,root.played.moves.length);
  if (bestEnd<4 || playedEnd<4) return null;
  const bestMaterial=materialValue(root.best.moves[bestEnd-1].after,move.color);
  const playedMaterial=materialValue(root.played.moves[playedEnd-1].after,move.color);
  if (bestMaterial<=playedMaterial) return null;
  return {target,take:take.san,reply:reply.san,moved:reply.from===target,afterMoveEnd:1,alternativeEnd:bestEnd};
}

function structuralDecision(before,after,move,key,pointsLoss,signature,{previous,previousMove,moves,moveIndex}) {
  const bestMove=before.bestmove;
  const couldBePawnPush=typeof bestMove==='string' && bestMove[0]===bestMove[2] && !move.captured;
  const pawnAdvance=move.piece==='p' && !move.captured;
  const retreat=move.piece==='n' && !move.captured && move.to[1]===(move.color==='w'?'1':'8');
  if (before.score.type!=='cp' || after.moveReview?.score?.type!=='cp'
    || !(['excellent','good','inaccuracy','mistake','miss'].includes(key) || key==='blunder' && pawnAdvance)
    || !(move.piece==='r' && !move.captured || move.captured==='p' || move.piece==='k'
      || couldBePawnPush || retreat || pointsLoss>=0.03 && !move.captured)) return null;
  const root=rootEvidence(before,after,move,signature);
  if (!root) return null;
  const played=after.moveReview, best=before.lines.find(line=>line.multipv===1 && line.pv?.[0]===before.bestmove);
  if (pawnAdvance && ['mistake','blunder'].includes(key)) {
    const defense=opensQueenDefense(move,root.played.moves,root.best.moves);
    if (defense) {
      const second=before.lines.find(line=>line.multipv===2 && line.depth===before.depth);
      const losesAdvantage=second?.score?.type==='cp' && lineScore(second,move.color)>=150
        && lineScore(played,move.color)<=60 && played.pv[1]===after.bestmove
        && rankingPv(move.before,second.pv) && (verifiedChildPoints(before,after,move)??1)<=0.56;
      return contextDecision('opens-queen-defense',losesAdvantage?'blunder':key,
        `상대가 ${defense.capture}로 잡으면 ${defense.cleared} 칸이 비어 ${defense.queen}로 퀸을 수비에 돌릴 수 있습니다. 대안 수순에서는 ${defense.check}로 먼저 상대 왕을 압박합니다.`,
        defense,played,best);
    }
    if (key==='blunder') return null;
  }
  const passer=Math.abs(before.score.value)<=275 && Math.abs(played.score.value)<=325
    ? outsidePasser(move,root.played.moves,root.best.moves) : null;
  if (passer && key!=='miss') {
    return contextDecision('outside-passed-pawn','mistake',
      `서로 폰을 하나씩 잡은 뒤 ${otherSide(move.color)}의 ${passer.passer} 폰이 통과폰이 됩니다. 대안은 ${passer.blocker} 폰을 보존해 그 파일을 막습니다.`,
      passer,played,best);
  }
  const gap=lineScore(best,move.color)-lineScore(played,move.color);
  if (gap>0) {
    if (retreat && key!=='miss' && gap>=15 && lineScore(played,move.color)<0 && lineScore(best,move.color)>=0) {
      const race=opposingPawnRace(move,root.played.moves,root.best.moves);
      if (race && (verifiedChildPoints(before,after,move)??1)<=expectedPoints(best.score,move.color)) {
        const child=after.lines.find(line=>line.multipv===1 && line.pv[0]===after.bestmove);
        const reply=rankingPv(move.after,child.pv)?.steps;
        if (reply && opposingPawnRace(move,[move,...reply],root.best.moves))
          return contextDecision(race.kind,'mistake',race.reason,race,played,best);
      }
    }
    if (key!=='miss' && gap>=15 && !move.captured && Math.abs(before.score.value)<=200
      && after.score.type==='cp' && lineScore(best,move.color)-lineScore(after,move.color)>=30
      && verifiedChildPoints(before,after,move)!==null) {
      const child=after.lines.find(line=>line.multipv===1 && line.pv[0]===after.bestmove);
      const reply=rankingPv(move.after,child.pv)?.steps;
      const direct=lostInitiative(move,root.played.moves,root.best.moves);
      const independent=reply && lostInitiative(move,[move,...reply],root.best.moves);
      const threat=direct || independent;
      if (threat && (direct?.kind===independent?.kind || played.pv[1]===after.bestmove)) {
        const source=direct?played:{...child,pv:[uciMove(move),...child.pv]};
        return contextDecision(threat.kind,'mistake',threat.reason,threat,source,best);
      }
    }
    if (pointsLoss>=0.045 && !move.captured) {
      const first=root.best.moves[0],reply=root.played.moves[1];
      const missed=supportedAdvanceNearKing(reply,first);
      if (missed && captureExchangeGain(new Chess(move.before),uciMove(first))>0) {
        return contextDecision('missed-capture-of-supporting-pawn','miss',
          `${first.san}로 ${first.to} 폰을 잡아 옆 파일의 폰이 받을 지원을 줄일 수 있었습니다. 실전 수 뒤 상대가 ${reply.san}로 전진하면 ${first.to} 폰의 지원을 받으며 왕 앞 ${missed.square} 폰을 압박합니다.`,
          {afterMoveEnd:1,alternativeEnd:Math.min(3,root.best.moves.length)},played,best);
      }
      const delayed=supportedAdvanceNearKing(first,reply);
      if (delayed && captureExchangeGain(new Chess(move.after),uciMove(reply))>0) {
        return contextDecision('loses-pawn-cover-before-advance','mistake',
          `상대가 ${reply.san}로 ${reply.to} 폰을 잡으면 옆 파일의 폰이 지원을 잃습니다. ${first.san}로 먼저 전진하면 두 폰이 연결된 상태로 상대 왕 앞 ${delayed.square} 폰을 공격합니다.`,
          {afterMoveEnd:1,alternativeEnd:Math.min(3,root.best.moves.length)},played,best);
      }
    }
    if (gap>=70 && key!=='miss') {
      const rookChecks=kingAllowsRookChecks(move,root.played.moves,root.best.moves);
      if (rookChecks) return contextDecision('allows-rook-checks','mistake',
        `왕을 옮기자 ${rookChecks.capture}로 ${rookChecks.pawn} 폰을 잡으며 체크할 수 있게 됩니다. 상대 룩은 ${rookChecks.check}로 다시 체크한 뒤 ${rookChecks.finish}까지 이어갑니다. ${rookChecks.defense}로 피하면 ${rookChecks.pawn} 폰을 잡은 룩을 왕으로 되잡을 수 있습니다.`,
        rookChecks,played,best);
    }
    if (gap>=45 && key!=='miss') {
      const race=delayedPassedPawnCounterplay(move,root.played.moves,root.best.moves);
      if (race) {
        const actualExchange=nearbyExchangeLoss(move,root.played),otherExchange=nearbyExchangeLoss(move,root.best);
        const payoff=root.played.moves.slice(Math.max(1,actualExchange.start-1),actualExchange.end)
          .some(step=>step.color!==move.color && (step.promotion || step.captured) && race.passedFiles.includes(step.to[0]));
        if (payoff && actualExchange.loss>Math.max(0,otherExchange.loss)) {
          return contextDecision('misses-passed-pawn-counterplay','mistake',
            `실전 수 뒤 상대가 ${race.advance}로 승격 직전까지 가고 ${race.other}에도 통과폰이 남습니다. ${race.push}를 먼저 두면 ${race.counter}로 체크하며 우리 통과폰도 승격을 위협할 수 있었습니다.`,
            {afterMoveEnd:actualExchange.end-1,alternativeEnd:Math.max(race.counterIndex+2,otherExchange.end)},played,best);
        }
      }
    }
    const contest=contestedPawnAdvance(move,root.played.moves,root.best.moves);
    if (contest) {
      const opponentPush=root.played.moves[1];
      const relinquished=previousMove?.after===move.before && previous?.multipvComplete && previous.configKey===before.configKey
        && previous.depth===before.depth && previous.bestmove===uciMove(opponentPush) && previous.bestmove!==uciMove(previousMove);
      if(!relinquished && key!=='miss' && after.score.type==='cp' && verifiedChildPoints(before,after,move)!==null) {
        const scores=[before,played,after].map(l=>lineScore(l,move.color));
        const child=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv[0]===after.bestmove);
        const steps=rankingPv(move.after,child.pv)?.steps;
        const play=steps && playAfterBlockade(root.played.moves,steps,{
          winning:scores.every(v=>v>=400),level:scores.every(v=>Math.abs(v)<=35)});
        if(play)return contextDecision('counterplay-after-blockade','excellent',contest.reason+' '+play.reason,
          {...contest,afterMoveEnd:play.end},{...child,pv:[played.uci,...child.pv]},best);
        if(key==='excellent' && scores[2]<scores[1] && scores.every(v=>v<0)
          && /^[kKpP1-8/]+$/.test(move.before.split(' ')[0]) && move.piece==='k' && root.best.moves[2]
          && uciMove(root.best.moves[2])===uciMove(move)) {
          return contextDecision('pawn-before-king','good',contest.reason+
            ` ${contest.advance}로 먼저 밀면 ${root.best.moves[1].san} 뒤에도 ${move.san}로 왕을 움직일 수 있습니다.`,contest,played,best);
        }
      }
      return contextDecision('contested-pawn-advance',relinquished?'miss':gap>=40 && key!=='miss'?'mistake':key,
        contest.reason,contest,played,best);
    }
    const king=exposedKingAfterMove(move,root.played.moves,root.best.moves);
    if (king) {
      const child=verifiedChildPoints(before,after,move);
      const persists=child!==null && expectedPoints(before.score,move.color)-child>=0.045;
      const reason=king.retreatBeforeCheck
        ?`왕이 앞으로 나오자 상대가 ${king.preparing}로 체크를 준비합니다. 왕이 ${king.retreat}로 물러나도 ${king.check}로 따라갈 수 있습니다.`
        :`왕이 앞으로 나오면 상대 비숍이 ${king.preparing}를 거쳐 ${king.check}로 체크할 수 있습니다. 이 예상 수순에서 왕은 ${king.retreat}로 물러납니다.`;
      return contextDecision('king-exposed-to-bishop',persists && pointsLoss>=0.045 && key!=='miss'?'mistake':key,
        reason,king,played,best);
    }
    const pawnRun=kingAllowsPawnRun(move,root.played.moves,root.best.moves);
    if (pawnRun && pointsLoss>=0.04) return contextDecision('king-allows-pawn-run','mistake',
      `왕을 옮긴 수순에서는 상대 폰이 ${pawnRun.take} 뒤 ${pawnRun.advance}로 폰 하나를 더 잡으며 왕 가까이 전진합니다. 대안 수순은 ${pawnRun.recapture}로 첫 폰 교환을 마무리합니다.`,
      pawnRun,played,best);
    if (move.captured==='p' && gap>=20 && lineScore(best,move.color)>0 && lineScore(played,move.color)<=15
      && ['good','inaccuracy','mistake'].includes(key)) {
      const child=verifiedChildPoints(before,after,move);
      const pressure=child!==null && child<=0.52
        ? pawnExchangeAdmitsQueenChecks(move,root.played.moves,root.best.moves) : null;
      if (pressure) return contextDecision('pawn-exchange-allows-queen-checks','mistake',
        `폰을 잡으면 상대 퀸이 ${pressure.recapture}로 전진해 ${pressure.firstCheck}, ${pressure.lastCheck}로 체크를 이어갑니다. ${pressure.push}로 밀면 폰이 ${pressure.checkSquare} 칸을 지켜 같은 체크에 ${pressure.refutation}로 퀸을 잡을 수 있습니다.`,
        pressure,played,best);
    }
    const openFile=opensFileForOpponent(move,root.played.moves,root.best.moves);
    if (openFile) {
      return contextDecision('opens-file-for-opponent',gap>=55 && key!=='miss'?'mistake':key,
        `폰을 교환하면 상대 룩이 ${openFile.entry}로 열린 ${openFile.file}파일(오픈 파일)을 차지합니다. ${openFile.hold}로 밀면 그 파일을 계속 막을 수 있습니다.`,
        openFile,played,best);
    }
    if (gap>=35) {
      const invasion=missedKnightInvasion(move,root.played.moves,root.best.moves);
      if (invasion) return contextDecision('missed-knight-invasion','miss',
        `${invasion.jump}를 먼저 두면 ${invasion.pawn}에도 ${invasion.check}로 침투할 수 있습니다. 실전에서는 상대가 ${invasion.pawn}를 먼저 두어 ${invasion.block}을 막았습니다.`,
        invasion,played,best);
      const escape=pawnThreatEscape(move,root.played.moves,root.best.moves);
      if (escape) return contextDecision('missed-pawn-tempo-for-king','miss',
        `${escape.push}로 ${escape.knight} 나이트를 공격할 수 있었습니다. 상대가 ${escape.capture}로 폰을 잡으면 나이트가 비운 길로 ${escape.escape}를 둘 수 있습니다.`,
        escape,played,best);
    }
    if (pointsLoss>=0.045) {
      const flank=missedFlankPawn(move,root.played.moves,root.best.moves);
      if (flank) return contextDecision('missed-flank-pawn','miss',
        `${flank.take}로 왕 앞의 ${flank.pawn} 폰을 잡아야 ${flank.guardedSquare}을 쓸 수 있었습니다. 실전 수 뒤에는 상대가 ${flank.rook}로 그 폰을 받치며 압박을 유지합니다.`,
        flank,played,best);
    }
    if (pointsLoss>=0.025 && key!=='mistake') {
      const tempo=retreatsWithCounterattack(move,root.played.moves,root.best.moves);
      if (tempo) return contextDecision('missed-retreat-with-tempo','miss',
        `${tempo.escape}로 공격을 피하면서 ${tempo.threat}을 되받아칠 수 있었습니다. 이 수순에서 상대는 ${tempo.reply}로 기물을 피합니다.`,
        tempo,played,best);
    }
    if (gap>=35 && Math.abs(before.score.value)<=140) {
      const window=captureWindowClosed(move,root,moves,moveIndex);
      if (window) {
        const closed=window.moved?`${window.reply}로 기물을 빼낼`:`${window.reply}로 ${window.target}을 지킬`;
        return contextDecision('missed-capture-window','miss',
          `${window.take}로 ${window.target}에서 기물을 잡고 교환에서 이득을 볼 수 있었습니다. 실전 수 뒤에는 상대가 ${closed} 시간을 얻습니다.`,
          window,played,best);
      }
    }
  }
  if (pointsLoss<0.02) return null;
  const trade=missedTrade(move,root.played.moves,root.best.moves);
  if (!trade) return null;
  const reason=trade.mode==='capture-choice'
    ? `${trade.target} 폰을 이렇게 잡으면 상대가 ${trade.threat}로 ${trade.queen} 퀸을 공격해 교환으로 이어갈 수 있습니다. 대안은 같은 폰을 잡으면서 그 퀸 교환을 피합니다.`
    : `${trade.target} 룩을 피하기 전에 ${trade.threat}로 ${trade.queen} 퀸을 공격할 수 있었습니다. 이어지는 교환으로 상대의 압박을 줄이는 기회였습니다.`;
  return contextDecision('missed-queen-counterattack','miss',reason,trade,played,best);
}

function confirmedContextDecision(review,move,key,offer) {
  if (!review || key==='book' || key==='blunder') return null;
  const {kind,first,played,other}=review;
  const top=first===played;
  const gap=lineScore(top?played:first,move.color)-lineScore(top?other:played,move.color);
  if (kind==='critical-choice' && ['best','great'].includes(key) && top && gap>0) {
    const purpose=criticalMovePurpose(played.steps[0],played.steps,other.steps);
    if (!purpose) return null;
    const grade=criticalChoiceGrade(key,purpose.kind,expectedPoints(played.score,move.color)-expectedPoints(other.score,move.color));
    return contextDecision(purpose.kind,grade,purpose.reason,
      {afterMoveEnd:purpose.end,alternativeEnd:purpose.alternativeEnd??Math.min(4,other.steps.length)},played,other);
  }
  if (kind==='countercheck-defense' && top && gap>=45) {
    const defense=checkCounterplay(played.steps);
    return defense&&contextDecision(kind,'great',`${defense.block} 폰으로 체크를 막으면서 ${defense.queen} 퀸을 공격합니다. 퀸이 물러난 뒤 ${defense.counter}로 역체크할 수 있습니다.`,
      {afterMoveEnd:defense.end-1,alternativeEnd:Math.min(3,other.steps.length)},played,other);
  }
  if (kind==='check-allows-counterplay' && !top && gap>0 && !checkMove(first.steps[0])) {
    const defense=checkCounterplay(played.steps.slice(1));
    if (!defense) return null;
    const grade=gap>=55 || defense.shield && gap>=30?'mistake':key;
    const reason=`상대가 ${defense.block}에 폰을 두어 체크를 막으면서 ${defense.queen} 퀸을 공격합니다. 이어 ${defense.counter}로 역체크합니다.`
      +(defense.shield?` ${defense.shield}로 왕 주변의 폰을 흔들고 다시 체크할 수도 있습니다.`:'');
    return contextDecision(kind,grade,reason,
      {afterMoveEnd:defense.end,alternativeEnd:Math.min(4,first.steps.length)},played,first);
  }
  if (kind==='missed-capture-order' && !top) {
    const order=capturesSecondQueen(move,played.steps,first.steps);
    const lostHoldingLine=order?.verifiedShelter && Math.abs(lineScore(first,move.color))<=25
      && lineScore(played,move.color)<=-40;
    if(!order || !(gap>=55 || lostHoldingLine))return null;
    const reply=played.steps[1],escape=played.steps[order.afterMoveEnd];
    const check=played.steps[order.afterMoveEnd-1];
    const result=order.verifiedShelter && check.san.endsWith('+')
      ?`${reply.san}로 ${order.shelter} 칸이 비어, 상대 왕이 ${check.san}에 ${escape.san}로 피할 수 있습니다.`
      :`상대가 ${reply.san}로 체크를 막으면서 왕 옆의 ${order.shelter} 칸이 비었습니다.`;
    const idea=first.steps.slice(0,order.alternativeEnd);
    const checks=idea.filter(step=>step.color===move.color && step.san.endsWith('+'));
    const plan=checks.length>1?`${checks[0].san}에 이어 ${checks[1].san}로 다시 체크할`:`${order.firstCheck}로 체크할`;
    return contextDecision(kind,'miss',`${result} ${idea[0].san}로 퀸을 먼저 잡으면 ${idea[1].san} 뒤 ${plan} 수 있습니다.`,order,played,first);
  }
  if (kind==='keeps-queen-checks' && top && gap>=70) {
    const competitor=review.lines.find(line=>preservesQueenChecks(played.steps,line.steps));
    const pressure=competitor&&preservesQueenChecks(played.steps,competitor.steps);
    return pressure&&contextDecision(kind,'great',`${pressure.check}로 상대 왕을 먼저 체크하고 퀸으로 계속 압박합니다. ${pressure.trade}로 교환하면 상대의 기물이 남아 왕을 수비해야 하는 엔드게임이 됩니다.`,pressure,played,competitor);
  }
  if (kind==='check-instead-of-pawn-break' && !top && gap>=55) {
    const exchange=openingPawnExchange(played.steps,first.steps);
    return exchange&&contextDecision(kind,'mistake',`당장 체크하자 상대 왕이 ${exchange.king}로 피합니다. 대안은 폰을 교환한 뒤 ${exchange.advance}로 전진해 수비 구조를 엽니다.`,exchange,played,first);
  }
  if (kind==='queen-tempo' && top && gap>0 && offer) {
    const saved=savesPieceWithTempo(played.steps,other.steps,offer);
    return saved&&contextDecision(kind,'great',`${offer.queen} 퀸을 공격해 퀸이 물러나는 동안 ${saved.saved}로 ${offer.offered}의 기물을 구합니다. 상대가 기물을 바로 잡으면 다음 수에 퀸을 잡을 수 있습니다.`,saved,played,other);
  }
  return null;
}

const shortMateEvidenceCache=new WeakMap();
export function mateTwoCertificates(position,first,checkingOnly=true) {
  const chess=copyHistoryPosition(position);if(!chess || chess.isGameOver())return null;
  try {
    if(typeof first!=='string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(first))return null;
    chess.move(first);if(checkingOnly && !chess.isCheck() || chess.isGameOver())return null;
    const certificates=[];
    for(const defense of chess.moves({verbose:true})) {
      chess.move(uciMove(defense));
      const finish=!chess.isGameOver()&&chess.moves({verbose:true}).find(step=>step.san.endsWith('#'));
      chess.undo();if(!finish)return null;
      certificates.push({reply:uciMove(defense),finish:uciMove(finish)});
    }
    return certificates.length?certificates:null;
  } catch {return null;}
}

function shortMateEvidence(before,after,move,moves,moveIndex,signature) {
  const review=after.moveReview,winner=move.color,enemy=winner==='w'?'b':'w';
  const allowedDistance=review?.score?.type==='mate'?Math.abs(review.score.value):0;
  const allowsMate=before.score.type==='cp' && expectedPoints(before.score,winner)<=.15
    && review?.score?.type==='mate' && review.score.winner===enemy
    && [1,2].includes(allowedDistance) && review.score.value===(enemy==='w'?allowedDistance:-allowedDistance)
    && review.pv?.length===2*allowedDistance;
  const confirmedLonger=before.score.type==='mate' && Math.abs(before.score.value)===2 && review?.score?.type==='cp'
    ?validatedMateReview(before,after,move,{moves,moveIndex}):null;
  const elementaryMate=before.score.type==='mate' && before.score.winner===move.color
    && elementaryEndgameEvidence(move,{moves,moveIndex});
  // A modest delay can retain a sound forcing finish. Distinguish a complete
  // root M4 / independent child M3 from a longer quiet loss of a short finish;
  // neither nominal distances nor a selected PV alone establish the proof.
  const retainedMate=before.score.type==='mate' && before.score.winner===winner && Math.abs(before.score.value)===2
    && review?.score?.type==='mate' && review.score.winner===winner && Math.abs(review.score.value)===4
    && after.score.type==='mate' && after.score.winner===winner && Math.abs(after.score.value)===3;
  const directLongerMate=before.score.type==='mate' && before.score.winner===winner && Math.abs(before.score.value)===2
    && review?.score?.type==='mate' && review.score.winner===winner && Math.abs(review.score.value)>=4
    && after.score.type==='mate' && after.score.winner===winner && Math.abs(after.score.value)>=3
    && (retainedMate || !move.captured && !move.promotion && !legalMoveRecord(move)?.san.endsWith('+'));
  const extendedMate=directLongerMate || confirmedLonger && Math.abs(confirmedLonger.score.value)>=3 || elementaryMate;
  const missesMate=before.score.type==='mate' && before.score.winner===winner
    && before.score.value===(winner==='w'?2:-2) && (review?.score?.type==='cp' || directLongerMate)
    && (after.score.type==='cp' && Number.isFinite(after.score.value) || extendedMate)
    && after.multipvComplete && after.configKey===before.configKey && Number.isInteger(after.depth) && after.depth>=before.depth;
  if(!allowsMate && !missesMate)return null;
  const first=before.lines?.find(line=>line.multipv===1 && line.depth===before.depth
    && line.pv?.[0]===before.bestmove && sameScore(line.score,before.score));
  if(!first || !before.multipvComplete || !Number.isInteger(before.depth) || before.depth<1
    || typeof before.configKey!=='string' || !before.configKey || before.bestmove===uciMove(move)
    || !hasMoveReview(before,after,move) || review.depth!==before.depth
    || !['candidate','search'].includes(review.source) || !legalMoveRecord(move)
    || !Array.isArray(moves) || !Number.isInteger(moveIndex) || moveIndex<0 || moveIndex>=moves.length)return null;
  const historySignature=JSON.stringify(moves.slice(0,moveIndex+1).map(step=>
    [step?.before,step?.after,step?.from,step?.to,step?.promotion]));
  const cached=shortMateEvidenceCache.get(move);
  if(cached?.before===before && cached.after===after && cached.moves===moves && cached.moveIndex===moveIndex
    && cached.signature===signature && cached.historySignature===historySignature)return cached.result;
  const result=(()=>{
    try {
      const current=moves[moveIndex];
      if(current?.before!==move.before || current.after!==move.after || uciMove(current)!==uciMove(move))return null;
      const root=()=>{
        const chess=validateAnalysisPosition(moves[0]?.before||move.before);
        for(const step of moves.slice(0,moveIndex)) {
          if(chess.isGameOver() || chess.fen()!==step.before || chess.move(uciMove(step)).after!==step.after)return null;
        }
        return chess.fen()===move.before && !chess.isGameOver()?chess:null;
      };
      const replay=pv=>playedMateBranch(root(),pv)?.chess||null;
      const position=root();if(!position || position.moves().length===1)return null;
      const playedEnd=replay(review.pv),bestEnd=replay(first.pv);
      if(!playedEnd || !bestEnd)return null;
      const matingMoves=chess=>chess.isGameOver()?[]:chess.moves({verbose:true}).filter(step=>step.san.endsWith('#'));
      if(allowsMate) {
        if(!playedEnd.isCheckmate() || playedEnd.turn()!==winner)return null;
        position.move(uciMove(move));if(position.fen()!==move.after || position.isGameOver())return null;
        const finishes=matingMoves(position);
        const alternative=root();alternative.move(before.bestmove);
        if(alternative.isGameOver() || matingMoves(alternative).length)return null;
        if(allowedDistance===1)return finishes.length?{version:1,kind:'allowed-mate-in-one',finishes:finishes.map(uciMove),alternative:before.bestmove}:null;
        const certificates=mateTwoCertificates(position,review.pv[1]);if(!certificates)return null;
        // The alternative must avoid every checking mate in two, rather than
        // merely avoid the attacker's selected continuation from the PV.
        for(const attack of alternative.moves({verbose:true})) {
          if(attack.san.endsWith('+') && mateTwoCertificates(alternative,uciMove(attack)))return null;
        }
        return {version:1,kind:'allowed-mate-in-two',first:review.pv[1],certificates,alternative:before.bestmove};
      }
      // Prove mate in two over every legal defender reply, not merely the
      // selected PV. Quiet setups require independent longer-mate proof;
      // the original CP/CP rule remains restricted to checking setups.
      if(first.pv.length!==3 || !bestEnd.isCheckmate() || bestEnd.turn()===winner || playedEnd.isCheckmate() && !directLongerMate)return null;
      if(directLongerMate && !provesMate(playedMateBranch(root(),review.pv),review.score,winner))return null;
      const certificates=mateTwoCertificates(position,before.bestmove,!extendedMate);if(!certificates)return null;
      const checkingStart=position.move(before.bestmove).san.endsWith('+');
      const actual=root();actual.move(uciMove(move));if(actual.fen()!==move.after || actual.isGameOver())return null;
      const escape=actual.moves({verbose:true}).find(defense=>{
        actual.move(uciMove(defense));const finished=actual.isCheckmate() && actual.turn()!==winner;
        const preserves=finished || !actual.isGameOver() && matingMoves(actual).length>0;actual.undo();return !preserves;
      });
      const child=after.lines?.find(line=>line.multipv===1 && line.depth===after.depth
        && line.pv?.[0]===after.bestmove && sameScore(line.score,after.score));
      if(!escape || !child)return null;
      for(const uci of child.pv){if(actual.isGameOver())return null;actual.move(uci);}
      if(actual.isCheckmate() && !extendedMate)return null;
      if(directLongerMate) {
        const childRoot=root();childRoot.move(uciMove(move));
        if(!provesMate(playedMateBranch(childRoot,child.pv),after.score,winner))return null;
      }
      return {version:1,kind:retainedMate?'retained-verified-mate-in-two':'missed-verified-mate-in-two',first:before.bestmove,certificates,escapingDefense:uciMove(escape),checkingStart};
    } catch { return null; }
  })();
  shortMateEvidenceCache.set(move,{before,after,moves,moveIndex,signature,historySignature,result});
  return result;
}


// Use two legal continuations from the same root and confirm the response
// on the played board. Bind the previous search too: a tactical opportunity
// is evaluated against the actual last move, including its castling rights.
function compareTacticalConsequences(before,after,move,key,previous,previousMove,signature) {
  if(!['miss','blunder','mistake','inaccuracy','good','excellent'].includes(key) || !previousMove || previousMove.after!==move.before
    || previousMove.color===move.color || !previous || !before.configKey || before.configKey!==previous.configKey
    || after.configKey!==before.configKey || before.drawClaim || after.drawClaim || previous.drawClaim
    || !Array.isArray(before.lines) || !Array.isArray(after.lines)
    || !before.multipvComplete || !after.multipvComplete || after.terminal
    || ![before,after].every(r=>Number.isInteger(r.depth)&&r.depth>=12)
    || !hasMoveReview(previous,before,previousMove) || !hasMoveReview(before,after,move)
    || ![before,after.moveReview,after].every(r=>['cp','mate'].includes(r.score?.type) && Number.isFinite(r.score.value))
    || after.moveReview.rankingReview
    || !Array.isArray(before.moveReview.pv) || !before.moveReview.pv[1] || !legalMoveRecord(previousMove))return null;
  const first=before.lines.find(l=>l.multipv===1 && l.depth===before.depth && l.pv?.[0]===before.bestmove && sameScore(l.score,before.score));
  const reply=after.lines.find(l=>l.multipv===1 && l.depth===after.depth && l.pv?.[0]===after.bestmove && sameScore(l.score,after.score));
  if(!first || !reply || !Array.isArray(reply.pv) || !Array.isArray(first.pv) || !Array.isArray(after.moveReview.pv))return null;
  const played=after.moveReview;
  const ranked=before.lines.find(l=>l.pv?.[0]===played.uci);
  if(played.source!==(ranked?'candidate':'search') || ranked && (ranked.depth!==played.depth || !sameScore(ranked.score,played.score)
    || ranked.pv.length!==played.pv.length || !ranked.pv.every((u,i)=>u===played.pv[i])))return null;
  const [top,actual,child]=[before,played,after].map(r=>lineScore(r,move.color));
  if(Math.max(actual,child)>=top)return null;
  if(key==='miss' && move.piece==='r' && move.captured==='p' && played.depth>=12
    && played.depth<=before.depth && before.depth-played.depth<=1 && after.depth>=before.depth
    && [before,played,after].every(r=>r.score.type==='cp') && legalMoveRecord(move)){
    const seq=rankingPv(move.before,played.pv)?.steps;
    const best=rankingPv(move.before,first.pv)?.steps;
    const answer=rankingPv(move.after,reply.pv)?.steps;
    if(seq?.[0]?.after===move.after && best && answer){
      const cost=checkSequenceCost(seq,best,[seq[0],...answer],{top,actual,child});
      if(cost)return contextDecision(cost.kind,cost.key,cost.reason,cost,{...reply,pv:[played.uci,...reply.pv]},first);
    }
  }
  if(played.depth!==before.depth)return null;
  const proof=rootEvidence(before,after,move,signature);
  if(!proof)return null;
  const predicted=before.moveReview.pv;
  const parent=rankingPv(previousMove.before,predicted.slice(0,2));
  if(parent?.steps[0]?.after!==move.before || !parent.steps[1])return null;
  const responses=rankingPv(move.after,reply.pv);
  if(!responses)return null;
  const p=proof.played.moves;
  const best=proof.best.moves,childLine=[p[0],...responses.steps];
  const centipawns=[before,played,after].every(r=>r.score.type==='cp');
  if(centipawns) {
    // Prefer a line which actually shows the exchange. In a tie, keep the
    // rook guarding its own pawn in place rather than stripping its cover.
    let exchangeLine=first,exchangeMoves=best;
    if(move.piece==='r' && best[0].piece==='r' && best[0].to!==move.to) {
      const other=before.lines.find(l=>l.multipv===2 && l.depth===first.depth && l.score?.type==='cp'
        && l.pv?.[0]?.slice(2)===best[0].to && l.pv[0]!==first.pv[0]
        && Math.abs(lineScore(l,move.color)-top)<=5);
      const equivalent=other && rankingPv(move.before,other.pv)?.steps;
      if(equivalent && openFileExchange(equivalent)) {
        const guarded=m=>{
          const board=new Chess(m.after);
          return board.board().flat().filter(p=>p?.type==='p' && p.color===move.color
            && board.isAttacked(p.square,move.color)).length;
        };
        if(!openFileExchange(best) || sameScore(first.score,other.score) && guarded(equivalent[0])>guarded(best[0])) {
          exchangeLine=other;exchangeMoves=equivalent;
        }
      }
    }
    const exchange=fileOrFork(p,exchangeMoves,childLine,{key,top,actual,child});
    if(exchange)return contextDecision(exchange.kind,exchange.key,exchange.reason,exchange,played,exchangeLine);
    const loss=concreteLoss(p,best,childLine,{key,top,actual,child})
      || lostTempo(p,best,childLine,parent.steps[0],{key,top,actual,child});
    if(loss)return contextDecision(loss.kind,loss.key,loss.reason,loss,played,first);
  }
  let plan=centipawns && !['good','excellent'].includes(key) && tacticalContrast(p,best,childLine,{
    key,top,actual,child,previous:parent.steps[0],expected:parent.steps[1]
  });
  if(!plan && centipawns)plan=comparePressure(p,best,childLine,{key,top,actual,child});
  if(!plan && ['inaccuracy','good','excellent'].includes(key)){
    const second=before.lines.find(l=>l.multipv===2 && l.pv?.[0] && l.pv[0]!==first.pv[0]
      && l.depth===before.depth && ['cp','mate'].includes(l.score?.type) && Number.isFinite(l.score.value));
    if(!second || after.score.type==='mate' && verifiedChildPoints(before,after,move)===null)return null;
    plan=compareInitiative(p,best,childLine,{key,top,actual,child,runner:lineScore(second,move.color)});
  }
  if(!plan)return null;
  return contextDecision(plan.kind,plan.key,plan.reason,plan,
    plan.independent?{...reply,pv:[played.uci,...reply.pv]}:played,first);
}

export function classifyMove(before, after, move, {previous,previousMove,previousGrade,moves,moveIndex} = {}) {
  if (!before || !after || !move) return null;
  // History arrays can be edited in place during exploration. Cache the
  // derived decision as well as object identities so stale history cannot
  // retain (or invent) a recapture exemption.
  const recapture=isRecapture(move,{previousMove,moves,moveIndex});
  const signature=gradingEvidenceSignature(before,after,move);
  const mateMiss=missesMateInOne(move) && !verifiedForcingMateContinuation(before,after,move,moves,moveIndex,signature),
    candidate=verifiedTopCandidate(before,move,after,signature);
  const shortMate=shortMateEvidence(before,after,move,moves,moveIndex,signature);
  const mateProof=validatedMateReview(before,after,move,{moves,moveIndex});
  const endgameEvidence=elementaryEndgameEvidence(move,{moves,moveIndex});
  // A capture certificate can depend on a draw claim in the actual history.
  // Bind its positive and negative cache entries to that history as well as
  // to the engine score/PV signature, including in-place exploration edits.
  const captureHistory=materialLossScope(before,after.moveReview,move)
    && Array.isArray(moves) && Number.isInteger(moveIndex) && moveIndex>=0 && moveIndex<moves.length && moveIndex<=512
    ?JSON.stringify(moves.slice(0,moveIndex+1).map(step=>step?[step.before,step.after,step.from,step.to,step.promotion]:null)):null;
  const opportunityHistory=before.score.type==='cp' && after.moveReview?.score?.type==='cp'
    && before.score.value*(move.color==='w'?1:-1)>=0 && after.moveReview.score.value*(move.color==='w'?1:-1)<0
    && Array.isArray(moves) && Number.isInteger(moveIndex) && moveIndex>=0 && moveIndex<moves.length && moveIndex<=512
    ?JSON.stringify(moves.slice(0,moveIndex+1).map(step=>step?[step.before,step.after,step.from,step.to,step.promotion]:null)):null;
  const pawnPush=before.bestmove && before.bestmove[0]===before.bestmove[2];
  const evidenceHistory=before.multipvComplete && (candidate || after.moveReview || pawnPush)
    && Array.isArray(moves) && Number.isInteger(moveIndex) && moveIndex>=0 && moveIndex<moves.length
    ?JSON.stringify(moves.slice(0,moveIndex+1).map(step=>step&&[step.before,step.after,uciMove(step)])):null;
  const previousSignature=previous && previousMove && after.moveReview
    && before.moveReview?.pv?.[1]
    ? gradingEvidenceSignature(previous,before,previousMove):null;
  const cached = gradeCache.get(move);
  if (cached?.before===before && cached.after===after && cached.previous===previous
    && cached.previousMove===previousMove && cached.previousGrade===previousGrade && cached.recapture===recapture
    && cached.mateMiss===mateMiss && cached.candidate===candidate && cached.shortMate===shortMate
    && cached.mateProof===mateProof && cached.endgameEvidence===endgameEvidence && cached.captureHistory===captureHistory
    && cached.opportunityHistory===opportunityHistory && cached.evidenceHistory===evidenceHistory
    && cached.previousSignature===previousSignature && cached.signature===signature) return cached.grade;
  const assessed=assessedMoveResult(before,after,move,{moves,moveIndex});
  // The KRK theorem proves the outcome, not that all defensive choices have
  // equal quality. Preserve a losing king's CP/CP comparison; normalize only
  // the winning side or a CP/mate representation disagreement.
  const endgameNormalization=endgameEvidence
    && (endgameEvidence.winner===move.color || before.score.type!==assessed.score.type);
  const sign = move.color === 'w' ? 1 : -1;
  // A change in mate distance is not a centipawn loss, including when
  // a contextual grade replaces the original pair of engine lines.
  const sameMateWinner=(a,b)=>a.type==='mate' && b.type==='mate' && Math.sign(scoreValue(a))===Math.sign(scoreValue(b));
  let loss=sameMateWinner(before.score,assessed.score)?0:Math.max(0,(scoreValue(before.score)-scoreValue(assessed.score))*sign);
  const best = candidate && !mateMiss;
  if (best || endgameNormalization) loss=0;
  const beforePoints=endgameNormalization ? Number(endgameEvidence.winner===move.color):expectedPoints(before.score,move.color),
    afterPoints=endgameNormalization ? Number(endgameEvidence.winner===move.color):expectedPoints(assessed.score,move.color);
  let pointsLoss=best ? 0 : Math.max(0,beforePoints-afterPoints);
  let key=best ? 'best' : pointsLoss<0.02 ? 'excellent' : pointsLoss<0.05 ? 'good' : pointsLoss<0.10 ? 'inaccuracy' : pointsLoss<0.20 ? 'mistake' : 'blunder';
  let severity=pointsLoss>=0.20 ? 3 : pointsLoss>=0.10 ? 2 : pointsLoss>=0.05 ? 1 : 0;
  let reason='';
  const sacrifice=after.moveReview?.sacrificeReview ? reviewedSacrificeEvidence(before,after,move) : null;
  const refutation=refutedOffer(move,sacrifice,assessed.bestmove);
  const second=before.multipvComplete && Number.isFinite(before.depth) && before.depth>0
    ? before.lines?.find(line=>line.multipv===2 && line.score && line.pv?.[0] && line.pv[0]!==before.bestmove && line.depth===before.depth) : null;
  const decisive=()=>!endgameEvidence && best && second && beforePoints-afterPoints<0.02
    && !confirmedTopCandidate(before,after,move,signature)
    && decisiveBestMove(before,after,move,second,beforePoints,expectedPoints(second.score,move.color),{recapture,previousMove});
  if (mateMiss) {
    // Winning scores saturate at one expected point. A legally available
    // immediate finish is still a concrete missed chance. Only the separately
    // verified check/unique-reply/next-turn mate is exempt; longer mates are
    // not. Do not penalize mate distance generally.
    key='miss';severity=Math.max(2,severity);reason='한 수에 끝낼 수 있는 체크메이트 기회를 놓쳤습니다.';
  } else if (pointsLoss<0.02 && !refutation && !isBookMove(move)
    && (afterPoints>=0.50
      ? sacrificeEvidence(move) || !recapture && newSacrificeDecision(move,sacrifice,previousMove)
      : nearEqualCheckingOffer(before,after,move) && sacrifice?.offer.square===move.to)
    && !alreadyWinningWithoutSacrifice(before,move)) {
    key='brilliant'; reason='기물을 내줄 수 있는 수지만, 최선의 응수에도 유리하거나 대등한 국면을 유지합니다.';
  } else if (decisive() && !simpleKingRetreat(before,after,move,second)) {
    key='great';
    reason=after.drawClaim && before.score.type==='cp' && before.score.value===0
      ? '무승부를 지키며 다른 후보보다 좋은 평가를 유지합니다.' : '다른 후보보다 예상 승점을 크게 지키는 결정적인 수입니다.';
  } else if (!best && pointsLoss>=0.02 && missedOpportunity(before,move,previous,previousMove,previousGrade)
    && confirmedMissLoss(before,after,move,pointsLoss,beforePoints)) {
    key='miss'; severity=Math.max(2,severity); reason='상대의 실수로 생긴 기회를 살리지 못했습니다.';
  } else if (pointsLoss<0.05 && (isBookMove(move) || supplementalBookMove(before,after,move))) {
    key='book'; reason='등록된 오프닝 수순에 있는 이론 수입니다.';
  }
  const mateEvidence=!['miss','mistake','blunder'].includes(key)?shortMate:null;
  if(mateEvidence) {
    const retained=mateEvidence.kind==='retained-verified-mate-in-two';
    key=retained?'good':mateEvidence.kind.startsWith('allowed-mate')?'mistake':'miss';severity=retained?0:Math.max(2,severity);
    reason=retained?'강제 체크메이트는 유지했지만, 더 빠르게 끝낼 수 있는 수가 있었습니다.':key==='mistake'?(mateEvidence.kind==='allowed-mate-in-one'?'다른 수로 피할 수 있었던 상대의 한 수 체크메이트를 허용했습니다.'
      :'다른 수로 피할 수 있었지만, 상대가 체크로 시작해 모든 합법 응수에 다음 수로 메이트할 수 있게 했습니다.')
      :mateEvidence.checkingStart===false?'상대의 모든 합법 응수에 다음 수로 메이트할 수 있었지만, 그 마무리를 놓쳤습니다.'
        :'체크로 시작해 상대의 모든 합법 응수에 다음 수로 메이트할 수 있었지만, 그 마무리를 놓쳤습니다.';
  }
  const snapshot=['excellent','good','inaccuracy'].includes(key)?saturatedTacticalLoss(before,after,move,signature,moves,moveIndex):null;
  const recovery=snapshot?.version===1 && !snapshot.kind && snapshot.played.start>1
    ?delayedMajorExchange(before,after,move,signature):null;
  const recoveryEvidence=legalDecisionEvidence(recovery?.evidence,move,moves,moveIndex);
  const tacticalLoss=recoveryEvidence?null:snapshot;
  if(tacticalLoss) {
    key='mistake';severity=Math.max(2,severity);
    reason=`가까운 예상 교환에서 최선의 수보다 기물 점수를 ${tacticalLoss.additional}점 더 내줄 수 있습니다.`;
  }
  const boundary=confirmedBoundaryGrade(key,before,after,move,pointsLoss,beforePoints,afterPoints);
  if(boundary!==key) {
    reason=boundary==='blunder'?'두 탐색에서 큰 우세가 사라지고 대등한 국면이 된 것으로 확인했습니다.'
      :key==='blunder'?'수 후 별도 탐색에서 실수 구간의 평가 손실이 확인됐습니다.':'두 탐색에서 균형이 깨지고 상대가 우세해지는 것으로 평가했습니다.';
    key=boundary;severity=boundary==='blunder'?3:2;
  }
  const opportunityEvidence=key==='mistake'?freePawnOpportunity(before,after,move,moves,moveIndex):null;
  if(opportunityEvidence) {
    key='miss';reason=`${opportunityEvidence.square}의 폰을 손해 없이 잡을 기회를 놓쳤습니다.`;
  }
  const exact=!mateMiss && !mateEvidence && !tacticalLoss && !opportunityEvidence
    && elementaryRoutes(before,after,move,key,second,moves,moveIndex);
  let decision=exact || (recoveryEvidence?recovery:mateMiss || mateEvidence || mateProof || tacticalLoss || opportunityEvidence ? null
    : finishTechnique(before,after,move,key,signature,moves,moveIndex)
      || compareMateRoutes(before,after,move,key,second,moves,moveIndex)
      || (endgameEvidence?null:missedShortMateDecision(before,after,move,key,signature,moves,moveIndex)
      || newlyAllowedMateDecision(before,after,move,key,severity,pointsLoss,signature,moves,moveIndex)
      || exposedMateLine(before,after,move,key,signature)
      || missedCheckingOpportunity(before,after,move,key,signature,previous,previousMove)
      || materialConcessionDecision(before,after,move,key,severity,pointsLoss,signature,moves,moveIndex)
      || separateTacticalLoss(before,after,move,key,pointsLoss,signature)
      || equalDrawDecision(before,after,move,key,moves,moveIndex)
      || equalEndgameDecision(before,after,move,key,signature)
      || levelResources(before,after,move,key)
      || (!recapture && after.moveReview?.sacrificeReview?.status==='not-eligible' && !isBookMove(move)
        ?tacticalOfferDecision(before,after,move,key,second):null)
      || winningCheck(before,after,move,key,sacrifice,second)
      || (sacrifice && !refutation && !recapture && pointsLoss<0.02 && !isBookMove(move)
        ?comparedOfferDecision(before,after,move,key,sacrifice,second,()=>decisive()?'great':best?'best':'excellent'):null)
      || (key==='brilliant'?null:confirmedContextDecision(completedContextReview(before,after,move,{moves,moveIndex},signature),move,key,refutation))
      || activeKnightDecision(before,after,move,key,second)
      || defendedQueenBlock(before,after,move,key,second)
      || criticalChoiceDecision(before,after,move,key,second,recapture)
      || forcingChoiceDecision(before,after,move,key,second)
      || passedPawnDefenseDecision(before,after,move,key,signature)
      || bishopVacatesRookEntryDecision(before,after,move,key,pointsLoss,signature)
      || missedRookEntryDecision(before,after,move,key,signature,previousMove,previousGrade)
      || missedRecaptureTarget(before,after,move,key,signature,moves,moveIndex)
      || planComparison(before,after,move,key,second,signature)
      || structuralDecision(before,after,move,key,pointsLoss,signature,{previous,previousMove,moves,moveIndex})
      || failedMinorDefense(before,after,move,key,signature,moves,moveIndex)
      || kingSafetyDecision(before,after,move,key,signature)
      || convergingTactics(before,after,move,key,signature)
      || extraMaterialLossDecision(before,after,move,key,signature,moves,moveIndex)
      || practicalChoiceDecision(before,after,move,key,signature)
      || retainedMaterialLead(before,after,move,key,signature,second)
      || stableExchangeDecision(before,after,move,key,signature)
      || lostDevelopment(before,after,move,key,signature)
      || openingTempoDecision(before,after,move,key,pointsLoss,signature)
      || retainedResource(before,after,move,key,second,signature)
      || sameReplyDecision(before,after,move,key,pointsLoss,signature,second,recapture)
      || knightPressureDecision(before,after,move,key,signature)
      || outcomeBoundaryDecision(before,after,move,key,signature,previous,previousMove)
      || corroboratedChoice(before,after,move,key,signature,previous,previousMove)
      || competingPlans(before,after,move,key,second,previous,previousMove)
      || counterplayDecision(before,after,move,key,signature)
      || kingTempoDecision(before,after,move,key,signature)
      || sustainedPlanDecision(before,after,move,key,signature)
      || concessionDecision(before,after,move,key,signature,second)
      || turningPointDecision(before,after,move,key,second,signature)
      || candidatePlanDecision(before,after,move,key,second,previous,previousMove)
      || orderComparison(before,after,move,key,second)
      || continuationTiming(before,after,move,key,second,recapture)
      || compareDefenses(before,after,move,key,second,signature)
      || (!recapture?resourceDecision(before,after,move,key,second,previous,previousMove,moves,moveIndex):null)
      || comparePlayableChoices(before,after,move,key,second,previousMove)
      || (key==='great' && !recapture?continuedCaptureDecision(before,move,second):null)));
  let evidence=recoveryEvidence||legalDecisionEvidence(decision?.evidence,move,moves,moveIndex);
  // Refine only generic loss bands. Specific mate, exchange and tactical
  // certificates take precedence over a comparison of search variations.
  if(!mateMiss && !mateEvidence && !mateProof && !tacticalLoss && !opportunityEvidence && !endgameEvidence
    && (!decision || ['contested-position','confirmed-same-reply','loses-further-ground','advantage-narrows','keeps-clear-advantage'].includes(evidence?.kind))){
    const tactical=compareTacticalConsequences(before,after,move,evidence?decision.key:key,previous,previousMove,signature);
    const checked=tactical && legalDecisionEvidence(tactical.evidence,move,moves,moveIndex);
    if(checked){decision=tactical;evidence=checked;}
  }
  // Only replace broad assessments with a more specific explanation
  // when both branches replay correctly in the real game history.
  if(decision && ['contested-position','confirmed-same-reply','keeps-clear-advantage',
      'similar-defences','competing-plans'].includes(evidence?.kind)){
    const active=comparePlayableChoices(before,after,move,decision.key,second,previousMove,true);
    const checked=active && legalDecisionEvidence(active.evidence,move,moves,moveIndex);
    if(checked){decision=active;evidence=checked;}
  }
  if (decision && evidence) {
    reason=decision.reason;
    if(evidence.branches.response?.exactMate && evidence.branches.alternative?.exactMate)loss=pointsLoss=0;
    if (key!==decision.key) {
      key=decision.key;severity=key==='blunder'?3:['miss','mistake'].includes(key)?2:key==='inaccuracy'?1:0;
      // A terminal move has no reply. Keep the actual terminal score.
      const {response=after,alternative}=evidence.branches;
      loss=(severity || decision.outcomeLoss!=null) && !sameMateWinner(alternative.score,response.score)
        ?Math.max(0,lineScore(alternative,move.color)-lineScore(response,move.color)):0;
      pointsLoss=decision.outcomeLoss??(severity?Math.max(0,expectedPoints(alternative.score,move.color)-expectedPoints(response.score,move.color)):0);
    }
  } else if (key==='great' && second && rankingPv(move.before,second.pv)) {
    evidence=legalDecisionEvidence({kind:'decisive-alternative',branches:{alternative:decisionBranch(second,1)}},move,moves,moveIndex);
  }
  if (key==='brilliant' && !evidence && sacrifice && sacrifice.branch.capture!==assessed.bestmove) {
    const accepted=rankingPv(move.after,sacrifice.branch.pv)?.steps;
    const attack=accepted&&attackAfterSacrifice(move,sacrifice.offer,accepted);
    if (attack) {
      evidence=legalDecisionEvidence({kind:'sacrifice-opens-king-attack',reason:attack.reason,
        branches:{sacrifice:decisionBranch(sacrifice.branch,attack.end)}},move,moves,moveIndex);
      if (evidence) reason=evidence.reason;
    }
  }
  if (refutation && ['best','great'].includes(key) && sacrifice.branch.pv.length>=2) {
    evidence=evidence||{kind:'queen-tempo',branches:{}};
    if (!evidence.reason) {
      evidence.reason=`${refutation.offered}의 기물을 잡으면 다음 수에 ${refutation.queen} 퀸을 잡을 수 있습니다.`;
    }
    const acceptance=legalDecisionEvidence({branches:{sacrifice:decisionBranch(sacrifice.branch,2)}},move,moves,moveIndex);
    if(acceptance)evidence.branches.sacrifice=acceptance.branches.sacrifice;
    if(!Object.keys(evidence.branches).length)evidence=null;
  }
  if(best && before.multipvComplete && before.lines?.length===1 && hasMoveReview(before,after,move)
    && before.lines[0].pv?.[0]===uciMove(move) && legalMoveRecord(move)
    && new Chess(move.before).moves().length===1) {
    key='forced';severity=loss=pointsLoss=0;evidence=null;
    reason='이 국면에서 둘 수 있는 유일한 합법 수입니다.';
  }
  const grade={key,...MOVE_GRADES[key],loss,pointsLoss,severity,reason,...(endgameEvidence?{endgameEvidence}:{}),...(mateEvidence?{mateEvidence}:{}),...(tacticalLoss?{tacticalLoss}:{}),...(opportunityEvidence?{opportunityEvidence}:{}),...(evidence?{evidence}:{})};
  gradeCache.set(move,{before,after,previous,previousMove,previousGrade,recapture,mateMiss,candidate,shortMate,mateProof,endgameEvidence,captureHistory,opportunityHistory,evidenceHistory,previousSignature,signature,grade});
  return grade;
}

// PGN permits successive periods, e.g. 40/7200+0:1800+30.
// Reject an unknown clock format instead of publishing a partial time limit.
export function formatTimeControl(value) {
  if (typeof value!=='string' || value.length>160)return '';
  const parts=value.trim().split(':');
  const display=[];
  for (const [i,part] of parts.entries()) {
    const parsed=/^(?:([1-9]\d{0,5})\/)?(\d{1,9})(?:\+(\d{1,6}))?$/.exec(part);
    if (!parsed || !parsed[1] && i<parts.length-1)return '';
    const [,moves,base,extra]=parsed,seconds=Number(base),increment=Number(extra||0);
    if (!seconds && !increment)return '';
    const duration=[seconds>=60&&Math.floor(seconds/60)+'분',seconds%60&&seconds%60+'초'].filter(Boolean).join(' ');
    const period=[moves&&moves+'수',duration,i&&duration&&'추가'].filter(Boolean).join(' ');
    const bonus=increment?(parts.length>1?'매 수 ':'')+increment+'초':'';
    display.push([period,bonus].filter(Boolean).join(parts.length>1?' · ':' + '));
  }
  return display.join(' → ');
}

export function exportPgn(game, results, engineName='Stockfish 19 Lite') {
  const chess = new Chess(game.startFen);
  for (const [key, value] of Object.entries(game.headers)) if (!['FEN','SetUp','CurrentPosition'].includes(key)) chess.setHeader(key, value);
  const addComment = index => {
    const result = results.get(index);
    if (!result) return;
    const evaluation = result.score.type === 'mate' ? `#${scoreValue(result.score) > 0 ? '' : '-'}${Math.abs(result.score.value)}` : (result.score.value / 100).toFixed(2);
    chess.setComment(`[%eval ${evaluation}] ${engineName} depth ${result.depth}`);
  };
  addComment(0);
  game.moves.forEach((move, i) => { chess.move(uciMove(move)); addComment(i + 1); });
  // Avoid chess.js 1.4.0's token-joining bug when line wrapping sparse comments.
  return chess.pgn({ maxWidth: 0 });
}
