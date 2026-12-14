import test from 'node:test';
import assert from 'node:assert/strict';
import {uciMove} from '../src/chess-core.js';
import {createInsightLine} from '../src/insight.js';
import {sample} from './fixtures/line-review.mjs';

const cases={
  'check-then-attack-rook':[
    'Q7/p2rk2p/3bprp1/4q3/4N3/2P1pp2/PP4PP/R3K2R w KQ - 0 28',
    '-187 g2f3 f6f8 a8c6 d6c7 e1e2 e5f5 c6c5 f5c5 e4c5 d7d2 e2e3 c7f4',
    '-265 e4f6 f3f2 e1e2 e5b5 e2e3 d6c5 e3f4 e7f6 f4g4 f6g7 a8e4 h7h5',
    '-761 e5g3 e1d1 g3g2 f6g8 e7f7 d1c1 d6f4 a2a3 g2h1 c1c2 h1a1 g8h6',
    '-295 f3f2 e1e2 e5b5 e2e3 d6c5 e3f4 e7f6 a8h8 f6e7 h8g7 e7e8 g7g8',
    '',
    '-348 e1e2 e5b5 e2e3 d6c5 e3f4 e7f6 a8h8 f6e7 h8g7 e7d8 g7f6 d8c7',
    'miss',/Qg3.*Qxg2.*Qxh1/,15
  ],
  'win-pawn-remove-fork':[
    'r1bqkb1r/ppp2ppp/2n1pn2/3p4/3PP3/2NB4/PPP2PPP/R1BQK1NR w KQkq - 2 5',
    '55 g1f3 c6b4 e4e5 f6d7 c1g5 f8e7 g5e7 d8e7 h2h4 e8g8 a2a3 b4d3',
    '-30 c1f4 c6d4 g1f3 d5e4 c3e4 f6d5 f4d2 d5b4 d2b4 f8b4 c2c3 d4f3',
    '-37 d5e4 c3e4 d8d4 g1f3 d4d8 f3e5 f6e4 d3e4 d8d1 a1d1 c6e5 f4e5',
    '-32 c6d4 g1f3 d5e4 c3e4 d4c6 d1e2 f6e4 e2e4 f8d6 e1c1 c8d7 f4g5',
    '396 f8d6 e4e5 d6b4 e5f6 d8f6 f4c7 c6d4 c7g3 c8d7 a2a3 b4a5 e1f1',
    '421 e4e5 c6d4 e5d6 c7d6 g1e2 d4e2 d1e2 h7h6 f4g3 e8g8',
    'miss',/dxe4.*Qxd4.*비숍과 나이트/,16
  ],
  'bishop-chased-twice':[
    'rnbqk1nr/pppp2pp/5p2/4p3/1bB1P3/3P4/PPP2PPP/RNBQK1NR w KQkq - 1 4',
    '175 c2c3 b4a5 d3d4 d7d6 g1e2 c7c6 e1g1 g8e7 c4b3 d6d5 d4e5 f6e5',
    '79 c1d2 b4d2 d1d2 b8c6 f2f4 d7d6 b1c3 g8e7 a2a3 c8g4 h2h3 g4h5',
    '112 b4d2 d1d2 g8e7 b1c3 b8c6 a2a4 d7d6 g1e2 c8g4 f2f3 g4d7 f3f4',
    '113 b8c6 d2b4 c6b4 b1c3 g8e7 a2a3 b4c6 g1e2 d7d6 d3d4 a7a6 d1d2',
    '193 c7c5 c2c3 b4a5 b2b4 a5b6 a2a4 c5b4 c3b4 a7a5 b4b5 d7d5 e4d5',
    '179 c2c3 b4a5 b2b4 c5b4 c3b4 a5b6 a2a4 g8e7 b1c3 b8c6 a4a5 b6c7',
    'mistake',/c3.*b4.*비숍.*Bxd2/,16
  ],
  'chase-bishop-before-escape':[
    'r3kbnr/pp3p1p/2p1p1p1/2B4b/B3P3/1PN2P2/P1P3PP/R2K2NR b kq - 0 11',
    '-104 f8c5 g2g4 e8c8',
    '-104 f8c5 g2g4 e8c8',
    '-125 g2g4 e8c8 d1e1 h5g4 f3g4 b7b5 c3b5 c6b5',
    '-168 a2a3 e8c8 d1e1 g6g5 b3b4 c5b6 a4b3 g5g4 f3g4 h5g4',
    '-243 g1e2 g6g5 a2a3 g5g4 f3f4 e8c8 d1e1 a7a5 b3b4 a5b4',
    '-260 g6g5 a2a3 a7a5 b3b4 e8c8 d1e1 a5b4 a3b4 c5b4 a1b1 b4a5',
    'miss',/g4.*비숍.*g5.*g6/,16
  ],
  'develop-with-tempo-instead-of-check':[
    'r1b1kbnr/pppp1ppp/8/3Qq3/8/2N5/PPP1PPPP/R1B1KB1R b KQkq - 1 6',
    '28 e5d5 c3d5 f8d6',
    '111 e5f6 c1g5 f6e6',
    '120 c1g5 f6e6 e1c1 e6d5 c3d5 f8d6 e2e4 c7c6',
    '104 e2e4 c7c6 d5d3 f8b4 c1d2 g8e7 e1c1 e7g6 d3e3 d7d6',
    '61 d5e4 f6e6 e4d4 e6d6 d4d2 d6d2 c1d2 d7d6 e2e4 c8d7',
    '60 f6e7 e4f3 g8f6 c1g5 c7c6 e2e4 h7h6 g5e3 g7g6 e4e5 e7e5',
    'miss',/Bg5.*퀸.*캐슬링/,15
  ],
  'allow-pawn-fork-on-queen':[
    '3rk1nr/pp4pp/2n1p3/qbbpBp2/5P2/2P1P3/PP1Q2PP/RN2KBNR w KQk - 1 11',
    '445 e5g7 b5f1 e1f1',
    '-112 f1e2 c6e5 b2b4',
    '-108 c6e5 b2b4 a5a4 e2b5 a4b5 f4e5 c5b6 b1a3',
    '-4 c5f8 b2b4 a5b6 a2a4 c6e5 e2b5 e5d7 b5d7 d8d7 g1f3',
    '420 g8h6 b2b4 c6e5 f4e5 a5a4 b4c5 b5e2 d2e2 d8c8 g1f3',
    '378 b2b4 c6e5 b4a5 e5c4 g1f3 c5e3 d2d3 h6g4 h2h3 e3f2 e1f1',
    'blunder',/b4.*퀸.*비숍.*bxa5/,16
  ],
  'countercheck-hits-two-rooks':[
    'Q7/p2rk2p/3bprp1/4q3/4Np2/2P1p3/PP4PP/R3K2R b KQ - 4 27',
    '-349 f6f8 a8c6 d6c7',
    '-207 f4f3 g2f3 f6f8',
    '-187 g2f3 f6f8 a8c6 d6c7 e1e2 e5f5 c6c5 f5c5',
    '-265 e4f6 f3f2 e1e2 e5b5 e2e3 d6c5 e3f4 e7f6 f4g4 f6g7',
    null,
    '-761 e5g3 e1d1 g3g2 f6g8 e7f7 d1c1 d6f4 a2a3 g2h1 c1c2 h1a1',
    'blunder',/Qxh1.*Qxa1.*두 룩/,16
  ],
  'rook-fork-before-file-loss':[
    '2kr4/ppp4p/8/3p1pP1/3P1q1P/6P1/PP6/R5K1 w - - 0 28',
    '0 g3f4 d8e8 g1f2',
    '0 g3f4 d8e8 g1f2',
    '4 d8e8 g1f2 e8e4 f2g3 e4e3 g3g2 e3e4 g2f3',
    '299 c7c5 a1e1 c5d4 e1e5 d8d6 e5f5 c8d7 g1f2 d7e6 f5e5',
    '358 b7b5 a1e1 c7c5 d4c5 d5d4 g1f2 d4d3 f2e3 d3d2 e1d1',
    '354 a1e1 c7c5 d4c5 c8d7 b2b4 d5d4 g1f2 d7c6 f2e2 d4d3 e2d2',
    'miss',/Re4.*동시에 공격/,16
  ],
  'rook-fork-of-passer':[
    '3r4/8/8/p2nR1PP/3k1P2/5K2/8/8 b - - 0 39',
    '175 d8f8 e5e4 d4c5',
    '286 a5a4 e5e4 d4c5',
    '273 e5e4 d4c5 e4a4 d5e7 f4f5 d8d1 f5f6 e7c6',
    '61 h5h6 a4a3 g5g6 a3a2 e5e4 d4c3 e4a4 d5e7 a4a2 e7g6',
    '45 g5g6 a4a3 h5h6 a3a2 e5e1 d4c4 e1a1 c4b3 a1a2 b3a2',
    '48 a4a3 e5e1 d4c3 f3g4 c3d2 e1a1 d5e3 g4h4 e3f5 h4g5',
    'miss',/Re4.*Rxa4/,15
  ],
  'castle-and-countercheck':[
    'r3k1r1/pp5Q/3pbp2/2p1p1p1/3PPP2/1P2qN2/P1R3PP/3K3R w q - 6 21',
    '177 h7b7 a8d8 f4f5',
    '89 f4e5 e8c8 h1e1',
    '92 e8c8 h1e1 e3d3 c2d2 d3c3 e5d6 d8d7 h7h5',
    '215 d6e5 h7b7 a8c8 h1e1 e3d3 c2d2 d3c3 b7a6 e6g4 d4e5',
    '250 f6e5 h1e1 e3f4 h7b7 a8c8 d4c5 d6c5 c2d2 c5c4 d2d6',
    '264 h1e1 e3f4 h7b7 a8c8 d4e5 d6e5 c2d2 c5c4 b3c4 c8c4 b7b5',
    'miss',/캐슬링.*체크.*Qxb7/,16
  ],
  'capture-knight-pin-queen':[
    '5rk1/4b1pp/2p2n2/8/2KQ4/2N3q1/PPPP4/R7 w - - 2 20',
    '-621 b2b4 f8d8 d4e3',
    '-844 c3e4 f6e4 d4e4',
    '-876 f6e4 d4e4 f8f4 a1e1 g3g4 e4f4 g4f4 d2d4',
    '-834 g3b8 e4c3 b8b4 c4d3 f8d8 c3e2 b4b5 c2c4 b5f5 d3c3',
    '32 c6c5 d4f6 e7f6 e4g3 f6b2 a1e1 b2a3 c2c3 f8b8 e1e5',
    '39 d4f6 e7f6 e4g3 f6b2 a1f1 b2a3 c2c3 f8a8 c4b3 g7g6 g3e4',
    'miss',/Rf4.*핀/,16
  ],
  'queen-for-rook-instead-of-exchange':[
    '5rk1/4b1pp/2p2n2/8/2KQN3/6q1/PPPP4/R7 b - - 3 20',
    '-876 f6e4 d4e4 f8f4',
    '32 c6c5 d4f6 e7f6',
    '39 d4f6 e7f6 e4g3 f6b2 a1f1 b2a3 c2c3 f8a8',
    '-285 e4g3 c5d4 g3f5 f8c8 c4d3 e7f8 a2a4 f6d5 f5d4 d5b4',
    '-705 e4c5 f8d8 d4d8 e7d8 a2a4 g3g6 c2c3 h7h5 a4a5 g6f7',
    '-742 e7c5 d4c5 g3g4 d2d4 f8c8 b2b4 c8c5 b4c5 g4f5 c5c6 f5d5',
    'blunder',/퀸을 룩과.*두|퀸을 룩과.*상대 퀸/,16
  ],
  'defend-and-drive-back-knight':[
    'rnbqkbnr/p1p1pppp/8/1p6/2pPP3/8/PP3PPP/RNBQKBNR w KQkq - 0 4',
    '34 a2a4 c7c6 a4b5',
    '11 b1c3 a7a6 g1f3',
    '14 a7a6 a2a4 b5b4 c3e2 b8c6 g1f3 c6a5 e2g3',
    '23 c7c6 a2a4 b5b4 c3a2 g8f6 e4e5 f6d5 f1c4 e7e6 g1f3',
    '73 c8d7 a2a4 c7c6 g1f3 e7e6 f1e2 b5b4 c3b1 g8f6 e4e5',
    '71 g1f3 e7e6 a2a4 b5b4 c3e2 b8c6 e2g3 c6a5 f3e5 c7c5 f1c4',
    'miss',/a6.*b5.*나이트/,16
  ],
  'escape-away-from-passer':[
    '6r1/p3R2R/8/8/1pP4P/5k1K/P1r2p2/8 w - - 6 54',
    '#1 h7f7',
    '-540 e7f7 f3e2 f7e7',
    '-665 f3e2 f7e7 e2f1 h4h5 c2c3 h3h4 c3c4 h4h3',
    '-299 f3e3 f7f6 g8g1 h7f7 c2a2 f6f3 e3d4 h4h5 a2e2 f3f2',
    '-273 f3e4 h7h6 g8g1 h6f6 c2a2 f6f2 g1h1 h3g3 a2f2 f7f2',
    '-286 h7h6 c2a2 h6d6 a2c2 f7e7 e4f5 e7f7 f5e5 d6d5 e5e6 d5f5',
    'inaccuracy',/통과폰.*승격 칸/,16
  ],
  'trade-passer-instead-of-checks':[
    '6r1/p4R2/7P/5R2/1pP1k3/7K/r4p2/8 b - - 0 58',
    '-414 a2a6 f5f4 e4d3',
    '0 g8h8 f5f4 e4d3',
    '0 f5f4 e4d3 f4f3 d3c4 f3f4 c4b5 f4f5 b5c6',
    '-310 f5h5 b4b3 h5d5 h8h6 h3g4 h6g6 g4h3 g6g7 f7f8 f2f1q',
    '-721 h6h7 h8h7 f7h7 e4f5 h3g2 b4b3 h7h5 f5e4 h5h4 e4d3',
    '-691 h8h7 f7h7 e4f5 h3g3 f5e4 h7f7 b4b3 f7f8 e4e5 c4c5 e5d5',
    'mistake',/통과폰.*균형/,16
  ],
  'promote-with-tempo':[
    '7r/pR5P/8/5R2/2P1k3/7K/rp3p2/8 w - - 0 61',
    '-533 h3g4 h8h7 f5f4',
    '-1431 f5f7 h8h7 h3g4',
    '-769 h8h7 f7h7 f2f1q h3g3 f1e1 g3h3',
    '-594 a2a1 b7e7 e4d3 f7f3 d3c4 f3f4 c4d5 e7g7 b2b1q g7g5',
    '-359 e4e3 h3g3 h8h7 b7b3 e3d4 f7h7 f2f1q h7h4 d4c5 b3b5',
    '-406 h3g4 h8h7 b7e7 e3d3 f7f3 d3c4 f3f4 c4d3 f4f3 d3d2 f3f2',
    'inaccuracy',/승격.*체크/,14
  ],
  'pass-up-en-passant-check':[
    '2b1k2r/5ppp/3p4/rpp5/p4N2/K2P4/PP2BPPP/2RR4 w k - 0 21',
    '233 f4d5 e8d8 d3d4',
    '68 b2b4 a4b3 a3b3',
    '59 a4b3 a3b3 g7g5 f4h5 c8e6 b3c3 e8e7 c1c2',
    '535 a5a7 d3d4 c5c4 f4d5 e8d8 e2f3 c8e6',
    null,
    '546 b4c5 b5b4 a3b2 c8e6 d3d4 e8e7 c5c6 a4a3 b2a1 e6a2 d1d3',
    'blunder',/앙파상.*Kxb3/,16
  ],
  'create-passer-by-exchanging':[
    '5rk1/R1pb1p1p/1r1p1np1/1P1Pq3/2PpP3/N4P2/6PP/3QKB1R b K - 0 17',
    '172 f6e4 f3e4 e5e4',
    '201 c7c6 d5c6 d7c6',
    '197 d5c6 d7c6 b5c6 b6b2 f1e2 b2a2 d1b3 a2a1',
    '136 d1d2 d4d3 f1d3 c6d5 e1g1 b6b8 f1e1 b8a8 b5b6 a8a7',
    '-11 d1b1 c6d5 c4d5 e5f4 b1c2 f6e4 f3e4 f8c8 f1c4 d7b5',
    '-14 c6d5 c4d5 f8c8 f1c4 d7b5 c4b5 f6g4 f3g4 e5f4 b1d3 c8c1',
    'miss',/통과폰이 생깁니다/,15
  ],
  'pin-before-pawn-break':[
    'r1b1kb1r/pppp1ppp/5n2/4q3/4P3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 7',
    '76 f2f4 e5e6 f1d3',
    '-13 d1f3 f8b4 c1d2',
    '-15 f8b4 c1d2 d7d5 f3g3 e5g3 h2g3 d5e4 c3e4',
    '102 d7d6 c1f4 e5c5 h2h3 c8e6 e1c1 f8e7 c1b1 e8c8 f4e3',
    '93 d7d5 c1f4 d5e4 f3g3 e5f5 f4c7 f8e7 g3g7 h8g8 g7h6',
    '70 c1f4 d5e4 f4e5 e4f3 c3b5 f8d6 b5d6 c7d6 e5d6 c8g4 e1c1',
    'miss',/나이트를 왕 앞에/,16
  ],
  'lose-exchange-without-countercapture':[
    'r4rk1/pB3ppp/3p1n2/2q5/6b1/2N2Q2/PPP2PPP/2KRR3 w - - 1 15',
    '195 f3e3 c5e3 e1e3',
    '44 f3d3 g4d1 b7a8',
    '41 g4d1 b7a8 d1c2 c1c2 f8a8 f2f3 c5h5 h2h3',
    '184 a8b8 b7f3 c5f2 d3e3 f2e3 e1e3 g4f3 g2f3 b8b6 d1d4',
    '676 g4e6 b7a8 f8a8 d3d6 c5d6 d1d6 a8c8 d6d4 h7h6 f2f3',
    '661 b7a8 f8a8 d3d6 c5d6 d1d6 e6a2 c3a2 g8f8 a2c3 a8c8 d6d4',
    'blunder',/룩을 내주고/,15
  ],
  'checks-pick-up-queen':[
    '7N/ppkq4/7Q/8/1P1rpP2/P7/6PP/4K2R b K - 0 28',
    '-422 d4d1 e1f2 e4e3',
    '369 e4e3 h6h5 d4d5',
    '356 h6h5 d4f4 h5e5 c7c8 e5e3 f4f6 e3c5 c8d8',
    '0 e1g1 d4d1 h6h5 d1f1 g1f1 d7d3 h5e2 d3b1 e2e1 b1d3',
    '-881 h6h3 d4d1 e1e2 d7d3 e2f3 e3e2 f3g4 d3h3 g4h3 d1h1',
    '-892 d4d1 e1e2 d7d3 e2f3 e3e2 f3g4 d3h3 g4h3 d1h1 h8f7 e2e1q',
    'blunder',/퀸을 되잡아도.*룩/,16
  ],
};
for(const [kind,data] of Object.entries(cases)){
  test('separate opportunity and loss: '+kind,()=>{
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

test('a proven opportunity survives a revised assessment of the previous move',()=>{
  for(const kind of ['check-then-attack-rook','win-pawn-remove-fork','bishop-chased-twice']){
    const x=sample(cases[kind]),expected=x.grade();
    for(const previousGrade of [{key:'miss'},{key:'mistake'},{key:'blunder'},{key:'inaccuracy'}]){
      x.ctx.previousGrade=previousGrade;
      const result=x.explain();
      assert.equal(result.grade.key,expected.key,kind);
      assert.equal(result.grade.evidence?.kind,kind);
      assert.equal(result.summary,expected.reason);
    }
  }
});

test('the bishop chase must belong to this game and both searches must support the escape',()=>{
  const kind='chase-bishop-before-escape';
  for(const change of [
    x=>x.before.moveReview.pv[1]='a2a3',
    x=>x.after.moveReview.configKey='old',
    x=>x.after.configKey='other',
    x=>x.before.moveReview.fen=x.move.before,
    x=>x.before.moveReview.pv[0]='a2a5',
    x=>x.after.lines[0].pv[0]='g6g4',
    x=>x.after.multipvComplete=false,
    x=>x.before.lines[0].pv.length=4,
    x=>x.after.moveReview.depth--,
    x=>x.previous.configKey='different',
    x=>x.ctx.moves[0]={...x.ctx.previousMove,after:x.move.after}
  ]){
    const x=sample(cases[kind]);
    assert.equal(x.grade().evidence?.kind,kind);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});
test('changing the last move changes whether en passant can be used',()=>{
  const kind='pass-up-en-passant-check',x=sample(cases[kind]);
  const insight=x.explain();
  assert.equal(createInsightLine({...x.ctx,insight},'alternative').steps[0].flags.includes('e'),true);
  x.before.moveReview.fen=x.move.before;
  assert.notEqual(x.grade().evidence?.kind,kind);
});
test('a shorter branch cannot predict a rook capture it does not contain',()=>{
  const kind='countercheck-hits-two-rooks',x=sample(cases[kind]);
  assert.equal(x.grade().evidence?.kind,kind);
  x.after.lines[0].pv.length=9;
  assert.notEqual(x.grade().evidence?.kind,kind);
});
