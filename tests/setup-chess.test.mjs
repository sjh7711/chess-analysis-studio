import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { createSetupChess, placeSetupChessPiece, setupChessSquares, setupChessStartFen } from '../src/setup-chess.js';
import { exportPgn, gameAt, parseGame } from '../src/chess-core.js';

function placeSequence(moves){
  return moves.reduce((state,[color,piece,square])=>placeSetupChessPiece(state,color,piece,square),createSetupChess());
}

test('Setup Chess can finish with extra pawns and skips a side with no affordable placement',()=>{
  const black=[['k','e8'],['q','d8'],['r','a8'],['r','h8'],['b','c8'],['b','f8'],['n','b8'],['n','g8'],
    ...[...'abcdefgh'].map(file=>['p',file+'7'])];
  const white=[['k','e1'],['q','a1'],['q','h1'],['n','b1'],
    ...[2,3].flatMap(rank=>[...'abcdefgh'].map(file=>['p',file+rank]))];
  let positions=createSetupChess(),w=0,b=0;
  while(positions.turn){
    if(positions.turn==='w')positions=placeSetupChessPiece(positions,'w',...white[w++]);
    else positions=placeSetupChessPiece(positions,'b',...black[b++]);
  }
  assert.equal(w,white.length);
  assert.equal(b,black.length);
  assert.deepEqual(positions.remaining,{w:2,b:0});
  assert.deepEqual(positions.passed,['w']);
  const board=new Chess(setupChessStartFen(positions));
  assert.equal(board.turn(),'b');
  assert.ok(board.moves().includes('e5'));
});

test('a checking drop requires a legal blocking drop and may end the game during setup',()=>{
  const setup=placeSequence([['w','k','e1'],['b','k','e8'],['w','r','e3']]);
  assert.deepEqual(setupChessSquares(setup,'p'),['e7','e6']);
  assert.throws(()=>placeSetupChessPiece(setup,'b','p','a7'),/체크/);
  assert.equal(placeSetupChessPiece(setup,'b','p','e7').turn,'w');
  const mate=placeSequence([['w','k','e1'],['b','k','e6'],['w','r','e3']]);
  assert.equal(mate.turn,null);
  assert.equal(mate.setupWinner,'w');
  assert.equal(mate.startTurn,undefined);
});

test('a finished side passes while the opponent places and can move first in the resulting check',()=>{
  const white=[['k','e1'],['q','a1'],['q','b1'],['q','c1'],['n','d1'],...['a2','b2','c2','d2'].map(square=>['p',square]),['r','e3']];
  const black=[['k','e8'],['q','a8'],['q','b8'],['q','c8'],['q','d8'],['n','a7']];
  const setup=placeSequence(white.flatMap(([p,s],i)=>[['w',p,s],...(black[i]?[['b',...black[i]]]:[])]));
  assert.equal(setup.startTurn,'b');
  const board=new Chess(setupChessStartFen(setup));
  assert.equal(board.isCheck(),true);
  assert.equal(board.move('e8f8').san,'Kf8');
});

test('zero points still allows a king to be placed',()=>{
  const setup=placeSequence([
    ['w','q','a1'],['b','k','e8'],['w','q','b1'],['b','r','h8'],['w','q','c1'],['b','q','a8'],
    ['w','q','d1'],['b','q','b8'],['w','n','a2'],['b','p','a7'],
  ]);
  assert.equal(setup.remaining.w,0);
  assert.equal(setup.turn,'w');
  assert.deepEqual(setupChessSquares(setup,'p'),[]);
  assert.ok(setupChessSquares(setup,'k').includes('e1'));
});

test('a tagged Setup Chess PGN can replay and export more than 32 pieces starting with black',()=>{
  const fen='nnnrknnn/pppppppp/pppppppp/8/8/PPPPPPPP/PPPPPPPP/NNNRKNNN b - - 0 1';
  const pgn=`[SetUp "1"]\n[FEN "${fen}"]\n\n1... c5 2. d4 *`;
  assert.throws(()=>parseGame(pgn),/개수가 너무 많습니다/);
  const game=parseGame('[Variant "Setup Chess"]\n'+pgn);
  assert.equal(game.expandedSetup,true);
  assert.equal(game.startFen,fen);
  assert.deepEqual(game.moves.map(move=>move.color),['b','w']);
  assert.deepEqual(gameAt(game,2).board().flat().filter(Boolean).length,48);
  const saved=exportPgn(game,new Map([[1,{score:{type:'cp',value:40},depth:12}]]),'Fairy-Stockfish');
  assert.match(saved,/Fairy-Stockfish depth 12/);
  assert.equal(parseGame(saved).positions.at(-1),game.positions.at(-1));
});
