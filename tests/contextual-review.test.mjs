import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess, classifyMove, contextualReviewPlan, gameAt, needsContextualReview, parseGame, uciMove } from '../src/chess-core.js';
import { createInsightLine, describeMove, explainMove, insightIdentity, refineInsight } from '../src/insight.js';
import { reviewMove } from '../src/review.js';

const cp = value => ({type:'cp',value});
function line(fen, san, value, multipv=1, depth=16) {
  const board = new Chess(fen);
  return {depth,multipv,score:cp(value),pv:san.split(' ').map(step=>uciMove(board.move(step,{strict:true})))};
}

function fixture(fen,san,bestOptions,playedOption) {
  const number=fen.split(' ')[5]+(fen.split(' ')[1]==='w'?'.':'...');
  const game=parseGame(`[SetUp "1"]\n[FEN "${fen}"]\n\n${number} ${san} *`);
  const move=game.moves[0];
  assert.equal(move.san,san);
  const lines=bestOptions.map(([pv,value],index)=>line(fen,pv,value,index+1));
  const actual=line(fen,...playedOption);
  const before={configKey:'context-test',searchMode:'depth',multipvComplete:true,
    depth:16,score:lines[0].score,bestmove:lines[0].pv[0],lines};
  const response=actual.pv.slice(1);
  const after={...before,score:actual.score,bestmove:response[0],lines:[{...actual,pv:response}],
    moveReview:{version:1,configKey:before.configKey,fen,uci:uciMove(move),beforeScore:before.score,beforeDepth:before.depth,
      beforeBestmove:before.bestmove,score:actual.score,depth:actual.depth,pv:actual.pv,source:before.bestmove===uciMove(move)?'best':'candidate'}};
  return {game,index:1,move,before,after,moves:game.moves,moveIndex:0};
}

function bindOffer(ctx,choices=[],pv='',value=0) {
  const {before,after,move}=ctx;
  const source=pv?line(move.after,pv,value,1,15):null;
  after.moveReview.sacrificeReview={version:1,status:source?'verified':'not-eligible',fen:move.after,
    rootFen:move.before,uci:uciMove(move),configKey:before.configKey,requestedDepth:15,restrictedMoves:choices,
    branches:source?[{...source,capture:source.pv[0],status:'verified',multipvComplete:true,verified:true,source:'search',bestResponse:false}]:[]};
  return ctx;
}

test('a near-equal quiet bishop offer needs a fully forced check sequence after acceptance',()=>{
  const played=['Bf1 Rd2 Bxc4 Rxb2+ Kxb2 bxc4',-4];
  const ctx=bindOffer(fixture('3r3r/1R3p1p/6p1/1p6/2q5/5PPB/1Q5P/1K1k4 w - - 4 36','Bf1',
    [played,['Qa3 Qc2+ Ka1 Rd3',-594]],played));
  independentLine(ctx,'Rd2 Bxc4 Rxb2+ Kxb2 bxc4',0);
  const result=assertExplanation(ctx,'brilliant','acceptance-forces-mate');
  assert.match(result.summary,/Qxf1.*Qc2\+ Ke1 Re7\+ Qe2 Qxe2#/);
  const board=new Chess(ctx.move.after);
  for(const step of result.sacrifice.moves) {
    if(board.isCheck())assert.deepEqual(board.moves(),[step.san]);
    board.move(uciMove(step));
  }
  assert.ok(board.isCheckmate());
  assert.equal(result.response.moves[0].san,'Rd2');
  assert.equal(result.sacrifice.score,undefined);
  ctx.after.depth--;
  assert.equal(createInsightLine({...ctx,insight:result},'sacrifice'),null);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'brilliant');
});

test('a vacated promotion square still has to survive checking defenses when no child line accepts',()=>{
  const ctx=bindOffer(fixture('3R4/p6R/7P/1rp2p1k/1p6/1P6/PB3r1P/7K w - - 2 38','Rf7',
    [['Rg7 Rf1+ Kg2 Rd1',1046],['Rxa7 Kxh6 Be5 Rxh2+',774]],['Rf7 Kxh6 Be5 Rb6 Rh8+',691]));
  ctx.after.moveReview.source='search';
  independentLine(ctx,'Rb6 h7 Rh6 h8=Q Rxh8 Rxh8+',870);
  ctx.after.lines.push(line(ctx.move.after,'Kxh6 Be5 Rb6 Rh8+',901,2));
  const result=assertExplanation(ctx,'brilliant','promotion-after-checks');
  const example=createInsightLine({...ctx,insight:result},'sacrifice');
  assert.equal(example.steps[0].san,'Rxb2');
  assert.equal(example.steps.at(-1).promotion,'q');
  assert.ok(example.steps.some(s=>s.san==='Rb1+'));
  assert.equal(example.results.size,0);
  const board=new Chess(ctx.move.after);
  board.move('Rxb2');board.move('h7');
  assert.equal(board.moves().length,22);
  assert.deepEqual(board.moves().filter(m=>m.endsWith('+')).sort(),['Rb1+','Rxh2+']);
  ctx.after.lines.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'brilliant');
  assert.equal(createInsightLine({...ctx,insight:result},'sacrifice'),null);
});

test('delaying an open-file entry to attack a pawn explains the tempo and its defense',()=>{
  const old='2kr4/p1p4p/8/1p1p1pP1/1P1P1P1P/8/P7/R5K1 b - - 0 29';
  const ctx=withPriorLine(fixture(new Chess(old).move('c6').after,'Rc1',
    [['Re1 Kd7 Re5 a5',308],['h5 Kd7 a4 a5',256]],['Rc1 Kd7 Re1 Ra8',124]),
    old,'c6',['Re8 h5 Re4',61],['c6 Re1 Kd7 Re5',320]);
  ctx.after.moveReview.source='search';
  independentLine(ctx,'Kd7 Re1 a5 a3',151);
  const insight=assertExplanation(ctx,'good','rook-attack-before-transfer');
  assert.match(insight.summary,/c6 폰.*Kd7.*Re1.*Re5/);
  independentLine(ctx,'Kd7 a3',151);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'rook-attack-before-transfer');
});

test('a queen promotion after giving up the queen is shown through the return check',()=>{
  const ctx=fixture('3Q4/p6p/5p2/p3k1p1/8/P1N5/2p1KPPP/1q5r b - - 7 34','Qb3',
    [['Qe1+ Kd3 Qd1+ Nxd1 cxd1=Q+ Kc4',-1513],['Re1+ Kf3 Qb7+ Kg3 c1=Q',-1438]],
    ['Qb3 f4+ gxf4 Qe7+ Kf5 Qxh7+',-490]);
  ctx.after.moveReview.source='search';
  independentLine(ctx,'f4+ gxf4 Qe7+ Kf5',-614);
  const result=assertExplanation(ctx,'good','keeps-promotion-threat');
  assert.match(result.summary,/f4\+.*Qe1\+.*Qd1\+.*cxd1=Q\+/);
  assert.ok(result.alternative.focus.length>=5);
  ctx.after.configKey='stale';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'keeps-promotion-threat');
});

test('a checking fork after accepting the rook is a local certificate without a made-up engine score',()=>{
  const ctx=bindOffer(fixture('r3k3/p6p/1p3p2/b4Rp1/4p3/P3Q1N1/2p1KPPP/1q5R w - - 0 27','Rxa5',
    [['Qxe4+ Kf7 Rxb1 Re8',669],['Rc1 Bc3 Qxe4+ Kf7',577]],['Rxa5 Kf7 Rd5 Qa2 Rd7+',453]));
  ctx.after.moveReview.source='search';
  independentLine(ctx,'Kf7 Rd5 Qa2 Rd7+',483);
  const explanation=assertExplanation(ctx,'brilliant','offer-with-proven-fork');
  assert.match(explanation.summary,/bxa5.*Qxe4\+.*a8.*룩/);
  const p=new Chess(ctx.move.after);p.move('bxa5');p.move('Qxe4+');
  assert.equal(p.moves().length,4);
  for(const defense of p.moves()) {
    p.move(defense);assert.ok(p.moves().some(s=>s.startsWith('Qxa8')));p.undo();
  }
  const playback=createInsightLine({...ctx,insight:explanation},'sacrifice','full');
  assert.equal(playback.steps.length,4);
  assert.equal(playback.results.size,0);
  assert.equal(playback.sourceDepth,undefined);
  assert.equal(playback.sourceScore,undefined);
  ctx.after.moveReview.sacrificeReview.status='unverified';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'brilliant');
  assert.equal(createInsightLine({...ctx,insight:explanation},'sacrifice'),null);
});

test('vacating the promotion path uses the independent acceptance through the new queen recapture',()=>{
  const ctx=bindOffer(fixture('3R4/p6R/7P/1rp2p1k/1p6/1P6/PB3r1P/7K w - - 2 38','Rf7',
    [['Rg7 Rf1+ Kg2 Rd1',1046],['Rxa7 Kxh6 Be5 Rxh2+',774]],['Rf7 Kxh6 Be5 Rb6 Rh8+',691]));
  ctx.after.moveReview.source='search';
  const main=line(ctx.move.after,'Kxh6 Be5 Rb6 Rh8+',765,1,14);
  const other=line(ctx.move.after,'Rxb2 h7 Kg6 h8=Q Kxf7 Qxb2 Rb6',825,2,14);
  Object.assign(ctx.after,{depth:14,score:main.score,lines:[main,other]});
  const result=assertExplanation(ctx,'brilliant','offer-clears-promotion');
  assert.match(result.summary,/Rxb2.*h7.*h8=Q.*b2의 룩/);
  assert.equal(result.sacrifice.score.value,825);
  assert.ok(result.sacrifice.focus.length>=6);
  assert.equal(result.response.moves[0].san,'Kxh6');
  for(const bad of [{depth:13},{score:cp(-100)},{pv:other.pv.slice(0,5)}]) {
    ctx.after.lines[1]={...other,...bad};
    assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'brilliant');
    assert.equal(createInsightLine({...ctx,insight:result},'sacrifice'),null);
  }
});

test('withdrawing the king guard needs a real transposition and a verified payoff',()=>{
  const played=['O-O Nc6 Bxd6+ Kg8 Rfd1',712];
  const ctx=bindOffer(fixture('rnb2k2/pp4p1/3p2B1/b2NpP2/7r/B7/P2N1PPP/R3K2R w KQ - 0 16','O-O',
    [played,['Bxd6+ Kg8 O-O Nc6 Rad1',692]],played),['a5d2'],'Bxd2 Rad1 Ba5 Bxd6+ Kg8 Ne7+ Kh8 Nxc8 Nc6',730);
  const result=assertExplanation(ctx,'brilliant','withdraw-guard-with-counterplay');
  assert.match(result.summary,/킹.*d2 나이트.*Rad1.*Nxc8/);
  assert.equal(result.sacrifice.moves[7].san,'Nxc8');
  assert.equal(result.response.moves[2].after.split(' ').slice(0,4).join(' '),
    result.alternative.moves[3].after.split(' ').slice(0,4).join(' '));
  const pv=ctx.after.moveReview.sacrificeReview.branches[0].pv;
  ctx.after.moveReview.sacrificeReview.branches[0].pv=pv.slice(0,7);
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
  ctx.after.moveReview.sacrificeReview.branches[0].pv=pv;
  ctx.before.lines[1].pv.pop();ctx.before.lines[1].pv.pop();
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('checking with a discovered attack wins the unguarded queen immediately',()=>{
  const played=['Rd8+ Rxd8 Qxc3 Kg8',534];
  const ctx=bindOffer(fixture('2r4k/5prp/2b1P3/4Qp2/1PpR1P2/2q5/P4K1P/4R3 w - - 2 33','Rd8+',
    [played,['Re3 Qc2+ Re2 Qb1',-269]],played),['c8d8'],'Rxd8 Qxc3 Kg8',574);
  const result=assertExplanation(ctx,'great','discovered-gain-with-check');
  assert.match(result.summary,/d4.*e5.*c3.*Rxd8.*Qxc3/);
  assert.equal(result.sacrifice,null);
  assert.equal(result.response.moves[1].captured,'q');
});

test('reducing an existing loss is a defense even with a good continuation after acceptance',()=>{
  const ctx=bindOffer(fixture('5bnr/Npk2ppp/8/2pr1b2/5B2/1B1q1N2/P4PPP/4K2R b - - 2 18','Rd6',
    [['Bd6 Bxd6+ Rxd6 Rg1',-2128],['Kb6 Bxd5 Qxd5 Nh4',-1486]],['Rd6 Nd2 Qa6 h3',-1259]),
    ['f4d6'],'Bxd6+ Bxd6 h4 Qe4+',-1289);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'excellent','limits-existing-loss');
  assert.match(result.summary,/체크를 막.*Bxd6\+.*5점.*2점/);
  assert.equal(result.sacrifice.moves[1].captured,'b');
});

test('a pawn fork after the exchange sacrifice is explained even without immediate material recovery',()=>{
  const played=['Rxf3 gxf3 d4 Qh4 Bf5 Bh6 Bf6',-9];
  const ctx=fixture('r1bq2k1/pp2p1bp/1nn2rp1/3p4/8/2N1BNQ1/PPP2PPP/2KR1B1R b - - 1 13','Rxf3',
    [played,['Bf5 Bxb6 Qxb6 Nxd5',7]],played);
  const result=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.equal(result.grade.key,'brilliant');
  assert.match(result.summary,/d4.*동시에 공격/);
  assert.match(result.summary,/c3의 나이트/);
  assert.match(result.summary,/e3의 비숍/);
  assert.ok(result.response.focus.length>=2);
});

test('blocking a check with a pawn can gain development even after both queens leave',()=>{
  const played=['c6 Bc4 f6 Nh3 e5 Ke2',43];
  const ctx=independentLine(fixture('rn2kbnr/ppp1pppp/8/1B5b/4P3/5P2/PPP3PP/RNBK2NR b kq - 2 6','c6',
    [['Nd7 Ne2 e5 Ng3 Bg6',18],played],played),'Bc4 Nd7 Be3 e5 Nd2',47);
  const e=assertExplanation(ctx,'excellent','interpose-with-tempo');
  assert.match(e.summary,/체크를 막으면서 b5.*Bc4.*Nd7/);
  assert.deepEqual(e.response.moves.slice(0,2).map(m=>m.san),['Bc4','Nd7']);
  ctx.after.lines[0].pv[1]='a1a8';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'good');
});

test('a blocked queen recapture is compared with the pawn structure on the other line',()=>{
  const actual=['Be7 Bxf6 gxf6 Bxc6 Bxc6 Nd4',44];
  const ctx=independentLine(fixture('r2qkb1r/1p1b1ppp/p1nppn2/6B1/B3P3/2PQ1N2/PP3PPP/RN2R1K1 b kq - 0 10','Be7',
    [['h6 Bxf6 Qxf6 Nbd2 b5',25],['Ne5 Nxe5 dxe5 Bxf6 gxf6',27]],actual),
    'Bxf6 gxf6 Bxc6 Bxc6 c4 O-O',28);
  ctx.after.moveReview.source='search';
  const e=assertExplanation(ctx,'good','bishop-obstructs-recapture');
  assert.match(e.summary,/퀸의 길.*Bxf6 gxf6.*f파일.*Qxf6/);
  ctx.after.moveReview.rankingReview={status:'complete'};
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'bishop-obstructs-recapture');
});

