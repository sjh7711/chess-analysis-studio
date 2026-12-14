import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess, uciMove } from '../src/chess-core.js';
import { createInsightLine, describeHumanMove, explainMove } from '../src/insight.js';
function score(fen,san,value) {
  const board=new Chess(fen);
  const pv=san.split(' ').map(token=>uciMove(board.move(token,{strict:true})));
  return {score:{type:'cp',value},depth:16,bestmove:pv[0],lines:[{pv}]};
}
function review(move,reply,alternative=move.san) {
  const sign=move.color==='w'?1:-1;
  const before=score(move.before,alternative,0),after=score(move.after,reply,move.san===alternative?0:-300*sign);
  const game={startFen:move.before,moves:[move],positions:[move.before,move.after],headers:{}};
  const insight=explainMove(move,before,after,{game,index:1});
  const play=kind=>createInsightLine({game,index:1,before,after,insight},kind).steps;
  return {...insight,play};
}

const play=(fen,san)=>new Chess(fen).move(san,{strict:true});
const describe=(fen,san)=>describeHumanMove(play(fen,san));

test('fork profit follows the exact legal capture and any recapture in the displayed line',()=>{
  const free='8/3r3k/4N3/8/8/8/P7/7K w - - 0 20';
  const fork=review(play(free,'Nf8+'),'Kg8 Nxd7');
  assert.match(fork.summary,/체크.*d7의 룩.*포크.*Nxd7.*5점/);
  assert.deepEqual(fork.play('response').map(s=>s.san),['Kg8','Nxd7']);
  const trade=review(play('8/3r3k/3rN3/8/8/8/P7/7K w - - 0 20','Nf8+'),'Kg8 Nxd7 Rxd7');
  assert.match(trade.summary,/포크.*Rxd7.*2점 이득/);
  assert.deepEqual(trade.play('response').map(s=>s.san),['Kg8','Nxd7','Rxd7']);
  const equal=review(play('8/3b3k/3rN3/8/8/8/P7/7K w - - 0 20','Nf8+'),'Kg8 Nxd7 Rxd7');
  assert.match(equal.summary,/포크/);
  assert.doesNotMatch(equal.summary,/이득|점을 얻/);
  const short=review(play('8/3r3k/3rN3/8/8/8/P7/7K w - - 0 20','Nf8+'),'Kg8 Nxd7');
  assert.doesNotMatch(short.summary,/이득|점을 얻/);
  const refuted=review(play('3r4/3r3k/4N3/8/8/8/P7/7K w - - 0 20','Nf8+'),'Rxf8');
  assert.doesNotMatch(refuted.summary,/포크|점을 얻/);
  const missed=review(play(free,'a3'),'Kg8','Nf8+ Kg8 Nxd7');
  assert.match(missed.alternativeFact,/포크.*Nxd7.*5점/);
  assert.match(missed.play('alternative')[0].explanation,/포크/);
  assert.match(describe('7k/2q5/8/2r3N1/8/8/8/7K w - - 0 1','Ne6'),/c7의 퀸.*c5의 룩.*포크/);
});

test('an open file can be occupied or contested, and a pawn on it changes the plan',()=>{
  assert.match(describe('7k/8/8/8/8/8/8/R5K1 w - - 0 20','Re1'),/e파일.*오픈 파일.*차지/);
  assert.match(describe('4r1k1/8/8/8/8/8/8/R5K1 w - - 0 20','Re1'),/오픈 파일.*e8의 상대 룩에 도전/);
  assert.match(describe('4r1k1/8/4p3/8/8/8/8/R5K1 w - - 0 20','Re1'),/세미 오픈 파일.*e6의 폰/);
  assert.doesNotMatch(describe('4r1k1/8/8/8/8/8/4P3/R5K1 w - - 0 20','Re1'),/오픈 파일/);
});

