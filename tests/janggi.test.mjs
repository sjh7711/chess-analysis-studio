import test from 'node:test';
import assert from 'node:assert/strict';
import {Janggi,JANGGI_SETUPS,janggiPlayerMaterial} from '../src/janggi.js';

function replay(moves=[],options){
  const game=new Janggi(options);
  for(const move of moves)game.move(move);
  return game;
}
const at=(game,file,rank)=>game.board()[10-rank][file.charCodeAt(0)-97];

test('player material tracks captures and includes the Han bonus only in points games',()=>{
  for(const ruleSet of ['friendly','points']){
    const bonus=ruleSet==='points'?1.5:0;
    const game=new Janggi({ruleSet,setup:{w:'left',b:'right'}});
    assert.deepEqual(janggiPlayerMaterial(game),{
      w:{points:72,captured:[]}, b:{points:72+bonus,captured:[]},
    });
    for(const move of ['a4a5','a7a6','c4b4','pass','b4b5','a6a5'])game.move(move);
    assert.deepEqual(janggiPlayerMaterial(game),{
      w:{points:70,captured:[]}, b:{points:72+bonus,captured:['p']},
    });
    game.move('b5a5');
    assert.deepEqual(janggiPlayerMaterial(game),{
      w:{points:70,captured:['p']}, b:{points:70+bonus,captured:['p']},
    });
  }
});

test('the 9 by 10 board, starting forces, and asymmetric setups are oriented to each player',()=>{
  assert.deepEqual(Object.keys(JANGGI_SETUPS),['inner','outer','left','right']);
  const pairs={inner:'neen',outer:'enne',left:'enen',right:'nene'};
  for(const w of Object.keys(pairs))for(const b of Object.keys(pairs)){
    const game=new Janggi({setup:{w,b}}),board=game.board();
    assert.equal(game.turn(),'w');
    assert.equal(board.length,10);
    assert.ok(board.every(row=>row.length===9));
    assert.deepEqual(at(game,'e',2),{color:'w',type:'k'});
    assert.deepEqual(at(game,'e',9),{color:'b',type:'k'});
    assert.equal(board.flat().filter(p=>p?.color==='w').length,16);
    assert.equal(board.flat().filter(p=>p?.color==='b').length,16);
    assert.equal(['b','c','g','h'].map(file=>at(game,file,1).type).join(''),pairs[w]);
    assert.equal(['h','g','c','b'].map(file=>at(game,file,10).type).join(''),pairs[b]);
  }
  assert.throws(()=>new Janggi({setup:{w:'constructor'}}));
  assert.throws(()=>new Janggi({ruleSet:'unknown'}));
});

test('coordinate input is exact and illegal moves leave game state intact',()=>{
  const game=new Janggi(),before=game.fen();
  for(const token of ['a10a9','b3b4','a1a1','a0a1','j1a1','A1a2','a01a2','a1a2\n','bikjang',null]){
    assert.throws(()=>game.move(token));
    assert.equal(game.fen(),before);
    assert.deepEqual(game.history(),[]);
  }
  assert.deepEqual(game.moves({square:'a10'}),[]);
  assert.deepEqual(game.moves({square:'a1\n'}),[]);
  assert.deepEqual(game.move('a1a2'),{uci:'a1a2',san:'01차91',from:'a1',to:'a2',color:'w',piece:'r',captured:null});
  assert.ok(game.moves({square:'a10'}).includes('a10a9'));
  assert.equal(game.move('a10a9').san,'11차21');
});

test('king and guard follow the marked palace lines and never leave the palace',()=>{
  const game=new Janggi();
  assert.deepEqual(game.moves({square:'e2'}).sort(),['e2d2','e2d3','e2e1','e2e3','e2f2','e2f3']);
  assert.deepEqual(game.moves({square:'d1'}).sort(),['d1d2','d1e1']);
  game.move('e2d2');game.move('pass');
  assert.deepEqual(game.moves({square:'d2'}).sort(),['d2d3','d2e2']);
  assert.throws(()=>game.move('d2e3')); // No diagonal from a palace edge midpoint.
  assert.throws(()=>game.move('d2c2'));
});

test('a blocked horse leg and either elephant blocker prevent those jumps',()=>{
  assert.deepEqual(new Janggi().moves({square:'b1'}).sort(),['b1a3','b1c3']);
  const horse=replay(['a1a2','pass','a2b2','pass']);
  assert.deepEqual(horse.moves({square:'b1'}),[]);
  const free=replay(['e4d4','pass']);
  assert.deepEqual(free.moves({square:'c1'}),['c1e4']);
  const first=replay(['e4d4','pass','a1a2','pass','a2c2','pass']);
  const second=replay(['e4d4','pass','d1d2','pass','d2d3','pass']);
  assert.deepEqual(first.moves({square:'c1'}),[]);
  assert.deepEqual(second.moves({square:'c1'}),[]);
});

test('cannon movement needs exactly one non-cannon screen and cannot capture a cannon',()=>{
  assert.deepEqual(new Janggi().moves({square:'b3'}),[]);
  const game=replay(['c4b4','a7b7']);
  assert.deepEqual(game.moves({square:'b3'}),['b3b5','b3b6','b3b7']);
  assert.throws(()=>game.move('b3b8'));
  const capture=game.move('b3b7');
  assert.equal(capture.captured,'p');
  assert.deepEqual(at(game,'b',4),{type:'p',color:'w'});
  assert.deepEqual(at(game,'b',7),{type:'c',color:'w'});
  assert.deepEqual(at(game,'b',8),{type:'c',color:'b'});
  assert.deepEqual(game.points(),{w:72,b:71.5});
});