test('a check can resolve into a trade when a later bishop sortie would pin the knight',()=>{
  const played=['Bb4+ Bd2 Bxd2+ Qxd2 b5 a4',-45];
  const ctx=independentLine(fixture('rnbqkbnr/ppp2ppp/4p3/8/2pPPB2/8/PP3PPP/RN1QKBNR b KQkq - 1 4','Bb4+',
    [['Nf6 Nc3 Bb4 Bxc4 Nxe4 Qd3',-49],played],played),'Bd2 Bxd2+ Qxd2 b5',-36);
  const e=assertExplanation(ctx,'good','premature-bishop-check');
  assert.match(e.summary,/Bd2 Bxd2\+ Qxd2.*Nf6.*Nc3.*c3의 나이트/);
  ctx.after.depth=14;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('the pinned interposer cannot defend the central pawn in the independent reply',()=>{
  const played=['Nc3 b5 a4 Nf6 axb5 Nxe4',-47];
  const ctx=independentLine(fixture('rnbqk1nr/ppp2ppp/4p3/8/1bpPPB2/8/PP3PPP/RN1QKBNR w KQkq - 2 5','Nc3',
    [['Bd2 Bxd2+ Qxd2 b5 a4',-36],played],played),'Nf6 Bxc4 Nxe4 Qd3 Nxc3 bxc3',-50);
  const e=assertExplanation(ctx,'good','pinned-interposition');
  assert.match(e.summary,/b4의 비숍.*Nf6 Bxc4 Nxe4.*되잡지 못.*Bd2/);
  const board=new Chess(e.response.moves[2].after);
  assert.ok(board.attackers('e4','w').includes('c3'));
  assert.ok(!board.moves({square:'c3'}).includes('Nxe4'));
  ctx.after.configKey='other-engine';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('a developing knight can block a queen check while defending the second fork target',()=>{
  const actual=['Nf3 Qb4+ Nd2 Nf6 dxc6 dxc6 O-O',107];
  const ctx=independentLine(fixture('r1b1kbnr/p2pqppp/2p5/p2Pp3/2B1P3/8/PPP2PPP/R1BQK1NR w KQkq - 0 8','Nf3',
    [['Qe2 Nf6 dxc6 dxc6 Nf3',156],['Qd3 Bb7 Ne2 Qd6',145]],actual),'Qb4+ Nd2 Nf6 dxc6 dxc6 a4',123);
  ctx.after.moveReview.source='search';
  const e=assertExplanation(ctx,'excellent','block-and-protect');
  assert.match(e.summary,/Qb4\+.*Nd2.*c4의 비숍.*dxc6/);
});

test('premature queen chase makes the same knight move twice before challenging the center',()=>{
  const ctx=independentLine(fixture('r1bqk2r/pppp1ppp/2n5/4P3/4n3/3Q1N2/PPP1PPPP/RN2KB1R b KQkq - 1 7','Nc5',
    [['d5 Nc3 Nxc3 Qxc3 a6',16],['Ng5 Nbd2 Qe7 Nxg5',23]],['Nc5 Qe3 Ne6 Nc3 d5 exd6 Qxd6',48]),
    'Qe3 Ne6 Qd2 f6 exf6',57);
  ctx.after.moveReview.source='search';
  const e=assertExplanation(ctx,'inaccuracy','chase-defers-center');
  assert.match(e.summary,/Qe3.*Ne6.*나이트.*d5.*Nxc3/);
});

test('a concrete recapture explains doubled pawns even without an alternative review',()=>{
  const fen='r2qkb1r/1p1b1ppp/p1nppn2/6B1/B3P3/2PQ1N2/PP3PPP/RN2R1K1 b kq - 0 10';
  const played=['Be7 Bxf6 gxf6 Bxc6 Bxc6 Nd4',44];
  const ctx=fixture(fen,'Be7',[played],played);
  const e=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(e.summary,/gxf6.*f7·f6.*f파일/);
  assert.ok(e.response.focus.length>=2);
  const other=['h6 Bxf6 Qxf6 Nbd2',25];
  const alt=fixture(fen,'h6',[other],other);
  assert.doesNotMatch(explainMove(alt.move,alt.before,alt.after,alt).summary,/겹칩니다/);
});

test('the interposition keeps its meaning with the colors and ranks reversed',()=>{
  const played=['c3 Bc5 f3 Nh6 e4 Ke7',-43];
  const ctx=independentLine(fixture('rnbk2nr/ppp3pp/5p2/4p3/1b5B/8/PPP1PPPP/RN2KBNR w KQ - 2 6','c3',
    [['Nd2 Ne7 e4 Ng6 Bg3',-18],played],played),'Bc5 Nd2 Be6 e4 Nd7',-47);
  const e=assertExplanation(ctx,'excellent','interpose-with-tempo');
  assert.match(e.summary,/체크를 막으면서 b4.*Bc5.*Nd2/);
});

test('the central pawn challenge requires the same reply and an actual target',()=>{
  const played=['c3 Nf6 h3 Bg7 e3 O-O Bh2',42];
  const ctx=independentLine(fixture('r1bqkbnr/ppp1pp1p/2n3p1/3p4/3P1B2/5N2/PPP1PPPP/RN1QKB1R w KQkq - 0 4','c3',
    [['e3 Nf6 c4 Bg7 h3 O-O',70],['c4 Nf6 e3 Bg7 h3',68]],played),'Nf6 h3 Bg7 e3 O-O',48);
  ctx.after.moveReview.source='search';
  const e=assertExplanation(ctx,'inaccuracy','deferred-central-challenge');
  assert.match(e.summary,/d5 폰.*e3 Nf6.*c4/);
  independentLine(ctx,'Bg7 h3 Nf6',48);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'deferred-central-challenge');
});

test('after a minor exchange the light bulb includes the recapture which creates the doubled pawns',()=>{
  const fen='r1bqk1r1/pppp3p/5pp1/4p3/1b1nP3/2N5/PPP2PPP/R1BQK1NR w KQq - 0 10';
  const played=['Be3 Bxc3+ bxc3 Nc6 Qd5 Ne7',-176];
  const ctx=fixture(fen,'Be3',[played],played);
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(insight.summary,/Bxc3\+에 백이 bxc3로 되잡으면 백 나이트와 흑 비숍이 교환되고 c3·c2/);
  const pv=createInsightLine({...ctx,insight},'response');
  assert.deepEqual(pv.steps.slice(0,2).map(step=>step.san),['Bxc3+','bxc3']);
});

test('a new guard does not imply an even trade or an undefended victim',()=>{
  for(const [fen,san,pv,value,proof] of [
    ['r5k1/2p2ppp/8/3P2n1/3P3P/4PP2/1P4P1/1N3b1K b - - 0 27','f6','f6 hxg5 fxg5 Kg1 Bd3',-516,/g5의 나이트.*hxg5.*fxg5.*2점 손해/],
    ['rn2kb1r/pp5p/2p2pp1/3p4/B2Pq3/2P1P1nP/PP2Q3/RNB1K2R w KQkq - 2 15','Qh2','Qh2 Qxh1+ Qxh1 Nxh1 e4',-684,/h1의 룩.*Qxh1\+.*Qxh1.*Nxh1.*5점 손해/],
  ]) {
    const ctx=fixture(fen,san,[[pv,value]],[pv,value]);
    const e=explainMove(ctx.move,ctx.before,ctx.after,ctx);
    assert.doesNotMatch(e.summary,/지키지 않아|되잡을 수 있습니다.*되잡을 수 있습니다/);
    assert.match(e.summary,proof);
    assert.ok(e.response.focus.length>=(san==='f6'?2:3));
  }
});

test('a developing check can be blocked with tempo, and a supported pawn is not an enemy target',()=>{
  const ctx=fixture('rnb1kbnr/ppp1pppp/8/8/4P3/8/PPP2PPP/RNBK1BNR b kq - 0 4','Bg4+',
    [['Nc6 Be3 f5 Bb5',-17],['e5 Be3 Nf6',-13]],['Bg4+ f3 Bd7 Bf4 Kd8',25]);
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.equal(insight.grade.key,'good');
  assert.match(insight.summary,/f3로 체크를 막으면서 g4의 비숍을 공격/);
  assert.equal(insight.responseFact,insight.response.focus.plan);
  const dev=fixture('r3kbnr/pp2pppp/n1p5/7b/B3P3/5P2/PPP3PP/RNBK2NR w kq - 1 8','Nc3',
    [['Nc3 Nc5',6]],['Nc3 Nc5',6]);
  assert.match(explainMove(dev.move,dev.before,dev.after,dev).summary,/d5 칸을 제어하고 중앙 e4의 폰을 지키며/);
});

test('blocking a bishop retreat explains both the pawn chase and the defended retreat',()=>{
  const fen='r3kbnr/pp2pppp/2p5/2n4b/B3P3/2N2P2/PPP3PP/R1BK2NR w kq - 4 9';
  const ctx=fixture(fen,'b3',[['Bb3 Nf6 Ke1 e5',4]],['b3 b5 Be3 O-O-O+ Ke1 e5',-170]);
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(insight.summary,/b3.*a4의 비숍 퇴로.*b5.*Bxb5.*cxb5.*Bb3.*되잡을/);
  assert.doesNotMatch(insight.summary,/반드시|비숍을 잃/);
  const other=fixture(fen,'b3',[['Bb3 Nf6 Ke1 e5',4]],['b3 Nf6 Be3',-170]);
  assert.doesNotMatch(explainMove(other.move,other.before,other.after,other).summary,/퇴로|Bxb5/);
});

test('a missed chance does not hide an independently confirmed new material collapse',()=>{
  const fen='r1bqk1r1/pp1p3p/5pp1/b3p3/1p1BP3/P1N5/2P2PPP/R2QK1NR b KQq - 0 13';
  const ctx=withPriorLine(fixture(new Chess(fen).move('exd4').after,'Qxd4',
    [['axb4 Bxb4 Qxd4 Bxc3+ Qxc3 d5 Ne2 dxe4',-25]],['Qxd4 bxc3 Ne2 d6 O-O-O Rg7 Nxc3 Bxc3',-527]),
    fen,'exd4',['bxc3 Bc5 d5 exd5 b6 Bb4',-258],['exd4 axb4 Bxb4 Qxd4 Bxc3+ Qxc3',-46]);
  const insight=assertExplanation(ctx,'blunder','material-collapse');
  assert.match(insight.summary,/bxc3.*c3의 나이트.*2점.*axb4/);
  ctx.after.configKey+='-stale';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'miss');
});

test('a pawn fork in a losing position compares the response with a countercapture',()=>{
  const ctx=fixture('r1bqk2r/ppp2ppp/2nbpn2/3pP3/3P1B2/2NB4/PPP2PPP/R2QK1NR b KQkq - 0 6','Bb4',
    [['Nxd4 exd6 cxd6 Nge2 Nc6 Bg5',416]],['Bb4 exf6 Qxf6 Be3 e5 dxe5 Qe7 Bb5',438]);
  ctx.after.score=ctx.after.lines[0].score=cp(406);
  ctx.after.lines[0].pv=line(ctx.move.after,'exf6 Qxf6 Nh3 Qxd4 O-O Bxc3 bxc3 Qxc3',406).pv;
  const insight=assertExplanation(ctx,'mistake','unanswered-pawn-fork');
  assert.match(insight.summary,/e5의 폰.*d6과 f6.*exf6 Qxf6.*나이트.*Nxd4/);
  ctx.after.lines[0].pv[1]='a1a8';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'unanswered-pawn-fork');
});

test('a checking capture before the recapture is distinguished from a simple trade',()=>{
  const ctx=fixture('rn2kbnr/ppp2ppp/4b3/4Q3/2B5/6P1/PPPP3P/RNB1K1Nq w Qkq - 1 8','Bxe6',
    [['Qe3 Qc6 Bxe6 fxe6 Qf3 Qb6',-712]],['Bxe6 Qxg1+ Ke2 fxe6 Qxe6+ Ne7 d4 Nc6',-783]);
  ctx.after.lines[0].pv=line(ctx.move.after,'Qxg1+ Ke2 Qxh2+ Ke1 fxe6 Nc3 Nd7 Qxe6+',-783).pv;
  const insight=assertExplanation(ctx,'mistake','checking-capture-before-retake');
  assert.match(insight.summary,/Qxg1\+.*나이트.*Ke2.*fxe6.*비숍.*Qe3.*지키면/);
  ctx.after.lines[0].pv=ctx.after.lines[0].pv.slice(0,4);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'checking-capture-before-retake');
});

test('a retreat can delay a capture without saving the knight',()=>{
  const ctx=fixture('6k1/2N3pp/8/1br5/5P2/6PK/8/8 w - - 1 41','Ne8',
    [['Na8 Rh5+ Kg2 Bc6+ Kf2 Bxa8 g4 Rf5',-751]],['Ne8 Bxe8 Kg2 Kf7 Kf2 Bb5 Ke3 Rd5',-796]);
  const insight=assertExplanation(ctx,'mistake','unsafe-minor-retreat');
  assert.match(insight.summary,/Bxe8.*Na8.*결국 Bxa8/);
  assert.ok(insight.alternative.focus.length>=6);
});

test('a delayed castle is not excused merely because a bishop came off its home rank',()=>{
  const ctx=fixture('r1b1k1nr/ppp2p1p/3p2p1/P2Pq3/2PpP3/5P2/1P4PP/RN1QKB1R b KQkq - 0 11','Bd7',
    [['Ne7 Qd2 c5 Bd3 g5 O-O O-O',21]],['Bd7 Bd3 Nf6 O-O O-O Qd2 c5',57]);
  assertExplanation(ctx,'inaccuracy','contested-position');
});

test('the skewer must be visible from the prior search as well as the current position',()=>{
  const fen='r1b2rk1/2p2ppp/P7/3P4/3P4/R2qPn2/1P3PPP/1N3R1K w - - 0 23';
  const pv='Bxa6 Rdd1 Bxf1 Rxf1 Nh4 g3 Nf5';
  const ctx=withPriorLine(fixture(new Chess(fen).move('Rxd3').after,'Ng5',
    [[pv,-509]],['Ng5 Ra3 Bxa6 Rc1 Ne4 Kg1 Rfb8',-64]),
    fen,'Rxd3',['Rxd3 '+pv,-516],['Rxd3 '+pv,-516]);
  ctx.before.moveReview.source='best';
  const insight=assertExplanation(ctx,'miss','missed-forcing-line');
  assert.match(insight.summary,/Bxa6.*d3의 룩.*Rdd1.*f1의 룩.*Bxf1/);
  ctx.before.moveReview.pv.pop();
  ctx.before.moveReview.pv[3]='a1a8';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence.kind,'advantage-to-balance');
});

test('double check sequence is shown until the payoff, not just the first rook check',()=>{
  const fen='2k5/pp4pp/2p1rp2/4r3/1N6/6P1/PP2K2P/2R2R2 w - - 0 26';
  const ctx=withPriorLine(fixture(new Chess(fen).move('Kd2').after,'g5',
    [['Re2+ Kc3 R6e3+ Nd3 Rxh2 Rh1 Rxh1 Rxh1',7]],['g5 Rf2 Rd6+ Nd3 h5 Re2 Ra5',348]),
    fen,'Kd2',['Kd1 Rd6+ Kc2 Re2+',22],['Kd2 Re2+ Kc3 R6e3+ Nd3 Rxh2 g4 Rg2',15]);
  const insight=assertExplanation(ctx,'miss','missed-forcing-line');
  assert.match(insight.summary,/Re2\+.*R6e3\+.*Rxh2.*h2의 폰/);
  assert.ok(insight.alternative.focus.length>=5);
});

test('a king diversion needs a complete legal mate in both searches',()=>{
  const ctx=fixture('4R2Q/p1k1K3/8/p7/2n5/8/P1P3P1/8 b - - 0 38','Nd6',
    [['Nb6 Qe5+ Kc6 Ke6 a4 Rb8 a6',1329]],['Nd6 Qc3+ Kb6 Kxd6 a4 Rb8+ Ka6 Qc6+ Ka5 Qb5#',5000]);
  ctx.after.score=ctx.after.lines[0].score=ctx.after.moveReview.score={type:'mate',value:5,winner:'w'};
  ctx.after.lines[0].pv=line(ctx.move.after,'Qc3+ Kb6 Kxd6 a4 Qb4+ Ka6 Qxa4+ Kb7 Qc6#',5000).pv;
  const insight=assertExplanation(ctx,'mistake','check-diverts-king');
  assert.match(insight.summary,/Qc3\+.*Kb6.*나이트가 왕의 보호.*Kxd6.*체크메이트/);
  assert.equal(insight.response.focus.length,9);
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-diverts-king');
});

test('a check revealing a queen attack still matters in a losing position',()=>{
  const fen='r3k2r/ppp2p1p/2n1bq1B/4p2Q/4N3/2bB4/P1P2PPP/R4RK1 b kq - 1 15';
  const played=['Qf5 Nd6+ cxd6 Bxf5 Bxf5 Qxf5 Bxa1 Rxa1 Rg8',670];
  const ctx=fixture(fen,'Qf5',[['Qe7 Nxc3 Rg8 Be3 Bg4',438],played],played);
  const insight=assertExplanation(ctx,'mistake','check-opens-attack');
  assert.match(insight.summary,/Nd6\+.*e4.*d3.*f5.*Bxf5/);
  assert.ok(insight.response.focus.length>=7);
  ctx.after.lines[0].pv[2]='a8a7';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-opens-attack');
});

test('a checking pawn fork is explained through the recapture',()=>{
  const fen='3rk2r/1p3ppp/2p2n2/pB3N2/1n2P3/2K5/PP4PP/R6R w k - 0 17';
  const played=['Ba4 Nxe4+ Kc4 b5+ Bxb5 cxb5+ Kxb5 Rd5+ Ka4 Nc5+ Kxa5',-677];
  const ctx=fixture(fen,'Ba4',[['Bc4 Nxe4+ Kb3 g6 a3',-478],played],played);
  const insight=assertExplanation(ctx,'mistake','pawn-check-fork');
  assert.match(insight.summary,/b5\+.*왕과 a4의 비숍.*동시에.*cxb5/);
  assert.ok(insight.response.focus.length>=5);
});

test('a losing second choice is shown as a warning through mate, not as advice',()=>{
  const fen='r1bqk1nr/pppp2pp/3b1p2/4p2Q/2BnP3/2N5/PPP2PPP/R1B1K1NR b KQkq - 1 7';
  const played=['g6 Qd1 Bc5 Nge2 d6 Nxd4',-19];
  const ctx=fixture(fen,'g6',[played,['Kf8 Qf7#',2000]],played);
  ctx.before.lines[1].score={type:'mate',value:1,winner:'w'};
  const insight=assertExplanation(ctx,'great','decisive-alternative');
  assert.match(insight.summary,/h5의 퀸을 공격.*f8.*f7.*체크메이트/);
  assert.doesNotMatch(insight.alternativeFact,/했어야|다른 후보/);
  assert.deepEqual(createInsightLine({...ctx,insight},'alternative').steps.map(m=>m.san),['Kf8','Qf7#']);
});

function assertExplanation(context,key,kind) {
  const {move,before,after}=context;
  const grade=classifyMove(before,after,move,context);
  assert.equal(grade.key,key);
  assert.equal(grade.evidence.kind,kind);
  const insight=explainMove(move,before,after,context);
  assert.equal(describeMove(move,before,after,context).text,insight.summary);
  for(const [name,branch] of Object.entries(grade.evidence.branches)) {
    assert.deepEqual(insight[name].pv,branch.pv);
    const playback=createInsightLine({...context,insight},name);
    assert.deepEqual(playback.steps.slice(0,branch.end).map(uciMove),branch.pv.slice(0,branch.end));
    assert.equal(playback.sourceDepth,branch.depth);
  }
  return insight;
}

function independentLine(ctx,san,value) {
  const branch=line(ctx.move.after,san,value);
  Object.assign(ctx.after,{lines:[branch],score:branch.score,bestmove:branch.pv[0]});
  return ctx;
}

test('the delayed recapture and the common pawn loss must be shown on both branches',()=>{
  const ctx=independentLine(fixture('3rkr2/pp5p/2n1p1p1/qbbpPp2/8/2P1PB1N/PP1Q2PP/RN2K2R w KQ - 1 16','Na3',
    [['a4 Bc4 Na3 Qb6 Nc2 Nxe5 b4 Be7',-373],['Be2 Bxe2 Qxe2 Qb6',-386]],
    ['Na3 Bxa3 Nf4 Nxe5 bxa3 Nc4 Qc1 Kf7',-493]),'Bxa3 Nf4 Nxe5 bxa3 Nc4 Qc1 Rf6',-503);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'good','delayed-minor-recapture');
  assert.match(insight.summary,/Nxe5.*bxa3.*비숍.*a4.*Nxe5/);
  assert.ok(insight.response.focus.length>=4 && insight.alternative.focus.length>=6);
  independentLine(ctx,'Bxa3 Nf4 Nxe5',-503);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'delayed-minor-recapture');
});

test('a rook can stop a promotion while backing a pawn, including underpromotion',()=>{
  const ctx=independentLine(fixture('1r3rk1/p4p1p/2P5/3pP1pb/B7/PP3P2/6PP/3RK2R b - - 2 21','Rbd8',
    [['f6 Kf2 fxe5 Rxd5 g4 c7 Rbc8',532],['Bg6 Rxd5 Bc2 Kf2',565]],
    ['Rbd8 c7 g4 Kf2 Kg7 cxd8=B Rxd8 b4',653]),'c7 d4 cxd8=Q Rxd8 e6 Rd6',645);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'good','rook-backs-pawn-before-promotion');
  assert.match(insight.summary,/Rxd5.*d5.*cxd8=B.*Rxd8/);
  assert.equal(insight.grade.tacticalLoss,undefined);
  independentLine(ctx,'c7 d4 cxd8=Q',645);
  const incomplete=classifyMove(ctx.before,ctx.after,ctx.move,ctx);
  assert.equal(incomplete.key,'mistake');
  assert.equal(incomplete.tacticalLoss.additional,4);
});

test('castling into a knight fork is explained through the rook capture',()=>{
  const ctx=independentLine(fixture('r3k2r/ppp2p1p/2nqp1p1/3p4/3PnPb1/1NP1QN2/PP2BPPP/R4RK1 b kq - 8 12','O-O-O',
    [['Ne7 Bb5+ c6 Ne5 cxb5',21],['Bxf3 Bxf3',29]],
    ['O-O-O Ne5 Bxe2 Nxf7 Qd7 Nxd8 Bxf1 Nxc6',231]),'Ne5 Bxe2 Nxf7 Qd7 Nxd8 Bxf1 Nxc6 Qxc6',263);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'blunder','castle-into-knight-fork');
  assert.match(insight.summary,/Nxf7.*퀸.*d8 룩.*Nxd8/);
  assert.ok(insight.response.focus.length>=5);
  ctx.after.lines[0].pv.length=4;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'castle-into-knight-fork');
});

test('a queen fork wins a pawn with check and takes away castling rights',()=>{
  const ctx=independentLine(fixture('rnbqkbnr/ppp2ppp/8/4p3/4P3/8/PPPP2PP/RNBQKBNR w KQkq - 0 4','Bc4',
    [['Nf3 Nf6 Bb5+ c6 Bc4',-20],['Nc3 Nc6',-33]],['Bc4 Qh4+ Kf1 Qxe4 d4 Qxd4',-244]),
    'Qh4+ Kf1 Qxe4 d3 Qf5+',-235);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'blunder','queen-check-costs-castling');
  assert.match(insight.summary,/Qh4\+.*Kf1.*캐슬링.*Qxe4.*Nf3/);
  ctx.after.configKey='different-search';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'queen-check-costs-castling');
});

test('compare the promotion race to a line which promotes without check',()=>{
  const ctx=independentLine(fixture('7K/1RP5/8/8/p7/8/rp6/3k4 b - - 0 71','Kc1',
    [['Ra1 c8=Q b1=Q Qg4+',269],['Kc2 c8=Q+',839]],
    ['Kc1 c8=Q+ Kd2 Qc4 b1=Q Rxb1 Rc2',878]),'c8=Q+ Kd2 Qc4 Ke3 Qxa2',871);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'inaccuracy','promotion-lost-tempo');
  assert.match(insight.summary,/c8=Q\+.*Rxb1.*Ra1.*체크가 아니/);
  ctx.after.moveReview.pv[5]='b7b2';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'promotion-lost-tempo');
});

test('an opportunity to take a piece before its countercheck is not just a lost lead',()=>{
  const ctx=independentLine(fixture('8/8/4k3/R1prN3/1p5p/1Pr5/1K6/4R3 b - - 2 50','Rd2+',
    [['Rxe5 Ra6+ Kf5 Rf1+',-439],['Rd2+ Ka1 Rg2 Ng4+ Kf7',39]],
    ['Rd2+ Ka1 Rg2 Ng4+ Kf7',39]),'Ka1 Kf5 Ra8 Kf4 Nc4',30);
  const insight=assertExplanation(ctx,'miss','missed-piece-gives-countercheck');
  assert.match(insight.summary,/Ng4\+.*나이트.*Rxe5/);
  ctx.before.lines[1].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'missed-piece-gives-countercheck');
});

test('the independent line reaching promotion is the line actually played back',()=>{
  const ctx=independentLine(fixture('2R5/7p/2Pkp3/6p1/8/3Kp3/6PP/5q2 w - - 0 54','Kd4',
    [['Kxe3 Qxg2 Rd8+ Kxc6',-624],['Kc3 e2',-1018]],
    ['Kd4 e2 Rd8+ Kxc6 Rc8+ Kd7 Rc4 Qd1+',-1907]),'e2 Rd8+ Kc7 Rc8+ Kxc8 Kc5 e1=Q',-2051);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'mistake','king-leaves-promotion-pawn');
  assert.match(insight.summary,/Kxe3.*e2.*e1=Q/);
  assert.equal(insight.response.moves[6].promotion,'q');
  assert.equal(insight.response.moves[2].san,'Kc7');
});

test('a quiet king evasion compares checks and extends both explanation lines',()=>{
  const ctx=fixture('8/p6p/5pk1/p2Q2p1/8/P1N5/4KPPP/2q4r w - - 4 39','Qe4+',
    [['Qg8+ Kh6 Qf8+ Kg6',0]],['Qe4+ Kh6 Kd3 Re1 Qf5 Qf4',-559]);
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(insight.summary,/Kd3.*Qg8\+.*Qf8\+.*g6/);
  assert.ok(insight.response.focus.length>=2 && insight.alternative.focus.length>=4);
  for(const kind of ['response','alternative']) {
    const steps=createInsightLine({...ctx,insight},kind).steps;
    assert.deepEqual(steps.map(uciMove),insight[kind].pv.slice(0,steps.length));
  }
});

test('a checking rook can return to the same pawn capture without missing it',()=>{
  const ctx=independentLine(fixture('8/2R2p2/1p3k2/1r5p/p2PK2P/1P6/P4P2/8 w - - 0 43','Rc6+',
    [['bxa4 Rb1 Kd5 Rh1',300],['Rc3 Ke7 bxa4 Rb2',214]],['Rc6+ Kg7 bxa4 Rb4 f3',217]),'Kg7 bxa4 Rb4 f4',217);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'excellent','check-before-same-capture');
  assert.match(insight.summary,/Rc6\+.*Kg7.*bxa4.*a4 폰/);
  assert.doesNotMatch(insight.summary,/놓쳤/);
  ctx.after.multipvComplete=false;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-before-same-capture');
  ctx.after.multipvComplete=true;
  independentLine(ctx,'Kg7 Rc7 Rb4',217);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-before-same-capture');
});

