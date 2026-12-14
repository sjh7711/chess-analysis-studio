import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess, parseGame, uciMove } from '../src/chess-core.js';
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
  const play=kind=>createInsightLine({game,index:1,before,after,insight},kind).steps.map(m=>m.san);
  return {...insight,play};
}

test('the point of a checking pawn sacrifice is linked to every check and king response',()=>{
  const move=new Chess('3r3r/1R3p1p/Q5p1/1p6/1kq5/5PPB/2P4P/1K6 w - - 0 33').move('c3+');
  const insight=review(move,'Kxc3 Qa1+ Kd2 Qb2+ Ke1 Re7+ Kd1 Bf1');
  assert.equal(insight.grade.key,'brilliant');
  assert.match(insight.summary,/c3의 폰.*a1·b2·e7.*d1/);
  assert.deepEqual(insight.play('response'),['Kxc3','Qa1+','Kd2','Qb2+','Ke1','Re7+','Kd1']);
  assert.doesNotMatch(review(move,'Kxc3 Qa1+ Kd2').summary,/연달아|e7.*d1/);
});

test('central pawn moves explain both the immediate challenge and the opened diagonal',()=>{
  const {moves}=parseGame('1. e4 d5 2. d3 *');
  assert.match(describeHumanMove(moves[0]),/중앙 e4.*f1의 비숍/);
  assert.match(describeHumanMove(moves[0]),/d5 칸을 제어/);
  assert.match(describeHumanMove(moves[1]),/d5.*e4.*공격.*c8의 비숍/);
});

test('the king pin and the exposed queen after a retreat have distinct explanations',()=>{
  const relative=parseGame('1. d4 d5 2. Bg5 h6 3. Bh4 *').moves.at(-1);
  assert.match(describeHumanMove(relative),/h4.*e7의 폰.*벗어나면 d8의 퀸/);
  assert.doesNotMatch(describeHumanMove(relative),/체크|움직일 수 없/);
  const absolute=parseGame('1. e4 d5 2. d3 dxe4 3. dxe4 Qxd1+ 4. Kxd1 Bg4+ 5. f3 Bh5 *').moves.at(-1);
  assert.match(describeHumanMove(absolute),/h5.*f3의 폰.*d1의 왕.*체크/);
});

test('a queen recapture allows a developing attack only if that move is present',()=>{
  const capture=parseGame('1. e4 d5 2. exd5 *').moves.at(-1);
  const example=review(capture,'Qxd5 Nc3 Qd8 d4');
  assert.match(example.summary,/Qxd5.*Nc3.*전개.*퀸을 공격/);
  assert.deepEqual(example.play('response').slice(0,2),['Qxd5','Nc3']);
  assert.doesNotMatch(review(capture,'Qxd5 d4 Nc6').summary,/Nc3/);
});

test('queen trades are explained from both anchors and only remove existing castling rights',()=>{
  const {moves}=parseGame('1. e4 d5 2. d3 dxe4 3. dxe4 Qxd1+ 4. Kxd1 Bg4+ 5. f3 *');
  const take=review(moves[3],'dxe4 Qxd1+ Kxd1 Nc6');
  assert.deepEqual(take.play('response'),['dxe4','Qxd1+','Kxd1']);
  assert.match(take.summary,/퀸.*왕으로.*캐슬링 권리/);
  const trade=review(moves[5],'Kxd1 Nc6');
  assert.match(trade.summary,/d1.*퀸.*체크.*캐슬링 권리/);
  assert.doesNotMatch(trade.summary,/c1의 비숍/);
  assert.match(describeHumanMove(moves[6]),/체크를 해소.*캐슬링 권리/);
  const noRights=new Chess(moves[5].before.replace(' KQkq ',' kq ')).move('Qxd1+');
  assert.doesNotMatch(review(noRights,'Kxd1 Nc6').summary,/캐슬링 권리/);
  assert.doesNotMatch(review(moves[3],'dxe4 Qxd1+').summary,/캐슬링 권리/);
  assert.match(describeHumanMove(moves[8]),/체크를 해소.*g4의 비숍을 공격/);
});

test('a blocked retreat and its tactical consequence are only linked on a verified line',()=>{
  const g6=new Chess('r3kbnr/pp3ppp/2p1p3/2n4b/B3P3/1PN1BP2/P1P3PP/R2K2NR b kq - 1 10').move('g6');
  const result=review(g6,'g4 Bxg4 fxg4 Nf6','O-O-O+ Ke1');
  assert.match(result.summary,/g6.*h5의 비숍.*물러날 길.*g4.*f3/);
  assert.deepEqual(result.play('response'),['g4','Bxg4','fxg4']);
  assert.doesNotMatch(review(g6,'g4 Bxg4','O-O-O+ Ke1').summary,/물러날 길/);
  const capture=new Chess(g6.after).move('Bxc5');
  const delayed=review(capture,'Bxc5 g4 Bxg4 fxg4','g4 Bxg4 fxg4');
  assert.match(delayed.summary,/c5에서 교환한 뒤에도 h5/);
  assert.doesNotMatch(delayed.summary,/공격할 기회를 놓쳤습니다/);
});

