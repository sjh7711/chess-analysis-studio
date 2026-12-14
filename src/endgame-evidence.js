import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';

export function isPassedPawn(position,square,color) {
  const direction=color==='w'?1:-1,file=square.charCodeAt(0),rank=Number(square[1]);
  return !position.board().flat().some(piece=>piece?.color!==color && piece?.type==='p'
    && Math.abs(piece.square.charCodeAt(0)-file)<=1 && (Number(piece.square[1])-rank)*direction>0);
}

const uci = move => move.from + move.to + (move.promotion || '');
const positionKey = chess => chess.fen().split(' ').slice(0, 4).join(' ');
const cache = new WeakMap();
const historyCache = new WeakMap();
const historyFields = step => [step.before, step.after, step.from, step.to,
  step.promotion, step.piece, step.captured, step.color];
const prefixSignature = (moves, length) => JSON.stringify(moves.slice(0, length).map(historyFields));

// A move list is graded in order. Reuse its already replayed prefix, while
// checking the complete prefix signature before reuse (including in-place
// edits). The retained Chess position never includes the currently tested move.
function historyRoot(moves, index) {
  let state = historyCache.get(moves);
  if (!state || state.startFen !== moves[0].before || state.index > index
    || state.signature !== prefixSignature(moves, state.index)) {
    const chess = new Chess(moves[0].before);
    state = {chess, startFen: moves[0].before, index: 0,
      seen: new Set([positionKey(chess)]), repeated: false, signature: '[]'};
  }
  try {
    for (; state.index < index; state.index++) {
      const step = moves[state.index], chess = state.chess;
      if (chess.isGameOver() || chess.fen() !== step.before) throw Error('Invalid history prefix.');
      const replayed = chess.move(uci(step));
      if (replayed.after !== step.after || replayed.piece !== step.piece || replayed.color !== step.color
        || (replayed.captured || null) !== (step.captured || null)) throw Error('Altered history move.');
      if (replayed.captured || replayed.piece === 'p') { state.seen.clear(); state.repeated = false; }
      const key = positionKey(chess);
      if (state.seen.has(key)) state.repeated = true;
      state.seen.add(key);
    }
    state.signature = prefixSignature(moves, index);
    historyCache.set(moves, state);
    return state;
  } catch (error) { historyCache.delete(moves); throw error; }
}

function rookEnding(fen) {
  if (typeof fen !== 'string') return null;
  const men = fen.split(' ')[0].replace(/[1-8/]/g, '');
  if (men.length !== 3 || !men.includes('K') || !men.includes('k')) return null;
  const rook = men.replace(/[Kk]/g, '');
  return /^[Rr]$/.test(rook) ? { winner: rook === 'R' ? 'w' : 'b' } : null;
}

// Exhaustive KRK analysis bounds a win by sixteen winning-side moves:
// https://gilith.com/chess/krk/ . Reserve 34 reversible plies, and withhold
// this result when the actual history introduces a repetition or draw claim.
// This is outcome evidence; it does not assert a shortest mating distance.
export function elementaryEndgameEvidence(move, { moves, moveIndex } = {}) {
  if (!move) return null;
  const before = rookEnding(move.before), after = rookEnding(move.after);
  if (!before || !after || before.winner !== after.winner
    || Number(move.before.split(' ')[4]) > 66 || Number(move.after.split(' ')[4]) > 66
    || !Array.isArray(moves) || !Number.isInteger(moveIndex) || moveIndex < 0
    || moves.slice(0, moveIndex + 1).some(step => !step || typeof step !== 'object')
    || moves[moveIndex]?.before !== move.before || moves[moveIndex]?.after !== move.after
    || uci(moves[moveIndex]) !== uci(move)) return null;
  const signature = JSON.stringify({ move: [move.before, move.after, uci(move), move.color],
    history: moves.slice(0, moveIndex + 1).map(historyFields) });
  const cached = cache.get(move);
  if (cached?.signature === signature) return cached.result;
  const result = (() => {
    try {
      const {chess, seen, repeated} = historyRoot(moves, moveIndex);
      if (chess.fen() !== move.before || chess.turn() !== move.color || repeated) return null;
      const safe = position => {
        if (position.isGameOver()) return false;
        if (position.turn() === before.winner) return true;
        for (const reply of position.moves({ verbose: true })) {
          position.move(uci(reply));
          let draw;
          try { draw = position.isDraw() || reply.captured === 'r'; }
          finally { position.undo(); }
          if (draw) return false;
        }
        return true;
      };
      if (!safe(chess)) return null;
      const replayed = chess.move(uci(move));
      try {
        if (replayed.after !== move.after || replayed.piece !== move.piece || replayed.color !== move.color
          || (replayed.captured || null) !== (move.captured || null)
          || seen.has(positionKey(chess)) || !safe(chess)) return null;
      } finally { chess.undo(); }
      return Object.freeze({ version: 1, kind: 'preserved-king-rook-vs-king',
        winner: before.winner, drawClaimsChecked: true, maxHalfmove: 66 });
    } catch { return null; }
  })();
  cache.set(move, { signature, result });
  return result;
}