test('a checking fork uses the independent response up to the second capture',()=>{
  const ctx=independentLine(fixture('3k3r/ppR2p2/3b3p/1q2N3/1P1rpP2/P7/6PP/2Q1K2R w K - 1 23','Nxf7+',
    [['Rd7+ Qxd7 Nxd7 e3',548],['Nxf7+ Ke8 Rc4 Qb6 Rxd4 Qxd4 Nxd6+ Qxd6',463]],
    ['Nxf7+ Ke8 Rc4 Qb6 Rxd4 Qxd4 Nxd6+ Qxd6',463]),'Ke8 Nxd6+ Rxd6 Qc5',374);
  const insight=assertExplanation(ctx,'excellent','checking-knight-fork');
  assert.match(insight.summary,/d6 비숍.*Ke8.*Nxd6\+/);
  assert.equal(insight.response.moves[1].san,'Nxd6+');
  ctx.after.lines[0].pv.push('a1a2');
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'checking-knight-fork');
});

test('a pawn recapture can keep the centre pawn available despite doubled pawns',()=>{
  const ctx=fixture('rn1qkbnr/ppp1pppp/8/3p4/3P4/5b1P/PPP1PPP1/RNBQKB1R w KQkq - 0 4','gxf3',
    [['exf3 e6 Bd3 c5',3],['gxf3 e6 e4 Nf6 Nc3',-1]],['gxf3 e6 e4 Nf6 Nc3',-1]);
  independentLine(ctx,'e6 e4 Nf6 Nc3 Bb4',0);
  const insight=assertExplanation(ctx,'best','recapture-keeps-centre-pawn');
  assert.match(insight.summary,/f파일.*e2.*e4/);
  ctx.before.lines[1].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('a discovered rook attack is explained through the fork and queen capture',()=>{
  const ctx=independentLine(fixture('3rkr2/pp5p/2n1p1p1/qbbpPp2/8/N1P1PB1N/PP1Q2PP/R3K2R b KQ - 2 16','d4',
    [['Bxa3 Nf4 Nxe5 bxa3',-503],['Nxe5 Nxb5 Qxb5 a4',-389]],
    ['d4 Bxc6+ Bxc6 exd4 Bxa3 Nf4',-305]),'exd4 Nxd4 O-O-O Nb3+ axb3 Rxd2 Rxd2',-467);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'best','pawn-break-opens-knight-fork');
  assert.match(insight.summary,/Nb3\+.*왕과 퀸.*axb3.*Rxd2/);
  assert.ok(insight.response.focus.length>=6);
  ctx.after.lines[0].pv.length=5;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('pawn blockade distinguishes a lost square from surviving central counterplay',()=>{
  const ctx=independentLine(fixture('2kr3r/ppp4p/2nqp1p1/3p2P1/3P1pb1/1NPB4/PP1Q1PPP/R4RK1 b - - 1 16','e5',
    [['f3 Rfe1 fxg2 Bb5',-28],['h6 f3 Bf5 Bxf5',2]],['e5 f3 Bd7 Bb5 h6 Rfe1 exd4 Bxc6',29]),
    'f3 Bd7 Bb5 exd4 Bxc6 Bxc6 Qxd4',5);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'excellent','counterplay-after-blockade');
  assert.match(insight.summary,/f4 폰.*f3.*f2 폰.*exd4/);
  assert.doesNotMatch(insight.summary,/두 칸/);
  ctx.after.lines[0].pv.length=3;
  const ordinary=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.notEqual(ordinary.grade.evidence?.kind,'counterplay-after-blockade');
  assert.doesNotMatch(ordinary.summary,/두 칸/);
});

test('an alternative king route and the actual rook defence support the same passed pawn',()=>{
  const ctx=independentLine(fixture('5r2/6P1/R7/5PK1/4n3/4k3/8/8 w - - 1 48','Kg4',
    [['Kg6 Rg8 Re6 Kf4',477],['Kh6 Rc8 f6 Nxf6',470]],['Kg4 Rg8 Ra7 Rb8 Re7',250]),'Rg8 Rg6 Kd4 Kf4',438);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'excellent','rook-supports-passer');
  assert.match(insight.summary,/Kg6.*g7.*Kg4.*Rg8.*Rg6/);
  ctx.after.score=ctx.after.lines[0].score=cp(-30);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'rook-supports-passer');
});

test('the missed capture after a recapture does not depend on the preceding label',()=>{
  const game=parseGame('[SetUp "1"]\n[FEN "3rk2r/5ppp/2p2n2/pp3N2/Bn2P3/2K5/PP4PP/3R3R b k - 1 18"]\n\n18... Rxd1 19. Rxd1 O-O *');
  const ctx=independentLine(fixture(game.moves[2].before,'O-O',
    [['bxa4 Nxg7+ Kf8 Nf5',-410],['Nxe4+ Kd4 g6 Nh6',-404]],
    ['O-O Ne7+ Kh8 a3 Nxe4+',-182]),'Ne7+ Kh8 a3 bxa4 axb4',-76);
  ctx.after.moveReview.source='search';
  Object.assign(ctx,{game,index:3,move:game.moves[2],moves:game.moves,moveIndex:2,previousMove:game.moves[1]});
  for(const key of ['good','miss']) {
    ctx.previousGrade={key};
    const insight=assertExplanation(ctx,'miss','missed-recapture-target');
    assert.match(insight.summary,/a4의 비숍.*bxa4.*Ne7\+/);
  }
  const withoutHistory=classifyMove(ctx.before,ctx.after,ctx.move,{});
  assert.notEqual(withoutHistory.evidence?.kind,'missed-recapture-target');
});

test('a delayed queen capture explains the opponent pawn advance and keeps both replay options',()=>{
  const ctx=independentLine(fixture('r1bqk3/p6p/1p3ppQ/b2p4/4P3/P1p5/2P2PPP/R3K1NR w KQ - 0 19','Qf4',
    [['Qxh7 Qd7 Qg8+ Ke7 Qg7+ Ke8 Qxf6 Ba6',143],['Qf4 d4 Qh4 d3 Qxh7 Be6 Qxg6+ Bf7',-40]],
    ['Qf4 d4 Qh4 d3 Qxh7 Be6 Qxg6+ Bf7',-40]),'d4 Qh4 d3 Qxh7 Be6 Qxg6+ Bf7 Qf5',-40);
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(insight.summary,/Qxh7.*d4 Qh4 d3 Qxh7.*d5에서 d3/);
  assert.doesNotMatch(insight.summary,/기회를 놓쳤/);
  assert.ok(insight.response.focus.length>=4);
  assert.ok(insight.alternativeFact);
});

test('a promotion check can attract the rook, but a mismatched reply search is not evidence',()=>{
  const ctx=independentLine(fixture('1r5k/3P1pp1/2R5/1B5p/1K6/1P6/6rP/3R4 w - - 0 36','d8=Q+',
    [['Rc8+ Rxc8 dxc8=Q+ Kh7',1369],['h3 Kh7 Rc8 Rb7',1210]],['d8=Q+ Rxd8 Rxd8+ Kh7 Bd3+',903]),
    'Rxd8 Rxd8+ Kh7 Bd3+ g6',894);
  ctx.after.moveReview.source='search';
  ctx.before.requestedDepth=ctx.after.requestedDepth=16;
  ctx.after.depth=ctx.after.lines[0].depth=15;
  const insight=assertExplanation(ctx,'excellent','promotion-draws-defender');
  assert.match(insight.summary,/Rxd8.*Rxd8\+.*dxc8=Q\+/);
  ctx.after.configKey='different';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'promotion-draws-defender');
});

// Legal, finished variations. Derive each distance from the moves instead
// of assuming the played-only analysis and the reply have the same PV.
function matingFixture(fen,primary,runner,played,response) {
  const from=played.split(' ')[0],ctx=fixture(fen,from,[[primary,0],[runner,0]],[played,0]);
  const {before,after,move}=ctx;
  function score(position,pv) {
    const board=new Chess(position),steps=pv.map(u=>board.move(u));
    assert.ok(board.isCheckmate());
    const winner=steps.at(-1).color;
    return {type:'mate',winner,value:(winner==='w'?1:-1)*steps.filter(m=>m.color===winner).length};
  }
  before.lines.forEach(l=>l.score=score(fen,l.pv));
  before.score=after.moveReview.beforeScore=before.lines[0].score;
  after.moveReview.score=score(fen,after.moveReview.pv);
  after.moveReview.source=runner.split(' ')[0]===from?'candidate':'search';
  independentLine(ctx,response,0);
  after.score=after.lines[0].score=score(move.after,after.lines[0].pv);
  return ctx;
}

test('a third mate outside the two main lines is also best, but a forged suffix cannot prove mate',()=>{
  const fen='8/8/8/4n3/8/2K5/6Q1/2k5 w - - 17 70';
  const ctx=fixture(fen,'Qc2#',[['Qf1#',0],['Qg1#',0]],['Qc2#',0]);
  const {before,after,move}=ctx;
  const mate={type:'mate',winner:'w',value:1};
  before.lines.forEach(l=>l.score=mate);
  before.score=after.moveReview.score=after.moveReview.beforeScore=mate;
  Object.assign(after,{lines:[],depth:0,bestmove:null,score:{...mate,value:0},terminal:'체크메이트'});
  Object.assign(after.moveReview,{depth:0,source:'terminal'});
  const insight=explainMove(move,before,after,ctx);
  assert.equal(insight.grade.key,'best');
  assert.match(insight.summary,/체크메이트.*c3.*c2/);
  assert.doesNotMatch(insight.summary,/대신|놓쳤/);
  const forged={...new Chess(fen).move('Qg3'),san:'Qg3#'};
  assert.notEqual(classifyMove(before,after,forged).key,'best');
});

test('underpromotion guards the mating square and delays defeat without saving the game',()=>{
  const ctx=matingFixture('7K/2R5/8/8/p2Q4/1k6/rp6/8 b - - 6 75',
    'b1=N Qd3+ Kb4 Qxb1+ Rb2 Qxb2+ Ka5 Ra7#','Ra1 Rb7+ Kc2 Rxb2+ Kc1 Qd2#','b1=Q Qc3#','Qc3#');
  const insight=assertExplanation(ctx,'inaccuracy','accelerated-mate');
  assert.match(insight.summary,/Qc3#.*b1=N.*c3 칸/);
  assert.equal(insight.grade.loss,0);
  assert.ok(!new Chess(insight.alternative.moves[0].after).moves().some(s=>s.endsWith('#')));
  ctx.after.lines[0].pv.push('a1b2');
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'accelerated-mate');
});

test('a demonstrable mate in three explains the delay without claiming the win was lost',()=>{
  const ctx=matingFixture('8/8/8/8/5K2/8/6Q1/4kn2 w - - 7 65',
    'Ke4 Ng3+ Kd3 Nf1 Qe2#','Qc2 Nd2 Ke3 Nf1+ Kd3 Nd2 Qxd2+ Kf1 Qh2 Ke1 Qe2#',
    'Kf3 Nd2+ Ke3 Nc4+ Kd4 Nb2 Qxb2 Kf1 Kd3 Kg1 Ke3 Kh1 Kf2 Kh2 Qh8#',
    'Nd2+ Ke3 Nc4+ Kd4 Ne5 Kxe5 Kd1 Kd4 Kc1 Kd3 Kb1 Kc3 Ka1 Qb2#');
  const insight=assertExplanation(ctx,'good','slower-proven-finish');
  assert.match(insight.summary,/Ke4.*세 수 안에.*Qe2#/);
  assert.equal(insight.response.focus.length,14);
  ctx.before.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'slower-proven-finish');
});

test('the mating net names the king and bishop controlling different exits',()=>{
  const ctx=matingFixture('6R1/8/8/1B6/4K3/1P5k/8/8 w - - 13 61',
    'Be2 Kh2 b4 Kh3 b5 Kh2 b6 Kh3 b7 Kh2 b8=Q+ Kh3 Qg3#',
    'b4 Kh4 Be2 Kh3 b5 Kh2 b6 Kh3 b7 Kh2 b8=Q+ Kh3 Qg3#',
    'Kf4 Kh2 Bc6 Kh3 Rh8#','Kh2 Bc6 Kh3 Rh8#');
  const insight=assertExplanation(ctx,'best','competitive-mate-route');
  assert.match(insight.summary,/Rh8#.*f4의 킹.*g3·g4.*c6의 비숍.*g2/);
  ctx.after.score=ctx.after.lines[0].score={type:'mate',value:3,winner:'w'};
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'competitive-mate-route');
});

test('two targets are explained together with the pawn that protects the new square',()=>{
  const ctx=independentLine(fixture('r3kbnr/pp2pppp/n1p5/7b/B3P3/2N2P2/PPP3PP/R1BK2NR b kq - 3 8','Nc5',
    [['e5 Bb3 f6 Nh3',6],['f6 Bb3 e5 Nh3',8]],['Nc5 Nh3 e5 Ke2 Nxa4 Nxa4',-2]),'Bb3 Nf6 Ke1 e5',4);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'best','knight-two-targets');
  assert.match(insight.summary,/a4의 비숍.*e4의 폰.*Bb3.*폰.*b3 비숍/);
  ctx.after.multipvComplete=false;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
  ctx.after.multipvComplete=true;
  ctx.after.lines[0].score=ctx.after.score=cp(40);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('check commentary distinguishes a forced king flight from a tactical follow-up',()=>{
  const restricted=fixture('rnbqk2r/pp1p2pB/1b6/4pP2/1P6/2p5/P4PPP/RNBQK1NR w KQkq - 0 9','Bg6+',
    [['Bg6+ Kf8 Qd5 Qe8',51]],['Bg6+ Kf8 Qd5 Qe8',51]);
  const {summary}=explainMove(restricted.move,restricted.before,restricted.after,restricted);
  assert.match(summary,/체크를 막거나.*왕이 (f8·e7|e7·f8) 중 한 곳/);
  const follow=fixture('3r4/p7/8/1R6/4kP1P/6P1/n5K1/8 w - - 1 35','Re5+',
    [['Re5+ Kd4 Ra5 Nc3',40]],['Re5+ Kd4 Ra5 Nc3',40]);
  const result=explainMove(follow.move,follow.before,follow.after,follow);
  assert.match(result.summary,/d4로 피하면 Ra5로 a2의 나이트를 공격/);
  assert.ok(result.response.focus.length>=2);
});

test('the king can threaten a rook while escaping check and can approach a passed pawn',()=>{
  const evade=fixture('8/5kp1/r6p/P1K2P2/2P1n3/8/5P2/8 w - - 7 41','Kb5',
    [['Kb5 Ra8 f6 Nxf6',-650]],['Kb5 Ra8 f6 Nxf6',-650]);
  assert.match(explainMove(evade.move,evade.before,evade.after,evade).summary,/체크를 피합니다.*a6의 룩을 공격/);
  const passer=fixture('r7/5p2/2p1k3/1b2P2p/1B3P2/P2p3P/5K2/2R5 w - - 0 41','Ke3',
    [['Ke3 Rg8 Ke4 Rg3',15]],['Ke3 Rg8 Ke4 Rg3',15]);
  assert.match(explainMove(passer.move,passer.before,passer.after,passer).summary,/통과 폰.*d3.*d2 칸을 지킵니다/);
});

test('the knight alone cannot continue after the final rook exchange',()=>{
  const ctx=independentLine(fixture('8/8/2R2K2/4r3/8/3nk3/8/8 w - - 6 55','Re6',
    [['Rc8 Rd5 Re8+ Kf4',-11],['Rd6 Re8 Kf7 Rc8',-15]],['Re6 Rxe6+ Kxe6 Ke4 Kf6',-19]),
    'Rxe6+ Kxe6 Kd4 Kf6',-11);
  ctx.after.moveReview.source='search';
  const saved=structuredClone(ctx.after);
  const insight=assertExplanation(ctx,'best','simplify-to-knight');
  assert.match(insight.summary,/Rxe6\+.*Kxe6.*나이트 하나.*무승부/);
  assert.deepEqual(insight.response.moves.map(m=>m.san),['Rxe6+','Kxe6']);
  assert.deepEqual(ctx.after,saved);
});

test('the same rook move grants a countercheck on just one of two king squares',()=>{
  const ctx=independentLine(fixture('1r6/p2R3R/8/8/1pP2p1P/4k1K1/P1r5/8 w - - 0 49','Kg4',
    [['Kh3 Rg8 Rhe7+ Kf3',-285],['Kg4 Rg8+ Kf5 Rf8+ Kg6',-288]],
    ['Kg4 Rg8+ Kf5 Rf8+ Kg6',-288]),'Rg8+ Kf5 Rf8+ Kg4',-280);
  const insight=assertExplanation(ctx,'inaccuracy','lost-countercheck');
  assert.match(insight.summary,/Rg8\+ Kf5 Rf8\+.*Kh3.*Rg8.*Rhe7\+/);
  ctx.after.lines[0].pv[2]='a1b2';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'lost-countercheck');
});

test('promotion is followed through the checks to the knight capture, even when the routes differ',()=>{
  const ctx=independentLine(fixture('2K5/P4kp1/7p/n4P2/8/8/5P2/8 b - - 0 49','Nc6',
    [['Nc4 Kc7 Kf6 a8=Q Ke5 Qf8 Kd5 Qxg7',851],['Nc6 a8=Q Ne7+ Kd7 Kf6 Qa1+ Kg5 Kxe7',897]],
    ['Nc6 a8=Q Ne7+ Kd7 Kf6 Qa1+ Kg5 Kxe7',897]),'a8=Q Ne5 Qd5+ Kf6 Qe6+ Kg5 Qxe5 Kh5',882);
  const insight=assertExplanation(ctx,'mistake','promotion-catches-knight');
  assert.match(insight.summary,/a8=Q.*Qxe5.*나이트.*Nc4/);
  assert.ok(insight.response.focus.length>=7);
  ctx.after.lines[0].pv.length=5;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'promotion-catches-knight');
});

test('a knight chasing a pawn can itself be chased when the pawn break comes late',()=>{
  const ctx=independentLine(fixture('rnbqkbnr/p1p1pppp/8/1p6/2pPP3/8/PP3PPP/RNBQKBNR w KQkq - 0 4','Nc3',
    [['a4 c6 axb5 cxb5 Nc3',34],['Nc3 a6 Nf3 Bb7 a4',11]],['Nc3 a6 Nf3 Bb7 a4',11]),
    'a6 a4 b4 Nce2 Nc6',14);
  const insight=assertExplanation(ctx,'mistake','late-pawn-break');
  assert.match(insight.summary,/a6.*a4.*b4.*나이트.*c6 axb5 cxb5/);
});

test('a pawn interposition earns a tempo only when the checking bishop actually has to move in both lines',()=>{
  const ctx=fixture('rnbqk1nr/pppp2pp/8/4pP2/1b1P4/8/PPP2PPP/RNBQKBNR w KQkq - 1 4','c3',
    [['c3 Bd6 Qh5+ Kf8',302],['Bd2 Qe7 dxe5 Bxd2+',190]],['c3 Bd6 Qh5+ Kf8',302]);
  delete ctx.before.searchMode;
  delete ctx.after.searchMode;
  independentLine(ctx,'Bd6 Bc4 Nf6',341);
  const insight=assertExplanation(ctx,'great','blocks-and-chases-checker');
  assert.match(insight.summary,/체크를 막으면서 b4의 비숍.*Bd6.*Qh5\+.*Bd2/);
  independentLine(ctx,'Be7 Bc4 Nf6',341);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'blocks-and-chases-checker');
});

