import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../src/chess-core.js';
import { FogChess, fogPlayerView, previewFogMove } from '../src/fog-chess.js';
import { chessBoardMarkup } from '../online/chess-board.js';

test('each side sees its own pieces and movement destinations from the opening',()=>{
  const chess=new FogChess();
  const expected=color=>Array.from({length:4},(_,row)=>[...'abcdefgh'].map(file=>file+(row+(color==='w'?1:5)))).flat();
  for(const color of ['w','b']){
    const player=fogPlayerView(chess,color,{canMove:true});
    assert.deepEqual([...player.visible].sort(),expected(color).sort());
    assert.equal(player.pieces.length,16);
    assert.ok(player.pieces.every(piece=>piece.color===color));
    assert.equal(player.legalMoves.length,color==='w'?20:0);
  }
});

test('fog blocks the pawn front piece, empty diagonals and squares beyond a slider capture',()=>{
  const pawns=new FogChess('7k/8/8/3np3/4P3/8/8/K7 w - - 0 1');
  const visible=pawns.visibleSquares('w');
  assert.ok(visible.has('e4')&&visible.has('d5'));
  assert.ok(!visible.has('e5')&&!visible.has('f5'));
  const rook=new FogChess('7k/8/8/r7/n7/8/8/R6K w - - 0 1');
  assert.ok(rook.visibleSquares('w').has('a4'));
  assert.ok(!rook.visibleSquares('w').has('a5'));
  const html=chessBoardMarkup(rook,{visible:rook.visibleSquares('w'),last:{from:'a5',to:'a4'}});
  const hidden=html.match(/<button[^>]+data-square="a5"[^>]+>.*?<\/button>/)?.[0];
  assert.match(hidden,/class="online-square(?: dark)? fogged".*aria-label="a5 가려진 칸"/);
  assert.doesNotMatch(hidden,/<svg/);
});

test('Chess.com castling example allows an attacked destination and finishes with king capture',()=>{
  const fog=new FogChess();
  for(const move of ['e2e4','e7e5','g1f3','d7d6','f1c4','c8g4','a2a3','g4f3','g2f3','d8g5'])fog.move(move);
  assert.ok(!new Chess(fog.fen()).moves().includes('O-O'));
  const view=fogPlayerView(fog,'w',{canMove:true});
  const masked=new Chess();
  masked.clear();
  for(const piece of view.pieces)masked.put(piece,piece.square);
  const castle=view.legalMoves.find(move=>move.flags==='k');
  const preview=previewFogMove(masked,{...castle,uci:'e1g1'},'w');
  assert.equal(preview.get('g1').type,'k');
  assert.equal(preview.get('f1').type,'r');
  assert.equal(fog.move('e1g1').san,'O-O');
  assert.equal(fog.isCheck(),false);
  const capture=fog.move('g5g1');
  assert.equal(capture.captured,'k');
  assert.equal(capture.san,'Qxg1#');
  assert.deepEqual(fog.findPiece({type:'k',color:'w'}),[]);
  assert.doesNotThrow(()=>fog.visibleSquares('w'));
});

test('attacked king destinations remain legal while a genuinely blocked side has no moves',()=>{
  const attacked='7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
  assert.ok(new Chess(attacked).isStalemate());
  assert.ok(new FogChess(attacked).moves().includes('Kg8'));
  const blocked=new FogChess('7k/8/8/8/p1p5/P1Pp4/PB1P4/KNB5 w - - 0 1');
  assert.equal(blocked.moves().length,0);
});

test('en passant reveals only the relevant pawn and target until the opportunity expires',()=>{
  const fog=new FogChess();
  for(const move of ['e2e4','a7a6','e4e5','d7d5'])fog.move(move);
  const view=fogPlayerView(fog,'w',{canMove:true,last:fog.history({verbose:true}).at(-1)});
  assert.deepEqual(view.pieces.find(piece=>piece.square==='d5'),{square:'d5',type:'p',color:'b'});
  assert.ok(view.visible.includes('d6'));
  assert.equal(view.lastMove.from,undefined);
  assert.equal(view.lastMove.to,'d5');
  const ep=view.legalMoves.find(move=>move.flags==='e');
  assert.equal(ep.to,'d6');
  const masked=new Chess();
  masked.clear();
  for(const piece of view.pieces)masked.put(piece,piece.square);
  const preview=previewFogMove(masked,{...ep,uci:'e5d6'},'w');
  assert.equal(preview.get('d5'),undefined);
  assert.equal(preview.get('d6').color,'w');
  for(const move of ['a2a3','h7h6'])fog.move(move);
  assert.ok(!fog.visibleSquares('w').has('d5'));
  assert.ok(!fog.visibleSquares('w').has('d6'));
  assert.ok(!fog.movesFor('w').some(move=>move.isEnPassant()));
});

test('all four promotions are legal and an unseen promotion stays out of the opponent view',()=>{
  const fog=new FogChess('6k1/P7/8/8/8/8/8/7K w - - 0 1');
  const choices=fog.movesFor('w').filter(move=>move.to==='a8');
  assert.deepEqual(choices.map(move=>move.promotion).sort(),['b','n','q','r']);
  const last=fog.move('a7a8n'),view=fogPlayerView(fog,'b',{canMove:true,last});
  assert.equal(last.san,'a8=N');
  assert.ok(!view.pieces.some(piece=>piece.square==='a8'));
  assert.equal(view.lastMove.from,undefined);
  assert.equal(view.lastMove.to,undefined);
});