test('the same pawn chase distinguishes a missed tempo from a preventive retreat',()=>{
  const move=new Chess('r3k1nr/pp3p1p/2p1p1p1/2b4b/B3P3/1PN2P2/P1P3PP/R2K2NR w kq - 0 12').move('Nge2');
  const missed=review(move,'g5 a3','g4 O-O-O+ Ke1 Bxg4 fxg4');
  assert.match(missed.summary,/g6.*g5.*퇴로.*h5의 비숍이 g6로/);
  assert.deepEqual(missed.play('alternative'),['g4','O-O-O+','Ke1','Bxg4','fxg4']);
  const prevent=review(new Chess(move.after).move('Bb4'),'a3 O-O-O+ Kc1 Bd6 g4 Bxg4 fxg4 b5','g5 a3');
  assert.match(prevent.alternativeFact,/g6.*g5.*비숍이 g6/);
  assert.deepEqual(prevent.play('response'),['a3','O-O-O+','Kc1','Bd6','g4','Bxg4','fxg4']);
});

test('a guard is explained with the legal recapture, excluding captures that expose the king',()=>{
  const move=new Chess('4k3/8/8/4p3/3P4/8/8/4K1N1 w - - 0 1').move('Nf3');
  const recapture=review(move,'exd4 Nxd4');
  assert.match(recapture.summary,/d4.*exd4.*Nxd4/);
  const other=review(move,'e4 Ng5');
  assert.match(other.summary,/e5의 폰으로.*f3의 나이트로.*되잡/);
  const pinned=new Chess('4r1k1/8/8/4p3/3P4/8/8/4K1N1 w - - 0 1').move('Ne2');
  assert.doesNotMatch(review(pinned,'exd4 Kd2').summary,/되잡|d4의 폰을 지킵니다/);
});

test('the only legal escape is distinguished from a king choosing between several squares',()=>{
  const only=new Chess('7k/8/6K1/8/8/8/8/7R b - - 0 1').move('Kg8');
  assert.match(review(only,'Rh7').summary,/체크를 피합니다.*유일한 수/);
  const another=new Chess('7k/8/8/5K2/8/8/8/7R b - - 0 1').move('Kg8');
  const insight=review(another,'Rg1+ Kh7');
  assert.doesNotMatch(insight.summary,/유일한/);
  assert.match(insight.summary,/Rg1\+.*h7/);
});

test('a forced move does not blame the player for a piece that cannot be saved',()=>{
  const only=new Chess('2kr1bnr/pp3ppp/8/1NpP1b2/8/1B1qBN2/P3KPPP/7R w - - 5 16').move('Ke1');
  const result=review(only,'Qxb5 h4 Nf6 Bg5');
  assert.match(result.summary,/유일한 수.*b5.*나이트/);
  assert.doesNotMatch(result.summary,/지키지 않아|이 수로 인해/);
});

test('capture structure only describes the pawn that remains in the line',()=>{
  const move=new Chess('4k3/8/8/8/4P3/4n3/5P2/4KR2 w - - 0 1').move('fxe3');
  assert.match(review(move,'Kd7').summary,/겹폰.*f1.*f파일이 열립니다/);
  const take=new Chess('4k3/8/8/8/3pP3/4n3/5P2/4KR2 w - - 0 1').move('fxe3');
  assert.doesNotMatch(review(take,'dxe3').summary,/겹폰/);
});

test('castling describes a real rook connection or intact pawn shelter',()=>{
  const pair=new Chess('4k3/8/8/8/8/8/5PPP/R3K2R w KQ - 0 1').move('O-O');
  assert.match(review(pair,'Kd7').summary,/a1·f1의 두 룩/);
  const shelter=new Chess('4k3/8/8/8/8/8/5PPP/R2QK2R w KQ - 0 1').move('O-O');
  assert.match(review(shelter,'Ke7').summary,/f2·g2·h2 폰 뒤/);
  const open=new Chess('4k3/8/8/8/8/8/6PP/4K2R w K - 0 1').move('O-O');
  assert.doesNotMatch(review(open,'Ke7').summary,/폰 뒤|두 룩/);
});

test('mate descriptions identify the barrier or support on the actual board',()=>{
  const ladder=new Chess('5k2/1R6/R7/8/B4p2/PP3P2/6P1/4K3 w - - 11 44').move('Ra8#');
  assert.match(describeHumanMove(ladder),/체크메이트.*b7의 룩/);
  const backRank=new Chess('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1').move('Ra8#');
  assert.match(describeHumanMove(backRank),/f7·g7·h7.*뒷줄/);
  const supported=new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1').move('Qg7#');
  assert.match(describeHumanMove(supported),/f6.*g7 칸을 지켜/);
  const escape=new Chess('6k1/5pp1/8/8/8/8/8/R5K1 w - - 0 1').move('Ra8+');
  assert.doesNotMatch(describeHumanMove(escape),/체크메이트|뒷줄/);
});