// Distance in plies to checkmate with optimal play, for K+R or K+Q vs K.
// Normalize by the lone king's square (one of ten under board symmetries).
// The outcome graph ignores history. Callers must separately check draw claims.
const directions=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
const squares=Array.from({length:64},(_,i)=>i);
const rays=squares.map(i=>directions.map(([dx,dy])=>{
  const line=[];
  for(let x=(i&7)+dx,y=(i>>3)+dy;x>=0 && y>=0 && x<8 && y<8;x+=dx,y+=dy)line.push(x+8*y);
  return line;
}));
const neighbors=rays.map(lines=>lines.filter(line=>line.length).map(line=>line[0]));
const near=squares.map(i=>Uint8Array.from(squares,j=>i===j || neighbors[i].includes(j)));
const canonical=squares.map(i=>{
  const mask=((i&7)>=4?7:0) | (i>=32?56:0);
  const x=(i^mask)&7,y=(i^mask)>>3;
  return Uint8Array.from(squares,j=>{
    const k=j^mask;
    return x>=y?k:(k>>3)+8*(k&7);
  });
});
const domain=squares.filter(i=>canonical[i][i]===i);
const blocks=squares.map(i=>domain.indexOf(canonical[i][i])<<13);
function index(weak,strong,slider,defending) {
  const map=canonical[weak];
  return blocks[weak] | (map[strong]<<7) | (map[slider]<<1) | defending;
}

function solve(queen) {
  const size=domain.length<<13;
  const check=new Uint8Array(64**3);
  for(const slider of squares)for(const strong of squares){
    for(let i=0;i<(queen?8:4);i++)for(const dest of rays[slider][i]){
      if(dest===strong)break;
      check[(slider<<12)|(strong<<6)|dest]=1;
    }
  }
  const head=new Int32Array(size).fill(-1),pending=new Uint8Array(size);
  const distance=new Int8Array(size).fill(-1),queue=new Int32Array(size);
  // Upper bound per placement: eight king moves per side plus 14 or 27 rays.
  const capacity=(size>>1)*(16+(queen?27:14));
  const parent=new Int32Array(capacity),next=new Int32Array(capacity);
  let edges=0,n=0;
  const policy=new Uint8Array(size);
  function edge(from,to,target){
    parent[edges]=(from<<7)|target;
    next[edges]=head[to];
    head[to]=edges++;
  }
  for(const weak of domain)for(const strong of squares){
    if(near[weak][strong])continue;
    for(const slider of squares){
      if(slider===weak || slider===strong)continue;
      const offset=(slider<<12)|(strong<<6);
      const id=index(weak,strong,slider,0);
      const inCheck=check[offset|weak];
      // A capture of the unprotected last piece leads to a draw. It counts
      // as a legal reply but cannot propagate a mate back to this parent.
      for(const dest of neighbors[weak]){
        if(near[strong][dest] || check[offset|dest])continue;
        pending[id+1]++;
        if(dest!==slider)edge(id+1,index(dest,strong,slider,0),dest);
      }
      if(inCheck){
        if(!pending[id+1]){
          distance[id+1]=0;
          queue[n++]=id+1;
        }
        continue; // An attacked lone king cannot have just moved here.
      }
      for(const dest of neighbors[strong]){
        if(dest!==slider && !near[weak][dest])edge(id,index(weak,dest,slider,1),dest);
      }
      for(let i=0;i<(queen?8:4);i++)for(const dest of rays[slider][i]){
        if(dest===weak || dest===strong)break;
        edge(id,index(weak,strong,dest,1),dest+64);
      }
    }
  }
  // The attacking side needs one winning child. The defending side must
  // exhaust all replies. Breadth-first order gives min and max, respectively.
  for(let i=0;i<n;i++){
    const child=queue[i];
    for(let e=head[child];e!==-1;e=next[e]){
      const p=parent[e]>>7;
      if(distance[p]>=0 || (p&1) && --pending[p])continue;
      policy[p]=parent[e]&127;
      distance[p]=distance[child]+1;
      queue[n++]=p;
    }
  }
  return {distance,policy};
}

