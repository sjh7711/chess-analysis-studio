import { Chess, validateFen } from '../node_modules/chess.js/dist/esm/chess.js';

const cache=new WeakMap();
const moveCache=new WeakMap();
const major=type=>['n','b','r','q'].includes(type);
const slider=type=>['b','r','q'].includes(type);
const men=position=>position.board().flat().filter(Boolean);
const at=square=>[square.charCodeAt(0)-97,Number(square[1])-1];
const square=(file,rank)=>file>=0&&file<8&&rank>=0&&rank<8?`${String.fromCharCode(97+file)}${rank+1}`:null;

function direction(from,to) {
  const [fromFile,fromRank]=at(from),[toFile,toRank]=at(to),file=toFile-fromFile,rank=toRank-fromRank;
  return file===0&&rank!==0 || rank===0&&file!==0 || Math.abs(file)===Math.abs(rank)&&file!==0
    ? [Math.sign(file),Math.sign(rank)]:null;
}

export function between(from,to,blocked) {
  const step=direction(from,to);
  if(!step)return false;
  let [file,rank]=at(from);
  for(let next=square(file+=step[0],rank+=step[1]);next&&next!==to;next=square(file+=step[0],rank+=step[1])) {
    if(next===blocked)return true;
  }
  return false;
}

function validatedMove(move) {
  if(!move || typeof move.before!=='string' || typeof move.after!=='string'
    || move.before.trim().split(/\s+/).length!==6 || !validateFen(move.before).ok || !validateFen(move.after).ok)return null;
  try {
    const before=new Chess(move.before),enemy=before.turn()==='w'?'b':'w';
    const king=men(before).find(piece=>piece.color===enemy&&piece.type==='k');
    if(!king || before.isAttacked(king.square,before.turn()) || before.isInsufficientMaterial() || before.isDrawByFiftyMoves())return null;
    for(const color of ['w','b']) {
      const pieces=men(before).filter(piece=>piece.color===color);
      if(pieces.length>16 || pieces.filter(piece=>piece.type==='p').length>8)return null;
    }
    const rights=move.before.trim().split(/\s+/)[2];
    for(const [right,kingSquare,rookSquare,color] of [['K','e1','h1','w'],['Q','e1','a1','w'],['k','e8','h8','b'],['q','e8','a8','b']]) {
      if(rights.includes(right) && (before.get(kingSquare)?.type!=='k' || before.get(kingSquare)?.color!==color
        || before.get(rookSquare)?.type!=='r' || before.get(rookSquare)?.color!==color))return null;
    }
    const after=new Chess(move.before),actual=after.move({from:move.from,to:move.to,promotion:move.promotion});
    if(after.fen()!==move.after || actual.color!==move.color || actual.piece!==move.piece
      || actual.san!==move.san || actual.flags!==move.flags
      || (actual.captured||null)!==(move.captured||null) || (actual.promotion||null)!==(move.promotion||null))return null;
    return {before,after,actual};
  } catch { return null; }
}

function legalMoves(position,color) {
  let colors=moveCache.get(position);
  if(!colors){colors=new Map();moveCache.set(position,colors);}
  if(colors.has(color))return colors.get(color);
  const fields=position.fen().split(' ');
  if(fields[1]!==color){fields[1]=color;fields[3]='-';}
  const result=new Chess(fields.join(' ')).moves({verbose:true});
  colors.set(color,result);return result;
}
const captures=(position,color)=>legalMoves(position,color).filter(move=>move.captured&&move.captured!=='k');

function discoveredAttacks(move,before,after) {
  const attackers=men(after).filter(piece=>piece.color===move.color&&slider(piece.type)&&piece.square!==move.to
    && before.get(piece.square)?.color===move.color&&before.get(piece.square)?.type===piece.type);
  const targets=men(after).filter(piece=>piece.color!==move.color&&major(piece.type)
    && before.get(piece.square)?.color===piece.color&&before.get(piece.square)?.type===piece.type);
  const candidates=attackers.flatMap(attacker=>targets.filter(target=>between(attacker.square,target.square,move.from))
    .map(target=>({attacker,target})));
  if(!candidates.length)return [];
  const beforeCaptures=captures(before,move.color),afterCaptures=captures(after,move.color),found=[];
  for(const {attacker,target} of candidates) {
    if(!afterCaptures.some(capture=>capture.from===attacker.square&&capture.to===target.square)
      || beforeCaptures.some(previous=>previous.from===attacker.square&&previous.to===target.square))continue;
    found.push({color:move.color,attackerSquare:attacker.square,attackerType:attacker.type,
      targetSquare:target.square,targetType:target.type});
  }
  return found;
}

