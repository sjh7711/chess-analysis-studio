import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess, classifyMove, terminalResult, uciMove} from '../src/chess-core.js';
import {loneKingComparison} from '../src/endgame-evidence.js';
import {explainMove, createInsightLine} from '../src/insight.js';

const queen='8/8/5Q2/8/6k1/8/6K1/8 w - - 0 1';
const rook='8/8/2K5/8/8/8/k5r1/8 b - - 0 1';
const cp=value=>({type:'cp',value});
const mate=value=>({type:'mate',value,winner:value>0?'w':'b'});
const depth=16,configKey='mate-comparison';
const line=(pv,score,multipv=1)=>({pv,score,depth,multipv});
const result=(pv,score)=>({score,depth,bestmove:pv[0],configKey,multipvComplete:true,lines:[line(pv,score)]});
function example(fen,top,played,main,chosen,replies=played.slice(1),child=chosen){
  const board=new Chess(fen),move=board.move(played[0]),game={startFen:fen,moves:[move]};
  const before=result(top,main),after=terminalResult(board)||result(replies,child);
  before.lines.push(line(played,chosen,2));
  after.moveReview={version:1,configKey,fen,uci:played[0],depth,beforeDepth:depth,
    beforeScore:main,beforeBestmove:top[0],pv:played,score:chosen,source:after.terminal?'terminal':'candidate'};
  const ctx={game,index:1,moves:game.moves,moveIndex:0,before,after};
  return {move,before,after,ctx,grade:()=>classifyMove(before,after,move,ctx),explain:()=>explainMove(move,before,after,ctx)};
}
function replay(x,kind){
  const insight=x.explain(),branch=insight.grade.evidence.branches[kind];
  const pv=createInsightLine({...x.ctx,insight},kind);
  assert.deepEqual(pv.steps.map(uciMove),branch.pv);
  assert.equal(insight[kind].focus.length,branch.pv.length);
  assert.ok(new Chess(pv.steps.at(-1).after).isCheckmate());
  return pv;
}

test('a check that gives the lone king extra room can more than double the mate distance',()=>{
  const x=example(queen,['f6e5','g4h4','g2f3','h4h3','e5h8'],['f6f3','g4g5'],mate(3),cp(950));
  const raw=JSON.stringify(x);
  assert.equal(x.grade().key,'good');
  assert.match(x.explain().summary,/7수.*3수/);
  for(const kind of ['alternative','response']){
    const pv=replay(x,kind);
    assert.equal(pv.steps.length,kind==='response'?12:5);
    assert.equal(pv.exactMate,true);
    assert.equal(pv.sourceDepth,undefined);
    assert.equal(pv.results.size,0);
    assert.ok(pv.focusResult.includes('메이트'));
  }
  assert.equal(JSON.stringify(x),raw);
  x.after.configKey='other';
  assert.ok(!x.grade().evidence?.branches?.response?.exactMate);
});

test('rook cutoff vs king approach identifies the actual central escape square in both colors',()=>{
  const x=example(rook,['g2d2','c6b5'],['a2b3','c6d5'],cp(-600),cp(-460));
  assert.equal(x.grade().key,'good');
  assert.match(x.explain().summary,/Rd2.*d5.*11수.*15수/);
  replay(x,'response');
  replay(x,'alternative');
  const y=example('8/K5R1/8/8/8/2k5/8/8 w - - 0 1',['g7d7','c3b4'],['a7b6','c3d4'],cp(600),cp(460));
  assert.equal(y.grade().key,x.grade().key);
  assert.match(y.explain().summary,/Rd7.*d4.*11수.*15수/);
  replay(y,'alternative');
});

test('delaying the loss is evaluated from the defender’s perspective',()=>{
  const x=example('8/8/2K5/8/8/1k6/6r1/8 w - - 0 1',
    ['c6d5','b3c3'],['c6c5','g2d2'],cp(-460),cp(-560));
  assert.equal(x.grade().key,'inaccuracy');
  assert.match(x.explain().summary,/9수.*14수.*5수/);
  assert.equal(x.grade().pointsLoss,0);
  replay(x,'response');
  replay(x,'alternative');
});

