import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess, parseGame, uciMove } from '../src/chess-core.js';
import { SAMPLE_PGN } from '../src/sample.js';
import { createInsightLine, explainMistake, explainMove, describeMove } from '../src/insight.js';

const cp=(value,pv=[])=>({score:{type:'cp',value},bestmove:pv[0],lines:[{pv}],depth:16});
const sanLine=(fen,moves)=>{const chess=new Chess(fen);return moves.map(move=>uciMove(chess.move(move)));};

test('Ra5 explains the immediate pawn capture and defaults to one move, not the entire PV',()=>{
  const game=parseGame(SAMPLE_PGN), index=33, move=game.moves[index-1];
  const pv=sanLine(move.after,['Bxb4','Ra2','bxc4','dxc4','Bc5','Ba3','Rxb1','Qxb1']);
  const before=cp(-322),after=cp(-448,pv),insight=explainMistake(move,before,after);
  assert.equal(move.san,'Ra5');
  assert.equal(insight.grade.key,'inaccuracy');
  assert.equal(insight.response.consequence.ply,1);
  assert.match(insight.responseFact,/바로 다음 수에 흑 비숍이 b4의 백 폰/);
  assert.equal(insight.response.focus.length,1);
  const context={game,index,before,after,insight};
  const core=createInsightLine(context,'response'),full=createInsightLine(context,'response','full');
  assert.deepEqual(core.steps.map(m=>m.san),['Bxb4']);
  assert.equal(core.fullLength,8);
  assert.equal(core.seek(99).get('b4').type,'b');
  assert.equal(core.cursor,1);
  assert.equal(full.steps.length,8);
  assert.equal(full.base.fen(),core.base.fen());
  assert.equal(full.reviewScope,'full');
  assert.match(describeMove(move,before,after).text,/폰을 지키던 룩.*바로 다음 수/);
});

test('the core includes a recapture and reports a balanced exchange without a false queen-loss claim',()=>{
  const chess=new Chess('3qk3/8/8/8/8/8/8/3QK3 w - - 0 1');
  const move=chess.move('Qd2');
  const before=cp(0),after=cp(-150,sanLine(move.after,['Qxd2+','Kxd2','Ke7']));
  const insight=explainMistake(move,before,after);
  assert.equal(insight.response.focus.length,2);
  assert.equal(insight.response.focus.incomplete,false);
  assert.equal(insight.response.consequence,null);
  assert.match(insight.response.focus.note,/교환.*차이는 유지/);
  assert.doesNotMatch(describeMove(move,before,after).text,/퀸을 잃을/);
});

test('an unfinished exchange is marked uncertain instead of being called a material loss',()=>{
  const chess=new Chess('3qk3/8/8/8/8/8/8/3QK3 w - - 0 1'),move=chess.move('Qd2');
  const before=cp(0),after=cp(-150,['d8d2']);
  const insight=explainMistake(move,before,after);
  assert.equal(insight.response.focus.incomplete,true);
  assert.equal(insight.response.consequence,null);
  assert.match(insight.response.focus.note,/후속 응수가 부족/);
  assert.doesNotMatch(describeMove(move,before,after).text,/잃을 수|9점 손해/);
});

test('a seven-ply loss stays in expanded conditional risk instead of replacing the current purpose',()=>{
  const chess=new Chess('k6r/8/8/8/4P3/8/P7/1K6 w - - 0 10'),move=chess.move('a3');
  const pv=sanLine(move.after,['Rh7','Kb2','Rh6','Kb1','Rh4','Kb2','Rxe4']);
  const before=cp(0),after=cp(-200,pv),insight=explainMistake(move,before,after);
  assert.equal(insight.response.consequence.ply,7);
  assert.equal(insight.response.consequence.distant,true);
  assert.equal(insight.response.focus.length,1);
  assert.match(insight.riskFact,/7번째 이동.*흑 룩이 e4의 백 폰을 잡을 수/);
  assert.match(insight.riskFact,/이후 선택에 따라 달라질/);
  assert.match(describeMove(move,before,after).text,/a2에서 a3/);
  assert.doesNotMatch(describeMove(move,before,after).text,/7번째|긴 예상/);
  assert.doesNotMatch(describeMove(move,before,after).text,/이 수로 인해/);
});