test('a cannon uses the palace center as the screen for a corner-to-corner jump',()=>{
  const game=replay(['b1c3','pass','b3d3','pass','f1f2','pass']);
  assert.ok(game.moves({square:'d3'}).includes('d3f1'));
  assert.ok(!game.moves({square:'d3'}).includes('d3e2'));
  game.move('d3f1');
  assert.deepEqual(at(game,'f',1),{type:'c',color:'w'});
  assert.deepEqual(at(game,'e',2),{type:'k',color:'w'});
});

test('soldiers may move sideways and use only forward enemy-palace diagonals',()=>{
  const green=new Janggi();
  assert.deepEqual(green.moves({square:'e4'}).sort(),['e4d4','e4e5','e4f4']);
  green.move('a4b4');
  assert.deepEqual(green.moves({square:'e7'}).sort(),['e7d7','e7e6','e7f7']);
  const palace=replay(['e4e5','e7d7','e5e6','a7b7','e6e7','pass','e7d7','e9f9','d7d8','pass']);
  assert.ok(palace.moves({square:'d8'}).includes('d8e9'));
  assert.ok(!palace.moves({square:'d8'}).includes('d8d7'));
  assert.equal(palace.move('d8e9').san,'34졸25+');
});

test('only a checked palace move that safely responds to a real attack is accepted',()=>{
  const game=replay(['a1a2','e7e6','a2d2','pass','i1i2','pass','i2f2','pass','e4e5','pass','e5e6','pass','e6e7','pass','d2d10']);
  assert.equal(game.isCheck(),true);
  assert.equal(game.bikjang(),false);
  assert.deepEqual(game.moves(),['e9d10']);
  assert.throws(()=>game.move('pass'));
  assert.throws(()=>game.move('a7a6'));
  assert.equal(game.move('e9d10').captured,'r');
  assert.equal(game.outcome(),null);
});

test('a palace diagonal check becomes outer mate only if all responses are unavailable',()=>{
  const start=['a1a2','c7b7','a2d2','f10e10','i1i2'];
  const finish=['i2f2','pass','c4c5','pass','c5c6','pass','c6c7','pass','c7c8','pass','d2d8'];
  const defended=replay([...start,'pass',...finish]);
  assert.equal(defended.outcome(),null);
  assert.deepEqual(defended.moves(),['b8d8']); // A cannon can take over the guarding pawn.
  const mate=replay([...start,'b8b6',...finish]);
  assert.equal(mate.history().at(-1),'94차34#');
  assert.deepEqual(mate.outcome(),{result:'1-0',reason:'외통'});
  assert.deepEqual(mate.moves(),[]);
  assert.throws(()=>mate.move('pass'));
});

test('facing kings are separate from check and only the response settles bikjang',()=>{
  const start=['e4d4','e7d7'];
  const game=replay(start);
  assert.equal(game.isCheck(),false);
  assert.equal(game.bikjang(),true);
  assert.equal(game.outcome(),null);
  assert.ok(game.moves().includes('bikjang'));
  game.move('e2f2');
  assert.equal(game.bikjang(),false);
  assert.equal(game.outcome(),null);
  for(const ending of ['pass','bikjang','a1a2']){
    const accepted=replay([...start,ending]);
    assert.deepEqual(accepted.outcome(),{result:'1/2-1/2',reason:'빅장'});
  }
});

test('successive passes, repetition, and points adjudication use their own outcomes',()=>{
  assert.deepEqual(replay(['pass','pass']).outcome(),{result:'1/2-1/2',reason:'연속 한 수 쉼'});
  const count=replay(['pass','pass'],{ruleSet:'points'});
  assert.equal(count.outcome().result,'0-1'); // The 1.5-point Han bonus decides a tie.
  const won=replay(['a4a5','a7a6','a5a6','pass','pass'],{ruleSet:'points'});
  assert.equal(won.outcome().result,'1-0');
  assert.match(won.outcome().reason,/초 72 \/ 한 71\.5/);
  const cycle=['a1a2','a10a9','a2a1','a9a10'];
  assert.equal(replay(cycle).outcome(),null);
  for(const ruleSet of ['friendly','points']){
    assert.deepEqual(replay([...cycle,...cycle],{ruleSet}).outcome(),{result:'1/2-1/2',reason:'3회 반복'});
  }
  const passCycle=['a1a2','pass','a2a1','pass'];
  assert.equal(replay([...passCycle,...passCycle]).outcome(),null); // Passes do not register new placements.
});

test('configuration, board, history and outcome snapshots cannot mutate authoritative state',()=>{
  const game=new Janggi();
  const config=game.configuration();
  config.setup.w='left';
  config.ruleSet='points';
  assert.deepEqual(game.configuration(),{ruleSet:'friendly',setup:{w:'inner',b:'inner'}});
  game.board()[9][0].type='k';
  const record=game.move('a1a2');
  record.san='changed';
  game.history({verbose:true})[0].from='i1';
  assert.equal(game.history()[0],'01차91');
  assert.equal(game.history({verbose:true})[0].from,'a1');
  assert.deepEqual(at(game,'a',2),{color:'w',type:'r'});
  game.move('pass');game.move('pass');
  const outcome=game.outcome();
  outcome.reason='changed';
  assert.equal(game.outcome().reason,'연속 한 수 쉼');
});
