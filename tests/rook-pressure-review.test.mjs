import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../src/chess-core.js';
import { createInsightLine } from '../src/insight.js';
import { sample } from './fixtures/line-review.mjs';

// Stockfish 19 Lite, depth 20. Use legal line prefixes and no game identifiers.
const rookChallenge=()=>sample([
  '3r3r/p6p/1kp5/p1p1PN2/2Pb1P2/1P1P3B/P2K2RP/8 w - - 1 27',
  '370 f5d4 d8d4 d2e3 h8f8 g2f2','172 f5d6 h8g8 d6f5 g8g2 h3g2',
  '180 h8g8 d6f5 g8g2 h3g2 a5a4','180 d8g8 d6f5 g8g2 h3g2 b6c7',
  '276 h8f8 d6f5 a5a4 b3a4 d8b8','245 d6f5 a5a4 b3a4 b6a5 f5d4',,,20,20
]);
function trap() {
  const best='#-7 e7g7 g4h3 c7b7 a8e8 h4g3 e8e7 g7e7 h3g3 f2f8 b3b4 e7g7 g3h2 f8h8';
  const prior='-2079 f4g4 c7b7 a8g8 f2g2 g4f5';
  const item=sample(['R7/p1k1r3/2p5/p1p5/P1P2K1b/1P1P4/5r2/8 w - - 10 44',prior,prior,
    best,'-1782 c7b7 a8g8 f2g2 g4f5 g2g8',best,'-1353 g4h3 c7b7 a8e8 f2f6 e8e4',,,20,20]);
  const {move,after,before}=item;
  after.moveReview.sacrificeReview={version:1,fen:move.after,rootFen:move.before,uci:'e7g7',
    configKey:before.configKey,requestedDepth:16,restrictedMoves:['g4h4'],status:'verified',
    branches:[{capture:'g4h4',score:{type:'mate',value:-1,winner:'b'},depth:16,pv:['g4h4','f2h2'],
      multipvComplete:true,verified:true,status:'verified',source:'search',bestResponse:false}]};
  return item;
}

function moves(item,kind) {
  const insight=item.explain();
  return createInsightLine({...item.ctx,insight},kind).steps.map(m=>m.san);
}

test('rook challenge on an open file distinguishes tied rooks and replays the trade',()=>{
  const item=rookChallenge(),insight=item.explain();
  assert.equal(insight.grade.key,'inaccuracy');
  assert.match(insight.summary,/Rdg8.*열린 g파일.*g2.*Rxg2\+ Bxg2/);
  assert.match(insight.responseFact,/Nf5.*g2/);
  assert.deepEqual(moves(item,'alternative').slice(0,4),['Rdg8','Nf5','Rxg2+','Bxg2']);
  assert.equal(item.before.bestmove,'h8g8','the explanatory line must not change the root search');
  item.before.lines[1].score={type:'cp',value:320};
  assert.equal(moves(item,'alternative')[0],'Rhg8');
  item.before.lines[0].pv.length=2;
  assert.doesNotMatch(item.explain().summary,/룩을 교환할 수 있습니다/);
});

test('an unrelated child PV or a missing recapture cannot establish a rook trade',()=>{
  const x=rookChallenge();
  x.after.lines[0].pv=['g2g4']; x.after.bestmove='g2g4';
  assert.notEqual(x.grade().evidence?.kind,'unchallenged-open-file');
  const y=rookChallenge();
  for(const line of y.before.lines)line.pv.length=3;
  assert.notEqual(y.grade().evidence?.kind,'unchallenged-open-file');
});

test('a winning check keeps the mating trap conditional and is not a new sacrifice',()=>{
  const x=trap(),insight=x.explain();
  assert.equal(insight.grade.key,'best');
  assert.match(insight.summary,/h4의 비숍.*Kxh4.*Rh2#/);
  assert.equal(moves(x,'response')[0],'Kh3');
  assert.deepEqual(moves(x,'sacrifice'),['Kxh4','Rh2#']);
  assert.equal(moves(x,'alternative')[0],'Kb7');
  x.before.lines[1].score={type:'cp',value:0};
  assert.equal(x.grade().key,'brilliant','no other comfortable win was demonstrated');
  x.after.moveReview.sacrificeReview.branches[0].pv[1]='f2f1';
  assert.doesNotMatch(x.explain().summary,/Rh2#/);
});

test('a quiet knight escape can gain tempo or win a pawn with a fork',()=>{
  const first='-81 f6d5 f4d2 h8e8 f1e2 e7h4';
  const x=sample(['2kr3r/pbp1bppp/2p2n2/p7/4PB2/2PP4/PP4PP/RN2KB1R w KQ - 2 13',
    '90 f1e2 h8e8 b1d2','-72 e4e5 f6d5 f4d2',first,'-34 f6d7 h2h4 h8e8',first,'-74 f4d2 h8e8 f1e2',,,20,20]);
  assert.equal(x.grade().key,'great');
  assert.match(x.explain().summary,/f4의 비숍/);
  x.before.lines[1].score.value=-81;
  assert.notEqual(x.grade().key,'great');
  const fork='284 d5e7 b8c7 g2g7 c7b6 h3f5';
  const y=sample(['1k1r3r/p1p4p/8/p1pNPp2/2Pb1P2/1P1P3B/P2K2RP/8 b - - 0 24',
    '211 d8g8 d5e7 g8g2 h3g2','289 c7c6 d5e7 b8c7 e7f5',fork,'207 d5e3 d8g8 e3f5 g8g2',fork,'270 b8c7 e7f5 h8g8 f5g7',,,20,20]);
  assert.equal(y.grade().key,'great');
  assert.match(y.explain().summary,/c6·f5.*Bxf5/);
  assert.ok(moves(y,'response').includes('Bxf5'));
});

test('forced is reserved for the unique legal reply, not a single candidate line',()=>{
  const prior='-1593 b2f2 f4g4 c7b7 a8g8',only='-2079 f4g4 c7b7 a8g8 f2g2';
  const x=sample(['R7/p1k1r3/2p5/p1p5/P1P2K1b/1P1P4/1r6/8 b - - 9 43',
    '-1603 c7b7 a8g8 b2f2 f4g4',prior,only,only,only,'-1541 e7g7 g4h3 c7b7',,,20,20]);
  x.before.lines.pop();
  assert.deepEqual(new Chess(x.move.before).moves(),['Kg4']);
  assert.equal(x.grade().key,'forced');
  assert.equal(x.grade().severity,0);
  const y=trap();y.before.lines.pop();
  assert.notEqual(y.grade().key,'forced');
});