function legalControl(position,color,from,target) {
  // A friendly occupied square is defended only if this piece could legally
  // recapture there. The stand-in is local, never a change to the game; pawns
  // cannot occupy the first or eighth rank even in a legality probe.
  const probe=new Chess(position.fen());
  probe.remove(target);probe.put({type:['1','8'].includes(target[1])?'n':'p',color:color==='w'?'b':'w'},target);
  return captures(probe,color).some(capture=>capture.from===from&&capture.to===target);
}

function discoveredDefenses(move,before,after) {
  const defenders=men(after).filter(piece=>piece.color===move.color&&slider(piece.type)&&piece.square!==move.to
    && before.get(piece.square)?.color===move.color&&before.get(piece.square)?.type===piece.type);
  const targets=men(after).filter(piece=>piece.color===move.color&&piece.type!=='k'&&piece.square!==move.to
    && before.get(piece.square)?.color===move.color&&before.get(piece.square)?.type===piece.type);
  const candidates=defenders.flatMap(defender=>targets.filter(target=>between(defender.square,target.square,move.from))
    .map(target=>({defender,target})));
  if(!candidates.length)return [];
  const enemy=move.color==='w'?'b':'w',previous=captures(before,enemy),following=captures(after,enemy),found=[];
  for(const {defender,target} of candidates) {
    if(legalControl(before,move.color,defender.square,target.square)
      || !legalControl(after,move.color,defender.square,target.square))continue;
    const attack=previous.find(capture=>capture.to===target.square&&!capture.flags.includes('e')
      && after.get(capture.from)?.color===enemy&&after.get(capture.from)?.type===capture.piece
      && !new Chess(capture.after).moves({verbose:true}).some(reply=>reply.captured&&reply.to===capture.to)
      && (capture.piece==='k'
        ? !following.some(next=>next.from===capture.from&&next.to===capture.to)
        : following.some(next=>next.from===capture.from&&next.to===capture.to
          && new Chess(next.after).moves({verbose:true}).some(reply=>reply.from===defender.square&&reply.to===next.to&&reply.captured))));
    if(attack)found.push({color:move.color,defenderSquare:defender.square,defenderType:defender.type,
      protectedSquare:target.square,protectedType:target.type,attackerSquare:attack.from,attackerType:attack.piece});
  }
  return found;
}

function checkingSkewers(move,after) {
  if(!after.isCheck())return [];
  const king=men(after).find(piece=>piece.color!==move.color&&piece.type==='k'),found=[];
  const replies=after.moves({verbose:true}).filter(reply=>reply.piece==='k');
  for(const attackerSquare of after.attackers(king.square,move.color)) {
    const attacker=after.get(attackerSquare),step=direction(attackerSquare,king.square);
    if(!slider(attacker.type) || !step)continue;
    let [file,rank]=at(king.square),target=null;
    for(let next=square(file+=step[0],rank+=step[1]);next;next=square(file+=step[0],rank+=step[1])) {
      const piece=after.get(next);
      if(piece){target={square:next,...piece};break;}
    }
    if(!target || target.color===move.color || !major(target.type))continue;
    // Geometry alone is insufficient for a pinned checking piece. Verify a
    // legal king escape after which this same slider can actually take the rear
    // piece. This proves a possible attack, never that the king must choose it.
    const exposed=replies.some(reply=>{
      const position=new Chess(reply.after),still=position.get(attackerSquare);
      return still?.color===move.color && still.type===attacker.type && captures(position,move.color)
        .some(capture=>capture.from===attackerSquare&&capture.to===target.square&&capture.captured===target.type);
    });
    if(exposed)found.push({color:move.color,attackerSquare,attackerType:attacker.type,kingSquare:king.square,
      targetSquare:target.square,targetType:target.type});
  }
  return found;
}

// A discovered check comes from a stationary slider, not necessarily the
// piece just played. En passant can remove a second blocker on another file.
function discoveredChecks(move,before,after) {
  if(!after.isCheck())return [];
  const kingSquare=after.findPiece({color:after.turn(),type:'k'})[0];
  const checkers=after.attackers(kingSquare,move.color);
  const cleared=[move.from];
  if(move.flags.includes('e'))cleared.push(move.to[0]+move.from[1]);
  return checkers.flatMap(attackerSquare=>{
    const attackerType=after.get(attackerSquare).type,original=before.get(attackerSquare);
    const vacated=cleared.find(sq=>between(attackerSquare,kingSquare,sq));
    if(!vacated || !slider(attackerType) || original?.color!==move.color || original.type!==attackerType)return [];
    return [{attackerSquare,attackerType,kingSquare,vacated,double:checkers.includes(move.to)}];
  });
}

