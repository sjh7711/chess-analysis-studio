import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess,formatTimeControl,uciMove} from '../src/chess-core.js';
import {explainMove,createInsightLine} from '../src/insight.js';

test('PGN clocks keep each time period and its own increment',()=>{
  assert.equal(formatTimeControl('40/7200+0:1800+30'),'40수 120분 → 30분 추가 · 매 수 30초');
  assert.equal(formatTimeControl('40/7200:20/3600:900+30'),'40수 120분 → 20수 60분 추가 → 15분 추가 · 매 수 30초');
  assert.equal(formatTimeControl('600+5'),'10분 + 5초');
  assert.equal(formatTimeControl('3600+0'),'60분');
  assert.equal(formatTimeControl('90'),'1분 30초');
  assert.equal(formatTimeControl('30+1'),'30초 + 1초');
  for(const v of [null,undefined,'','?','-','0/60','abc+0','300+3:60','40/7200+0:', '0+0','60+5+5'])assert.equal(formatTimeControl(v),'');
});

const startFen='8/3Q2bk/4N2p/p3q1p1/P5P1/1P5P/3p1PK1/8 b - - 8 54';
function review(fen,sans,line) {
  const chess=new Chess(fen),moves=sans.map(s=>chess.move(s)),move=moves.at(-1);
  const pv=line.map(s=>uciMove(chess.move(s)));
  const cp=xs=>({score:{type:'cp',value:-86},depth:20,bestmove:xs[0],multipvComplete:true,
    lines:[{score:{type:'cp',value:-86},depth:20,pv:xs,multipv:1}]});
  const ctx={game:{startFen:fen,moves,positions:[fen,...moves.map(m=>m.after)],headers:{}},index:moves.length,
    before:cp([uciMove(move),...pv]),after:cp(pv)};
  return {ctx,insight:explainMove(move,ctx.before,ctx.after,ctx)};
}

test('taking a checking knight before losing a second queen gives a coherent board balance',()=>{
  const {ctx,insight}=review(startFen,['d1=Q','Nxg5+','hxg5'],['Qxd1','Qe4+','Kg1','Bd4']);
  assert.match(insight.summary,/나이트.*체크.*Qxd1.*e5.*Qe4\+/);
  assert.doesNotMatch(insight.summary,/점 손해|지키지 않아/);
  assert.match(insight.materialFact,/56\.Qxd1.*퀸이 하나씩.*양쪽 모두 14점/);
  assert.equal(insight.materialFact,insight.response.focus.note);
  const display=createInsightLine({...ctx,insight},'response');
  assert.deepEqual(display.steps.slice(0,3).map(m=>m.san),['Qxd1','Qe4+','Kg1']);
});

test('a quiet continuation must not invent a check from another search',()=>{
  const {insight}=review(startFen,['d1=Q','Nxg5+','hxg5'],['Qxd1','Bf8','Qf3','Kg7']);
  assert.match(insight.summary,/e5의 퀸이 남습니다/);
  assert.doesNotMatch(insight.summary,/Qe4|9점 손해/);
  assert.match(insight.materialFact,/양쪽 모두 14점/);
});

test('an immediate second queen capture includes the next capture before showing the score',()=>{
  const {insight}=review(startFen,['d1=Q','Qxd1'],['Qxe6','Qd3+','Qg6','Qc4']);
  assert.match(insight.response.focus.note,/55\.Qxd1 Qxe6.*백 14점, 흑 15점/);
});

test('a single queen has no second queen counterattack or material note',()=>{
  const {insight}=review('8/3Q2bk/7p/p5p1/P5P1/1P5P/5PK1/3q4 w - - 0 55',['Qxd1'],['Bf6']);
  assert.equal(insight.response.focus.queenTrade,undefined);
});
