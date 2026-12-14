import test from 'node:test';
import assert from 'node:assert/strict';
import {uciMove} from '../src/chess-core.js';
import {createInsightLine} from '../src/insight.js';
import {sample} from './fixtures/line-review.mjs';

const cases={
  'escape-gains-pawn-tempo':[
    '1r2r3/5kp1/3R1n1p/P4P2/2P5/3K1b2/5P2/8 b - - 0 33',
    '-1118 f3g4 c4c5 g4f5 d3c4 h6h5 a5a6 b8a8 f2f3 h5h4 d6d2 h4h3 d2a2',
    '-1089 f3e4 d3e2 b8b2 e2e1 e4f5 e1f1 e8e2 d6b6 e2f2 f1g1 f2g2 g1h1',
    '-1088 d3e2 b8b2 e2e1 e4f5 e1f1 b2c2 d6b6 f5h3 f1g1',
    '-1096 d3c3 e4f5 d6b6 b8d8 a5a6 h6h5 c4c5 h5h4 b6b2 h4h3 b2a2',
    '-1091 d3d4 e4f5 c4c5 b8b4 d4c3 b4f4 d6b6 f6d5 c3b3 f4f3 b3c4 d5b6',
    '-1127 e4f5 c4c5 b8b4 d4c3 b4f4 c3b3 f4f3 b3b4 e8e4 b4b5 f3b3 b5a6',
    'best',/Bxf5.*통과폰/,16,15,15,16
  ],
  'check-before-rook-attack':[
    '7Q/p2r3p/3bpkp1/4q3/8/2P1p3/PP2KpPP/R6R b - - 1 30',
    '-54 d7g7 a1d1 d6e7 d1d3 e5e4 d3e3',
    '-54 d7g7 a1d1 d6e7 d1d3 e5e4 d3e3',
    '-30 a1d1 f6e7 d1d6 e7d6 h1d1 d6c7 h8d8 c7b7 d8f8 e5h5 e2e3 h5d1',
    '-43 h8d8 f6f5 h1d1 d6c5 d1d4 c5d4 c3d4 e5b5 e2e3 g7f7 d8h4 e6e5',
    '-43 h8d8 f6f5 h1d1 d6c5 d1d4 c5d4 c3d4 e5b5 e2e3 g7f7 d8h4 e6e5',
    '-99 f6f5 h1d1 e5b5 e2f3 b5c6 f3e3 g7d7 g2g4 f5g4 d1d4 g4f5 d8h4',
    'best',/룩.*비숍/,15,16,16,16
  ],
  'knight-checks-delay-capture':[
    '4N3/6pp/5k2/5P2/6K1/3b2P1/8/5r2 b - - 10 49',
    '-705 f6f7 e8d6 f7e7 d6c8 e7d7 c8b6 d7c6 g4h4 d3f5 g3g4 c6b6',
    '-705 f6f7 e8d6 f7e7 d6c8 e7d7 c8b6 d7c6 g4h4 d3f5 g3g4 c6b6',
    '-686 e8d6 f7e7 d6c8 e7f6 g4h3 d3f5 h3g2 f5c8 g2f1 c8f5 f1f2 f5d7',
    '-788 f5f6 d3f5 g4h4 g7f6 g3g4 f7e8 g4g5 e8f7 h4g3 f6g5 g3h2 f5e4',
    '-686 e8d6 f7e7 d6c8 e7f6 g4h3 d3f5 h3g2 f5c8 g2f1 c8f5 f1f2 f5d7',
    '-745 f7e7 d6c8 e7f6 g4h3 d3f5 h3g2 f5c8 g2f1 c8f5 f1f2 f5g4 f2e1',
    'excellent',/Kxf1.*룩/,16,16,16,16
  ],
  'check-after-knight-capture':[
    'r5k1/pp4p1/6N1/5b2/4nP2/6P1/P5KP/3R4 w - - 2 28',
    '216 g6e7 g8h8 e7f5 b7b5 d1d3 a8c8 g2f3 e4c3 d3d7 a7a5 f5g7 b5b4',
    '216 g6e7 g8h8 e7f5 b7b5 d1d3 a8c8 g2f3 e4c3 d3d7 a7a5 f5g7 b5b4',
    '230 g8f8 e7f5 e4f6 d1c1 a8d8 c1c7 d8d2 g2h3 d2d7 c7d7 f6d7 h3g4',
    '238 g8f7 e7f5 e4c3 d1d7 f7e6 d7d3 e6f5 d3c3 a8d8 c3c5 f5g6 a2a4',
    '238 g8f7 e7f5 e4c3 d1d7 f7e6 d7d3 e6f5 d3c3 a8d8 c3c5 f5g6 a2a4',
    '239 e7f5 g7g6 f5d6 e4d6 d1d6 a8c8 g2f3 c8c2 d6d7 f7f6 d7b7 c2a2',
    'good',/비숍.*체크/,16,16,16,16
  ],
  'double-rook-block':[
    '2k5/pp4pp/2p1rp2/3rP3/1N6/6P1/PP2K2P/2R2R2 b - - 3 25',
    '0 e6e5 e2f3 d5d2 f1d1 e5f5 f3e4 f5e5',
    '34 d5e5 e2d1 e6d6 d1c2 e5e2 c2b1 d6d2 c1c2 e2h2 c2d2 h2d2 f1f3',
    '22 e2d1 e6d6 d1c2 e5e2 c2b1 d6d2 c1c2 e2h2 c2d2 h2d2 f1f3 h7h5',
    '15 e2d2 e5e2 d2c3 e6e3 b4d3 e2h2 g3g4 h2g2 f1f4 g2g3 c1d1 e3e5',
    '15 e2d2 e5e2 d2c3 e6e3 b4d3 e2h2 g3g4 h2g2 f1f4 g2g3 c1d1 e3e5',
    '7 e5e2 d2c3 e6e3 b4d3 e2h2 f1h1 h2h1 c1h1 e3g3 h1h7 b7b6 b2b4',
    'good',/Nd3.*폰/,16,16,16,16
  ],
  'king-loop-or-rook-trade':[
    '8/5R2/3k1p2/pppr4/7p/1PKN4/6r1/4R3 w - - 0 44',
    '2 f7f6 d6d7 f6f7 d7c6 d3e5 c6d6 f7f6 d6c7 f6h6 g2g3 c3c2 g3g2',
    '2 f7f6 d6d7 f6f7 d7c6 d3e5 c6d6 f7f6 d6c7 f6h6 g2g3 c3c2 g3g2',
    '0 d6c7 e1e7 d5d7 e7d7 c7d7 f6h6 c5c4 b3c4 b5c4 d3e5 d7e7 h6h7',
    '0 d6d7 f6f7 d7c6 d3e5 c6d6 f7f6 d6c7 f6f7',
    '0 d6d7 f6f7 d7c6 d3e5 c6d6 f7f6 d6c7 f6f7',
    '0 e1e3 g2g3 e3g3 h4g3 f6g6 d5f5 g6g3 d7c7 g3h3 c7c6 h3h6 c6d5',
    'excellent',/체크.*룩/,16,16,16,16
  ],
  'evasion-with-countercheck':[
    '8/3k4/5R2/pppr4/7p/1PKN4/6r1/4R3 w - - 1 45',
    '0 e1e3 g2g3 e3g3 h4g3 f6g6 d5f5 g6g3 d7c7 g3h3 c7c6 h3h6 c6d5',
    '2 d3e5 d7c7 e5f3 g2g3 c3b2 g3g2 b2c1 h4h3 e1e7 d5d7 e7e5 d7d6',
    '0 d7c7 f6c6 c7b7 c6h6 g2g3 c3c2 g3g2',
    '22 d7e7 f6a6 g2g3 c3c2 h4h3 e5g6 e7d8 g6f4 d5f5 a6a8 d8d7 a8a7',
    '22 d7e7 f6a6 g2g3 c3c2 h4h3 e5g6 e7d8 g6f4 d5f5 a6a8 d8d7 a8a7',
    '26 f6a6 g2g3 c3c2 h4h3 e5g6 e7d8 a6a8 d8c7 e1e7 c7b6 a8b8 b6c6',
    'excellent',/룩.*반격/,16,16,16,16
  ],
  'king-chase-rebuffed':[
    '6R1/8/8/8/2r5/1p6/7k/1K3R2 b - - 1 64',
    '540 c4c2 g8h8 h2g2 f1f7 c2e2 h8g8 g2h1 f7f1 h1h2 g8g7 e2d2 f1e1',
    '585 c4c3 f1f6 c3g3 g8h8 h2g1 h8e8 g3h3',
    '575 f1f5 b3b2 f5f2 h2h1 g8h8 h1g1 f2d2 c3g3 d2d1 g1f2 b1b2 f2g2',
    '568 f1f2 h2h1 f2f1 h1h2 f1f4 b3b2 f4f2 h2h1 f2f6 h1h2 f6g6 c3f3',
    '547 b1b2 c3c2 b2b1 c2e2 f1d1 e2a2 d1e1 a2c2 g8g4 c2c5 e1d1 c5c2',
    '535 c3c2 b2b1 c2d2 f1f5 h2h1 g8h8 h1g1 f5g5 g1f1 h8h1 f1f2 h1h4',
    'good',/룩.*체크|룩.*왕/,16,16,16,16
  ],
  'castle-before-queen-checks':[
    '1Q1bk2r/p1p3pp/5n2/8/8/3K2P1/PPPP3q/RN6 w k - 2 16',
    '-554 b8a7 e8g8 c2c3 h2g3 d3c2 g3g6 d2d3 f6d5 b1d2 d8g5 a1g1 g6f5',
    '-554 b8a7 e8g8 c2c3 h2g3 d3c2 g3g6 d2d3 f6d5 b1d2 d8g5 a1g1 g6f5',
    '-579 e8g8 c2c3 h2g3 d3c2 g3g6 d2d3 f6g4 a7d4 d8f6 d4d5 g8h8',
    '-531 h2h3 a7a4 e8f7 a4c4 f7g6 d3c3 h3g3 c4d3 g3d3 c3d3 h7h5 a2a4',
    '-579 e8g8 c2c3 h2g3 d3c2 g3g6 d2d3 f6g4 a7d4 d8f6 d4d5 g8h8',
    '-573 c2c3 h2g3 d3c2 g3g6 d2d3 f6d5 b1d2 d8g5 a1g1 g6f5 d2c4 g5f4',
    'excellent',/캐슬링.*체크/,16,16,16,16
  ],
  'king-guards-promotion':[
    '6r1/p4R1R/8/8/1pP4P/4k1K1/P1r2p2/8 w - - 2 52',
    '-653 g3h3 g8g1 h4h5 f2f1q f7f1 g1f1 h7e7 e3d4 h5h6 f1h1 h3g4 h1h6',
    '-653 g3h3 g8g1 h4h5 f2f1q f7f1 g1f1 h7e7 e3d4 h5h6 f1h1 h3g4 h1h6',
    '-743 c2c1 h3h2 f2f1q f7f1 c1f1 h7e7 e3d3 e7d7 d3c2 d7d5 f1f4 h2h3',
    '-697 c2c3 h7h5 e3e2 h3h2 f2f1n f7f1 e2f1 h5f5 f1e2 f5f4 c3e3 f4f5',
    '-646 e3e2 f7e7 e2f1 h7g7 c2c3 h3g4 g8g7 e7g7 c3c4 g4g3 c4c3 g3h2',
    '-494 f7e7 e2f1 h4h5 c2c3 h3h4 c3c4 h4h3 c4c3 h3h4 c3g3 h5h6 g3g4',
    'excellent',/승격.*룩/,14,16,16,13
  ],
  'queen-counterblock':[
    '8/p2q1p2/k7/8/2K1Q3/2B4P/PP4P1/8 w - - 1 33',
    '744 c4c5 d7b5 c5d4 b5b6 d4d3 b6d6 d3c2 d6c5 c2d1 c5d6 d1e2 d6c5',
    '729 h3h4 f7f5 e4d5 d7a4 c4c5 a4b5 c5d4 b5e8 d4d3 f5f4 h4h5 e8e3',
    '712 d7b5 c4d4 a6b6 d4e3 f7f6 e3f3 b5h5 f3g3 f6f5 e4e6 b6b7 e6d5',
    '769 f7f5 e4d5 d7a4 c4c5 a4b5 c5d4 b5b6 d4e5 b6c7 d5d6 c7d6 e5d6',
    '782 d7a4 c4d3 a4b5 e4c4 f7f5 h4h5 f5f4 c4b5 a6b5 c3d2 b5a4 d2f4',
    '740 c4d3 a4d1 d3e3 d1c1 e3f3 a6b6 e4d4 b6c7 d4c4 c7d8',
    'good',/Qxb5.*Kxb5.*되잡/,14,14,14,15
  ],
  'bishop-trade-opens-queen-file':[
    'r1bqk1nr/ppp2ppp/8/nB1N4/4P3/P7/2P2PPP/R1BQK1NR b KQkq - 1 9',
    '630 c7c6 c1f4 c6b5 d5c7 d8c7 f4c7 a5c6 c7g3 c8e6 f2f3 a8d8 d1c1',
    '675 c8d7 b5d3 g8f6 g1f3 d7c6 d5f6 d8f6 a1b1 e8c8 e1g1 h8e8 f1e1',
    '652 b5d3 d7c6 c1b2 c6d5 e4d5 d8d5 d1f3 d5f3 g1f3 g8e7 e1c1 e8c8',
    '646 b5e2 d7e6 c1b2 g8e7 d5e3 e8g8 g1f3 d8d1 a1d1 a5c6',
    '600 b5d7 d8d7 d5e3 d7d1 e3d1 a5c6 g1e2 e8c8 d1e3 g8e7 c1b2 h7h5',
    '591 d8d7 d5e3 d7c6 d1d2 c6a6 g1e2',
    'good',/비숍.*퀸/,16,16,16,14
  ],
  'castle-before-rook-development':[
    'r2qk2r/1p2bp1p/p1bppp2/8/4P3/2PQ1N2/PP3PPP/RN2R1K1 w kq - 0 13',
    '43 f3d4 d6d5 d4c6 b7c6 b1d2 e8g8 d3h3 g8h8 h3h5 d8b8 a1d1 b8e5',
    '37 c3c4 e8g8 b2b4 g8h8 b1c3 a8c8 a1c1 f8g8 e1d1 d8c7 c3e2 b7b6',
    '28 a8c8 b1d2 e8g8 f3d4 c6d7 d2f1',
    '32 h8g8 b1c3 e8f8 a1d1 d8a5 d3e3 a5c5 e3h6 g8g7',
    '16 e8g8 f3d4 c6d7 b1c3 g8h8 e1e3 f8g8 e3h3 d8a5 c3e2 g8g7 d4c2',
    '42 f3d4 c6d7 b1c3 g8h8 b2b3 d8a5 e1e3 f8g8 a1d1 a5c5 a2a4 g8g7',
    'good',/나이트.*룩/,16,16,16,16
  ],
  'pawn-chase-opens-rook-checks':[
    '8/1R3pk1/1p2rnp1/p2p3p/3P3P/1B3KP1/PP3P2/8 b - - 1 35',
    '10 g7f8 a2a3 f8g8 b3a2 g8g7 a3a4 g7f8 f3g2 f8g7 g2f1 e6e4 b2b4',
    '39 e6d6 f3e2 f6g4 a2a3 d6e6 e2d2 e6d6 f2f3 g4h6 b3c2 d6f6 d2e3',
    '39 f3e2 f6g4 f2f3 d6e6 e2d3 e6e3 d3d2 e3f3 b3d5 f3f6 d2d3 a5a4',
    '26 f3e3 f6g4 e3e2 g4h6 e2d2 g7f8 a2a3 f8g7 b7b8 d6f6 b3d5 f6f2',
    '39 f3e2 f6g4 f2f3 d6e6 e2d3 e6e3 d3d2 e3f3 b3d5 f3f6 d2d3 a5a4',
    '4 f6g4 f2f3 g4h6 b3c2 d6e6 e2f2 e6f6 f2e3 f6e6 e3d2',
    'good',/Bxd5.*반격/,16,16,16,16
  ],
  'bishop-before-king':[
    '3B2k1/3NK1p1/5r1p/8/8/8/8/7R b - - 2 57',
    '475 f6g6 h1a1 g6g2 d8b6 g2e2 e7d6 h6h5 b6d4 e2d2 d6d5 h5h4 d7e5',
    '520 f6f3 d8c7 h6h5 c7e5 g8h7 d7f8 h7g8 f8g6 h5h4 h1h4 f3f7 e7e6',
    '502 d8c7 h6h5 c7e5 g8h7 e7e6 h7h6 e5d6 f3b3 d6e7 b3b7 d7e5 h6h7',
    '469 d8b6 h6h5 b6c7 f3a3 c7e5 a3a4 h1f1 a4g4 e7e6 h5h4 e6f5',
    '486 e7e6 h6h5 d7e5 f3a3 d8e7 a3a4 e7c5 a4a6 c5d6 a6a4 e5c6',
    '479 h6h5 d8c7 h5h4 c7e5 h4h3 h1g1 g8h7 g1g7 h7h6 g7g1 f3e3 e6f7',
    'good',/통과폰/,16,16,16,16
  ],
};

