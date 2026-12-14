import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';

// CC0 factual opening data: https://github.com/lichess-org/chess-openings
const manifest = new URL('../data/openings/SOURCES.json',import.meta.url);
const previous = JSON.parse(await readFile(manifest,'utf8'));
const [commit=previous.commit,downloaded=previous.downloaded] = process.argv.slice(2);
if (commit && !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Expected a full upstream commit SHA.');
const positions = new Map();
const names = new Map();
const lines = [];
const sources = [];
let maxPlies = 0;
const positionKey = fen => fen.split(' ').slice(0,4).join(' ');
for (const volume of ['a','b','c','d','e']) {
  const input = await readFile(new URL(`../data/openings/${volume}.tsv`,import.meta.url),'utf8');
  sources.push({file:`${volume}.tsv`,sha256:createHash('sha256').update(input).digest('hex')});
  for (const row of input.trim().split(/\r?\n/).slice(1)) {
    const [eco,name,pgn] = row.split('\t');
    if (!/^[A-E][0-9]{2}$/.test(eco) || !name || !pgn) throw new Error(`Invalid ECO entry: ${row}`);
    const chess = new Chess();
    chess.loadPgn(pgn);
    // Follow the source's named opening lines, including theory beyond move 10.
    const moves = chess.history({verbose:true});
    maxPlies = Math.max(maxPlies,moves.length);
    for (const move of moves) {
      const key = positionKey(move.before);
      if (!positions.has(key)) positions.set(key,new Set());
      positions.get(key).add(`${move.from}${move.to}${move.promotion||''}`);
      // Include named endpoints as well as outgoing edges. A different legal
      // move order can arrive at the same registered opening position.
      const arrival = positionKey(move.after);
      if (!positions.has(arrival)) positions.set(arrival,new Set());
    }
    const endpoint = positionKey(chess.fen());
    if (names.has(endpoint)) throw new Error(`Two opening definitions share a position: ${pgn}`);
    names.set(endpoint,[eco,name,pgn]);
    lines.push(moves.map(move=>positionKey(move.after)));
  }
}
// An unnamed node can carry the nearest named ancestor of its recorded lines.
// Equal-depth disagreements are left to the actual played history.
const ancestors = new Map();
for (const line of lines) {
  let anchor=null, anchorPly=-1;
  for (const [ply,fen] of line.entries()) {
    if (names.has(fen)) {
      anchor=fen;
      anchorPly=ply;
      continue;
    }
    if (!anchor) continue;
    const current=ancestors.get(fen);
    if (!current || anchorPly>current.ply) {
      ancestors.set(fen,{anchor,ply:anchorPly,ambiguous:false});
    } else if (anchorPly===current.ply) {
      const [eco,name]=names.get(anchor), [priorEco,priorName]=names.get(current.anchor);
      if (eco!==priorEco || name!==priorName) current.ambiguous=true;
    }
  }
}
const data=Object.fromEntries([...positions].sort().map(([fen,moves])=>[fen,[...moves].sort()]));
await writeFile(new URL('../src/opening-book.js',import.meta.url),`// Generated from lichess-org/chess-openings (CC0). See data/openings/SOURCES.json.
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
const book = ${JSON.stringify(data)};
const transpositionCache = new WeakMap();
export const openingPositionKey = fen => fen.split(' ').slice(0,4).join(' ');
export function bookMovesAt(fen) {
  return book[openingPositionKey(fen)] ?? [];
}
export function isBookMove(move) {
  if (!move?.before) return false;
  const uci=move.from+move.to+(move.promotion||'');
  if (bookMovesAt(move.before).includes(uci)) return true;
  if (!move.after || !Object.hasOwn(book,openingPositionKey(move.after))) return false;
  const signature=[move.before,move.after,uci,move.color,move.piece,move.captured,move.promotion].join('|');
  const cached=transpositionCache.get(move);
  if (cached?.signature===signature) return cached.result;
  let result=false;
  try {
    const chess=new Chess(move.before),actual=chess.move({from:move.from,to:move.to,...(move.promotion?{promotion:move.promotion}:{})});
    result=actual.after===move.after && ['color','piece','captured','promotion'].every(key=>(actual[key]??null)===(move[key]??null));
  } catch { /* Unrelated or illegal records cannot establish a transposition. */ }
  transpositionCache.set(move,{signature,result});
  return result;
}
`);
const entries = [...names].sort().map(([fen,entry]) => `  ${JSON.stringify(fen)}: ${JSON.stringify(entry)}`);
const related = [...ancestors].filter(([,entry])=>!entry.ambiguous)
  .sort().map(([fen,{anchor}])=>`  ${JSON.stringify(fen)}: ${JSON.stringify(anchor)}`);
await writeFile(new URL('../src/opening-names.js',import.meta.url),
  '// Generated from lichess-org/chess-openings (CC0). See data/openings/SOURCES.json.\n'
  +'export const names = {\n'+entries.join(',\n')+'\n};\n'
  +'export const relatedNames = {\n'+related.join(',\n')+'\n};\n');
await writeFile(manifest,JSON.stringify({source:'https://github.com/lichess-org/chess-openings',license:'CC0-1.0',commit,downloaded,maxPlies,
  namedPositions:names.size,relatedPositions:related.length,bookPositions:positions.size,
  recognition:'Named positions and unambiguous nearest named ancestors in registered lines; board, turn, castling and en-passant rights are preserved.',sources},null,2)+'\n');
console.log(`Opening book: ${positions.size} positions, ${names.size} named, ${related.length} related, ${maxPlies} maximum plies`);