test('no proof after a repetition, a tampered prefix, an immediate capture, or too little fifty-move reserve',()=>{
  const fen='7k/8/5K2/8/8/8/8/4R3 w - - 0 1';
  const board=new Chess(fen);
  const moves=['e1e2','h8g8','e2e1','g8h8','e1e2'].map(s=>board.move(s));
  assert.ok(loneKingComparison(moves[0],moves,0,'f6f7'));
  assert.equal(loneKingComparison(moves[4],moves,4,'f6f7'),null);
  const bad=[{...moves[0],piece:'p'},moves[1]];
  assert.equal(loneKingComparison(moves[1],bad,1,'h8h7'),null);
  for(const [start,uci,best] of [
    [queen.replace(' 0 1',' 92 1'),'f6f3','f6e5'],
    ['8/8/8/4k3/3R4/8/8/K7 w - - 0 1','d4d5','d4d2'],
    ['8/8/8/4k3/3R4/8/8/K7 b - - 0 1','e5f5','e5d4'],
    ['8/8/5Q2/8/6k1/8/P5K1/8 w - - 0 1','f6f3','f6e5']
  ]){
    const move=new Chess(start).move(uci);
    assert.equal(loneKingComparison(move,[move],0,best),null);
  }
});

test('a stalemate instead of a proven mate has a playable alternative and no invented reply',()=>{
  const x=example('3k4/8/2Q5/3K4/6R1/8/1PPP4/8 w - - 0 1',
    ['g4g8','d8e7','c6e6'],['g4g7'],mate(2),cp(0));
  assert.equal(x.grade().key,'miss');
  assert.match(x.explain().summary,/무승부.*Rg8\+.*Qe6#/);
  assert.equal(x.explain().response.moves.length,0);
  replay(x,'alternative');
  x.before.lines[0].pv.pop();
  assert.notEqual(x.grade().evidence?.kind,'stalemate-instead-of-mate');
});

test('a quiet mate in two over every defense is distinct from a longer sample that still wins',()=>{
  const x=example('8/4q3/2k1p3/q5p1/4K2P/8/6P1/8 b - - 0 1',
    ['a5c3','h4g5','e7b4'],['g5h4','e4e3','e7a3','e3e2','a5e5','e2d1','e5b2','g2g4','a3a1'],
    mate(-2),mate(-5),['g2g4','e7d6','e4f3','d6g3','f3e2','a5e1'],mate(-3));

  assert.equal(x.grade().key,'good');
  assert.match(x.explain().summary,/Qc3.*4가지.*Qeb4#/);
  replay(x,'alternative');
  replay(x,'response');
  x.after.moveReview.pv.pop();
  assert.notEqual(x.grade().evidence?.kind,'slower-mating-attack');
});

test('a queen pin is an active resource only while the knight really cannot move',()=>{
  const x=example('8/3K2p1/4Q2p/5nk1/8/8/5P2/8 w - - 0 1',
    ['e6e5','g5g4','d7e6'],['e6d5','g5f6','d5e6'],cp(870),cp(680),['g7g6','d7e6'],cp(706));
  x.before.lines[1]=line(['e6e4','g5f6','e4e6'],cp(848),2);
  x.after.moveReview.source='search';
  assert.equal(x.grade().key,'excellent');
  assert.match(x.explain().summary,/Qd5.*f5.*g5/);
  assert.equal(x.grade().evidence.kind,'queen-pins-knight-to-king');
  x.after.lines[0].pv[1]='d7d1';
  assert.notEqual(x.grade().evidence?.kind,'queen-pins-knight-to-king');
});

test('the second search must also confirm a promotion when the opponent threatens one of two passers',()=>{
  const x=example('6k1/p3P2p/2Pr2b1/5rP1/B2p1p2/PP3P2/4R1P1/4K2R w - - 1 28',
    ['h1h6','d6c6','a4c6'],['c6c7','f5c5','e7e8q','g6e8','e2e8'],cp(1116),cp(853),
    ['f5c5','h1h6','g8h8','e7e8q','g6e8','e2e8'],cp(1012));
  x.before.lines[1]=line(['b3b4','d6c6','a4c6'],cp(917),2);
  x.after.moveReview.source='search';
  assert.equal(x.grade().key,'excellent');
  assert.match(x.explain().summary,/두 통과폰.*e8=Q\+ Bxe8 Rxe8\+/);
  const insight=x.explain();
  const replay=createInsightLine({...x.ctx,insight},'response');
  assert.deepEqual(replay.steps.map(m=>m.san),['Rc5','e8=Q+','Bxe8','Rxe8+']);
  x.after.lines[0].pv.length=2;
  assert.notEqual(x.grade().evidence?.kind,'two-passers-ready');
});

test('the independent search can confirm an en passant option without mislabelling the ordinary recapture',()=>{
  const x=example('r1b1k1nr/pp1p1ppp/2p5/b3P3/4P3/N1P5/PP4PP/R1B1KBNR b KQkq - 2 9',
    ['a5c7','a3c4','f7f6'],['d7d5','e4d5','c6d5'],cp(548),cp(658),
    ['e5d6','a5b6','g1f3'],cp(665));
  const insight=x.explain();
  assert.equal(insight.grade.key,'excellent');
  assert.match(insight.summary,/exd5 cxd5.*앙파상/);
  assert.equal(insight.response.moves[0].to,'d5');
  assert.equal(insight.response.moves[1].to,'d5');
});

for (const [kind,fen,best,played,main,actual,reply,caption] of [
  ['skewer-before-rook-check','5R2/5R2/4k1p1/KB6/6rp/1P6/7P/8 w - - 1 45',
    ['b5d7','e6d5','d7g4','d5d4','f7d7'],['f7f6','e6d5','f6f2','g4g5','b3b4'],1471,958,
    ['e6d5','f6f2','g4g5','f2e2'],/Bd7\+.*g4.*Kd5.*Bxg4.*Rg5/],
  ['king-placement-for-queen-trade','8/p4p2/k7/8/1BK1Q2P/8/qP4P1/8 w - - 0 35',
    ['c4c5','a2a4','e4c6','a4c6','c5c6'],['c4c3','a2a4','e4d5','a4e8','h4h5'],839,710,
    ['a6b6','e4e3','b6b7','e3e7'],/Kc5.*c6.*Qc6\+ Qxc6\+ Kxc6.*Kc3/],
  ['lead-with-check-for-knight-fork','8/6pp/8/B5k1/5N2/2P1rP2/6K1/7R w - - 0 38',
    ['h1h5','g5f6','f4d5','f6g6','d5e3','g6h5'],['f4h5','e3e2','g2g3','e2e8','a5b4'],733,683,
    ['e3e2','g2g3','e2b2','h5g7'],/Re2\+.*Rh5\+ Kf6.*Nd5\+.*Nxe3 Kxh5/],
]){
  test('winning alternatives identify the concrete difference in both replay lines – '+kind,()=>{
    const x=example(fen,best,played,cp(main),cp(actual),reply);
    const insight=x.explain();
    assert.equal(insight.grade.key,'good');
    assert.equal(insight.grade.evidence.kind,kind);
    assert.match(insight.summary,caption);
    for(const [key,branch] of Object.entries(insight.grade.evidence.branches)){
      const pv=createInsightLine({...x.ctx,insight},key);
      assert.deepEqual(pv.steps.slice(0,branch.end).map(uciMove),branch.pv.slice(0,branch.end));
    }
    x.before.lines[0].pv.length=2;
    assert.notEqual(x.grade().evidence?.kind,kind);
  });
}