const tables={};
const coord=s=>s.charCodeAt(0)-97+(s.charCodeAt(1)-49)*8;
const squareName=i=>String.fromCharCode(97+(i&7))+((i>>3)+1);
function probe(weak,strong,slider,defending,table) {
  const id=index(weak,strong,slider,defending);
  return table.distance[id];
}

// Each edge in the stored policy lowers distance by one ply. Reconstruct
// coordinates in the original orientation, then replay them against chess.js.
function route(weak,strong,slider,defending,table) {
  const pv=[];
  let left=probe(weak,strong,slider,defending,table);
  if(left<0)return null;
  while(left>0){
    const next=table.policy[index(weak,strong,slider,defending)];
    const to=canonical[weak].indexOf(next&63);
    const from=defending?weak:(next&64)?slider:strong;
    pv.push(squareName(from)+squareName(to));
    if(defending)weak=to;
    else if(next&64)slider=to;
    else strong=to;
    defending^=1;
    if(probe(weak,strong,slider,defending,table)!==--left)return null;
  }
  return pv;
}

function loneKingState(position) {
  const pieces=position.board().flat().filter(Boolean);
  const slider=pieces.find(p=>p.type==='q'||p.type==='r');
  if(pieces.length!==3 || !slider)return null;
  const strong=pieces.find(p=>p.type==='k' && p.color===slider.color);
  const weak=pieces.find(p=>p.type==='k' && p.color!==slider.color);
  if(!strong || !weak)return null;
  const table=tables[slider.type]??=solve(slider.type==='q');
  return [coord(weak.square),coord(strong.square),coord(slider.square),+(position.turn()===weak.color),table];
}

// Return alternatives only when the game history permits the full forced
// win. Strictly decreasing distance after the candidate precludes a third
// occurrence if no board in the prefix before the candidate repeated. Even
// a candidate returning to a prior board visits it at most a second time.
export function loneKingComparison(move,moves,moveIndex,preferred) {
  if (!/^(?=.*K)(?=.*k)[KkRrQq]{3}$/.test(move.before.split(' ')[0].replace(/[1-8/]/g,''))
    || move.captured || !Number.isInteger(moveIndex) || moveIndex<0 || moveIndex>512
    || moves?.[moveIndex]?.before!==move.before || moves[moveIndex].after!==move.after
    || uci(moves[moveIndex])!==uci(move) || !/^\S+ [wb] - - /.test(move.before))return null;
  try {
    const {chess,repeated}=historyRoot(moves,moveIndex);
    if(repeated || chess.fen()!==move.before || chess.isGameOver() || chess.turn()!==move.color)return null;
    const state=loneKingState(chess);
    if(!state || probe(...state)<1)return null;
    const defending=Boolean(state[3]);
    const choices=[];
    for(const first of chess.moves({verbose:true})){
      if(first.captured)continue;
      const c=new Chess(first.after),sub=loneKingState(c);
      const d=sub?probe(...sub):-1;
      if(d<0 || Number(first.after.split(' ')[4])+d>=100)continue;
      choices.push({first,sub,d});
    }
    const actual=choices.find(x=>uci(x.first)===uci(move));
    if(!actual || actual.first.after!==move.after || !actual.d)return null;
    const best=probe(...state)-1;
    const options=choices.filter(x=>x!==actual && (actual.d===best || x.d===best));
    const other=options.find(x=>uci(x.first)===preferred && x.d===best)
      || options.find(x=>x.d===best) || options.find(x=>uci(x.first)===preferred);
    if(!other || !other.d)return null;
    const played=route(...actual.sub),alternative=route(...other.sub);
    if(!played || !alternative)return null;
    return {defending,fastest:Math.ceil((best+1)/2),unique:choices.filter(x=>x.d===best).length===1,
      actual:actual.first,option:other.first,played,alternative:[uci(other.first),...alternative]};
  } catch {return null;}
}