test('back rank attacks require a legal mate, and a defensive pawn push must create an actual exit',()=>{
  const board=new Chess('6k1/5ppp/8/8/8/8/P7/R5K1 w - - 0 20');
  assert.match(describeHumanMove(board.move('Re1')),/f7·g7·h7.*막지 않으면 e8.*백랭크/);
  assert.match(describeHumanMove(board.move('h6')),/h7.*백랭크 메이트를 막/);
  assert.ok(board.move('Re8+'));
  assert.ok(board.move('Kh7'));
  assert.match(describe('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20','Ra8#'),/백랭크 메이트입니다/);
  assert.match(describe('r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 20','Ra1#'),/백랭크 메이트입니다/);
  assert.doesNotMatch(describe('6k1/5pp1/8/8/8/8/8/R5K1 w - - 0 20','Ra8+'),/백랭크/);
  assert.doesNotMatch(describe('6k1/5ppp/8/8/8/8/4N3/R5K1 w - - 0 20','Re1'),/백랭크/);
});

test('front and rear targets distinguish pins and skewers, including non-checks',()=>{
  assert.match(describe('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 20','Bb5'),/c6의 나이트.*e8의 왕.*핀/);
  assert.match(describe('7K/8/8/8/8/6R1/8/r3k3 w - - 0 20','Rg1+'),/왕 뒤 a1의 룩.*스큐어/);
  const skewer=describe('6k1/8/8/8/b2q4/6P1/7R/5K2 w - - 0 20','Rh4');
  assert.match(skewer,/d4의 퀸.*스큐어.*비키면.*a4의 비숍/);
  const pin=describe('6k1/8/8/8/q2b4/6P1/7R/5K2 w - - 0 20','Rh4');
  assert.match(pin,/상대적 핀.*d4의 비숍.*a4의 퀸/);
  assert.doesNotMatch(pin,/스큐어/);
});

test('a discovery requires an opened legal line and is distinct from a direct fork',()=>{
  assert.match(describe('4r1k1/8/2P5/8/B7/8/8/6K1 w - - 0 20','c7'),/c6.*a4의 비숍.*e8의 룩.*디스커버드 어택/);
  assert.doesNotMatch(describe('r3r1k1/8/2P5/8/B7/8/8/K7 w - - 0 20','c7'),/디스커버드/);
  const discovery=describe('k7/3r4/8/8/N7/8/8/R6K w - - 0 1','Nc5+');
  assert.match(discovery,/a1의 룩.*디스커버드 체크.*d7의 룩/);
  assert.doesNotMatch(discovery,/포크|더블 체크/);
  assert.match(describe('4k3/8/8/8/8/8/4B3/4R1K1 w - - 0 20','Bb5+'),/디스커버드 체크.*더블 체크/);
});

test('only a lasting doubled pair can distinguish otherwise identical capture targets',()=>{
  const fen='r3k2r/pbppbppp/2N2n2/p7/4P3/2PP4/PP4PP/RNB1KB1R b KQkq - 0 11';
  const x=review(play(fen,'dxc6'),'Be2','Bxc6');
  assert.match(x.summary,/c7·c6.*더블폰.*서로를 지킬 수 없.*Bxc6.*d7.*더블폰을 피할/);
  assert.doesNotMatch(describe(fen,'Bxc6'),/더블폰/);
  const transient=review(play('7k/8/8/3r4/3n4/2P5/3P4/7K w - - 0 20','cxd4'),'Rxd4');
  assert.doesNotMatch(transient.summary,/더블폰|겹폰/);
});

test('passed pawns can be created, guarded or blockaded, while a neighboring enemy pawn still counts',()=>{
  assert.match(describe('7k/8/3p4/2P5/8/8/8/7K w - - 0 20','cxd6'),/d6에 통과 폰.*두 칸/);
  assert.match(describe('7k/8/3p4/2P5/8/8/3P4/7K w - - 0 20','cxd6'),/더블폰.*d6에 통과 폰/);
  assert.doesNotMatch(describe('7k/3P4/8/3P4/8/8/8/7K w - - 0 20','d6'),/통과 ?폰/);
  assert.match(describe('7k/3n4/8/3PP3/8/8/8/7K w - - 0 20','d6'),/통과 폰.*d7의 상대 나이트.*막고/);
  assert.match(describe('7k/8/8/3PP3/8/8/8/7K w - - 0 20','d6'),/통과 폰.*e5의 폰.*지킵니다/);
  assert.doesNotMatch(describe('7k/4p3/8/3PP3/8/8/8/7K w - - 0 20','d6'),/통과 ?폰/);
  assert.match(describe('7k/8/8/8/3p4/8/8/7K b - - 0 20','d3'),/통과 폰.*두 칸/);
});