test('the fork example reaches the knight recapture and compares it with exchanging queens',()=>{
  const played=['Nxc7+ Kd8 Nxe6+ fxe6 Bg5',669];
  const ctx=fixture('r1b1k1nr/ppppbppp/4q3/3N4/4Q3/8/PPP1PPPP/R1B1KB1R w KQkq - 6 9',
    'Nxc7+',[played,['Qxe6 fxe6 Nxc7+ Kf7',561]],played);
  independentLine(ctx,'Kd8 Nxe6+ dxe6 c3',662);
  const insight=assertExplanation(ctx,'great','fork-instead-of-queen-trade');
  assert.match(insight.summary,/Qxe6 fxe6.*왕과 e6의 퀸.*Nxe6\+.*fxe6/);
  assert.equal(insight.grade.evidence.branches.response.end,3);
  ctx.after.lines[0].pv.pop();
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('a pawn exchange ending in a bishop check is a new loss despite the previous opportunity',()=>{
  const fen='r3k2r/pp3p1p/2p5/3pP1pb/B7/PP3P2/2P3PP/R3K2R w kq - 0 18';
  const ctx=withPriorLine(fixture(new Chess(fen).move('c4').after,'b5',
    [['O-O-O Kf2 dxc4 bxc4 Rhe8',-163]],['b5 cxb5 cxb5 Bxb5+ Ke7 Rd1',142]),
    fen,'c4',['Kf2 O-O-O',-37],['c4 O-O-O Kf2 dxc4',-177]);
  independentLine(ctx,'cxb5 cxb5 Bxb5+ Ke7 Rc1',132);
  const insight=assertExplanation(ctx,'blunder','pawn-trade-ends-in-check');
  assert.match(insight.summary,/cxb5 cxb5.*Bxb5\+.*폰을 하나 더.*O-O-O/);
  ctx.after.configKey+='-changed';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'pawn-trade-ends-in-check');
});

test('losing a rook for a minor after check is explained even at a saturated score',()=>{
  const ctx=fixture('1r2r3/5kp1/3b1n1p/P2b1P2/3R4/3K4/2P2P2/8 w - - 3 32','c4',
    [['Kd2 Bc5 Rd3 h5',-1532]],['c4 Be4+ Rxe4 Nxe4 c5',-1404]);
  independentLine(ctx,'Be4+ Rxe4 Rxe4 c5',-1631);
  const insight=assertExplanation(ctx,'mistake','check-costs-exchange');
  assert.match(insight.summary,/Be4\+.*Rxe4.*Nxe4.*룩을 비숍.*Kd2/);
  independentLine(ctx,'Be4+ Ke2 Bxf5+',-1631);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-costs-exchange');
});

test('a checked fork explains the capture on the same line and does not invent it from an incomplete line',()=>{
  const fen='r1b4k/pp4p1/6B1/4nP2/5Nr1/6P1/P2R1P1P/R5K1 b - - 0 22';
  const pv=['Nf3+ Kg2 Nxd2 Rd1',-52];
  const ctx=fixture(fen,'Nf3+',[pv],pv);
  const result=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(result.summary,/d2의 룩.*Kg2.*Nxd2/);
  assert.ok(result.response.focus.length>=2);
  ctx.after.moveReview.pv.pop();
  ctx.after.moveReview.pv.pop();
  ctx.after.lines[0].pv=['g1g2'];
  ctx.before.lines[0].pv=ctx.after.moveReview.pv;
  assert.doesNotMatch(explainMove(ctx.move,ctx.before,ctx.after,ctx).summary,/Nxd2/);
});

test('secondary ECO theory requires legal continuations and an independent sound position',()=>{
  const ctx=fixture('rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3','cxd5',
    [['Nc3 Nf6 Bg5 Bb4',26],['Nf3 Nf6 Nc3 Bb4',23]],['cxd5 exd5 Nf3 c6',13]);
  ctx.after.moveReview.source='search';
  const grade=()=>classifyMove(ctx.before,ctx.after,ctx.move,ctx).key;
  assert.equal(grade(),'book');
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(insight.summary,/exd5.*백은 c파일.*흑은 e파일/);
  ctx.after.configKey='unrelated';
  assert.notEqual(grade(),'book');
  ctx.after.configKey=ctx.before.configKey;
  independentLine(ctx,'exd5 Nf3 c6',-170);
  assert.notEqual(grade(),'book');
  independentLine(ctx,'exd5 Nf3 c6',9);
  ctx.after.moveReview.pv.push('e1e8');
  assert.notEqual(grade(),'book');
});

test('a secondary ECO position reached by transposition needs a comparable unrestricted candidate',()=>{
  const played=['Nf3 Bf5 c4 e6',27];
  const ctx=fixture('r1bqkbnr/ppp1pppp/2n5/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3','Nf3',
    [['e3 Nf6 Nf3 Nh5',32],played],played);
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'book');
  ctx.before.lines.pop();
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('a chased knight loses development when both lines return it to the home rank',()=>{
  const ctx=fixture('rnbqkb1r/ppp2ppp/3p1n2/4p3/3PP3/2N2N2/PPP2PPP/R1BQKB1R b KQkq - 0 4','Nc6',
    [['Nbd7 Bc4 h6 Be3',52],['exd4 Nxd4 Nc6 f3',59]],['Nc6 d5 Ne7 Bg5 a6 g3 Neg8',71]);
  ctx.after.moveReview.source='search';
  independentLine(ctx,'d5 Ne7 Bg5 a6 g3 Neg8',61);
  assert.match(assertExplanation(ctx,'good','lost-development').summary,/d5.*Ne7.*Neg8.*Nbd7/);
  ctx.after.lines[0].pv.pop();
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('two ways to take the same pawn can differ in the resulting structure',()=>{
  const ctx=fixture('r1bqk2r/ppp2ppp/2n1pP2/3p4/1b1P1B2/2NB4/PPP2PPP/R2QK1NR b KQkq - 0 7','gxf6',
    [['Qxf6 Be3 e5 Ne2',444]],['gxf6 Be3 e5 a3 Ba5',542]);
  independentLine(ctx,'a3 Ba5 Be3 e5',522);
  assert.match(assertExplanation(ctx,'excellent','stable-exchange').summary,/gxf6.*Qxf6.*f파일에 폰이 겹칩니다/);
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'stable-exchange');
});

test('a delayed capture after a check must be compared through the reply, beyond six plies',()=>{
  const ctx=fixture('rnb1q2r/pp1pkNQ1/3p3p/5p1n/2B1p3/8/PPP2PPP/RN2K2R w KQ - 2 15','Qg6',
    [['Qd4 d5 Qxd5 Kf6 Qd6+ Kg7 Nxh8 Nc6 Bf7',725]],['Qg6 Nf6 Nxh8 Qxh8 Nc3 Nc6 Bb3 a5 O-O-O',563]);
  ctx.after.moveReview.source='search';
  independentLine(ctx,'Nf6 Nxh8 Qxh8 Nc3 Nc6 Bb3 a5 O-O-O',542);
  const insight=assertExplanation(ctx,'good','check-before-exchange');
  assert.match(insight.summary,/Nxh8.*Qxh8.*Qd4.*Qd6\+ Kg7.*Nxh8/);
  assert.ok(insight.alternative.focus.length>=8);
});

test('a longer mating line is replayed to the end and identified as an example',()=>{
  const ctx=fixture('r5nr/ppQbk1pp/4p3/5p2/5B2/2P5/P3PPPP/3RKB1R b K - 4 16','Rc8',
    [['Nf6 f3 b6 Rxd7+ Nxd7 Qd6+ Kd8',944]],['Rc8 Rxd7+ Kf6 Qe5+ Kg6 Qxg7+ Kh5 Qg5#',1200]);
  ctx.after.moveReview.source='search';
  ctx.after.score=ctx.after.lines[0].score=ctx.after.moveReview.score={type:'mate',value:4,winner:'w'};
  const result=assertExplanation(ctx,'inaccuracy','exposed-mate-line');
  assert.match(result.summary,/예를 들어.*Rxd7\+.*Qg5#.*Nf6/);
  assert.doesNotMatch(result.summary,/강제/);
  assert.equal(result.response.focus.length,7);
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'exposed-mate-line');
});

test('a close second pawn push needs both the earlier prediction and the later reply',()=>{
  const fen='rnbqkbnr/pppp2pp/5p2/4p3/3PP3/2N5/PPP2PPP/R1BQKBNR b KQkq - 1 3';
  const played=['d5 Nd4 h4 a6',124];
  const ctx=withPriorLine(fixture(new Chess(fen).move('Nc6').after,'d5',
    [['Nge2 d6 Be3 f5',129],played],played),fen,'Nc6',['Bb4 Bc4 exd4',117],['Nc6 d5 Nd4 h4 c5',133]);
  independentLine(ctx,'Nd4 Bd2 c6 Bd3',131);
  assertExplanation(ctx,'best','corroborated-choice');
  ctx.before.moveReview.pv[2]='c6b8';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('the level pawn exchange ends at the shared captures even if the rook approaches from another file',()=>{
  const ctx=fixture('8/6k1/8/7r/3p4/P4N2/1P6/2K5 b - - 2 55','d3',
    [['Rd5 Kc2 Kf6 Kd3',0],['Kf6 Kd2 Rd5 Kd3',2]],['d3 Kd2 Rf5 Nd4 Rf2+ Kxd3 Rxb2 Kc3',1]);
  ctx.after.moveReview.source='search';
  independentLine(ctx,'Kd2 Rh3 Ne5 Rh2+ Kxd3 Rxb2 Kc3 Re2 Nd3 Ra2 Kb3 Rxa3+ Kxa3',0);
  ctx.after.lines[0].pv.push('g7f6');
  const insight=assertExplanation(ctx,'best','level-resources');
  assert.match(insight.summary,/Rh3.*Kxd3 Rxb2.*폰을 하나씩/);
  assert.equal(insight.response.moves.at(-1).san,'Kxa3');
  assert.equal(ctx.after.lines[0].pv.at(-1),'g7f6');
  ctx.after.lines[0].pv[1]='a8a1';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('a fork of the king and knight is distinguished from a skewer and tied to both lines',()=>{
  const ctx=fixture('6k1/6pp/3N4/1br5/5P2/6PK/8/8 w - - 5 43','Nb7',
    [['Kg2 Rc2+ Kf3 Bc6+ Ke3 Rg2 g4 Rxg4',-602]],['Nb7 Rh5+ Kg2 Bc6+ Kf2 Bxb7 g4 Rd5',-784]);
  independentLine(ctx,'Rd5 g4 Bc6 Kg3 Bxb7 f5 Bc6',-762);
  assert.match(assertExplanation(ctx,'mistake','converging-tactics').summary,/Bc6\+.*왕과 b7의 나이트.*Bxb7.*Kg2/);
  ctx.after.lines[0].pv.length=4;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'mistake');
});

test('a queen pin survives intermediate quiet moves in the independent line',()=>{
  const ctx=fixture('5rk1/4b1pp/2p2n2/8/2KQ4/2N3q1/PPPP4/R7 w - - 2 20','Ne4',
    [['b4 Rd8 Qe3 Qd6 a3 Nd5',-621]],['Ne4 Nxe4 Qxe4 Rf4 Qxf4 Qxf4+ d4',-844]);
  independentLine(ctx,'Nxe4 Qxe4 Rf4 Re1 Qg4 Qxf4 Qxf4+ d4',-876);
  assert.match(assertExplanation(ctx,'mistake','converging-tactics').summary,/Rf4.*e4의 퀸.*c4의 왕.*Qxf4\+.*b4/);
  ctx.after.lines[0].pv.length=5;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'mistake');
});

test('both quiet starts of a mate in three must be proved independently',()=>{
  const ctx=fixture('6R1/8/6R1/1B6/1K1k4/1P5p/r6P/8 b - - 0 50','Rxh2',
    [['Rg2 Bc4 Ke5 Rxg2 hxg2',885]],['Rxh2 Re8 Kd5 Bc4+ Kd4 Rd6#',1000]);
  independentLine(ctx,'Re6 Kd5 Bc4+ Kd4 Rd8#',1000);
  ctx.after.moveReview.source='search';
  ctx.after.score=ctx.after.lines[0].score=ctx.after.moveReview.score={type:'mate',value:3,winner:'w'};
  assert.match(assertExplanation(ctx,'mistake','allows-verified-short-mate').summary,/Re8.*3수.*Rd6#.*Rg2/);
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'allows-verified-short-mate');
});

test('the alternative and both searches must demonstrate checks to share a level grade in a crowded position',()=>{
  const fen='8/p6p/5Q2/p5pk/8/P1N5/4KPPP/2q4r w - - 1 44';
  const ctx=fixture(fen,'Qf3+',[['g4+ Kh4 Qh6+ Kxg4 Qe6+',0],['Qf7+ Kh6 Qf6+ Kh5',0]],
    ['Qf3+ Kg6 Qe4+ Kg7 Qe7+',0]);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'best','balanced-checks');
  assert.match(insight.summary,/Qf3\+.*Kg6.*Qe4\+.*g4\+/);
  assert.doesNotMatch(insight.summary,/무승부|강제/);
  ctx.after.lines[0].pv.length=1;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('a king evasion explains the two checks and both responses from the independent line',()=>{
  const ctx=fixture('8/p3Q1kp/5p2/p5p1/8/P1N5/4KPPP/2q4r b - - 7 40','Kh6',
    [['Kg8 Qe6+ Kg7 Qe7+ Kg8',0],['Kg6 Qe8+ Kg7 Qe7+',0]],['Kh6 Qxf6+ Kh5 g4+ Kh4 Qh6+',0]);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'best','balanced-checks');
  assert.match(insight.summary,/h6.*Qxf6\+.*Kh5.*g4\+.*Kh4/);
  assert.ok(insight.response.focus.length>=4);
  ctx.after.configKey='other';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('an underpromotion and a queen promotion can both be removed to reach bare kings',()=>{
  const ctx=fixture('8/3k1KP1/8/8/8/6r1/8/8 b - - 0 72','Kd8',
    [['Rf3+ Kg6 Rg3+ Kf7',0],['Rg1 g8=Q Rxg8 Kxg8',2]],['Kd8 g8=R+ Rxg8 Kxg8 Kc7',2]);
  ctx.after.moveReview.source='search';
  const child=line(ctx.move.after,'g8=Q+ Rxg8 Kxg8 Ke8',0);
  ctx.after.lines=[child];ctx.after.bestmove=child.pv[0];ctx.after.score=child.score;
  const insight=assertExplanation(ctx,'best','maintains-draw');
  assert.match(insight.summary,/g8=Q\+ Rxg8 Kxg8.*무승부/);
  assert.deepEqual(insight.response.moves.map(step=>step.san),['g8=Q+','Rxg8','Kxg8']);
  ctx.after.moveReview.pv.length=3;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('a narrow second line needs a matching independent continuation, not just a rounded zero',()=>{
  const fen='8/6R1/1ppk1p2/p2r3p/P6r/3N4/1PK5/3R4 b - - 5 38';
  const played=['Rxa4 Rf1 f5 Rg6+ Kd7 Nf4 Rc4+',2];
  const ctx=fixture(fen,'Rxa4',[['Rc4+ Kb3 Rcd4 Kc3 b5',0],played],played);
  ctx.after.score=ctx.after.lines[0].score=cp(0);
  const insight=assertExplanation(ctx,'best','level-confirmed-line');
  assert.match(insight.summary,/a4.*Rf1 f5.*Rg6\+.*d7/);
  assert.ok(insight.response.focus.length>=5);
  ctx.after.lines[0].pv.length=4;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('registered knight development retains its tempo cost and the alternative central capture',()=>{
  const ctx=fixture('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2','Nc3',
    [['exd5 Nf6 d4 Nxd5 c4',64],['e5 c5 d4 Nc6',0]],['Nc3 d4 Nb1 e5 Bc4 Bd6',-23]);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'book','opening-tempo');
  assert.match(insight.summary,/e4.*d4.*Nb1.*exd5/);
  assert.ok(insight.grade.pointsLoss>0.05 && insight.grade.loss===87);
  ctx.after.lines[0].pv.length=2;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'book');
});

test('a registered pawn support explains the open bishop and the opposing advance',()=>{
  const ctx=fixture('rnbqkbnr/ppp1pppp/8/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR b KQkq - 1 2','e6',
    [['Nf6 Bf4 a6 e3',-5]],['e6 e4 dxe4 Nxe4 Nd7 Nf3',46]);
  const insight=assertExplanation(ctx,'book','opening-tempo');
  assert.match(insight.summary,/d5.*f8.*e4.*Nf6/);
  const child=line(ctx.move.after,'Nf3 Nf6 e3 c5 dxc5',25);
  ctx.after.lines=[child];ctx.after.score=child.score;ctx.after.bestmove=child.pv[0];
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'book');
});

function withPriorLine(context,fen,move,best,actual) {
  const prior=new Chess(fen).move(move);
  assert.equal(prior.after,context.move.before);
  const top=line(fen,...best),played=line(fen,...actual);
  context.previousMove=prior;
  context.previous={...context.before,score:top.score,bestmove:top.pv[0],lines:[top]};
  context.before.moveReview={...context.after.moveReview,fen,uci:uciMove(prior),
    beforeBestmove:context.previous.bestmove,beforeScore:top.score,score:played.score,pv:played.pv,source:'search'};
  return context;
}

test('move-order evidence requires a common position and a verified earlier analysis',()=>{
  const fen='r1bqkbnr/ppp1pp1p/2n3p1/3p4/3P1B2/2P2N2/PP2PPPP/RN1QKB1R b KQkq - 0 4';
  const actual=['Nbd2 e6 e3 a6 Qb3',50],prior=['Bf5 e3 e6 Nbd2 f6',64];
  const ctx=withPriorLine(independentLine(fixture(new Chess(fen).move('Bf5').after,'Nbd2',
    [['e3 e6 Nbd2 a6 Qb3',50],actual],actual),'e6 e3 a6 Be2',53),fen,'Bf5',prior,prior);
  const insight=assertExplanation(ctx,'excellent','development-transposition');
  assert.match(insight.summary,/순서.*Nbd2 e6 e3.*e3 e6 Nbd2.*배치와 둘 차례/);
  assert.equal(insight.response.moves[1].after.split(' ')[0],insight.alternative.moves[2].after.split(' ')[0]);
  const grade=()=>classifyMove(ctx.before,ctx.after,ctx.move,ctx);
  ctx.previous.configKey+='-different';
  assert.equal(grade().key,'best');
  ctx.previous.configKey=ctx.before.configKey;
  assert.equal(grade().key,'excellent');
  ctx.before.lines[0].pv[1]='c7c6';
  assert.equal(grade().key,'best');
});

test('a guarded exchange can transpose by taking first without inventing a material gain',()=>{
  const fen='r2qkb1r/ppp1pp2/2n2p1p/3p1b2/3P4/2N1P3/PPP2PPP/R2QKBNR w KQkq - 1 7';
  const actual=['Qd7 Qh5 Bxd3 cxd3 e6',8],prior=['Bd3 Bxd3 Qxd3 Qd7',12];
  const ctx=withPriorLine(independentLine(fixture(new Chess(fen).move('Bd3').after,'Qd7',
    [['Bxd3 cxd3 Qd7 Qh5 e6',7],actual],actual),'Qh5 Bxd3 cxd3 Rg8',29),fen,'Bd3',prior,prior);
  const insight=assertExplanation(ctx,'best','guard-before-exchange');
  assert.match(insight.summary,/f5.*지킵니다.*Qh5 Bxd3 cxd3.*같은 배치/);
  ctx.after.lines[0].pv.push('a1a8');
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('rook check buys an immediate passed pawn advance on the same line',()=>{
  const fen='8/6pk/8/P7/2K3np/7R/1PPP4/8 b - - 2 33';
  const actual=['Rxh4+ Kg6 a6 Kg5 Rd4',865],prior=['Nf2 Rxh4+ Kg6 a6 Kg5',809];
  const ctx=withPriorLine(independentLine(fixture(new Chess(fen).move('Nf2').after,'Rxh4+',
    [['Rh2 g5 Rxf2 g4 a6',881],actual],actual),'Kg6 a6 Nd1 b4',875),fen,'Nf2',prior,prior);
  const insight=assertExplanation(ctx,'best','check-buys-passer-tempo');
  assert.match(insight.summary,/체크.*g6.*a6.*통과 폰.*Rh2.*g4/);
  assert.equal(insight.grade.evidence.branches.alternative.end,5);
  ctx.after.depth--;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('a knight can open a route for one rook while the other rook makes the capture',()=>{
  const fen='6nr/2pb1kpp/Q4p2/3P4/4qB2/2P5/Pr2BPPP/R3K1NR w KQ - 5 18';
  const actual=['Nh6 Nf3 Re8 O-O Rxe2 Nd4',416],prior=['Bxc7 Nh6 Nf3 Re8 Nd2',362];
  const ctx=withPriorLine(independentLine(fixture(new Chess(fen).move('Bxc7').after,'Nh6',
    [['Ne7 Qc4 Qf5 d6+ Nd5',392],actual],actual),'Nf3 Re8 Nd2 Qxg2',357),fen,'Bxc7',prior,prior);
  assert.match(assertExplanation(ctx,'best','knight-clears-rook').summary,/g8.*Re8.*Rxe2.*다른 룩이.*비숍/);
  ctx.before.moveReview.pv[1]='g8e7';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('double bishop check sequence can be avoided by trading before the first check',()=>{
  const actual=['Ne5 Bb4+ Bd2 Bxd2+ Qxd2 d6',108];
  const ctx=independentLine(fixture('rnbqk1nr/ppppb2p/8/3P1pB1/4p3/5N2/PPP2PPP/RN1QKB1R w KQkq - 2 8','Ne5',
    [['Bxe7 Qxe7 Nd4 Nf6',121],['d6 cxd6 Bxe7 Qxe7',119]],actual),'Bb4+ Bd2 Bxd2+ Qxd2 d6',105);
  ctx.after.moveReview.source='search';
  assert.match(assertExplanation(ctx,'mistake','trade-before-bishop-checks').summary,/Bb4\+.*Bxd2\+.*Bxe7/);
  ctx.after.lines[0].pv[2]='b4e7';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'mistake');
});

test('the defended pawn and the two pawn captures belong to different engine replies',()=>{
  const ctx=independentLine(fixture('rn2kbnr/ppp1pppp/3q4/3p4/3P4/2P2P1P/PP2PP2/RNBQKB1R b KQkq - 0 5','e5',
    [['e6 e4 Nd7 Be3',45],['Nd7 e4 e6 Be3',45]],['e5 Qb3 Nd7 Qxb7 Rb8 Qxa7 Qc6',60]),'Qb3 b6 Bg2 Ne7',82);
  ctx.after.moveReview.source='search';
  const insight=assertExplanation(ctx,'mistake','pawn-push-allows-queen-raid');
  assert.match(insight.summary,/Qb3.*b7.*Nd7 Qxb7 Rb8 Qxa7.*e6/);
  assert.doesNotMatch(insight.summary,/b6|반드시/);
  assert.equal(insight.response.moves[1].san,'Nd7');
});

test('the short explanation follows the attacked queen’s countercheck and the block',()=>{
  const actual=['Bf4 Qe7+ Be3 Nd5 Ra1',-1532];
  const ctx=fixture('5b1r/1pq2ppp/1k3n2/2p5/8/4B1P1/b1B1KP1P/3R4 w - - 1 27','Bf4',
    [actual,['Ra1 Bc4+ Bd3 Bxd3+',-1545]],actual);
  const result=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(result.summary,/c7.*퀸.*Qe7\+.*체크.*Be3/);
  assert.ok(result.response.focus.length>=2);
  assert.equal(result.response.moves[1].san,'Be3');
});

test('a co-best development order corroborated both before and after keeps its grade',()=>{
  const fen='rn1qkbnr/p1pbpppp/8/1p6/P1pPP3/2N5/1P3PPP/R1BQKBNR b KQkq - 0 5';
  const actual=['Nf3 e6 Be2 b4 Nb1',61],prior=['c6 Nf3 e6 Be2 b4',70];
  const ctx=withPriorLine(independentLine(fixture(new Chess(fen).move('c6').after,'Nf3',
    [['Be2 e6 Nf3 b4 Nb1',61],actual],actual),'e6 Be2 b4 Nb1 Nf6',60),fen,'c6',prior,prior);
  assert.match(assertExplanation(ctx,'best','development-transposition').summary,/Nf3 e6 Be2.*Be2 e6 Nf3/);
});

test('forcing the king to move before the exchange removes a flight square',()=>{
  const actual=['axb4 axb4+ Kxb3 g6 Ne7+ Kg7',-202];
  const ctx=independentLine(fixture('5rk1/5ppp/2pR4/p4N2/1n2P1n1/PpK5/6PP/8 w - - 0 23','axb4',
    [['Ne7+ Kh8 axb4 axb4+ Kxb3 c5',-186],actual],actual),'axb4+ Kxb3 c5 Rd5 g6',-190);
  const insight=assertExplanation(ctx,'inaccuracy','intermediate-check-before-exchange');
  assert.match(insight.summary,/g6.*Ne7\+.*g7.*먼저 Ne7\+.*Kh8/);
});

test('a counterattack on the other knight changes the checks after the exchange',()=>{
  const ctx=independentLine(fixture('2kr1bnr/pppbq1pp/2np1p2/1N1Pp3/8/1P3N2/PBPQPPPP/R3KB1R b KQ - 0 8','a6',
    [['e4 dxc6 bxc6 Nxa7+ Kb8 Nxc6+ Bxc6',369],['Nd4 Nfxd4 exd4 Nxa7+',437]],['a6 dxc6 bxc6 Na3 d5 e3',530]),
    'dxc6 bxc6 Na3 d5 e3',597);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'good','counterattack-before-knight-loss');
  assert.match(result.summary,/Na3.*Nxa7\+ Kb8 Nxc6\+/);
});

test('a legal defender and a repeated check are explained once and shown in the playback',()=>{
  const knight=['Nf3 Nc6 d4 exd4 Nxd4',22];
  const opening=fixture('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2','Nf3',
    [knight,['Nc3 Nf6 Nf3 Nc6',10]],knight);
  const idea=explainMove(opening.move,opening.before,opening.after,opening);
  assert.match(idea.summary,/Nc6.*e5의 폰.*c6의 나이트가 되잡/);
  const king=['Kf7 Nd6+ Ke7 Nc8+ Kd7',-705];
  const ctx=fixture('4N3/6pp/5k2/5P2/6K1/3b2P1/8/5r2 b - - 10 49','Kf7',[king,['Ke7 Nxg7 Kf7',-684]],king);
  const result=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.equal(result.summary.match(/Nd6\+/g)?.length,1);
  assert.match(result.summary,/Nd6\+.*e7.*Nc8\+/);
  assert.ok(result.response.focus.length>=3);
});

test('the previous preference and a changed reply distinguish competing rook plans, with mutable cache invalidation',()=>{
  const fen='3rr3/1p3pk1/p4np1/3p3p/3P3P/1B4P1/PP3PK1/3RR3 b - - 0 26';
  const played=['Re5 Rd7 Rc1 Red8 Rc5 b6',32];
  const ctx=withPriorLine(independentLine(fixture(new Chess(fen).move('Kf8').after,'Re5',
    [played,['Rxe8+ Rxe8 Kf3 b5 Rc1 Re4',27]],played),'Rd6 Rc1 Rb6 Kf3 Rxe5 dxe5',12),
    fen,'Kf8',['Kf8 Rxe8+ Rxe8 Kf3 Ke7',29],['Kf8 Rxe8+ Rxe8 Kf3 Ke7',29]);
  const result=assertExplanation(ctx,'excellent','competing-plans');
  assert.equal(result.response.moves[0].san,'Rd6');
  assert.equal(result.alternative.moves[0].san,'Rxe8+');
  const grade=()=>classifyMove(ctx.before,ctx.after,ctx.move,ctx);
  const prior=ctx.before.moveReview;
  prior.pv[3]='a1a8';
  assert.equal(grade().key,'best');
  prior.pv[3]='g2f3';
  assert.equal(grade().key,'excellent');
  independentLine(ctx,'Rd6 Rc1 Rb6 Kf3 Rxe5 dxe5',30);
  assert.equal(grade().key,'best');
});

test('a checking knight uncovers the rook even when the two lines use different king escapes',()=>{
  const ctx=independentLine(fixture('r3k2r/p2n1ppp/5q2/Q1p5/3P4/2B1P2P/PP3nP1/2K2R2 w kq - 0 19','dxc5',
    [['Kb1 O-O Ka1 Qe6',-755],['Qb5 O-O Qxd7 Nd3+',-771]],['dxc5 Nd3+ Kc2 Qxf1 Bxg7',-945]),
    'Nd3+ Kd2 Qxf1 b4 O-O',-1028);
  ctx.after.moveReview.depth=15;
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'mistake','knight-check-uncovers-rook');
  assert.match(result.summary,/Nd3\+.*f6.*d2.*Qxf1.*Kb1/);
  ctx.after.moveReview.pv[3]='a1a8';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'knight-check-uncovers-rook');
});

test('a rook behind a departing knight can be taken, with a separate line that keeps the file screened',()=>{
  const ctx=independentLine(fixture('r1b1k2r/pp1p1ppp/8/2p5/8/1K1P4/PP3PPP/RN2qB1R w kq - 0 14','Nc3',
    [['g3 Kd8 f4 c4+',-789],['a4 Kd8 h4 Qc1',-791]],['Nc3 Qe6+ Kc2 Kd8',-714]),'Qxa1 d4 cxd4 Nb5',-935);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'mistake','opens-path-to-rook');
  assert.match(result.summary,/b1.*Qxa1.*되잡을.*g3.*나이트/);
  ctx.after.lines[0].pv[0]='e1a8';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'opens-path-to-rook');
});

test('a misplaced king allows a second check and both checks belong to the core playback',()=>{
  const ctx=fixture('4r3/pkq2p1Q/8/8/8/2B1K2P/PP4P1/8 w - - 1 30','Kd3',
    [['Kf3 Qc4 Qc2 Qxa2',-11]],['Kd3 Qd6+ Kc4 Qe6+ Kc5 a5',-296]);
  const insight=explainMove(ctx.move,ctx.before,ctx.after,ctx);
  assert.match(insight.summary,/Qd6\+.*Qe6\+.*연속 체크.*Kf3/);
  assert.ok(createInsightLine({...ctx,insight},'response').steps.length>=4);
  assert.ok(createInsightLine({...ctx,insight},'alternative').steps.length>=2);
  ctx.after.moveReview.pv[3]='a1a8';
  ctx.after.lines[0].pv[2]='a1a8';
  assert.doesNotMatch(explainMove(ctx.move,ctx.before,ctx.after,ctx).summary,/연속 체크/);
});

test('the king can support a passer even when the opponent blockades it in both lines',()=>{
  const ctx=fixture('5r2/6P1/R7/5PK1/4n3/4k3/8/8 w - - 1 48','Kg4',
    [['Kg6 Rg8 Re6 Kf4',477]],['Kg4 Rg8 Ra7 Rb8',250]);
  assert.match(explainMove(ctx.move,ctx.before,ctx.after,ctx).summary,/Rg8.*g7.*승격 칸.*Kg6.*지켜/);
});

test('choosing the right capturer controls the opposing queen entry square',()=>{
  const ctx=fixture('2r3k1/R2b1p1p/1r1p1np1/1P1Pq3/4P3/N2p1P2/4B1PP/1Q2K2R w K - 0 21','Bxd3',
    [['Qxd3 Bxb5 Nxb5 Rxb5 Qxb5 Qd4',-89]],['Bxd3 Qd4 Kd2 Bxb5 Nxb5 Rxb5 Qxb5 Qxa7',-185]);
  assert.match(explainMove(ctx.move,ctx.before,ctx.after,ctx).summary,/Bxd3.*Qd4.*Qxd3.*d4까지 지킵니다/);
});

test('a pawn capture creates a passed pawn two squares from promotion',()=>{
  const pv=['bxc6 Ke7 Rc1 Rhc8',546];
  const ctx=fixture('1r2k2r/p4p1p/2p5/1P1pP1pb/B7/PP3P2/6PP/R3K2R w k - 1 20','bxc6',[pv],pv);
  assert.match(explainMove(ctx.move,ctx.before,ctx.after,ctx).summary,/c6.*통과 폰.*승격까지 두 칸/);
});

test('the premature pawn push drops a knight to a check even with a narrow root lead',()=>{
  const push=['g6 Rf1 g7 Rxf5+ Ke6 Rg5',-478];
  const ctx=independentLine(fixture('8/8/5K2/2k2NP1/8/3b4/8/6r1 w - - 1 68','g6',
    [push,['Nh6 Kd5 Nf7 Rf1+',-484]],push),'Rf1 g7 Rxf5+ Ke6 Rg5',-551);
  const result=assertExplanation(ctx,'mistake','passer-allows-checking-capture');
  assert.match(result.summary,/Rf1 g7.*Rxf5\+.*나이트.*Nh6/);
  independentLine(ctx,'Rf1 g7 Rxf5+ Ke6 Rg5',-478);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'passer-allows-checking-capture');
});

test('playing the check first lets the queen pick up a second pawn, without asserting a net win',()=>{
  const take=['Qxd4 Be2 g5 Ng2 exd3 Qxd3',-169];
  const ctx=independentLine(fixture('r1bqk1nr/pp2bppp/2p5/8/3PpN2/3P2P1/PP3P1P/R1BQKB1R b KQkq - 0 10','Qxd4',
    [take,['Bb4+ Bd2 Qxd4 Rc1 Qxb2 dxe4',-168]],take),'Be2 g5 Ng2 exd3 Qxd3',-150);
  const result=assertExplanation(ctx,'good','check-before-taking-pawn');
  assert.match(result.summary,/Bb4\+.*Qxd4.*Qxb2.*폰을 두 개/);
  assert.doesNotMatch(result.summary,/2점 이득|반드시/);
  ctx.before.lines[1].pv.length=4;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-before-taking-pawn');
});

test('the checking square is actually covered after the alternative knight move',()=>{
  const ctx=independentLine(fixture('r3kbnr/pp3ppp/8/2pP1b2/2N5/1Bq1BN2/P3KPPP/7R w kq - 1 14','Na3',
    [['Nfe5 f6 g4 fxe5 gxf5',-679],['Rc1 Qb4 Kf1 f6',-717]],['Na3 Qd3+ Ke1 O-O-O',-1082]),
    'Bd3+ Kd1 c4 Re1',-1307);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'mistake','knight-covers-checking-square');
  assert.match(result.summary,/Bd3\+.*Kd1만.*Nfe5.*비숍을 나이트로 잡을/);
  const board=new Chess(result.alternative.moves[0].after);
  board.move('Bd3+');
  assert.ok(board.moves().includes('Nxd3'));
});

test('a missed checking capture is established by prior and current lines even after a regrade',()=>{
  const fen='r3k3/p6p/1p3p2/R5p1/4p3/P3Q1N1/2p1KPPP/1q5R b - - 0 27';
  const ctx=withPriorLine(fixture(new Chess(fen).move('bxa5').after,'Qc5',
    [['Qxe4+ Kf8 Rxb1 cxb1=Q Qxb1',735]],['Qc5 Qb2 Qc6+ Kf7 Qd5+',0]),
    fen,'bxa5',['Kf7 Rd5 Qa2 Rd7+',483],['bxa5 Qxe4+ Kd7 Qxh7+ Kc6',776]);
  ctx.previousGrade={key:'good'};
  const insight=assertExplanation(ctx,'miss','missed-checking-chance');
  assert.match(insight.summary,/Qxe4\+.*폰을.*체크.*바로 되잡을 수 없/);
  ctx.before.moveReview.pv=line(fen,'bxa5 Rc1 Kf7 Qd2',776).pv;
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'blunder');
});

test('two checks before the queen capture are replayed through the bishop recapture',()=>{
  const fen='rnbqk1Br/pp1p2pp/1b6/2p1pP2/1P1P4/2P5/P4PPP/RNBQK1NR b KQkq - 0 7';
  const ctx=withPriorLine(fixture(new Chess(fen).move('cxd4').after,'Bxh7',
    [['Qh5+ Ke7 Bg5+ Kd6 Bxd8 Bxd8 Na3',893]],['Bxh7 Rxh7 Nf3 d5 Nxe5',70]),
    fen,'cxd4',['Rxg8 dxc5 Bc7 Qh5+',510],['cxd4 Qh5+ Ke7 Bg5+ Kd6 Bxd8 Bxd8',885]);
  ctx.previousGrade={key:'mistake'};
  const insight=assertExplanation(ctx,'miss','missed-checking-chance');
  assert.match(insight.summary,/Qh5\+.*Bg5\+.*Bxd8.*퀸.*Rxh7.*비숍/);
  assert.ok(insight.alternative.focus.length>=6);
  ctx.before.moveReview.pv.length=5;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'miss');
});

test('a checking move can reveal another attacker even if the checking knight is captured',()=>{
  const fen='r3k2r/ppp2p1p/2n1bq1B/4p2Q/4N3/2bB4/P1P2PPP/R4RK1 b kq - 1 15';
  const ctx=withPriorLine(fixture(new Chess(fen).move('Qf5').after,'g4',
    [['Nd6+ cxd6 Bxf5 Bxf5 Qxf5 Bxa1',684]],['g4 Qxh5 Nf6+ Ke7 Nxh5 Bxa1',-433]),
    fen,'Qf5',['Qe7 Nxc3 Rg8',438],['Qf5 Nd6+ cxd6 Bxf5 Bxf5 Qxf5',670]);
  const insight=assertExplanation(ctx,'miss','missed-checking-chance');
  assert.match(insight.summary,/Nd6\+.*e4.*d3.*f5.*Bxf5.*퀸/);
  ctx.before.moveReview.pv[3]='a8a7';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'miss');
});

test('a previous mate score requires a complete line and cannot turn current checks into a mate claim',()=>{
  const fen='8/p4R2/3R4/1rp2pk1/1p6/1P6/P4r1P/2B4K b - - 3 40';
  const ctx=withPriorLine(fixture(new Chess(fen).move('Kg4').after,'Rh7',
    [['Rg7+ Kf3 Rg3+ Ke4 Re3+ Kf4 Re7+',1056]],['Rh7 Rf1+ Kg2 Rxc1 Rd2',-29]),
    fen,'Kg4',['f4 Kg1 Rxa2 Rxf4',619],
    ['Kg4 Rg7+ Kf3 Rg3+ Ke4 Re3+ Kf4 Re8+ Rd2 Bxd2+ Kg4 Rg6+ Kf3 Rg3+ Kf2 Be1+ Kf1 Rg1#',1056]);
  ctx.before.moveReview.score={type:'mate',value:9,winner:'w'};
  const insight=assertExplanation(ctx,'miss','missed-checking-chance');
  assert.match(insight.summary,/Rg7\+.*Rg3\+.*Rf1\+.*Rxc1.*비숍/);
  assert.doesNotMatch(insight.summary,/메이트/);
  ctx.before.moveReview.pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'miss');
});

test('two completed searches must agree before changing an ordinary boundary grade',()=>{
  const position='rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const ctx=fixture(position,'d3',[['exd5 Qxd5 Nc3',64],['d3 dxe4 dxe4 Qxd1+ Kxd1',-9]],['d3 dxe4 dxe4 Qxd1+ Kxd1',-9]);
  const grade=()=>classifyMove(ctx.before,ctx.after,ctx.move,ctx);
  assert.equal(grade().key,'mistake');
  assert.equal(grade().severity,2);
  assert.equal(grade().evidence.kind,'contested-position');
  assert.equal(grade().loss,73);
  ctx.after.score=cp(28);
  ctx.after.lines[0].score=ctx.after.score;
  assert.equal(grade().key,'inaccuracy');
  ctx.after.score=cp(-9);
  ctx.after.lines[0].score=ctx.after.score;
  ctx.after.configKey+='-other';
  assert.equal(grade().key,'inaccuracy');
});

test('a queen block preserves the king recapture and the alternative needs a pawn',()=>{
  const ctx=fixture('5k2/2pq2pp/p7/Pp1B4/1Q1P4/7P/2b2PP1/6K1 b - - 2 25','Qe7',
    [['Qd6 Qxd6+ cxd6 Kf1',26],['Qe7 Qd2 Bg6',75]],['Qe7 Qd2 Bg6',75]);
  ctx.after.score=cp(7);
  ctx.after.lines[0].score=ctx.after.score;
  const insight=assertExplanation(ctx,'great','queen-block-king-recapture');
  assert.match(insight.summary,/Qxe7\+.*왕.*Qxd6\+.*cxd6/);
  ctx.after.depth=15;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

for (const [name,fen,primary,runner,expected,reason] of [
  ['a rook left behind has a new attack after a bishop moves',
    'r4rk1/2pq2pp/p7/Pp1p1b2/1Q1P4/5B1P/2P2PP1/R3R1K1 b - - 0 20',
    ['Rae8 Re5 Rxe5 dxe5 Bxh3',35],['Rfe8 Re5 Rxe5 dxe5 c6',81],'preserves-rook-attack',/f8.*Bxh3.*f3/],
  ['a king avoids a later knight check costing the exchange',
    '3k1n2/1p2b3/p3P1p1/2P1rp2/2p4r/P1N1B1RP/KPP5/3R4 b - - 3 31',
    ['Ke8 Bd4 Rxe6 Nd5',0],['Kc8 Na4 Rxe6 Nb6+ Rxb6 cxb6',24],'sidesteps-knight-check',/Nb6\+.*Rxb6 cxb6/],
  ['a king leaves a threatened mating square in time',
    '1r2r1k1/ppp2pp1/2np1q2/8/8/2PBB3/PPP2PPQ/1K5R b - - 1 21',
    ['Kf8 Qg3 Rxe3 Qxe3',30],['g6 Bg5 Re1+ Rxe1 Qxg5',128],'escapes-mate-threat',/Qh8#.*Ke7.*Rxe3/],
  ['a bishop retreats with a threat to give check',
    '1k2r1r1/1pp2p2/p1bpqbp1/7p/2PB2PP/1P1B1P1R/P1PK1Q2/6R1 b - - 10 26',
    ['Be5 Kc1 a5',-112],['a5 a4 Be5 Kc1',-90],'bishop-check-tempo',/Bf4\+.*c1/],
  ['a central break leaves time to prevent a flank push',
    'r1bq2k1/pp1pp1bp/1nn2rp1/8/8/2N2NQ1/PPPB1PPP/2KR1B1R b - - 0 12',
    ['d5 h4 h5',19],['Qf8 h4 d5 h5',65],'break-before-blockade',/d4.*c3 나이트.*h5/],
  ['a pawn attack opens a checking line for the rook',
    '3nr3/pp1k1ppR/8/3p1P2/P1p5/2P2Q2/KPPq2P1/5B2 w - - 0 39',
    ['f6 g5 g3',-84],['Rxg7 Re5 Qg3',-119],'pawn-clears-rook-check',/g7.*g5.*Rxf7\+/],
  ['a queen supports the knight capture with tempo',
    '4Q3/5pbk/3Np2p/p2pq1p1/P5P1/1P5P/5PK1/8 w - - 2 45',
    ['Qd7 d4 Nxf7 Qe4+',-69],['Qc6 Qf4 Qd7 d4',-72],'supports-knight-with-tempo',/Nxf7.*Qf4/],
]) test(name,()=>{
  const ctx=fixture(fen,primary[0].split(' ')[0],[primary,runner],primary);
  assert.match(assertExplanation(ctx,'great',expected).summary,reason);
  ctx.before.lines[1].pv.pop();
  ctx.before.lines[1].pv.push('a1a1');
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,expected);
});

for (const [name,fen,primary,actual,kind,reason] of [
  ['a pawn tempo chases the queen off the diagonal',
    '1r3k2/ppp2pp1/2np1q2/8/8/2PBQ3/PPP2PP1/1K5R b - - 0 23',
    ['g5 a4 Re8 Qh3',25],['Qe5 Be4 Re8 f4 Qe6',91],'allows-pawn-tempo',/f4.*Qe6.*g5.*Rh8\+.*Qxh8/],
  ['a queen could have cut off the escaping king',
    '4rk2/ppp2pp1/2np4/4qP2/4B3/2P1Q3/PPP3P1/1K5R w - - 1 27',
    ['Qg5 f6 Rh8+ Ke7',84],['a4 Ke7 Qf3 Kd7',26],'leaves-king-escape',/e7.*d7.*Qg5.*Rh8\+/],
  ['castling permits an open file check instead of exchanging queens',
    'r4rk1/p3ppbp/1p3np1/3q4/3Q4/1P3PP1/PB3PBP/R3K2R w KQ - 0 14',
    ['Qxd5 Nxd5 Bxg7 Kxg7',0],['O-O-O Rac8+ Kb1 Qa8',-89],'castles-onto-open-file',/Rac8\+.*Qxd5/],
  ['a different recapturing pawn clears a flank file',
    'r2r2k1/pq2ppbp/2n1b1p1/1ppnP3/5B2/2P1NNP1/PP2QPBP/R4RK1 w - - 3 15',
    ['h4 h6 h5 g5',67],['Rfd1 Nxf4 gxf4 Bh6 Ng5 Bxg5 fxg5',19],'misses-pawn-recapture-file',/fxg5.*h4.*hxg5/],
  ['a knight and queen attack could have preceded castling',
    'r3kb1r/3q1pp1/p1p1p1bp/3pP3/2nP4/4BNNP/PP3PP1/2RQ1RK1 w kq - 2 18',
    ['Nh4 Bh7 Qg4 Nxb2 Nh5',0],['Qe2 Be7 b3 Nxe3 Qxe3 O-O',-59],'misses-attack-before-castling',/Nh4.*g4.*h5.*g7/],
  ['an earlier exchange would have kept the queen in range',
    '7b/2qkp3/3p1np1/r5p1/ppnPP3/3Q1P2/NPPB4/1KR2N2 b - - 3 25',
    ['Nxd2+ Nxd2 Nh5 Nxb4 Nf4',64],['Nh5 Nxb4 Nxd2+ Qxd2',96],'delayed-checking-exchange',/Nf4.*Qxd2.*Qxf4/],
  ['the flank race requires a verified pawn advance on both lines',
    'r2qk2r/pp1n4/2pbbp1p/4p1p1/4P3/1PQ1BNP1/P1P2PBP/R4RK1 w kq - 2 14',
    ['Rfb1 a5 a3 Qe7 b4 axb4 axb4',9],['Ne1 h5 h3 h4',-14],'loses-wing-race',/h4.*Rfb1.*b4/],
  ['the order of bishop exchanges decides whether a rook can blockade',
    '2q5/p4rk1/3Pbp2/P1pBp1pp/8/2Q1P1PP/3R4/6K1 w - - 3 37',
    ['Bxe6 Qxe6 h4 Rb7',-18],['Qc4 Bxd5 Qxd5 Rd7',-82],'rook-blockades-passer',/Rd7.*d6.*Bxe6/],
]) test(name,()=>{
  const ctx=fixture(fen,actual[0].split(' ')[0],[primary,actual],actual);
  assert.match(assertExplanation(ctx,'mistake',kind).summary,reason);
  ctx.after.lines[0].pv=['a1a1'];
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,kind);
});

test('a smaller positional edge can still retain the settled material advantage',()=>{
  const context=fixture('7k/p4r2/8/8/8/8/1R6/K5R1 w - - 0 25','Rb3',
    [['Rg3 Rf8 Rb4',630],['Rb3 Rf8 Rb4',505]],['Rb3 Rf8 Rb4',505]);
  const insight=assertExplanation(context,'excellent','retains-material-lead');
  assert.match(insight.summary,/Rf8.*기물 점수 4점/);
  assert.equal(context.after.score.value,505);
});

test('a tied assessment shows the captures that leave too little material to mate',()=>{
  const context=fixture('8/8/5KP1/2k5/8/6r1/8/8 b - - 2 70','Kd6',
    [['Kd4 g7 Ke4 Kf7 Kf5 g8=Q Rxg8 Kxg8',0],['Kd5 g7 Kd4 Kf7 Rf3+ Ke7',0]],
    ['Kd6 g7 Rxg7 Kxg7',0]);
  context.after.moveReview.source='search';
  const insight=assertExplanation(context,'best','maintains-draw');
  assert.match(insight.summary,/Kxg7.*필요한 기물/);
  assert.deepEqual(insight.response.moves.map(step=>step.san),['g7','Rxg7','Kxg7']);
});

test('a king move preserves the checking line that removes the advanced pawn',()=>{
  const fen='8/7k/8/4b3/P5Pp/1P3P2/1q4K1/4Q3 w - - 3 64';
  const context=fixture(fen,'Kf1',
    [['Kf1 h3 Qh4+ Kg7 Qxh3 Qb1+',0],['Kg1 h3 Qe4+ Kg7 Qb7+ Kh6',-55]],
    ['Kf1 h3 Qh4+ Kg7 Qxh3 Qb1+',0]);
  context.after.score=cp(-24);
  context.after.lines[0].score=context.after.score;
  const insight=assertExplanation(context,'great','checks-and-stops-passed-pawn');
  assert.match(insight.summary,/h3로 통과폰.*Qh4\+.*Qxh3/);
  assert.equal(insight.alternative.focus.length,5);
});

test('capturing a pawn can cut the support for an advance against the king',()=>{
  const fen='7b/2qkp3/3p1np1/r5p1/ppnPP3/3QBP2/NPP5/1KR2N2 w - - 2 25';
  const context=fixture(fen,'Bd2',
    [['Nxb4 Bg7 c3 Ke8 Re1',188],['Bd2 a3 b3 Nxd2+ Nxd2',69]],
    ['Bd2 a3 b3 Nxd2+ Nxd2',69]);
  const insight=assertExplanation(context,'miss','missed-capture-of-supporting-pawn');
  assert.match(insight.summary,/Nxb4.*b4.*a3.*b2/);
});

test('a waiting move can lose the pawn supporting an attack on the king',()=>{
  const fen='7b/2qkp3/3p1np1/r5p1/ppnPP3/3Q1P2/NPPB4/1KR2N2 b - - 3 25';
  const context=fixture(fen,'Nh5',
    [['a3 b3 Nxd2+ Nxd2 Nh5',34],['Nxd2+ Nxd2 Nh5 Nxb4',35]],
    ['Nh5 Nxb4 Nxd2+ Qxd2 Qc4',103]);
  const insight=assertExplanation(context,'mistake','loses-pawn-cover-before-advance');
  assert.match(insight.summary,/Nxb4.*b4.*a3.*b2/);
});

test('two complete searches confirming the same central reply support the nearby grade',()=>{
  const fen='4k2r/1p3ppp/p1n1p3/3p4/3P4/2P2N2/PP3PPP/4K2R w Kk - 0 19';
  const context=fixture(fen,'Ng1',
    [['O-O g6 Re1',110],['Ng1 e5 dxe5 Nxe5',70]],['Ng1 e5 dxe5 Nxe5',70]);
  context.after.score=cp(52);
  context.after.lines[0].score=context.after.score;
  const insight=assertExplanation(context,'inaccuracy','confirmed-same-reply');
  assert.equal(insight.response.moves[0].san,'e5');
  assert.equal(context.after.moveReview.score.value,70);
});

test('the two knight entries illustrate the error from an already difficult position',()=>{
  const fen='2r3k1/pp2p1bp/1nq3p1/3b4/2npNB2/P2B4/1PP1QPPP/2K1R2R w - - 11 23';
  const context=fixture(fen,'Qg4',
    [['h4 e5 Bg5 h6 h5 hxg5 hxg6 Na4 b3 Nxa3',-82]],
    ['Qg4 Na4 b4 Ncb2 Qe2 Nc3 Kxb2 Nxe2 Rxe2 Bc4',-522]);
  const insight=assertExplanation(context,'mistake','allows-paired-knight-attack');
  assert.match(insight.summary,/Na4.*Ncb2.*d3 비숍/);
});

test('the rook can save time by supporting a passer already on the sixth rank',()=>{
  const fen='8/pr6/3Pkp2/P3p1p1/2R3P1/4P3/8/6K1 w - - 1 45';
  const context=fixture(fen,'Rc6',
    [['a6 Rb6 Rc7 Rxa6 d7',-118],['Rc6 Rd7 Kf2 Kd5 Rc7 Kxd6',-122]],
    ['Rc6 Rd7 Kf2 Kd5 Rc7 Kxd6',-122]);
  context.after.score=cp(-80);
  context.after.lines[0].score=context.after.score;
  const insight=assertExplanation(context,'great','rook-defends-advanced-pawn');
  assert.match(insight.summary,/Rc6.*d6.*Rd7.*Rb6/);
});

test('a losing position still distinguishes an additional knight loss in two independent lines',()=>{
  const fen='r1bqkb1r/1pp2ppp/3npn2/6B1/p2PN3/1P6/2P2PPP/R2Q1RK1 w kq - 1 12';
  const context=fixture(fen,'bxa4',
    [['Rxa4 Rxa4 Nxd6+ Bxd6 bxa4 Be7 Re1 h6 Be3 h5',-717]],
    ['bxa4 Ndxe4 Bxf6 Nxf6 c4 Ra5 Rb1 Be7 Rb5 Ra6',-1005]);
  const child=line(context.move.after,'Ndxe4 Bxf6 Nxf6 c4 Ra5 c5 Be7 Rb1 O-O',-1019);
  context.after={...context.after,score:child.score,bestmove:child.pv[0],lines:[child]};
  const insight=assertExplanation(context,'mistake','extra-material-loss');
  assert.match(insight.summary,/Ndxe4.*e4.*나이트.*3점/);
});

test('a winning queen offer can still miss a verified four-move finish',()=>{
  const fen='2r4r/5kp1/3b1n1p/P2bq3/R5P1/3K4/2P2P2/8 b - - 4 29';
  const context=fixture(fen,'Qf5+',
    [['Qc3+ Ke2 Rhe8+ Re4 Rxe4+ Kf1 Re1#',-1700]],['Qf5+ gxf5 Rhd8 Ke2 Rc5 Rd4 Rxa5 Rxd5 Rxd5',-1526]);
  const mate={type:'mate',value:-4,winner:'b'};
  context.before.score=mate;
  context.before.lines[0].score=mate;
  context.after.moveReview.beforeScore=mate;
  context.after.moveReview.source='search';
  const insight=assertExplanation(context,'miss','queen-offer-loses-short-mate');
  assert.match(insight.summary,/gxf5.*Qc3\+.*4수.*Re1#/);
  assert.equal(insight.alternative.moves.at(-1).san,'Re1#');
  assert.equal(insight.response.focus.length,1);
  assert.equal(context.after.score.value,-1526);
});

test('a quiet rook move gives a short mate in an already difficult endgame',()=>{
  const context=fixture('6R1/6R1/6p1/1B2k3/1K6/1P5p/r6P/8 b - - 5 49','Kd4',
    [['Kf6 Rxg6+ Ke7 Bc4 Rg2 R6g7+ Kd6 Rd8+ Ke5',917]],
    ['Kd4 Re7 Ra8 Rxa8 g5 Rd8#',1200]);
  const mate={type:'mate',value:3,winner:'w'};
  context.after.score=mate;
  context.after.lines[0].score=mate;
  context.after.moveReview.score=mate;
  context.after.moveReview.source='search';
  const insight=assertExplanation(context,'mistake','allows-verified-short-mate');
  assert.match(insight.summary,/Re7.*3수.*Rd8#.*Kf6/);
});

test('the queen leaves a rook an open file while preparing a verified recapture',()=>{
  const context=fixture('1r2rk2/ppp2pp1/2np1q2/8/8/2PBB3/PPP2PPQ/1K5R w - - 2 22','Qg3',
    [['Qg3 Rxe3 Qxe3 g5 Qh3 Re8',26],['Qh3 Ke7 Bxa7 Ra8 Re1+ Ne5',0]],
    ['Qg3 Rxe3 Qxe3 g5 Qh3 Re8',26]);
  const insight=assertExplanation(context,'great','queen-frees-rook-and-defends');
  assert.match(insight.summary,/h파일.*e3 비숍.*Rxe3.*Qxe3.*Qh3/);
  assert.equal(insight.response.focus.length,2);
});

test('an independently confirmed rook entry explains leaving a guarded square',()=>{
  const context=fixture('1r1r2k1/pB2pp1p/1p4p1/8/5P2/1Pb3P1/P4P1P/1K1R3R w - - 2 20','Bf3',
    [['Rxd8+ Rxd8 Kc2 Bd4 Rd1 Rd7',0],['Ba6 Bd4 Rd2 Rd6 Re1',-16]],
    ['Bf3 Bd2 Be4 e6 Bc6 b5 Kc2 Ba5 Bd7 Rb7',-62]);
  const child=line(context.move.after,'Kg7 Kc2 Bd4 Rhe1 Rbc8+ Kb1 Bc5',-39);
  context.after={...context.after,score:child.score,bestmove:child.pv[0],lines:[child]};
  const insight=assertExplanation(context,'mistake','bishop-vacates-rook-entry');
  assert.match(insight.summary,/b7.*c8.*Rbc8\+.*Rxd8\+/);
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Rbc8+');
});

test('the next move can miss a verified rook entry when a bishop reclaims it',()=>{
  const earlier=fixture('1r1r2k1/pB2pp1p/1p4p1/8/5P2/1Pb3P1/P4P1P/1K1R3R w - - 2 20','Bf3',
    [['Rxd8+ Rxd8 Kc2 Bd4 Rd1 Rd7',0]],['Bf3 Bd2 Be4 e6 Bc6 b5',-62]);
  const opportunity='Kg7 Kc2 Bd4 Rhe1 Rbc8+ Kb1 Bc5';
  const seen=line(earlier.move.after,opportunity,-39);
  earlier.after={...earlier.after,score:seen.score,bestmove:seen.pv[0],lines:[seen]};
  const context=fixture(earlier.move.after,'e6',[[opportunity,-39]],
    ['e6 Be2 Bb4 Rhf1 Kg7 a4 Rbc8 Ba6 Rxd1+ Rxd1',-31]);
  context.previousMove=earlier.move;
  context.previousGrade=classifyMove(earlier.before,earlier.after,earlier.move,earlier);
  const insight=assertExplanation(context,'miss','missed-open-rook-entry');
  assert.match(insight.summary,/Rbc8\+.*Ba6.*c8/);
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Ba6');
});

test('the supporting rook makes a checking entry and subsequent exchange possible',()=>{
  const context=fixture('1k4r1/1pp1rp2/p1bpq1p1/7p/2PB1bPP/1PPB1P2/P1K2Q2/6RR b - - 4 29','Rge8',
    [['Rge8 Ba7+ Ka8 Bd4 b6 g5 Kb8',-139],['hxg4 Rxg4 Be5 h5 Bxd4 cxd4 Qf6',-80]],
    ['Rge8 Ba7+ Ka8 Bd4 b6 g5 Kb8',-139]);
  const child=line(context.move.after,'gxh5 gxh5 c5 Qd7 cxd6 Qxd6 Bc5 Re2+ Bxe2 Qd2+ Kb1 Rxe2 Rg8+',-101);
  context.after={...context.after,score:child.score,bestmove:child.pv[0],lines:[child]};
  const insight=assertExplanation(context,'great','doubled-rooks-enter-with-check');
  assert.match(insight.summary,/e7.*Re2\+.*Bxe2.*e8.*Rxe2/);
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Rxe2');
});

test('a pawn exchange lets the queen start checks that the pawn push can answer',()=>{
  const context=fixture('3nr3/pp1k1ppR/5P2/3p4/P1p5/2P2Q2/KPPq2P1/5B2 b - - 0 39','gxf6',
    [['g6 Bd3 Qg5 Qh3+ Kd6 Rh8',-39],['g5 g3 Kd6 Qf5 g4',-38]],
    ['gxf6 Qxf6 Qd1 Qf5+ Kc7 Qf4+ Kd7',0]);
  const insight=assertExplanation(context,'mistake','pawn-exchange-allows-queen-checks');
  assert.match(insight.summary,/Qxf6.*Qf5\+.*Qf4\+.*g6.*gxf5/);
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Qf4+');
});

test('an equal pawn exchange can concede an outside passed pawn in a rook endgame',()=>{
  const context=fixture('8/3k4/p2r1p2/P1R3p1/4p1P1/4P3/8/4K3 w - - 6 54','Rc4',
    [['Rf5 Rc6 Rd5+ Ke6 Rf5 Rc1+ Kf2 Rc2+',-124],['Ke2 Rc6 Rf5 Ke6',-124]],
    ['Rc4 Rd5 Rxe4 Rxa5 Ke2 Rd5 Ra4 a5 Ra1',-105]);
  const insight=assertExplanation(context,'mistake','outside-passed-pawn');
  assert.match(insight.summary,/a6 폰이 통과폰/);
  assert.equal(insight.grade.pointsLoss,0);
  assert.ok(insight.response.focus.length>=7,'the replay shows the advanced passer instead of ending at the first capture');
  assert.equal(needsContextualReview(context.before,context.after,context.move),false);
});

test('two ways to take the same pawn can differ because one permits a queen counterattack',()=>{
  const context=fixture('7b/2qkp3/3p2p1/r5pn/ppnPP3/3Q1P2/NPPB4/1KR2N2 w - - 4 26','Bxb4',
    [['Nxb4 Nxd2+ Qxd2 Qc4 c3',100],['Ne3 Nxe3 Bxe3',55]],
    ['Bxb4 Nf4 Bxa5 Nxd3 Bxc7 Nxc1 Nxc1 Kxc7 c3',35]);
  const insight=assertExplanation(context,'miss','missed-queen-counterattack');
  assert.match(insight.summary,/Nf4.*d3 퀸/);
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Kxc7');
});

test('a contextual fixed-depth comparison feeds the grade and the matching explanation',async()=>{
  const fen='8/6bk/8/p3q1p1/P5P1/1P5P/5PK1/3Q4 b - - 0 56';
  const context=fixture(fen,'Qe4+',
    [['Qe4+ f3 Qd4 Qb1+ Kh8 Qc1',-94],['Bf8 Qf3 Kg7 Qb7+ Kg6',-60]],
    ['Qe4+ f3 Qd4 Qb1+ Kh8 Qc1',-94]);
  const {before,after,move,game}=context;
  const plan=contextualReviewPlan(before,after,move);
  assert.equal(plan.kind,'check-allows-counterplay');
  assert.equal(plan.depth,23);
  const best=line(fen,'Bf8 Qf3 Kg7 Qb7+ Qe7 Qa8',-85,1,23);
  const played=line(fen,'Qe4+ f3 Qe5 Qd3+ Kh6 h4 gxh4 Qd2+',-51,2,23);
  const calls=[];
  const engine={
    async reset(){calls.push('reset');},
    async analyze(position,options){
      assert.equal(position.fen(),fen);
      assert.deepEqual(options.searchMoves,plan.roots);
      assert.equal(options.depth,23);
      assert.equal(options.movetime,undefined);
      calls.push('search');
      return {multipvComplete:true,searchMode:'depth',depth:23,lines:[best,played],score:best.score,bestmove:best.pv[0]};
    },
  };
  context.after=await reviewMove(engine,gameAt(game,0),before,after,move,{depth:16,searchMode:'depth',movetime:600});
  assert.deepEqual(calls,['reset','search']);
  assert.equal(context.after.score,after.score);
  assert.equal(context.after.lines,after.lines);
  assert.equal(needsContextualReview(before,context.after,move),false);
  const insight=assertExplanation(context,'mistake','check-allows-counterplay');
  assert.match(insight.summary,/f3.*e4 퀸.*Qd3\+/);
  assert.match(insight.summary,/h4/);
  assert.equal(insight.response.moves[2].san,'Qd3+');
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Qd2+');

  const unchanged=await reviewMove(engine,gameAt(game,0),before,context.after,move,{depth:16,searchMode:'depth'});
  assert.equal(unchanged,context.after);
  assert.deepEqual(calls,['reset','search']);

  const review=context.after.moveReview.contextReview;
  review.result.lines[1].pv[2]='a1a8';
  assert.equal(classifyMove(before,context.after,move,context).key,'best');
});

test('a king step that opens a checked diagonal is compared through the bishop check',()=>{
  const fen='1k2r1r1/1pp2p2/p1bpqbp1/7p/2PB2PP/1P1B1P1R/P1P2Q2/2K3R1 w - - 9 26';
  const context=fixture(fen,'Kd2',
    [['a4 a5 Kb1 Rh8 Kc1 Be5',-62],['Kb1 Rh8 a4 a5 Ka2 Bxd4',-67]],
    ['Kd2 Be5 Kc1 f5 g5 Bf4+ Kb1 Re7',-124]);
  const insight=assertExplanation(context,'mistake','king-exposed-to-bishop');
  assert.match(insight.summary,/Be5.*c1.*Bf4\+/);
  assert.equal(insight.response.moves[insight.response.focus.length-1].san,'Bf4+');
  const safe=fixture(fen,'Kd2',
    [['a4 a5 Kb1 Rh8 Kc1 Be5',-62],['Kb1 Rh8 a4 a5 Ka2 Bxd4',-67]],
    ['Kd2 Be5 Qe3 hxg4',-124]);
  assert.equal(classifyMove(safe.before,safe.after,safe.move,safe).evidence,undefined);
});

test('a rook accepts an equal exchange to create a distant passed pawn',()=>{
  const fen='8/3k4/p2r1p2/P5p1/2R1p1P1/4P3/8/4K3 b - - 7 54';
  const actual='Rd5 Rxe4 Rxa5 Ke2 Rc5 Rb4 Kc7 Kd3 a5';
  const competitor='Re6 Rb4 Kc6 Rb6+ Kd5 Rb7 Rc6 Kf1';
  const context=fixture(fen,'Rd5',[[actual,-138],[competitor,-111]],[actual,-138]);
  const insight=assertExplanation(context,'great','creates-outside-passer');
  assert.match(insight.summary,/Rxe4.*Rxa5.*a6 폰이 통과폰/);
  const tied=fixture(fen,'Rd5',[[actual,-138],[competitor,-138]],[actual,-138]);
  assert.equal(classifyMove(tied.before,tied.after,tied.move,tied).key,'best');
});

test('an offer of another piece links the grade to the concrete check after acceptance',()=>{
  const fen='1r3rk1/ppp2ppp/2np1b2/7b/q6P/2PBBN2/PPP2PPQ/1K1R3R w - - 13 17';
  const played='Ng5 h6 g4 Bxg4 f3 Rfe8 Bc1 Be6 Nxe6';
  const context=fixture(fen,'Ng5',[[played,101],['Qh3 g6 Rde1 Rfe8 Bg5 Bg4',34]],[played,101]);
  const source=line(context.move.after,'Bxd1 Bxh7+ Kh8 Rxd1 Rbe8 Bf5 Ne5',78,1,16);
  const capture=source.pv[0];
  context.after.moveReview.sacrificeReview={version:1,status:'verified',fen:context.move.after,rootFen:fen,
    uci:uciMove(context.move),configKey:context.before.configKey,requestedDepth:15,restrictedMoves:[capture],
    branches:[{...source,capture,status:'verified',multipvComplete:true,verified:true,source:'candidate',bestResponse:false}]};
  const explanation=assertExplanation(context,'brilliant','sacrifice-opens-king-attack');
  assert.match(explanation.summary,/Bxd1.*d1 룩.*Bxh7\+.*g5의 나이트/);
});

test('giving up the blocker to remove a promotion pawn identifies the saving defense',()=>{
  const fen='5n2/1p3k2/p7/2P2r2/2pR2R1/P7/KPP2p2/6Br w - - 0 42';
  const played='Bxf2 Rxf2 Rxc4 Rd1 c6 bxc6 Rxc6 Rf6';
  const context=fixture(fen,'Bxf2',[[played,0],['Rdf4 f1=Q Rxf1 Rxf1 Rxc4 Rhxg1',-652]],[played,0]);
  const explanation=assertExplanation(context,'great','stops-immediate-promotion');
  assert.match(explanation.summary,/Bxf2.*Rxf2.*f1=Q/);
  assert.equal(explanation.alternative.moves[1].promotion,'q');
});

test('a king retreat is a mistake when it stops defending against a checked capture',()=>{
  const fen='4R1k1/p1P4p/3r4/2r3P1/B2p1p2/PP3P2/6P1/4K2R b - - 0 30';
  const context=fixture(fen,'Kf7',
    [['Kg7 Rh6 Rxc7 Rxd6 Rc2 Rxd4 Rb2 Rxf4 Rb1+ Kf2',752]],
    ['Kf7 Rxh7+ Kg6 Rh6+ Kg7 Rxd6 Rxc7 Rxd4 Rc1+ Kd2',1052]);
  const insight=assertExplanation(context,'mistake','allows-rook-checks');
  assert.match(insight.summary,/Rxh7\+.*Rh6\+.*Rxd6.*Kg7/);
});

test('the coach follows the exchange when a passive rook move gives the promotion tempo away',()=>{
  const fen='3r1rk1/p6p/2P1P1b1/6P1/B2p1p2/PP3P2/4R1P1/4K2R b - - 0 26';
  const context=fixture(fen,'Rf5',
    [['d3 Re5 Rf5 Rxf5 d2+ Ke2 Bxf5 c7 Rc8 e7 Bg6 Kxd2 Rxc7',586]],
    ['Rf5 e7 Rc8 Rh6 Rc5 Rxg6+ hxg6 e8=R+ Rxe8 Rxe8+ Kg7 Re7+ Kf8 Rxa7',647]);
  const insight=assertExplanation(context,'mistake','misses-passed-pawn-counterplay');
  assert.match(insight.summary,/e7.*c6.*d3.*d2\+/);
  assert.ok(insight.response.moves.slice(0,insight.response.focus.length).some(step=>step.promotion==='r'));
});

test('a retreat can miss the chance to drive away the very piece attacking it',()=>{
  const fen='1r4k1/5ppp/2R5/4nN2/1p2P3/1K6/6PP/8 w - - 1 26';
  const context=fixture(fen,'Ra6',
    [['Rc5 Nd3 Rc7 h6 Nd6 Ra8 Kc4 Ne5+',-62]],
    ['Ra6 g6 Ne3 Nd3 Rc6 Ra8 Nc2 Rd8 Rc4',-94]);
  const insight=assertExplanation(context,'miss','missed-retreat-with-tempo');
  assert.match(insight.summary,/Rc5.*e5 나이트.*Nd3/);
});

test('a new rook loss takes precedence over an inherited missed opportunity',()=>{
  const priorFen='4r3/pk1q1p1Q/8/8/8/2BK3P/PP4P1/8 w - - 3 31';
  const previousMove=new Chess(priorFen).move('Kc4');
  const context=fixture(previousMove.after,'Re4+',
    [['a5 Kb3 Qd5+ Kc2 Re2+ Kc1 Rxg2 Qh4',-455]],
    ['Re4+ Qxe4+ Ka6 Kb3 Qd1+ Ka3 Qd6+ b4 f5',761]);
  const previousBest=line(priorFen,'Kc2 Re2+ Kc1 Qd5 Qh4 a5 a3',-185);
  context.previousMove=previousMove;
  context.previous={...context.before,score:previousBest.score,bestmove:previousBest.pv[0],lines:[previousBest]};
  context.before.moveReview={...context.after.moveReview,fen:priorFen,uci:uciMove(previousMove),
    beforeBestmove:previousBest.pv[0],beforeScore:previousBest.score,score:context.before.score,
    pv:[uciMove(previousMove),...context.before.lines[0].pv],source:'search'};
  const explanation=assertExplanation(context,'blunder','concedes-material');
  assert.match(explanation.summary,/Qxe4\+.*룩을.*5점/);
});

test('taking a pawn can leave a threatened knight that the earlier capture could defend',()=>{
  const priorFen='r5k1/6pq/8/b7/1p2Qp2/P1N5/8/4R1K1 b - - 0 25';
  const previousMove=new Chess(priorFen).move('Kh8');
  const context=fixture(previousMove.after,'Qxf4',
    [['axb4 Bxb4 Qxb4 Qg6',-25]],
    ['Qxf4 bxc3 Kg2 Bb6',-527]);
  const previousBest=line(priorFen,'bxc3',-258);
  context.previousMove=previousMove;
  context.previous={...context.before,score:previousBest.score,bestmove:previousBest.pv[0],lines:[previousBest]};
  context.before.moveReview={...context.after.moveReview,fen:priorFen,uci:uciMove(previousMove),
    beforeBestmove:previousBest.pv[0],beforeScore:previousBest.score,score:context.before.score,
    pv:[uciMove(previousMove),...context.before.lines[0].pv],source:'candidate'};
  const insight=assertExplanation(context,'blunder','concedes-material');
  assert.match(insight.summary,/bxc3.*나이트.*axb4.*2점/);
});

test('a quiet, verified mate in three still establishes a missed finish',()=>{
  const fen='6R1/6R1/6p1/1B6/1K1k4/1P5p/r6P/8 w - - 6 50';
  const context=fixture(fen,'Rxg6',
    [['Re7 Ra8 Rxa8 g5 Rd8#',3],['Re8 Ra7 Rxa7 g5 Rd7#',3]],
    ['Rxg6 Ke5 Re8+ Kf4 Re2 Ra7 Rf6+ Kg5 Re5+ Kxf6 Re2',844]);
  const score={type:'mate',value:3,winner:'w'};
  context.before.score=score;
  for (const choice of context.before.lines) choice.score=score;
  context.after.moveReview.beforeScore=score;
  const explanation=assertExplanation(context,'miss','missed-verified-mate-in-three');
  assert.match(explanation.summary,/Re7.*3수.*Rd8#/);
});

test('matching move orders distinguish an immediate recapture from keeping a promoted piece',()=>{
  const fen='6k1/p1P1P2p/3r2b1/2r3P1/B2p1p2/PP3P2/4R1P1/4K2R w - - 1 29';
  const actual=['e8=Q+ Bxe8 Rxe8+ Kg7',1060];
  const ctx=independentLine(fixture(fen,'e8=Q+',[actual,['e8=R+ Bxe8 Rxe8+ Kg7',1039]],actual),'Bxe8 Rxe8+ Kg7 Rh6',861);
  const found=assertExplanation(ctx,'excellent','promotion-into-recapture');
  assert.match(found.summary,/Bxe8.*Rxe8\+.*비숍.*e8=R\+/);
  assert.equal(found.grade.evidence.branches.response.end,2);
  assert.equal(found.grade.evidence.branches.alternative.end,3);
  independentLine(ctx,'Kg7',861);
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('matching move orders show which check buys time to take the queen without claiming a forced king move',()=>{
  const fen='3r1b1r/1ppkq1pp/p6n/3ppp2/8/BPQ2NPB/P1P1PP1P/R3K2R w KQ - 0 16';
  const actual=['Nxe5+ Kc8 Bxe7 Bxe7 O-O-O Bf6',779];
  const ctx=independentLine(fixture(fen,'Nxe5+',[['Bxe7 Bxe7 O-O-O Kc8 Nxe5 Bf6',783],actual],actual),
    'Kc8 Bxe7 Bxe7 O-O-O Bf6',790);
  const found=assertExplanation(ctx,'best','check-gains-move-order');
  assert.match(found.summary,/Nxe5\+.*폰.*Kc8.*Bxe7.*퀸/);
  assert.doesNotMatch(found.summary,/해야|강제|유일/);
  assert.equal(found.grade.evidence.branches.response.end,4);
  assert.equal(found.grade.evidence.branches.alternative.end,5);
  independentLine(ctx,'Ke8',790);
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'excellent');
});

test('matching move orders identify when a check can wait until the queen is taken',()=>{
  const fen='3r1b1r/1ppkq1pp/p4p1n/3pp3/8/BPQ2NP1/P1P1PP1P/R3KB1R w KQ - 0 15';
  const actual=['Bh3+ f5 Bxe7 Bxe7 Qxe5',783];
  const ctx=fixture(fen,'Bh3+',[actual,['Bxe7 Bxe7 Bh3+ f5 Qxe5',759]],actual);
  assert.match(assertExplanation(ctx,'excellent','check-before-taking-queen').summary,/Bh3\+.*f5.*Bxe7.*퀸/);
  ctx.before.lines[1].pv.push('h8h1');
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-before-taking-queen');
});

test('matching move orders replay an attack on two pieces through castling and reject incomplete evidence',()=>{
  const fen='r1bqk2r/ppp2ppp/2n1pn2/3p4/3P1N2/2PBP3/PP3PPP/RN1QK2R b KQkq - 0 7';
  const actual=['e5 Nh5 e4 Bc2 O-O Nd2',-13];
  const ctx=independentLine(fixture(fen,'e5',[actual,['O-O Nd2 e5 Nh5 e4 Bc2',-3]],actual),'Nh5 O-O Nxf6+',-6);
  const found=assertExplanation(ctx,'excellent','chase-before-castling');
  assert.match(found.summary,/f4 나이트.*d3 비숍.*O-O/);
  assert.equal(found.grade.evidence.branches.response.end,5);
  assert.equal(found.grade.evidence.branches.alternative.end,6);
  ctx.before.lines[1].pv.pop();
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('matching move orders require a concrete benefit from moving the king first',()=>{
  const attack=['f5+ Kf7 Ne4 Rb2 Kf3',705];
  const active=independentLine(fixture('3B4/6p1/6kp/8/5PK1/2P3N1/2r5/7R w - - 4 44','f5+',
    [['Ne4 Kf7 f5 Ra2 Bb6',717],attack],attack),'Kf7 Ne4 g6 f6',668);
  assert.match(assertExplanation(active,'best','check-gains-move-order').summary,/Ne4.*f6 칸/);
  const check=['h4+ Kh6 Kf2 g6 c4',909];
  const quiet=independentLine(fixture('4r3/6pp/5p2/B5k1/5N2/2PR1PP1/2n4P/6KR w - - 3 32','h4+',
    [['Kf2 Kh6 h4 g6 c4',910],check],check),'Kh6 Kf2 g6 c4',889);
  assert.doesNotMatch(assertExplanation(quiet,'excellent','check-gains-move-order').summary,/폰이 다음/);
});

test('a different reply to the check can also concede the queen for a bishop',()=>{
  const fen='3r1b1r/1ppkq1pp/p4p1n/3pp3/8/BPQ2NP1/P1P1PP1P/R3KB1R w KQ - 0 15';
  const actual=['Bh3+ Qe6 Bxe6+ Kxe6 Bxf8 Rhxf8',819];
  const ctx=independentLine(fixture(fen,'Bh3+',[actual,['Bxe7 Kxe7 Bh3 c6',812]],actual),
    'f5 Bxe7 Bxe7 Nxe5+',766);
  const found=assertExplanation(ctx,'excellent','check-displaces-hanging-queen');
  assert.match(found.summary,/Qe6 Bxe6\+ Kxe6.*Bxe7.*Kxe7/);
  ctx.after.lines[0].pv.pop();
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'check-displaces-hanging-queen');
});

test('the other rook must actually be able to recapture after the exchange',()=>{
  const previousMove=new Chess('r7/PR5p/3kp1p1/8/R1Pb4/4p3/4KpPP/8 b - - 0 46').move('Rxa7');
  const played=['Rbxa7 Bxa7 Rxa7 h5 Ra1 Kc7',694];
  const ctx=independentLine(fixture(previousMove.after,'Rbxa7',
    [['Raxa7 h6 Ra6+ Ke5 Rd7 g5',697],played],played),'h6 Rf7 Kc5 Ra6',662);
  ctx.previousMove=previousMove;
  const result=assertExplanation(ctx,'best','supported-rook-recapture');
  assert.match(result.summary,/Bxa7.*a4 룩.*Rxa7.*Raxa7/);
  assert.equal(result.grade.evidence.branches.response.end,2);
  independentLine(ctx,'h6',662);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'supported-rook-recapture');
});

test('a queen check seen only after the pawn grab is the reply shown by the bulb',()=>{
  const played=['Qxg5 Qe2 Qf6+ Kb1 Qc3',-2];
  const ctx=independentLine(fixture('1k6/2p5/pp6/2q3P1/P7/1P3Q2/1K6/8 b - - 2 40','Qxg5',
    [played,['Qe5+ Qc3 Qxg5 Qc2',0]],played),'Qf8+ Ka7 Qf2',0);
  const result=assertExplanation(ctx,'excellent','check-first-before-pawn');
  assert.match(result.summary,/Qf8\+.*Qe5\+.*Qc3.*Qxg5/);
  assert.equal(result.response.moves[0].san,'Qf8+');
  assert.equal(result.grade.evidence.branches.alternative.end,3);
  independentLine(ctx,'Qe2 Qf6+ Kb1',0);
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('rook fork compensation has to be reproduced through the second capture',()=>{
  const ctx=independentLine(fixture('2k4N/p2n2pp/8/p1B4b/8/8/PPPK1PPP/4R3 w - - 3 23','Re7',
    [['Bd4 a4 Bxg7 a5',921],['Bd6 a4 Kc1 Nf6',898]],['Re7 Nxc5 Re5 Nd7 Rxh5 Nf6',825]),
    'Nxc5 Re5 Nd7 Rxh5 Nf6',841);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'best','rook-fork-recovers-exchange');
  assert.match(result.summary,/Nxc5.*Re5.*c5 나이트.*h5 비숍.*Nd7.*Rxh5/);
  assert.equal(result.grade.evidence.branches.response.end,4);
  for (const pv of ['Nxc5 Re5 Nd7','Nxc5 Re5 Nd7 Rxa5']) {
    independentLine(ctx,pv,841);
    assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'rook-fork-recovers-exchange');
  }
});

test('a knight retreat threatens the rook on its old square before it moves away',()=>{
  const ctx=independentLine(fixture('8/8/1kN5/p5P1/5r2/P7/2R4P/6K1 w - - 1 43','Ne7',
    [['Ne5 Re4 Nf3 Kb5',768],['g6 Rg4+ Rg2 Rc4',768]],['Ne7 Rf7 Nd5+ Kb5',675]),
    'Rf7 Nd5+ Kb5 Rg2',698);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'best','knight-retreat-prepares-fork');
  assert.match(result.summary,/d5.*왕.*f4 룩.*Rf7.*Nd5\+/);
  ctx.after.configKey='different-search';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'knight-retreat-prepares-fork');
});

test('removing the last pawn ahead earns specific evidence instead of a generic matching reply',()=>{
  const actual=['Rxh7 Re8 Rf7 Re4 Rxf5',427];
  const ctx=independentLine(fixture('5r2/p3R2p/1kp5/1p1p1pP1/1P1P1P1P/8/P7/6K1 w - - 6 33','Rxh7',
    [['h5 a5 bxa5+ Kxa5 Rxh7 Kb4',496],actual],actual),'Re8 Rf7 Rh8 Rxf5',475);
  const result=assertExplanation(ctx,'best','remove-blocker-before-push');
  assert.match(result.summary,/h4 폰을 통과폰.*h5.*Kxa5 Rxh7/);
  assert.equal(result.grade.evidence.branches.alternative.end,5);
  independentLine(ctx,'Re8 Rh6',475);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'remove-blocker-before-push');
});

test('a rook check separates the king from a pawn before the promotion exchange',()=>{
  const ctx=independentLine(fixture('8/R6p/4p1p1/2k5/2P5/4p3/4KpPP/8 w - - 1 49','Rc7+',
    [['Rxh7 f1=R Kxf1 Kxc4',837],['Rf7 f1=Q+ Rxf1 Kd4',729]],['Rc7+ Kb6 Rxh7 e5',827]),
    'Kd6 Rxh7 Ke5 Rf7',801);
  ctx.after.moveReview.source='search';
  const result=assertExplanation(ctx,'best','rook-check-before-pawn-grab');
  assert.match(result.summary,/Kb6.*c4 폰.*Rxh7.*f1=R Kxf1 Kxc4/);
  ctx.before.lines[0].pv[3]='c5c1';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'rook-check-before-pawn-grab');
});

test('a blocked pawn that drops in both branches is not described as a passed pawn',()=>{
  const played=['Kxg5 Rxc3 Kf6 Kc1',1248];
  const ctx=independentLine(fixture('8/7p/2B3p1/5kP1/8/R1p5/P1P1P2P/1K6 b - - 0 35','Kxg5',
    [played,['Kf4 Rxc3 Kxg5 a4',1288]],played),'Rxc3 Kf6 a4',1266);
  const result=assertExplanation(ctx,'excellent','king-capture-and-blocked-pawn');
  assert.match(result.summary,/앞이 막힌 c3 폰.*Kf4.*Rxc3.*Kxg5/);
  assert.doesNotMatch(result.summary,/통과폰/);
});

function losingMateFixture(fen,san,first,second,played,reply,top,actual) {
  const ctx=independentLine(fixture(fen,san,[[first,-top],[second,-top]],[played,-actual]),reply,-actual);
  const mate=n=>({type:'mate',winner:'b',value:-n});
  ctx.before.score=ctx.before.lines[0].score=ctx.before.lines[1].score=ctx.after.moveReview.beforeScore=mate(top);
  ctx.after.score=ctx.after.lines[0].score=ctx.after.moveReview.score=mate(actual);
  ctx.after.moveReview.source='search';
  return ctx;
}

test('a pawn attack on the queen allows checks all the way to mate in both searches',()=>{
  const ctx=losingMateFixture('r6r/5kp1/3b1n1p/P2b3q/8/4K3/2P2PP1/R7 w - - 0 27','g4',
    'Kd2 Bf4+ Kd3 Be4+ Kc4 Rhc8+ Kb4 Bd6+ Kb3 Qb5+ Ka2 Rxc2#',
    'Kd3 Qf5+ Ke2 Qg4+ Kf1 Rhe8 f3 Qc4+ Kg1 Qd4+ Kf1 Bc4#',
    'g4 Qe5+ Kd3 Qe4+ Kd2 Qd4+ Kc1 Bf4+ Kb1 Rhb8#',
    'Qe5+ Kd3 Qe4+ Kd2 Qd4+ Kc1 Bf4+ Kb1 Qb4#',6,5);
  const found=assertExplanation(ctx,'mistake','queen-escapes-with-check');
  assert.match(found.summary,/Qe5\+.*Bf4\+.*Kb1.*Qb4#.*Kd2/);
  assert.equal(found.grade.loss,0);
  assert.equal(found.grade.evidence.branches.response.end,9);
  assert.equal(found.response.moves.at(-1).san,'Qb4#');
  assert.doesNotMatch(found.summary,/Rhb8#/);
  ctx.before.lines[1].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'mistake');
});

test('a promoted queen protects the mating queen after the rook is taken',()=>{
  const ctx=losingMateFixture('7R/7p/q1k1p3/6p1/3K4/8/4p1PP/8 w - - 0 57','Rxh7',
    'Ke5 e1=Q+ Kf6 Qf2+ Ke7 Qb7+ Kxe6 Qd7+ Ke5 Qf4#',
    'Rc8+ Qxc8 Ke5 e1=Q+ Kf6 Qh8+ Kf7 Qf1+ Kxe6 Qff6#',
    'Rxh7 Qa4+ Kd3 e1=Q Rc7+ Kxc7 g3 Qae4#','e1=Q Rc7+ Kxc7 g4 Qa4+ Kd3 Qae4#',5,4);
  const found=assertExplanation(ctx,'mistake','promotion-covers-mating-queen');
  assert.match(found.summary,/e1=Q.*Rc7\+.*Kxc7.*e1 퀸.*e4.*Qae4#/);
  assert.equal(found.grade.evidence.branches.response.end,7);
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'promotion-covers-mating-queen');
});

test('an independent cp line confirms the queen pin but does not supply the mate example',()=>{
  const ctx=independentLine(fixture('6k1/1b3ppp/pb2p3/1p2P3/1P2BPnP/P1r5/1B1rQ2P/R4R1K w - - 1 24','Qxd2',
    [['Bxb7 Rxe2 Rf2 Nxf2+ Kg2 Rxb2',-1902],['Qf2 Nxf2+ Rxf2 Bxe4+ Kg1',-2892]],
    ['Qxd2 Bxe4+ Qg2 Rc2 Rf2 Nxf2+ Kg1 Nd3+ Qf2 Rxf2 Bd4 Bxd4 h3 Rd2+ Kf1 Bg2#',-8]),
    'Bxe4+ Qg2 Rc2 Bd4 Bxg2+ Kg1',-3006);
  Object.assign(ctx.after.moveReview,{source:'search',score:{type:'mate',value:-8,winner:'b'}});
  const found=assertExplanation(ctx,'mistake','queen-drawn-into-pin');
  assert.match(found.summary,/Bxe4\+.*Qg2.*Rc2.*Bg2#.*Bxb7/);
  assert.equal(found.grade.evidence.branches.response.end,15);
  assert.equal(found.grade.evidence.branches.response.score.type,'mate');
  assert.equal(ctx.after.score.type,'cp');
  independentLine(ctx,'Bxe4+ Rf3',-3006);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'queen-drawn-into-pin');
});

test('the checking side still loses the exchange when the checks run out',()=>{
  const ctx=independentLine(fixture('8/4kR2/8/ppprN3/7p/1PK5/6r1/4R3 b - - 4 46','Ke6',
    [['Kd6 Rf6+ Kc7 Nf3 Rg3 Kb2',7],['Ke8 Rh7 Rdd2 Rxh4',67]],
    ['Ke6 Rf8 b4+ Kc4 Rc2+ Kb5 c4+ Kb6 Rxe5 Re8+ Kf6 Rf1+',74]),
    'Rf8 b4+ Kc4 Rc2+ Kb5 c4+ Ka6 Rxe5 Re8+ Kf6 R8xe5',148);
  ctx.after.moveReview.source='search';
  const found=assertExplanation(ctx,'blunder','checks-end-in-rook-loss');
  assert.match(found.summary,/Rxe5.*Re8\+ Kf6 R8xe5.*Kd6.*Kc7/);
  assert.equal(found.grade.evidence.branches.response.end,11);
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'blunder');
});

test('the knight develops with tempo after the defending pawn leaves the centre',()=>{
  const ctx=independentLine(fixture('rn1qkbnr/pp1b2pp/4p3/2ppBp2/3P4/4PP2/PPP3PP/RN1QKBNR w KQkq - 0 6','dxc5',
    [['f4 Nc6 c3 Nxe5 dxe5 Nh6',-80],['c3 Nc6 Bg3 Qb6',-81]],['dxc5 Nf6 Bd6 Bxd6 cxd6',-83]),
    'Nc6 Bc3 b6 Bb5 bxc5',-77);
  ctx.after.moveReview.source='search';
  const found=assertExplanation(ctx,'mistake','pawn-departure-exposes-bishop');
  assert.match(found.summary,/d4 폰.*e5 비숍.*Nc6.*bxc5.*f4.*Nxe5 dxe5/);
  assert.equal(found.response.moves[0].san,'Nc6');
  independentLine(ctx,'Nf6 Bd6 Bxd6 cxd6',-77);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'mistake');
});

test('a shorter search cannot change the grade unless the child reproduces the exchange entry',()=>{
  const ctx=independentLine(fixture('rnb2k1r/pp1p2p1/1b4B1/4pP2/1q6/2N2N2/P2Q1PPP/R1B1K2R b KQ - 1 12','Ba5',
    [['Nc6 Rb1 Qc4 Ba3+ Kg8',658],['d5 Rb1 Qa5 O-O',760]],['Ba5 O-O Qc5 Qd5 Qxd5 Nxd5',798]),
    'O-O Qc5 Qd5 Qxd5 Ba3+ Qc5 Bxc5+ Kg8',822);
  Object.assign(ctx.after.moveReview,{source:'search',depth:14});
  const found=assertExplanation(ctx,'mistake','castle-frees-checking-bishop');
  assert.match(found.summary,/O-O.*Qxd5.*Ba3\+.*Bxc5\+/);
  assert.equal(found.grade.evidence.branches.response.depth,16);
  ctx.after.moveReview.pv[4]='c5c1';
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).evidence?.kind,'castle-frees-checking-bishop');
});