// A non-checking skewer is conditional. The more valuable front piece
// must actually be attacked, with a legal retreat exposing the rear piece.
function pieceSkewers(move,after) {
  if(after.isCheck() || !slider(move.piece) || move.promotion)return [];
  const values={n:3,b:3,r:5,q:9},found=[];
  for(const front of men(after)) {
    if(front.color===move.color || !['q','r'].includes(front.type)
      || !after.attackers(front.square,move.color).includes(move.to))continue;
    const step=direction(move.to,front.square);
    let [f,r]=at(front.square);
    for(let sq=square(f+=step[0],r+=step[1]);sq;sq=square(f+=step[0],r+=step[1])) {
      const target=after.get(sq);
      if(!target)continue;
      if(target.color===front.color && values[target.type]<values[front.type]
        && captures(after,move.color).some(m=>m.from===move.to && m.to===front.square)
        && after.moves({square:front.square,verbose:true}).some(retreat=>!retreat.captured
          && new Chess(retreat.after).moves({square:move.to,verbose:true}).some(t=>t.to===sq && t.captured===target.type))) {
        found.push({attackerSquare:move.to,attackerType:move.piece,frontSquare:front.square,frontType:front.type,
          targetSquare:sq,targetType:target.type});
      }
      break;
    }
  }
  return found;
}

// Keep this deliberately narrow: a home-rank king boxed in by its own
// pieces. A ladder mate, an ordinary edge check or a vacant flight square
// is not evidence of this pattern.
function boxedKing(position,color) {
  const king=position.findPiece({type:'k',color})[0];
  if(king?.[1] !== (color==='w'?'1':'8'))return null;
  const file=at(king)[0],rank=color==='w'?1:6;
  const exits=[-1,0,1].map(delta=>square(file+delta,rank)).filter(Boolean);
  return exits.every(sq=>position.get(sq)?.color===color)?{king,exits}:null;
}

export function backRankMate(position) {
  const box=boxedKing(position,position.turn());
  if(!box || !position.isCheckmate())return null;
  const checkers=position.attackers(box.king,position.turn()==='w'?'b':'w');
  return checkers.length===1 && checkers[0][1]===box.king[1] && ['r','q'].includes(position.get(checkers[0]).type)
    ?box:null;
}

// Probe a mate in one only as a threat. The real side to move can prevent
// it. Conversely, credit luft only if the king can actually use the exit
// against the very same checking move that was mate before the pawn push.
function backRankPlans(move,before,after) {
  if(move.captured || move.promotion || before.isCheck() || after.isCheck())return [];
  const attack=['r','q'].includes(move.piece);
  if(!attack && (move.piece!=='p' || move.from[1]!==(move.color==='w'?'2':'7')))return [];
  const position=attack?after:before,victim=attack?after.turn():move.color;
  const box=boxedKing(position,victim);
  if(!box || !attack && !box.exits.includes(move.from) || after.isGameOver())return [];
  const enemy=victim==='w'?'b':'w';
  const origins=attack?[move.to]:men(before).filter(p=>p.color===enemy && ['r','q'].includes(p.type)).map(p=>p.square);
  const fields=position.fen().split(' '); fields[1]=enemy; fields[3]='-';
  const probe=new Chess(fields.join(' '));
  for(const from of origins) {
    for(const finish of probe.moves({square:from,verbose:true})) {
      if(!finish.san.endsWith('#') || finish.to[1]!==box.king[1] || !backRankMate(new Chess(finish.after)))continue;
      if(attack) {
        if(before.moves({square:move.from,verbose:true}).some(m=>m.to===finish.to && m.san.endsWith('#')))continue;
      } else {
        const check=after.moves({square:from,verbose:true}).find(m=>m.to===finish.to && m.san.endsWith('+'));
        if(!check || !new Chess(check.after).moves({square:box.king,verbose:true}).some(m=>m.to===move.from))continue;
      }
      return [{attack,from,to:finish.to,type:finish.piece,king:box.king,exits:box.exits.join('·')}];
    }
  }
  return [];
}

