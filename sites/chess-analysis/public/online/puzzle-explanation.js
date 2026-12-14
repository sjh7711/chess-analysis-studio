import { Chess, mateTwoCertificates } from '../src/chess-core.js';
import { captureExchangeGain } from '../src/capture-proof.js';
import { describeHumanMove } from '../src/insight.js';
import { positionalPawnPurpose } from '../src/positional-purpose.js';
import { PIECE_NAMES, materialBalance } from '../src/study.js';

const names = {...PIECE_NAMES,k:'왕'};
const values = {p:1,n:3,b:3,r:5,q:9,k:0};
const enemy = color => color === 'w' ? 'b' : 'w';
const sideName = color => color === 'w' ? '백' : '흑';
const subject = piece => `${names[piece]}${piece === 'n' ? '가' : '이'}`;
const object = piece => `${names[piece]}${piece === 'n' ? '를' : '을'}`;
const capturedSquare = move => move.flags.includes('e') ? move.to[0]+move.from[1] : move.to;
const target = move => `${capturedSquare(move)}의 ${object(move.captured)}`;
const capturedBy = (move, color) => move.color === color && move.captured;

function replay(fen, line) {
  const position = new Chess(fen);
  const moves = [];
  for (const uci of line) {
    if (position.isGameOver()) break;
    moves.push(position.move(uci));
  }
  return {position,moves};
}

function optionalLine(fen, line) {
  if (!line?.length) return null;
  try { return replay(fen,line); }
  catch { return null; }
}

function mateText(position, final) {
  const defender = position.turn();
  const [king] = position.findPiece({type:'k',color:defender});
  const checkers = position.attackers(king,final.color);
  const checkingPiece = checkers.length === 1 ? checkers[0] : null;
  const source = checkingPiece ? position.get(checkingPiece) : null;
  const opening = source
    ? `${checkingPiece}의 ${subject(source.type)} ${king}의 왕을 체크합니다.`
    : `${final.san}는 ${king}의 왕을 두 기물로 동시에 체크합니다.`;

  // Remove the king before tracing escape attacks. Its old square can
  // otherwise hide an attack along the line it is attempting to leave.
  const withoutKing = new Chess(position.fen());
  withoutKing.remove(king);
  const blocked = [], guarded = new Map();
  for (const df of [-1,0,1]) for (const dr of [-1,0,1]) {
    const file = king.charCodeAt(0)+df, rank = Number(king[1])+dr;
    if ((!df && !dr) || file<97 || file>104 || rank<1 || rank>8) continue;
    const square = String.fromCharCode(file)+rank, piece = position.get(square);
    if (piece?.color === defender) { blocked.push(square); continue; }
    const [guard] = withoutKing.attackers(square,final.color);
    if (guard) {
      if (!guarded.has(guard)) guarded.set(guard,[]);
      guarded.get(guard).push(square);
    }
  }
  const [guard,squares] = [...guarded].sort(([,a],[,b]) => b.length-a.length)[0] ?? [];
  const exits = [];
  if (blocked.length) exits.push(`${sideName(defender)}의 기물이 ${blocked.join('·')} 칸을 막고 있습니다.`);
  if (guard) exits.push(`${guard}의 ${subject(position.get(guard).type)} ${squares.join('·')} 칸을 지킵니다.`);
  if (!blocked.length && !guard && source?.type === 'n') exits.push('나이트의 체크는 다른 기물로 가로막을 수 없습니다.');
  return [opening,...exits,'왕이 피할 칸도, 체크를 막거나 기물을 잡을 방법도 없어 체크메이트입니다.'].join(' ');
}