test('a pawn fork can be real and still lose the promotion race',()=>{
  const ctx=independentLine(fixture('4r3/p6R/1kp3P1/1p1p1p2/1P1P1P1P/8/P7/6K1 b - - 0 34','Re4',
    [['Re1+ Kf2 Ra1 h5 Rxa2+',431],['Re3 h5 a5 bxa5+',506]],
    ['Re4 g7 Re8 Kf2 a5 Rh8 Re4 g8=Q',727]),'g7 Rxd4 g8=Q Rxb4',823);
  ctx.after.moveReview.source='search';
  const found=assertExplanation(ctx,'mistake','pawn-fork-loses-promotion-race');
  assert.match(found.summary,/d4·f4.*g7.*Rxd4.*g8=Q.*Re1\+/);
  assert.equal(found.grade.evidence.branches.response.end,3);
});

test('a rook loss in the top line is explained without reversing the engine ranking',()=>{
  const actual=['Bxc4 Qxb2 Kd2 Qxa1 Nf3',-664];
  const ctx=independentLine(fixture('r1b1kbnr/pp1p1ppp/5q2/2p5/2n1P3/4B3/PPP2PPP/RN2KBNR w KQkq - 0 7','Bxc4',
    [actual,['Nc3 Nxe3 fxe3 Kd8',-742]],actual),'Qxb2 Kd2 Qxa1 Nc3',-715);
  const found=assertExplanation(ctx,'best','rook-or-minor-trade');
  assert.match(found.summary,/Qxb2.*Qxa1.*Nc3.*Nxe3 fxe3/);
  assert.equal(found.grade.evidence.branches.alternative.end,3);
});