test('a nearby fork plays through the loss and retains its explicit timing',()=>{
  const chess=new Chess('k7/8/8/5n2/8/8/2R1K3/7R w - - 0 10'),move=chess.move('Rg1');
  const before=cp(0),after=cp(-300,['f5d4','e2f2','d4c2']);
  const insight=explainMistake(move,before,after);
  assert.equal(insight.response.consequence.ply,3);
  assert.equal(insight.response.focus.length,3);
  assert.match(insight.responseFact,/동시 공격.*이어지는 응수에서 흑 나이트가 c2의 백 룩을 잡을 수 있습니다\./);
  assert.match(insight.riskFact,/동시 공격.*c2의 백 룩/);
  assert.match(insight.riskFact,/교환 후 백이 기물 점수 5점 손해/);
});

test('full and core alternatives start before the reviewed move and cannot overwrite the response',()=>{
  const game=parseGame(SAMPLE_PGN),index=54,move=game.moves[index-1];
  const before=cp(-2152,['f2f1','h1h2','f4f3','e5e6']),after=cp(-613,['e5h5','d8f8','h5f3','f2c5']);
  const context={game,index,before,after,insight:explainMistake(move,before,after)};
  const response=createInsightLine(context,'response'),alternative=createInsightLine(context,'alternative');
  assert.equal(response.base.fen(),move.after);
  assert.equal(alternative.base.fen(),move.before);
  assert.deepEqual(alternative.steps.map(m=>m.san),['Qf1+','Kh2']);
  assert.equal(createInsightLine(context,'alternative','full').steps.length,4);
  assert.equal(response.cursor,0);
  assert.equal(createInsightLine(context,'response','invalid'),null);
});

test('grading remains based on expected-point loss, independent of capture distance',()=>{
  const chess=new Chess('k6r/8/8/8/4P3/8/P7/1K6 w - - 0 10'),move=chess.move('a3');
  const long=sanLine(move.after,['Rh7','Kb2','Rh6','Kb1','Rh4','Kb2','Rxe4']);
  for(const [loss,label] of [[75,'inaccuracy'],[150,'mistake'],[300,'blunder']]) {
    assert.equal(explainMistake(move,cp(0),cp(-loss,long)).grade.key,label);
    assert.equal(explainMistake(move,cp(0),cp(-loss,['h8h7'])).grade.key,label);
  }
});

test('a quiet alternative stops at its first move rather than including an unrelated later capture',()=>{
  const game=parseGame(SAMPLE_PGN),move=game.moves[32];
  const before=cp(-322,sanLine(move.before,['Ra2','bxc4','dxc4']));
  const insight=explainMistake(move,before,cp(-448,['c5b4']));
  assert.equal(insight.alternative.focus.length,1);
  assert.equal(insight.alternative.focus.note,'');
});

test('the Scandinavian 2.d3 explanation shows the castle cost and the point of 2.exd5 through 3.d4',()=>{
  const game=parseGame('1. e4 d5 2. d3 *'),index=3,move=game.moves[index-1];
  const before=cp(64,sanLine(move.before,['exd5','Nf6','d4','Nxd5','c4']));
  const after=cp(-8,sanLine(move.after,['dxe4','dxe4','Qxd1+','Kxd1','Nc6']));
  const context={game,index,before,after};
  const insight=explainMistake(move,before,after,context);
  assert.match(insight.summary,/e4 폰을 지킵니다.*Qxd1\+ 4\.Kxd1.*캐슬링 권리를 잃습니다/);
  assert.match(insight.alternativeFact,/2\.exd5.*2\.\.\.Nf6 3\.d4.*중앙/);
  const response=createInsightLine({...context,insight},'response','full');
  const alternative=createInsightLine({...context,insight},'alternative');
  assert.equal(response.base.fen(),move.after);
  assert.deepEqual(response.steps.slice(0,response.focusLength).map(step=>step.san),['dxe4','dxe4','Qxd1+','Kxd1']);
  assert.match(response.focusResult,/캐슬링 권리를 잃습니다/);
  const afterExchange=response.seek(response.focusLength);
  assert.deepEqual(afterExchange.getCastlingRights('w'),{k:false,q:false});
  assert.deepEqual(afterExchange.get('d1'),{type:'k',color:'w'});
  assert.equal(alternative.base.fen(),move.before);
  assert.deepEqual(alternative.steps.map(step=>step.san),['exd5','Nf6','d4','Nxd5']);
  assert.match(alternative.focusResult,/d5 폰을 되잡은 뒤.*d4의 중앙 폰과 캐슬링 권리/);
  assert.deepEqual(alternative.seek(alternative.focusLength).getCastlingRights('w'),{k:true,q:true});
});