function defensiveBlocks(move,before,after) {
  if(move.captured || move.piece==='k')return [];
  const enemy=move.color==='w'?'b':'w',king=men(before).find(piece=>piece.color===move.color&&piece.type==='k');
  const attackers=men(before).filter(piece=>piece.color===enemy&&slider(piece.type));
  const targets=men(before).filter(piece=>piece.color===move.color&&piece.type!=='k'&&piece.square!==move.from);
  if(!attackers.some(attacker=>targets.some(target=>between(attacker.square,target.square,move.to)
    || between(attacker.square,king.square,target.square)&&between(attacker.square,king.square,move.to))))return [];
  const beforeCaptures=captures(before,enemy),afterCaptures=captures(after,enemy),found=[];
  for(const capture of beforeCaptures) {
    if(!slider(capture.piece) || capture.to===move.from || capture.flags.includes('e'))continue;
    // Blocking a pawn exchange already covered by a legal recapture is a
    // secondary effect, not a new urgent defence to put before an attack.
    if(capture.captured==='p' && new Chess(capture.after).moves({verbose:true})
      .some(reply=>reply.captured&&reply.to===capture.to))continue;
    const attacker=after.get(capture.from),target=after.get(capture.to);
    if(attacker?.color!==enemy || attacker.type!==capture.piece || target?.color!==move.color
      || target.type!==capture.captured || !between(capture.from,capture.to,move.to)
      || afterCaptures.some(next=>next.from===capture.from&&next.to===capture.to))continue;
    found.push({kind:'block',color:move.color,blockSquare:move.to,attackerSquare:capture.from,attackerType:capture.piece,
      protectedSquare:capture.to,protectedType:capture.captured});
  }
  const pins=beforeCaptures.filter(capture=>slider(capture.piece)&&major(capture.captured)&&capture.to!==move.from
    && between(capture.from,king.square,capture.to)&&between(capture.from,king.square,move.to));
  if(!pins.length)return found;
  const ownBefore=legalMoves(before,move.color),ownAfter=legalMoves(after,move.color);
  for(const capture of pins) {
    const target=after.get(capture.to),attacker=after.get(capture.from);
    if(target?.color!==move.color || target.type!==capture.captured || attacker?.color!==enemy || attacker.type!==capture.piece)continue;
    const removed=new Chess(move.before);removed.remove(capture.to);
    if(!removed.attackers(king.square,enemy).includes(capture.from))continue;
    const newlyFree=ownAfter.some(step=>step.from===capture.to && step.to!==capture.from
      && !between(capture.from,king.square,step.to)
      && !ownBefore.some(previous=>previous.from===step.from&&previous.to===step.to&&(previous.promotion||null)===(step.promotion||null)));
    if(newlyFree && !found.some(item=>item.protectedSquare===capture.to))found.push({kind:'unpin',color:move.color,
      blockSquare:move.to,attackerSquare:capture.from,attackerType:capture.piece,protectedSquare:capture.to,protectedType:capture.captured});
  }
  return found;
}

function promotionEscapes(move,before,after) {
  if(move.piece==='p')return [];
  const enemy=move.color==='w'?'b':'w',pawns=men(before).filter(piece=>piece.color===enemy&&piece.type==='p'&&piece.square[1]===(enemy==='w'?'7':'2'));
  if(!pawns.length)return [];
  const attacks=captures(before,enemy).filter(capture=>capture.to===move.from);
  if(!attacks.length || captures(after,enemy).some(capture=>capture.to===move.to))return [];
  const found=[];
  for(const pawn of pawns) {
    const promotionSquare=pawn.square[0]+(enemy==='w'?'8':'1');
    const guards=(position,from)=>{
      const promoted=legalMoves(position,enemy).find(step=>step.from===pawn.square&&step.to===promotionSquare&&step.promotion==='q'&&!step.captured);
      return promoted && new Chess(promoted.after).moves({verbose:true})
        .some(reply=>reply.from===from&&reply.to===promotionSquare&&reply.captured==='q'&&reply.piece===move.piece);
    };
    if(after.get(pawn.square)?.color!==enemy || after.get(pawn.square)?.type!=='p'
      || !guards(before,move.from) || !guards(after,move.to))continue;
    found.push({color:move.color,from:move.from,to:move.to,piece:move.piece,pawnSquare:pawn.square,promotionSquare,
      attackerSquare:attacks[0].from,attackerType:attacks[0].piece});
  }
  return found;
}

/** Verified board patterns only. Grades, scores and prose belong to callers. */
export function tacticalPatterns(move) {
  if(!move || typeof move!=='object')return null;
  const signature=[move.before,move.after,move.from,move.to,move.piece,move.color,move.captured,move.promotion,move.san,move.flags].join('|');
  const cached=cache.get(move);
  if(cached?.signature===signature)return cached.result;
  const board=validatedMove(move);
  const freeze=items=>Object.freeze(items.map(item=>Object.freeze(item)));
  const result=board?Object.freeze({discovered:freeze(discoveredAttacks(board.actual,board.before,board.after)),
    discoveredDefenses:freeze(discoveredDefenses(board.actual,board.before,board.after)),
    checks:freeze(discoveredChecks(board.actual,board.before,board.after)),
    skewers:freeze(checkingSkewers(board.actual,board.after)),pieceSkewers:freeze(pieceSkewers(board.actual,board.after)),
    backRank:freeze(backRankPlans(board.actual,board.before,board.after)),
    blocks:freeze(defensiveBlocks(board.actual,board.before,board.after)),
    promotionEscapes:freeze(promotionEscapes(board.actual,board.before,board.after))}):null;
  cache.set(move,{signature,result});
  return result;
}