test('a longer rook checking line cannot replace a verified single-check delay',()=>{
  const actual=['Rc5+ Ke6 Rb5 f8=Q Rb7 Ke5 Rb5+',1029];
  const ctx=independentLine(fixture('3B4/5Ppk/7p/4K3/2r5/8/8/7R b - - 6 53','Rc5+',
    [actual,['Ra4 f8=Q Ra7 Bb6 Rb7 Rg1',1034]],actual),'Ke4 Rc4+ Ke5 Rc5+ Ke6 Rc6+ Kd7 Rc5 f8=Q',987);
  const previous=['Ke5 Rb4 f8=Q Rb5+ Ke6',906];
  withPriorLine(ctx,'3B4/5Ppk/7p/8/2r1K3/8/8/7R w - - 5 53','Ke5',previous,previous);
  const insight=assertExplanation(ctx,'excellent','checks-delay-promotion');
  assert.match(insight.summary,/Ke6.*Rb5.*f8=Q/);
  assert.doesNotMatch(insight.summary,/4번 체크/);
});

test('a longer rook checking line can show a promotion when both lines keep checking',()=>{
  const actual=['Rc2+ Kg3 Rc3+ Kf2 Rc2+ Kf3 Rc3+',745];
  const ctx=independentLine(fixture('3B4/5Ppk/7p/8/8/2r5/6K1/7R b - - 0 50','Rc2+',
    [actual,['Rd3 f8=Q Rd2+ Kf3 Rd3+ Kf4',883]],actual),'Kf3 Rc3+ Ke4 Rc4+ Ke5 Rc5+ Ke6 Rc6+ Kd5 Rc2 f8=Q',900);
  const insight=assertExplanation(ctx,'best','checking-rook-delays-promotion');
  assert.match(insight.summary,/5번 체크.*f8=Q/);
});

