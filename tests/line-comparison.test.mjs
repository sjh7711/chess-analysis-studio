import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess, classifyMove, uciMove} from '../src/chess-core.js';
import {explainMove, createInsightLine} from '../src/insight.js';

// Each line starts with the evaluation from White's perspective. The last
// line is an independent search from the position after the played move.
function example([fen,first,second,played,reply,,,childDepth=16]){
  const depth=16,configKey='choices';
  function line(s,multipv=1){
    const [v,...pv]=s.split(' ');
    const score=v.startsWith('#')?{type:'mate',value:Number(v.slice(1)),winner:'w'}:{type:'cp',value:Number(v)};
    return {score,depth,pv,multipv};
  }
  function result(s){
    const l=line(s);
    return {score:l.score,depth,configKey,bestmove:l.pv[0],multipvComplete:true,lines:[l]};
  }
  const before=result(first),after=result(reply);
  after.lines[0].depth=after.depth=childDepth;
  before.lines.push(line(second,2));
  const choice=line(played===1?first:played===2?second:played);
  const move=new Chess(fen).move(choice.pv[0]),game={startFen:fen,moves:[move]};
  after.moveReview={version:1,configKey,fen,uci:choice.pv[0],depth,beforeDepth:depth,
    beforeScore:before.score,beforeBestmove:before.bestmove,pv:choice.pv,score:choice.score,
    source:played===1?'best':played===2?'candidate':'search'};
  const ctx={game,index:1,moves:game.moves,moveIndex:0,before,after};
  return {move,before,after,ctx,grade:()=>classifyMove(before,after,move,ctx),explain:()=>explainMove(move,before,after,ctx)};
}
const examples={
  'too-late-in-pawn-race':[
    '8/7p/P1B5/5k2/6p1/2R5/2P1P2P/1K6 b - - 0 39',
    '1772 h7h5 a6a7 h5h4 a7a8q g4g3 a8a5 f5e6',
    '1996 f5e5 a6a7 g4g3 c3g3 e5d6 a7a8q h7h6',
    1,
    '#9 a6a7 f5f6 a7a8q f6g7 b1c1 h5h4 a8e8 h4h3 e8e7 g7g6 c6e4 g6h5 e7e5 h5h4 e5f6 h4h5 c3c5',
    'excellent',/a7 Kf6 a8=Q.*승격/
  ],
  'promote-before-checks':[
    '4R3/p1P2k1p/3r4/2r3P1/B2p1p2/PP3P2/6P1/4K2R w - - 1 31',
    '1089 h1h7 f7g6 h7h6 g6g5 h6d6 c5c1 e1d2',
    '890 c7c8q c5c8 h1h7 f7g6 h7h6 g6g5 h6d6',
    2,
    '1003 c5c8 h1h7 f7g6 h7h6 g6g5 h6d6 c8c1',
    'best',/c8=Q.*Rxc8.*Rxd6/
  ],
  'liquidate-to-drawn-minor':[
    '8/5k2/8/8/8/P1K5/r1N5/8 b - - 5 60',
    '4 f7e6 c3b3 a2c2 b3c2 e6d5 c2b3 d5c5',
    '8 a2c2 c3c2 f7f6 c2c3 f6e7 c3b3 e7d8',
    '13 a2a3 c2a3 f7f6 c3b4 f6g5 b4a4 g5h5',
    '11 c2a3 f7g6 c3d4 g6f5 d4e3 f5g5 e3f2',
    'best',/마지막 폰.*Nxa3.*무승부/
  ],
  'relay-checks':[
    'r3k2r/1pp1n2p/p3b3/5pQ1/3q3P/3P4/PP3PP1/2K1RB1R b kq - 1 16',
    '-509 h8g8 g5h5 e8d7 g2g4 e6a2 f1h3 d4c5',
    '-469 e8d7 h1h3 a8g8 g5e3 d4d6 d3d4 e6d5',
    '-557 d4c5 c1b1 e6a2 b1a1 a2b3 g5d2 e8c8',
    '-557 c1b1 e6a2 b1a1 a2f7 e1e2 h8g8',
    'best',/Qc5.*Bxa2.*Qh5/,15
  ],
  'two-ways-to-stop-passer':[
    '8/6k1/8/7r/8/P2p1N2/1P6/2K5 w - - 0 56',
    '0 c1d2 h5h3 f3e5 h3h2 d2d3 h2b2 d3c3',
    '-1 f3e1 h5h1 c1d2 h1h2 d2d3 h2b2 d3c4',
    1,
    '1 h5h3 f3e5 h3h2 d2d3 h2b2 e5c4 b2b1',
    'excellent',/d3 통과폰.*Ne1.*Kxd3/
  ],
  'king-guards-pawn-temporarily':[
    '6k1/6pp/3N4/5P2/8/3b1rPK/8/8 w - - 3 46',
    '-657 h3g4 f3f1 g4h3 f1f5 g3g4 f5c5 h3h4',
    '-679 h3h4 f3f5 d6c8 g8f7 c8b6 h7h6 b6a8',
    1,
    '-632 f3f1 g4g5 h7h6 g5h4 f1f2 h4g4 g8f8',
    'excellent',/f5 폰.*Rxf5/
  ],
  'knight-tempo-or-queen-trade':[
    'r3kb1r/pppq1p2/7p/3ppb2/8/P1NPPN2/1P3PPP/1R1QK2R w Kkq - 0 13',
    '42 f3e5 d7e6 e5f3 e6a6 b1c1 e8c8 d3d4',
    '42 e3e4 d5e4 d3e4 d7d1 b1d1 f5g4 c3b5',
    1,
    '53 d7e6 e5f3 e6a6 b1c1 e8c8 d3d4 h8g8',
    'excellent',/퀸을 공격.*Nf3.*퀸을 교환/
  ],
  'open-bishop-to-trade':[
    'r1bqk1nr/ppp2ppp/8/P2N4/2n5/P7/2P1PPPP/R1BQKBNR w KQkq - 1 8',
    '685 c1f4 c4d6 d1d4 c8e6 d4g7 e6d5 g7h8',
    '656 d1d4 c8e6 d4c4 e6d5 c4a4 c7c6 a1b1',
    '669 e2e4 c7c6 f1c4 c6d5 d1d5 d8d5 c4d5',
    '663 c7c6 f1c4 c6d5 c4b5 c8d7 b5d7 d8d7',
    'best',/비숍.*Bxc4.*Bxd5/
  ],
  'king-gains-tempo-on-knight':[
    '6R1/p1k2n2/8/p3K3/7P/8/PPP2PP1/8 w - - 1 32',
    '897 e5d4 f7d6 h4h5 a5a4 g8g5 c7d7 f2f4',
    '881 e5d5 f7h6 g8g6 h6f5 h4h5 a5a4 g6g5',
    '894 e5f6 f7d6 f2f3 d6c4 h4h5 c4e3 h5h6',
    '883 f7d6 f2f3 d6c4 h4h5 c4e3 h5h6 e3c2',
    'best',/f7 나이트.*통과폰/
  ],
  'queen-interposes-after-rook-loss':[
    'rn2kb1r/pp5p/2p2pp1/3p1n1Q/B2Pq3/2P1P2P/PP6/RNB1K2R w KQkq - 0 14',
    '-666 h5f5 g6f5 h1g1 e8d8 a4d1 f8h6 e1f1',
    '-755 h5e2 e4h1 e2f1 h1e4 b1d2 e4e3 f1e2',
    2,
    '-746 e4h1 e2f1 h1f1 e1f1 b8d7 e3e4 f5g3',
    'best',/룩.*퀸을 교환/
  ],
  'chase-rook-before-castling':[
    'r1bqk1r1/pp1p3p/5pp1/b7/3QP3/P1p5/2P2PPP/R3K1NR w KQq - 0 15',
    '-526 d4d5 g8g7 g1e2 d7d6 e1c1 e8f8 d1d3',
    '-545 g1h3 d8b6 d4d5 g8g7 e1g1 d7d6 h3f4',
    1,
    '-552 g8g7 h2h4 d7d6 g1e2 d8c7 h4h5 g6g5',
    'excellent',/룩.*캐슬링/
  ],
  'pawn-exchange-before-king':[
    '5r2/2k5/1p6/p3N3/1P4P1/P7/4R2P/6K1 w - - 0 39',
    '768 b4a5 f8a8 g1g2 a8a5 e2e3 b6b5 g4g5',
    '757 g1g2 a5b4 a3b4 c7d6 e5f3 d6d5 g4g5',
    1,
    '731 b6b5 g1g2 f8f4 g4g5 c7d8 g5g6 d8e7',
    'excellent',/폰.*왕/
  ],
  'knight-choice-allows-exchange':[
    'r1bqkb1r/1pp2ppp/4pn2/6B1/p1nPN3/1P6/2P2PPP/R2Q1RK1 b kq - 0 11',
    '-733 c4d6 g5f6 g7f6 e4d6 f8d6 c2c4 d6e7',
    '-717 c4b6 g5f6 g7f6 d4d5 f6f5 e4c3 h8g8',
    1,
    '-717 a1a4 a8a4 e4d6 f8d6 b3a4 d6e7 f1e1',
    'excellent',/교환.*나이트/
  ],
  'collect-before-castling':[
    '1Q1bk2r/p1p3pp/5n2/8/8/3K2P1/PPPP3q/RN6 w k - 2 16',
    '-554 b8a7 e8g8 c2c3 h2g3 d3c2 g3g6 d2d3',
    '-603 c2c3 h2g3 d3c2 g3g6 d2d3 e8g8 b1d2',
    1,
    '-579 e8g8 c2c3 h2g3 d3c2 g3g6 d2d3 f6g4',
    'excellent',/폰.*캐슬링/
  ],
  'same-check-different-piece':[
    'r3k2r/1pp1n2p/p3b3/5pQ1/3q3P/3P4/PP3PP1/2KR1B1R w kq - 0 16',
    '-463 d1e1 h8g8 g5h5 e8d7 h1h3 e7d5 e1e6',
    '-536 f1e2 h7h6 e2h5 e8d7 g5d2 e6a2 h1e1',
    1,
    '-509 h8g8 g5h5 e8d7 g2g4 e6a2 f1h3 d4c5',
    'excellent',/퀸.*비숍/
  ],
  'minor-trade-before-advance':[
    '1r5k/r2bNppp/8/1BR5/1K1P4/1P6/5PPP/3R4 w - - 7 31',
    '805 e7c6 d7c6 c5c6 a7a8 c6c5 h8g8 d4d5',
    '635 d4d5 a7a2 b4c4 a2c2 c4d4 c2c5 d4c5',
    1,
    '661 d7c6 c5c6 g7g6 c6c5 a7a2 d4d5 a2b2',
    'excellent',/룩.*통과폰/
  ],
  'queen-backs-rook-check':[
    '6nr/2pbqkpp/Q4p2/3P4/5B2/2P5/Pr2BPPP/R3K1NR b KQ - 4 17',
    '461 e7c5 f4d2 b2d2 e1d2 g8e7 a6c4 c5a5',
    '481 g8h6 f4c1 b2b6 a6c4 d7b5 c4b4 e7e5',
    '463 e7e4 a6a3 b2b1 a1b1 e4b1 e2d1 b1e4',
    '511 a6c4 b2e2 c4e2 e4g2 e2h5 g2g6 h5g6',
    'best',/룩.*체크/
  ],
  'queen-pressures-pawn':[
    '8/k1p5/pp6/6q1/P7/1P3Q2/1K6/8 w - - 4 43',
    '0 f3f2 g5e5 b2a2 e5c3 f2e2 b6b5 a4b5',
    '-5 f3e2 b6b5 a4b5 a6b5 e2f2 a7b7 b2b1',
    '0 f3c6 g5d2 b2b1 d2d3 b1a2 d3h7 a2a1',
    '-10 g5c5 c6d7 c5e5 b2a2 e5c3 d7d8 b6b5',
    'best',/폰을 동시에 공격.*퀸/
  ],
};