test('when the queen recaptures on d5, the 2.d3 alternative explains the tempo from developing Nc3',()=>{
  const game=parseGame('1. e4 d5 2. d3 *'),index=3,move=game.moves[index-1];
  const before=cp(64,sanLine(move.before,['exd5','Qxd5','Nc3','Qa5']));
  const after=cp(-8,sanLine(move.after,['dxe4','dxe4','Qxd1+']));
  const insight=explainMistake(move,before,after);
  assert.doesNotMatch(insight.summary,/캐슬링 권리를 잃습니다/);
  assert.match(insight.alternativeFact,/Nc3.*전개하며 d5의 퀸을 공격/);
  const alternative=createInsightLine({game,index,before,after,insight},'alternative');
  assert.equal(alternative.focusLength,3);
  assert.match(alternative.focusResult,/d5의 퀸을 공격/);
});

test('deeper 2.exd5 analysis explains the pawn exchange and development after 2...c6',()=>{
  const game=parseGame('1. e4 d5 2. d3 *'),index=3,move=game.moves[index-1];
  const before=cp(64,sanLine(move.before,['exd5','c6','dxc6','Nxc6','Bc4']));
  const after=cp(-8,sanLine(move.after,['dxe4','dxe4','Qxd1+','Kxd1','Nc6']));
  const insight=explainMistake(move,before,after);
  assert.match(insight.alternativeFact,/2\.\.\.c6 3\.dxc6 Nxc6.*폰 하나.*나이트를 c6로 전개/);
  const alternative=createInsightLine({game,index,before,after,insight},'alternative');
  assert.deepEqual(alternative.steps.map(step=>step.san),['exd5','c6','dxc6','Nxc6']);
  assert.match(alternative.focusResult,/폰 하나.*나이트를 c6로 전개/);
});

test('a king-file pawn advance explains why the pinned pawn cannot recapture the bishop',()=>{
  const game=parseGame('2r3rk/2bb1pqp/Q2ppp2/8/1Pp1PP2/2N2N2/P5PP/3RR1K1 w - - 1 24','fen');
  const position=new Chess(game.startFen),move=position.move('g3');
  const before=cp(0,sanLine(move.before,['Re2','d5','exd5','Bxf4']));
  const after=cp(-150,sanLine(move.after,['d5','exd5','Bxf4','Kf2','e5']));
  const insight=explainMistake(move,before,after);
  assert.match(insight.summary,/g3.*g7의 퀸과 왕 사이.*Bxf4.*f4에서 되잡으면/);
  assert.match(insight.summary,/룩을 e1에서 e2.*g2의 폰/);
  assert.equal(insight.response.focus.pawnPin.end,3);
  assert.equal(insight.response.focus.length,3);
});

test('the review explains a rook offer with the actual countercheck when the main engine reply declines it',()=>{
  const game=parseGame('[SetUp "1"]\n[FEN "b2r3r/k4p1p/p2q1np1/NppP4/3p1Q2/P4PPB/1PP4P/1K1RR3 w - - 1 24"]\n\n24. Rxd4 cxd4 25. Re7+ Kb6 *');
  const index=1,move=game.moves[index-1];
  const before=cp(-39,sanLine(move.before,['Rxd4','Kb6','b4']));
  const after=cp(-39,sanLine(move.after,['Kb6','b4','Qxf4','Rxf4']));
  const insight=explainMove(move,before,after,{game,index});
  assert.equal(insight.grade.key,'best');
  assert.match(insight.summary,/실전에서는 24\.\.\.cxd4로 룩을 내준 뒤 25\.Re7\+로 체크/);
  assert.equal(insight.response.moves[0].san,'Kb6');
});

test('Na4 explains the neutral trade after 17.f4 by following the new b2 recapture',()=>{
  const game=parseGame('r2r2k1/1b2qppp/p3pn2/1p2b3/1P6/P1NBP3/1B2QPPP/R4RK1 w - - 0 17','fen');
  const position=new Chess(game.startFen),move=position.move('f4');
  const before=cp(0,sanLine(move.before,['Na4','Bxb2','Nxb2','e5']));
  const after=cp(-150,sanLine(move.after,['Bc7','Rad1','e5']));
  const insight=explainMistake(move,before,after);
  assert.match(insight.alternativeFact,/Bxb2 18\.Nxb2.*b2에서 되잡아.*기물 점수 차이를 유지/);
  assert.equal(insight.alternative.focus.length,3);
});