function reviewedReply(fen,previous,best,prior,played,alternative,child,leading=true) {
  const board=new Chess(fen);
  board.move(previous);
  const ctx=withPriorLine(independentLine(fixture(board.fen(),played[0].split(' ')[0],
    leading?[played,alternative]:[alternative,played],played),...child),fen,previous,best,prior);
  if (previous===best[0].split(' ')[0])ctx.before.moveReview.source='best';
  return ctx;
}

test('a safe retreat is not exceptional merely because the other move hangs the knight',()=>{
  const previous=['c6 Nf4 d5 Qe2',-52];
  const ctx=reviewedReply('r1bqkbnr/pppp1ppp/8/3N4/3pP3/8/PPPP1PPP/R1BQKB1R b KQkq - 1 5','c6',previous,previous,
    ['Nf4 d5 exd5 Nf6 dxc6',-11],['Qh5 cxd5 Qxd5 Qf6',-384],['d5 exd5 Nf6 Be2',-16]);
  const insight=assertExplanation(ctx,'best','simple-safe-retreat');
  assert.match(insight.summary,/d5 나이트.*f4.*Qh5.*cxd5/);
  ctx.before.moveReview.pv[1]='d5d6';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('a great rook liquidation shows all four exchanges including the king recapture',()=>{
  const ctx=reviewedReply('2k5/pp4pp/2p1rp2/4r3/1N6/6P1/PP1K3P/2R2R2 b - - 1 26','g5',
    ['Re2+ Kc3 R6e3+ Nd3',7],['g5 Rf2 Rd6+ Nd3',348],
    ['Rce1 Rxe1 Rxe1 Rxe1 Kxe1 Kd7',267],['Rf2 h5 Rc3 h4',318],['Rxe1 Rxe1 Rxe1 Kxe1 Kc7',266],false);
  const result=assertExplanation(ctx,'great','liquidate-to-extra-piece');
  assert.match(result.summary,/Rxe1 Rxe1 Rxe1 Kxe1.*b4 나이트/);
  assert.equal(result.response.moves[3].san,'Kxe1');
  ctx.after.lines[0].pv.length=2;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('same-file rook checks can share a mate without being the only move',()=>{
  const ctx=reviewedReply('r5r1/pp2k3/4b3/2p1p1pQ/4P3/1P2qN2/P1R3PP/3K3R w - - 2 24','Nxe5',
    ['Qh7+ Bf7 Rf1 Rg6',89],['Nxe5 Rad8+ Nd3 Rxd3+ Rd2 Qxd2#',-900],
    ['Rad8+ Nd3 Rxd3+ Rd2 Qxd2#',-900],['Rgd8+ Nd3 Rxd3+ Rd2 Qxd2#',-900],['Nd3 Rxd3+ Rd2 Qxd2#',-900]);
  const mate=value=>({type:'mate',winner:'b',value});
  ctx.before.score=ctx.before.lines[0].score=ctx.before.lines[1].score=ctx.before.moveReview.score=
    ctx.after.moveReview.beforeScore=ctx.after.moveReview.score=mate(-3);
  ctx.after.score=ctx.after.lines[0].score=mate(-2);
  const result=assertExplanation(ctx,'great','same-mating-file');
  assert.match(result.summary,/Rad8\+.*Qxd2#.*Rgd8\+/);
  assert.doesNotMatch(result.summary,/유일|뿐입니다/);
  ctx.before.moveReview.score=mate(-4);
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('a promotion race stays bound through the second pawn promoting with check',()=>{
  const ctx=reviewedReply('3r4/p7/8/4R3/3k1PPP/2n2K2/8/8 b - - 0 37','Nd5',
    ['Ra8 Ra5 Rb8 g5 Nd5',65],['Nd5 g5 a5 h5 Kc4',109],
    ['g5 a5 h5 Kc4 g6 a4 h6 a3 Rxd5 Kxd5 g7 a2 h7 a1=Q g8=Q+ Rxg8 hxg8=Q+ Kd6',128],
    ['Re4+ Kc3 Ra4 a5 Rxa5',110],['Rc8 Re4+ Kd3 g6 Rc1 Re5',55]);
  const result=assertExplanation(ctx,'great','linked-promotion-race');
  assert.match(result.summary,/g8=Q\+.*Rxg8.*hxg8=Q\+/);
  assert.ok(result.response.focus.length>=16);
  ctx.after.moveReview.pv.length=ctx.before.lines[0].pv.length=16;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('the pawn break exploits a pin and the later capture is its follow-through',()=>{
  const ctx=reviewedReply('2r3rk/2bb1pqp/Q2ppp2/8/1Pp1PP2/2N2N2/P5PP/3RR1K1 w - - 1 24','g3',
    ['Re2 d5 exd5 Bxf4',-88],['g3 d5 exd5 Bxf4 Kf2',-184],
    ['d5 exd5 Bxf4 Kf2 exd5',-192],['f5 e5 d5 Qa7',-141],['Qa7 Bxf4 Kf2 Rc7',-151]);
  const result=assertExplanation(ctx,'great','clear-bishop-line-to-pinned-pawn');
  assert.match(result.summary,/c4 폰.*c7 비숍.*Bxf4.*g3 폰/);
  const capture=reviewedReply(ctx.move.after,'exd5',['Qa7 Bxf4 Kf2',-151],['exd5 Bxf4 Kf2 exd5',-184],
    ['Bxf4 Kf2 e5 Rf1',-201],['Ra8 Qxc4 Bb6+',-24],['Kf2 exd5 Re7',-187]);
  assert.match(assertExplanation(capture,'best','collect-pawn-under-pin').summary,/g3 폰.*되잡지 못/);
});

test('a checking move and a quiet move can transpose into the same rook-winning attack',()=>{
  const ctx=reviewedReply('2rr2k1/1bb1qppp/p3pn2/1p6/1P2PP2/P1NB4/1B2Q1PP/R4RK1 w - - 1 19','e5',
    ['Rf3 Rd7 Raf1 Qd8',-182],['e5 Bb6+ Kh1 Ng4 Be4',-365],
    ['Bb6+ Kh1 Ng4 Be4 Nxh2 Qh5 Bxe4 Nxe4 Nxf1 Rxf1',-360],
    ['Ng4 Be4 Bb6+ Kh1 Nxh2 Qh5 Bxe4 Nxe4 Nxf1 Rxf1',-366],
    ['Kh1 Ng4 Be4 Nxh2 Qh5 Bxe4 Nxe4 Nxf1 Rxf1',-349],false);
  const result=assertExplanation(ctx,'great','checking-transposition-wins-rook');
  assert.match(result.summary,/같은 국면.*Nxf1/);
  assert.ok(result.alternative.focus.length>=9);
  ctx.after.lines[0].pv.length=5;
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('checking between captures does not turn a temporary queen win into a nine-point gain',()=>{
  const fen='3r3r/1R3p1p/6p1/1p6/2q5/5PPB/3k3P/QK6 w - - 2 35';
  const line='Qb2+ Kd1 Bf1 Ke1 Bxc4 Rd1+ Ka2 Ra8+ Kb3 bxc4+ Kxc4 Kf1';
  const build=sequence=>fixture(fen,'Qb2+',[[sequence,326],['Qa5+ Kd1 Rc7 Qd3+ Kb2 Qd2+',-605]],[sequence,326]);
  const ctx=build(line),insight=assertExplanation(ctx,'great','decisive-alternative');
  assert.match(insight.summary,/Bxc4.*bxc4\+.*Kxc4.*7점/);
  assert.doesNotMatch(insight.summary,/9점/);
  assert.ok(insight.response.focus.length>=10);
  const playback=createInsightLine({...ctx,insight},'response');
  assert.equal(playback.steps[9].san,'Kxc4');
  const shorter=build(line.split(' Kb3')[0]);
  const interrupted=explainMove(shorter.move,shorter.before,shorter.after,shorter);
  assert.doesNotMatch(interrupted.summary,/9점|7점/);
});

test('the forced check before a queen trade is robust to a close ranking reversal',()=>{
  const played=['Nf3+ Kh1 Qxd3 Rxd3 Bxa6 Rdd1',-493],other=['Qxd3 Rxd3 Bxa6 Ra3',-516];
  const ctx=reviewedReply('r1b2rk1/2p2ppp/p5q1/1P1P2n1/3P4/R2QP3/1P3PPP/1N3RK1 w - - 1 21','bxa6',
    ['Qxg6 hxg6 Rc1 Ra7',82],['bxa6 Nf3+ Kh1 Qxd3 Rxd3',-528],played,other,['Kh1 Qxd3 Rxd3 Bxa6',-502],false);
  const insight=assertExplanation(ctx,'great','forced-check-before-queen-trade');
  assert.match(insight.summary,/Kh1만 가능.*Qxd3 Rxd3/);
  assert.deepEqual(new Chess(ctx.move.after).moves(),['Kh1']);
  ctx.after.lines[0].pv.pop();
  ctx.after.lines[0].pv.pop();
  assert.notEqual(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'great');
});

test('a repeated checking escape credits the resource without declaring a forced draw',()=>{
  const ctx=reviewedReply('r3k3/p6p/5p2/p5p1/4p3/P3Q1N1/2p1KPPP/1q5R w - - 0 28','Qc5',
    ['Qxe4+ Kf8 Rxb1 cxb1=Q',735],['Qc5 Qb2 Qc6+ Kf7 Qd5+',0],
    ['Rd8 Qc6+ Kf7 Qc7+ Ke8',0],['Qb2 Qc6+ Kf7 Qd5+ Kg7',0],['Qc6+ Kf7 Qc7+ Ke8',0]);
  const result=assertExplanation(ctx,'great','escape-checks-with-equal-score');
  assert.match(result.summary,/Qc6\+ Kf7 Qc7\+ Ke8.*Qb2.*대등/);
  assert.doesNotMatch(result.summary,/강제|유일/);
  ctx.previous.lines[0].pv[0]='a1a1';
  assert.equal(classifyMove(ctx.before,ctx.after,ctx.move,ctx).key,'best');
});

test('a deeper coach line can extend the grading witness but cannot replace it',()=>{
  const fen='8/3k4/p2r1p2/P1R3p1/4p1P1/4P3/8/4K3 w - - 6 54';
  const context=fixture(fen,'Rc4',[['Rf5 Rc6 Rd5+ Ke6 Rf5',-124],['Ke2 Rc6 Rf5',-124]],
    ['Rc4 Rd5 Rxe4 Rxa5 Ke2 Rd5 Ra4 a5',-105]);
  const insight=explainMove(context.move,context.before,context.after,context);
  const shared={...context,insight};
  const makeResult=(san)=>{
    const candidate=line(context.move.after,san,-170,1,20);
    return {score:candidate.score,depth:20,bestmove:candidate.pv[0],multipvComplete:true,lines:[candidate],
      explanationIdentity:insightIdentity(shared,'response')};
  };
  assert.equal(refineInsight(shared,'response',makeResult('Re6 Rb4 Kd6')),null);
  const refined=refineInsight(shared,'response',makeResult('Rd5 Rxe4 Rxa5 Ke2 Rd5 Ra4 a5 Ra1 Kc6'));
  assert.ok(refined);
  assert.equal(refined.summary,insight.summary);
  assert.equal(refined.grade,insight.grade);
  assert.equal(createInsightLine({...shared,insight:refined},'response','full').sourceDepth,20);
});

test('a queen tempo saves an attacked piece when accepting would immediately lose the queen',async()=>{
  const fen='r1br2k1/p1q1ppbp/2n2np1/1pp5/2N1P3/2P2NP1/PP2QPBP/R1B2RK1 w - - 0 12';
  const context=fixture(fen,'Bf4',[['Bf4 Qb7 e5 bxc4 exf6 exf6',34],['e5 bxc4 exf6 Bxf6',13]],
    ['Bf4 Qb7 e5 bxc4 exf6 exf6',34]);
  const {before,after,move,game}=context;
  const accept=line(move.after,'bxc4 Bxc7 Rd7 Bf4',707,1,15),capture=accept.pv[0];
  after.moveReview.sacrificeReview={version:1,status:'verified',fen:move.after,rootFen:fen,uci:uciMove(move),
    configKey:before.configKey,requestedDepth:15,restrictedMoves:[capture],branches:[{...accept,capture,
      status:'verified',multipvComplete:true,verified:true,source:'search',bestResponse:false}]};
  assert.equal(contextualReviewPlan(before,after,move).kind,'queen-tempo');
  const top=line(fen,'Bf4 Qb7 Ne3 Nxe4 Rfd1 Be6',45,1,22);
  const other=line(fen,'e5 bxc4 exf6 Bxf6 Qxc4 Qb6',7,2,22);
  context.after=await reviewMove({async analyze(){
    return {depth:22,searchMode:'depth',multipvComplete:true,score:top.score,bestmove:top.pv[0],lines:[top,other]};
  }},gameAt(game,0),before,after,move,{depth:16,searchMode:'depth'});
  const insight=assertExplanation(context,'great','queen-tempo');
  assert.match(insight.summary,/c7 퀸.*Ne3.*c4/);
});