function measureMaterial(start, line, solver) {
  const {position,moves} = line, last = moves.at(-1);
  const balance = board => materialBalance(board.board().flat()).difference;
  const sampledGain = (balance(position)-balance(start)) * (solver==='w'?1:-1);
  let recapture = null, exchangeGain = 0;
  // End a displayed capture on the exchange, rather than on a misleading
  // temporary lead immediately before a profitable same-square recapture.
  if (!position.isGameOver() && (last?.captured || last?.promotion)) {
    for (const move of position.moves({verbose:true})) {
      if (!move.captured || capturedSquare(move) !== last.to) continue;
      const gain = captureExchangeGain(position,move.lan);
      if (gain > exchangeGain) { recapture=move; exchangeGain=gain; }
    }
  }
  return {gain:sampledGain+exchangeGain*(position.turn()===solver?1:-1),recapture};
}

function mainCapture(moves, color) {
  return moves.filter(move => capturedBy(move,color)).reverse().sort((a,b) => values[b.captured]-values[a.captured])[0];
}

function exchangeEnd(moves, index) {
  let end=index+1;
  while (moves[end]?.captured && capturedSquare(moves[end])===moves[end-1].to) end++;
  return end;
}

function continuationOutcome(root, recorded, full, solver) {
  if (!full || full.moves.length <= recorded.moves.length || recorded.position.isGameOver()) return recorded;
  const extra = full.moves.slice(recorded.moves.length);
  if (extra.some(move => move.color===solver && move.san.endsWith('#'))) return full;
  const previous = measureMaterial(root,recorded,solver).gain;
  if (previous>=3) return recorded;
  const pawnEnding=root.board().flat().every(piece=>!piece || piece.type==='p' || piece.type==='k');
  const improvement=pawnEnding?1:2;
  for (let i=0; i<extra.length; i++) {
    const move=extra[i];
    if (move.color!==solver || (!move.captured && !move.promotion)) continue;
    const end=exchangeEnd(full.moves,recorded.moves.length+i);
    const branch=replay(root.fen(),full.moves.slice(0,end).map(step=>step.lan));
    if (measureMaterial(root,branch,solver).gain >= Math.max(improvement,previous+improvement)) return branch;
  }
  return recorded;
}

function everyReply(position, replies, test) {
  return replies.length > 0 && replies.every(reply => {
    position.move(reply.lan);
    try { return !position.isGameOver() && test(position,reply); }
    finally { position.undo(); }
  });
}

