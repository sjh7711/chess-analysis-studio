import { Chess } from './chess-core.js';
import { bookMovesAt, openingPositionKey } from './opening-book.js';
import { describeHumanMove } from './insight.js';
import { guideForOpening } from './opening-guides.js';

const notation = move => `${move.before.split(' ')[5]}${move.color==='w'?'.':'...'}${move.san}`;

export function openingAt({names,relatedNames},game,index,line=null) {
  if (game.headers.Variant === 'Setup Chess') return null;
  const moves = line
    ? [...line.prefixMoves,...line.steps.slice(0,line.cursor)]
    : game.moves.slice(0,index);
  const start = line ? (line.prefixMoves[0]?.before ?? line.base.fen()) : game.startFen;
  const currentFen = moves.at(-1)?.after ?? start;

  for (let ply=moves.length; ply>=0; ply--) {
    const move = moves[ply-1];
    const key = openingPositionKey(move?.after ?? start);
    const primary = names[key];
    const named = primary ?? names[relatedNames[key]];
    if (!named) continue;
    const [eco,name,pgn] = named;
    const match = ply<moves.length ? 'history' : primary ? 'position' : 'theory';
    return {eco,name,pgn,currentFen,match,matchedMove:move ? notation(move) : null,
      ...guideForOpening(name)};
  }
  return null;
}

export function openingDetails(opening) {
  const reference = new Chess();
  reference.loadPgn(opening.pgn);
  const definition = reference.history({verbose:true}).at(-1);
  const known = new Set(bookMovesAt(opening.currentFen));
  const continuations = known.size ? new Chess(opening.currentFen).moves({verbose:true})
    .map(move=>({uci:move.from+move.to+(move.promotion??''),san:move.san}))
    .filter(move=>known.has(move.uci))
    .sort((a,b)=>a.san.localeCompare(b.san,'en')) : [];
  return {notation:notation(definition),purpose:describeHumanMove(definition),continuations};
}
