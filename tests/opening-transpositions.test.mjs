import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess, classifyMove, gameAt, parseGame } from '../src/chess-core.js';
import { isBookMove } from '../src/opening-book.js';
import * as catalog from '../src/opening-names.js';
import { openingAt, openingDetails } from '../src/opening-reference.js';
import { AnalysisLine } from '../src/study.js';

function last(sans) {
  const chess=new Chess();
  return sans.split(' ').map(san=>chess.move(san)).at(-1);
}

test('English and Reti move orders reach the same registered queen-pawn theory',()=>{
  for(const sans of ['c4 Nf6 Nc3 e6 d4','Nf3 Nf6 c4 e6 Nc3 d5 d4']) {
    const move=last(sans),original=JSON.stringify(move);
    assert.equal(isBookMove(move),true);
    assert.equal(JSON.stringify(move),original);
  }
});

test('a Reti move order can transpose into registered Sicilian theory',()=>{
  assert.equal(isBookMove(last('Nf3 c5 e4')),true);
  assert.equal(isBookMove(last('e4 c5 Nf3')),true);
});

test('a transposition retains castling and en-passant identity while ignoring move counters',()=>{
  const move=last('Nf3 c5 e4');
  const lateFields=move.before.split(' ');lateFields[4]='72';lateFields[5]='18';
  const late=new Chess(lateFields.join(' ')).move('e4');
  assert.equal(isBookMove(late),true);
  const rights=move.before.split(' ');rights[2]='-';
  assert.equal(isBookMove(new Chess(rights.join(' ')).move('e4')),false);
  const ep=move.after.split(' ');ep[3]='e3';
  assert.equal(isBookMove({...move,after:ep.join(' ')}),false);
});

test('an unrelated arrival, illegal move or mutated metadata cannot claim a book transposition',()=>{
  const move=last('Nf3 c5 e4');
  assert.equal(isBookMove(move),true);
  for(const invalid of [{...move,from:'a1'},{...move,color:'b'},{...move,piece:'q'},
    {...move,after:move.before},{...move,before:'not a FEN'}])assert.equal(isBookMove(invalid),false);
  move.color='b';
  assert.equal(isBookMove(move),false,'cached recognition must not survive changed source metadata');
});

test('opening membership cannot hide a large evaluated error',()=>{
  const move=last('c4 Nf6 Nc3 e6 d4');
  assert.equal(isBookMove(move),true);
  const before={score:{type:'cp',value:0},lines:[]},after={score:{type:'cp',value:-300},lines:[]};
  assert.notEqual(classifyMove(before,after,move).key,'book');
});

test('the opening reference keeps B01 after 2.d3 and offers repertoire moves only at their own position',()=>{
  const game=parseGame('1. e4 d5 2. d3 *');
  const opening=openingAt(catalog,game,3);
  assert.equal(opening.eco,'B01');
  assert.equal(opening.title,'스칸디나비안 디펜스');
  assert.equal(opening.match,'history');
  assert.equal(opening.matchedMove,'1...d5');
  assert.match(opening.white,/exd5/);
  assert.deepEqual(openingDetails(opening).continuations,[]);
  const position=openingAt(catalog,game,2);
  assert.equal(position.match,'position');
  assert.ok(openingDetails(position).continuations.some(move=>move.san==='exd5'&&move.uci==='e4d5'));
});

test('named and inferred positions recognize transpositions independently of move order',()=>{
  for (const [first,second,match] of [
    ['1. Nf3 c5 2. e4 *','1. e4 c5 2. Nf3 *','position'],
    ['1. Nf3 Nf6 2. d4 d5 3. c4 e6 *','1. d4 d5 2. c4 e6 3. Nf3 Nf6 *','theory']
  ]) {
    const games=[first,second].map(pgn=>parseGame(pgn));
    const openings=games.map(game=>openingAt(catalog,game,game.moves.length));
    assert.equal(openings[0].match,match);
    assert.equal(openings[1].match,match);
    assert.deepEqual([openings[0].eco,openings[0].name],[openings[1].eco,openings[1].name]);
  }
});

test('free exploration recognizes its own history and leaves the selected original move intact',()=>{
  const game=parseGame('1. e4 d5 2. d3 *');
  const study=new AnalysisLine(gameAt(game,1));
  study.play('c7c5');
  assert.equal(openingAt(catalog,game,3,study).name,'Sicilian Defense');
  assert.equal(openingAt(catalog,game,3).name,'Scandinavian Defense');
  study.seek(0);
  assert.equal(openingAt(catalog,game,3,study).matchedMove,'1.e4');
  assert.equal(game.moves.at(-1).san,'d3');
});

test('imported FEN can match exactly while changed castling rights and Setup Chess stay unclassified',()=>{
  const game=parseGame('1. e4 d5 *');
  const fen=game.positions.at(-1).replace(/ 0 2$/,' 81 55');
  const imported=parseGame(fen,'fen');
  assert.equal(openingAt(catalog,imported,0).eco,'B01');
  assert.equal(openingAt(catalog,parseGame(fen.replace(' KQkq ',' - '),'fen'),0),null);
  assert.equal(openingAt(catalog,{...imported,headers:{Variant:'Setup Chess'}},0),null);
});