for(const [kind,data] of Object.entries(cases)){
  test('king safety and checking routes: '+kind,()=>{
    const x=sample(data),insight=x.explain();
    assert.equal(insight.grade.key,data[7]);
    assert.equal(insight.grade.evidence?.kind,kind);
    assert.match(insight.summary,data[8]);
    for(const which of ['alternative','response']){
      const branch=insight.grade.evidence.branches[which];
      const core=createInsightLine({...x.ctx,insight},which);
      assert.ok(core.steps.length>=branch.end);
      assert.deepEqual(core.steps.map(uciMove),branch.pv.slice(0,core.steps.length));
      assert.equal(core.steps[0].before,which==='response'?x.move.after:x.move.before);
      const full=createInsightLine({...x.ctx,insight},which,'full');
      assert.deepEqual(full.steps.map(uciMove),branch.pv);
    }
  });
}

test('an escape tempo needs two legal branches and an independent reply',()=>{
  const kind='escape-gains-pawn-tempo';
  for(const change of [
    x=>x.before.lines[0].pv.length=3,
    x=>x.after.moveReview.pv.length=2,
    x=>x.after.moveReview.pv[1]='a8a1',
    x=>x.after.lines[0].pv.length=1,
    x=>x.after.moveReview.depth--,
    x=>x.after.configKey='old',
    x=>x.after.multipvComplete=false,
    x=>x.after.moveReview.fen=x.move.after,
  ]){
    const x=sample(cases[kind]);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});

test('a countercapture must occur in the focused line, including captures on another square',()=>{
  for(const [kind,san] of [
    ['knight-checks-delay-capture','Kxf1'],
    ['queen-counterblock','Kxb5'],
    ['pawn-chase-opens-rook-checks','Bxd5']
  ]){
    const x=sample(cases[kind]),insight=x.explain();
    const line=createInsightLine({...x.ctx,insight},'response');
    const end=insight.grade.evidence.branches.response.end;
    assert.equal(line.steps[end-1].san,san);
    assert.ok(insight.summary.includes(san));
    const truncated=sample(cases[kind]);
    truncated.after.moveReview.pv.length=end;
    for(const root of truncated.before.lines){
      if(root.pv[0]===truncated.after.moveReview.uci)root.pv.length=end;
    }
    assert.ok(!truncated.explain().summary.includes(san));
  }
});