function forcingMateDistance(root, recorded, afterFirst, replies) {
  if (!recorded.position.isCheckmate()) return 0;
  const [first,defense,next]=recorded.moves;
  if (recorded.moves.length===3 && mateTwoCertificates(root,first.lan,false)) return 2;
  if (recorded.moves.length!==5 || !afterFirst.isCheck() || replies.length>3) return 0;
  const mate=everyReply(afterFirst,replies,(position,reply)=>{
    if (reply.lan===defense.lan && mateTwoCertificates(position,next.lan,false)) return true;
    const checkingMoves=position.moves({verbose:true}).filter(move=>/[+#]$/.test(move.san));
    return checkingMoves.some(move=>move.san.endsWith('#') || mateTwoCertificates(position,move.lan));
  });
  return mate?3:0;
}

function promotionThreat(position, move) {
  if (move.piece!=='p' || move.promotion || move.to[1] !== (move.color==='w'?'7':'2') || position.isGameOver()) return '';
  const square=move.to[0]+(move.color==='w'?'8':'1');
  if (position.get(square)) return '';
  const promotes=everyReply(position,position.moves({verbose:true}),board=>board.moves({square:move.to,verbose:true})
    .some(step=>step.to===square && step.promotion==='q'));
  return promotes ? `상대가 어느 수로 응수해도 ${move.to}의 폰을 다음 수에 ${square}에서 퀸으로 승격할 수 있습니다.` : '';
}

function mateThreat(position, solver) {
  if (position.isGameOver() || position.isCheck() || position.turn()===solver) return '';
  const fen=position.fen().split(' ');
  fen[1]=solver;
  fen[3]='-';
  const mate=new Chess(fen.join(' ')).moves().find(san=>san.endsWith('#'));
  return mate?`이 국면에서 상대가 위협을 막지 않으면 ${mate}로 체크메이트할 수 있습니다.`:'';
}

function pawnDefenseText(moves) {
  const [first,reply,next]=moves;
  if (first.piece!=='p' || first.promotion || !next || ![2,3,6,7].includes(Number(first.to[1]))) return '';
  const before=new Chess(reply.after), after=new Chess(next.after);
  if (before.get(first.to)?.color!==first.color || !before.attackers(first.to,reply.color).includes(reply.to)) return '';
  const attack=`${reply.san}에서 ${reply.to}의 ${subject(reply.piece)} ${first.to}의 폰을 겨냥합니다.`;
  if (next.from===first.to && !after.attackers(next.to,reply.color).includes(reply.to)) {
    return `${attack} ${next.san}로 전진하면 그 공격선에서 벗어납니다.`;
  }
  if (after.isCheck() && !after.isCheckmate() && after.moves({verbose:true}).every(move=>!move.captured || capturedSquare(move)!==first.to)) {
    return `${attack} ${next.san}로 먼저 체크하면 상대가 곧바로 폰을 잡을 수 없습니다.`;
  }
  return '';
}

function replyText(reply, afterFirst, replies, forcedMate, forcedCapture, moves) {
  if (!reply) return '';
  const onlyKing = afterFirst.isCheck() && replies.every(move=>move.piece==='k');
  if (replies.length===1 && afterFirst.isCheck()) {
    return forcedMate===2
      ? `체크를 벗어나는 유일한 응수는 ${reply.san}이고, ${moves[2].san}로 바로 메이트할 수 있습니다.`
      : `체크를 벗어나는 유일한 응수는 ${reply.san}입니다.`;
  }
  if (forcedMate===2) return `예시 응수 ${reply.san}에는 ${moves[2].san}로 끝냅니다. 다른 합법 응수에도 다음 수에 메이트할 방법이 있습니다.`;
  if (forcedCapture) {
    const capture=moves[2];
    return `${onlyKing?'왕으로 체크에 대응해야 합니다. ':''}예시 응수는 ${reply.san}입니다. 어느 응수에도 ${capture.san}로 ${target(capture)} 잡을 수 있습니다.`;
  }
  const pawnDefense=pawnDefenseText(moves);
  if (pawnDefense) return pawnDefense;
  const detail=describeHumanMove(reply,{moves,moveIndex:1});
  return `${onlyKing?'왕으로 체크에 대응해야 합니다. ':''}예시 응수 ${reply.san}에서는 ${detail}`;
}

function outcomeText(line, solver, forcedMate, {gain,recapture}) {
  const {position,moves}=line, last=moves.at(-1);
  if (position.isCheckmate()) {
    const lead=forcedMate?`${forcedMate}수 안에 강제 메이트입니다. 마지막 수는 ${last.san}입니다. `:`예시 수순의 마지막은 ${last.san}입니다. `;
    return lead+mateText(position,last);
  }
  const promotion=moves.findLast(move=>move.color===solver && move.promotion);
  const capture=mainCapture(moves,solver);
  const details=[];
  if (promotion) {
    details.push(`${promotion.san}에서 폰이 ${promotion.to}에 도착해 ${names[promotion.promotion]}${promotion.promotion==='n'?'로':'으로'} 승격합니다.`);
    const index=moves.indexOf(promotion);
    const [trade,takeBack]=moves.slice(index+1,exchangeEnd(moves,index));
    if (takeBack) details.push(`상대가 ${trade.san}로 승격 기물을 잡으면 ${takeBack.from}의 ${subject(takeBack.piece)} ${takeBack.san}로 되잡습니다.`);
  }
  if (capture && !promotion) {
    const prior=moves[moves.indexOf(capture)-1];
    const trade=prior?.captured && prior.to===capturedSquare(capture);
    details.push(`${trade?`상대가 ${prior.san}로 ${target(prior)} 잡으면 `:''}${capture.san}로 ${target(capture)} ${trade?'되잡습니다.':'잡습니다.'}`);
  }
  if (recapture) {
    position.move(recapture.lan);
    const reply=!position.isGameOver() && position.moves({verbose:true}).find(move=>move.captured && capturedSquare(move)===recapture.to
      && captureExchangeGain(position,move.lan)>0);
    position.undo();
    const exchange=reply?`상대가 ${recapture.san}로 되잡으면 ${reply.from}의 ${subject(reply.piece)} ${reply.san}로 다시 잡습니다. `:'';
    details.push(`${exchange}${reply?'그 교환':`${recapture.san}로 되잡는 교환`}까지 계산하면 ${gain>0?`${gain}점 이득입니다.`:gain<0?`${-gain}점 손해입니다.`:'기물 점수 차이는 그대로입니다.'}`);
  }
  else if (gain>0) details.push(`이 수순에서 ${sideName(solver)}의 기물 점수 차이가 ${gain}점 좋아집니다.`);
  const advance=promotionThreat(position,last);
  if (advance) details.push(advance);
  if (!promotion && !advance && gain<3) {
    const threat=mateThreat(position,solver);
    if (threat) details.push(threat);
    else {
      const push=moves.findLast(move=>move.color===solver && move.piece==='p' && !move.captured &&
        positionalPawnPurpose(move).startsWith('통과 폰'));
      if (push && push!==moves[0]) details.push(`${push.san}에서는 ${positionalPawnPurpose(push)}`);
    }
  }
  if (!details.length && moves.length>1) details.push(`${last.san}까지 두면 ${describeHumanMove(last,{moves,moveIndex:moves.length-1})}`);
  return details.join(' ');
}

function kingRoute(first, moves, capture) {
  if (first.piece!=='k' || capture?.piece!=='k' || capture.captured!=='p' || moves.indexOf(capture)<4) return '';
  const path=moves.slice(0,moves.indexOf(capture)).filter(move=>move.color===first.color && move.piece==='k');
  if (path.length < 2) return '';
  const landing=path.at(-1).to;
  return `왕을 ${first.to}로 전진시켜 ${landing}에 접근합니다. 그 자리에서 ${capturedSquare(capture)}의 폰을 노릴 수 있습니다.`;
}

function compareAlternative(root, branch, answer, solver, correctGain) {
  if (!branch || branch.moves.length < 2) return null;
  const {position,moves}=branch, [first,reply]=moves;
  const response=`${first.san}에는 상대가 ${reply.san}로 응수할 수 있습니다.`;
  if (position.isCheckmate()) {
    if (position.turn()!==solver) return null;
    return {moves,text:`${response} 이 수순에서 상대는 ${moves.at(-1).san}로 메이트합니다.`};
  }
  const {gain,recapture}=measureMaterial(root,branch,solver);
  const capture=mainCapture(moves,enemy(solver));
  if (gain<=-2 && capture) {
    const loss=capture===reply?`${first.san}에 ${reply.san}로 ${target(capture)} 내줍니다.`:`${response} 이어 ${capture.san}로 ${target(capture)} 내줍니다.`;
    return {moves,text:`${loss} ${recapture?'이어지는 교환을 감안해도 ':''}이 수순에서 기물 ${-gain}점 손해입니다.`};
  }
  if (correctGain>=3 && correctGain-gain>=3) {
    const sought=mainCapture(answer.moves,solver);
    if (sought && !moves.some(move=>capturedBy(move,solver) && move.captured===sought.captured && capturedSquare(move)===capturedSquare(sought))) {
      return {moves,text:`${response} 이 대안 수순에서는 정답처럼 ${target(sought)} 잡는 기회를 살리지 못합니다.`};
    }
  }
  if (answer.position.isCheckmate()) {
    return {moves,text:`${response} 비교 수순에서 상대 왕이 버티는 동안 정답 수순은 ${answer.moves.at(-1).san}로 메이트합니다.`};
  }
  return null;
}

export function explainPuzzleSolution(game) {
  if (game?.status!=='finished' || !game.fen || !game.solution?.length) return null;
  const root=new Chess(game.fen), solver=root.turn();
  const recorded=replay(game.fen,game.solution), {moves}=recorded, first=moves[0];
  if (!first) return null;
  const full=game.continuation?.length ? optionalLine(game.fen,[...game.solution,...game.continuation]) : null;
  const payoff=continuationOutcome(root,recorded,full,solver);
  const material=measureMaterial(root,payoff,solver);
  const afterFirst=new Chess(first.after), replies=afterFirst.moves({verbose:true});
  const mateAtOnce=first.san.endsWith('#');
  const forcedMate=forcingMateDistance(root,recorded,afterFirst,replies);
  const capture=mainCapture(payoff.moves,solver);
  const forcedCapture=capture && capture===moves[2] && values[capture.captured]>=3 && everyReply(afterFirst,replies,board=>
    board.moves({square:capture.from,verbose:true}).some(move=>move.lan===capture.lan && move.captured===capture.captured));
  const [king]=afterFirst.findPiece({type:'k',color:enemy(solver)});
  const fork=forcedCapture && afterFirst.isCheck() && afterFirst.attackers(king,solver).includes(first.to)
    && capture.from===first.to && afterFirst.attackers(capturedSquare(capture),solver).includes(first.to);
  const reply=moves[1];
  const offered=reply?.captured===first.piece && capturedSquare(reply)===first.to && values[first.piece]-(values[first.captured]??0)>=2
    && (payoff.position.isCheckmate() || material.gain>0);
  const purpose=mateAtOnce ? mateText(afterFirst,first)
    : fork ? `${first.to}의 ${subject(first.piece)} ${king}의 왕을 체크하는 동시에 ${target(capture)} 노립니다.`
    : offered ? `${first.to}에 ${object(first.piece)} 내놓습니다. ${reply.san}로 받아들이면 이어지는 공격이 통합니다.`
    : kingRoute(first,payoff.moves,capture) || describeHumanMove(first,{moves:payoff.moves,moveIndex:0});

  const outcome=mateAtOnce?'':outcomeText(payoff,solver,forcedMate,material);
  const response=replyText(moves[1],afterFirst,replies,forcedMate,forcedCapture,moves);
  const sampled=optionalLine(game.fen,game.alternative);
  const alternative=sampled?.moves[0]?.lan!==first.lan ? compareAlternative(root,sampled,payoff,solver,material.gain) : null;
  const sentences=outcome.split(/(?<=\.) /);
  const decisive=sentences.find(sentence=>/체크메이트|승격/.test(sentence));
  const payoffSummary=forcedMate ? `어느 응수에도 ${forcedMate}수 안에 체크메이트할 수 있습니다.`
    : fork ? `상대가 체크에 대응하는 사이 ${capture.san}로 잡습니다.`
    : decisive || (first===capture && moves.length===1 ? sentences[1] : sentences[0]);
  const summary=[purpose,payoffSummary].filter(Boolean).join(' ');
  const extension=payoff===recorded ? null : payoff.moves;
  const onlyMove=root.moves().length===1;
  return {first:first.san,summary,purpose:onlyMove?`둘 수 있는 유일한 수입니다. ${purpose}`:purpose,response,outcome,moves,extension,alternative};
}

export function explainPuzzleStep(moves, ply) {
  const move=moves[ply-1];
  if (!move) return '';
  const description=move.san.endsWith('#') ? mateText(new Chess(move.after),move)
    : describeHumanMove(move,{moves,moveIndex:ply-1});
  return `${move.san} · ${description}`;
}