for(const [kind,fixture] of Object.entries(examples)){
  test('evidence and both replay branches agree for '+kind,()=>{
    const x=example(fixture),insight=x.explain();
    assert.equal(insight.grade.key,fixture[5]);
    assert.equal(insight.grade.evidence?.kind,kind);
    assert.match(insight.summary,fixture[6]);
    assert.doesNotMatch(insight.alternativeFact||'',/했어야|뒀어야/);
    for(const which of ['response','alternative']){
      const branch=insight.grade.evidence.branches[which];
      const replay=createInsightLine({...x.ctx,insight},which);
      assert.deepEqual(replay.steps.map(uciMove),branch.pv.slice(0,branch.end));
      const full=createInsightLine({...x.ctx,insight},which,'full');
      assert.deepEqual(full.steps.map(uciMove),branch.pv);
      assert.equal(replay.steps[0].before,which==='response'?x.move.after:x.move.before);
    }
  });
}
test('a missing, illegal or unrelated search must not justify the promotion',()=>{
  const kind='promote-before-checks';
  for(const change of [
    x=>x.after.configKey='other',
    x=>x.before.lines[1].depth--,
    x=>x.after.moveReview.pv[2]='c5c9',
    x=>x.after.lines[0].pv[0]='a1a3',
    x=>x.after.multipvComplete=false,
    x=>x.after.moveReview.fen=x.move.after,
    x=>x.after.moveReview.pv.pop(),
    x=>x.after.moveReview.rankingReview={status:'pending'}
  ]){
    const x=example(examples[kind]);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});
test('the displayed promotion follows the independent reply, even if both searches promote on the same move',()=>{
  const x=example(examples['too-late-in-pawn-race']),insight=x.explain();
  const line=createInsightLine({...x.ctx,insight},'response');
  assert.deepEqual(line.steps.map(m=>m.san),['a7','Kf6','a8=Q']);
  assert.match(insight.summary,/a7 Kf6 a8=Q/);
  assert.equal(line.sourceScore.type,'mate');
});
test('a drawn recapture ends the replay and carries no misleading material deficit',()=>{
  const x=example(examples['liquidate-to-drawn-minor']),insight=x.explain();
  const line=createInsightLine({...x.ctx,insight},'response');
  assert.deepEqual(line.steps.map(m=>m.san),['Nxa3']);
  assert.match(insight.responseFact,/무승부/);
  assert.doesNotMatch([insight.materialFact,insight.riskFact].join(' '),/손해|잃|불리/);
});
