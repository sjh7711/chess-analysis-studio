import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { Janggi } from '../src/janggi.js';
import { createJanggiAnalyzer } from '../src/janggi-analysis.js';

const require=createRequire(import.meta.url);
const netFile='janggi-9991472750de.nnue';

function play(config,moves=[]){
  const game=new Janggi(config);
  for(const move of moves)game.move(move);
  return game;
}

function fakeEngine(onSearch){
  const listeners=new Set();
  const commands=[];
  const emit=line=>{for(const listener of listeners)listener(line);};
  return {
    commands,
    addMessageListener:listener=>listeners.add(listener),
    removeMessageListener:listener=>listeners.delete(listener),
    terminate(){},
    postMessage(command){
      commands.push(command);
      queueMicrotask(()=>{
        if(command==='uci'){
          emit('option name UCI_Variant type combo default chess var chess var janggi var janggitraditional');
          emit('uciok');
        }
        if(command==='isready')emit('readyok');
        if(command.startsWith('go ')||command==='stop')onSearch(command,emit);
      });
    },
  };
}

test('packaged Fairy-Stockfish enables the Janggi NNUE and analyzes both game profiles', {timeout:15000}, async t=>{
  const factory=require('fairy-stockfish-nnue.wasm/stockfish.js');
  const [wasmBinary,weights]=await Promise.all([
    readFile(require.resolve('fairy-stockfish-nnue.wasm/stockfish.wasm')),
    readFile(new URL('../engine/fairy-stockfish/'+netFile,import.meta.url)),
  ]);
  let networkUsed=false;
  let opened=0;
  const analyzer=createJanggiAnalyzer({openEngine:async ()=>{
    opened++;
    const engine=await factory({wasmBinary});
    engine.FS.writeFile('/'+netFile,weights);
    engine.addMessageListener(line=>{
      if(line.includes('NNUE evaluation using /'+netFile+' enabled'))networkUsed=true;
    });
    return engine;
  }});
  t.after(()=>analyzer.dispose());
  const setup={w:'right',b:'left'};
  const history=['e2e3','pass','a1a2'];
  for(const ruleSet of ['friendly','points']){
    const config={ruleSet,setup};
    const game=play(config,history);
    const before=game.fen();
    const result=await analyzer.analyze({game,depth:5,lineCount:2});
    assert.equal(result.engine,'Fairy-Stockfish');
    assert.equal(result.depth,5);
    assert.equal(result.lines.length,2);
    assert.equal(game.fen(),before);
    for(const line of result.lines){
      assert.ok(game.moves().includes(line.moves[0].uci));
      assert.ok(Number.isFinite(line.score.value));
      const replay=play(config,history);
      for(const move of line.moves)assert.deepEqual(move,replay.move(move.uci));
    }
  }
  assert.equal(opened,1);
  assert.equal(networkUsed,true);
});

test('terminal results are resolved without loading the engine', async()=>{
  const analyzer=createJanggiAnalyzer({openEngine:async()=>assert.fail('engine should remain unloaded')});
  const cycle=['a1a2','a10a9','a2a1','a9a10'];
  for(const ruleSet of ['friendly','points']){
    for(const history of [['pass','pass'],[...cycle,...cycle],['e4d4','e7d7','bikjang']]){
      const game=play({ruleSet},history);
      assert.deepEqual(await analyzer.analyze({game}),{
        engine:'Fairy-Stockfish',depth:0,lines:[],outcome:game.outcome(),
      });
    }
  }
});

test('checked positions never offer a pass to the search', async()=>{
  const history=['a1a2','e7e6','a2d2','pass','i1i2','pass','i2f2','pass','e4e5','pass',
    'e5e6','pass','e6e7','pass','d2d10'];
  const game=play({},history);
  assert.equal(game.isCheck(),true);
  const legal=game.moves()[0];
  const engine=fakeEngine((command,emit)=>{
    if(!command.startsWith('go '))return;
    assert.doesNotMatch(command,/\be9e9\b/);
    emit('info depth 3 multipv 1 score cp 15 pv '+legal);
    emit('bestmove '+legal);
  });
  const analyzer=createJanggiAnalyzer({openEngine:async()=>engine});
  const result=await analyzer.analyze({game,lineCount:1});
  assert.equal(result.lines[0].moves[0].uci,legal);
});

test('the host isolation requirement is reported before loading engine assets', async()=>{
  const analyzer=createJanggiAnalyzer();
  await assert.rejects(analyzer.analyze({game:new Janggi()}),/이 브라우저 환경/);
});

test('the search submits passing as a king self-move, picked up as a legal pass', async()=>{
  const engine=fakeEngine((command,emit)=>{
    if(!command.startsWith('go '))return;
    emit('info depth 2 multipv 1 score cp 0 pv e2e2 e9e9 a1a2');
    emit('bestmove e2e2');
  });
  const analyzer=createJanggiAnalyzer({openEngine:async()=>engine});
  const result=await analyzer.analyze({game:new Janggi(),lineCount:1});
  assert.deepEqual(result.lines[0].moves.map(move=>move.uci),['pass','pass']);
  assert.equal(result.lines[0].score,null);
  assert.match(engine.commands.at(-1),/\be2e2\b/);
});

test('bikjang acceptance stops a suggested variation before remaining engine moves', async()=>{
  const history=['e4d4','e7d7'];
  const game=play({},history);
  assert.equal(game.bikjang(),true);
  const engine=fakeEngine((command,emit)=>{
    if(!command.startsWith('go '))return;
    emit('info depth 2 multipv 1 score cp 0 pv e2e2 a10a9');
    emit('bestmove e2e2');
  });
  const analyzer=createJanggiAnalyzer({openEngine:async()=>engine});
  const result=await analyzer.analyze({game,lineCount:1});
  assert.deepEqual(result.lines[0].moves.map(move=>move.uci),['bikjang']);
  assert.equal(result.lines[0].score,null);
});

test('a canceled request drains its completion before starting the next search', async t=>{
  let wakeFirst;
  const firstPosted=new Promise(resolve=>{wakeFirst=resolve;});
  let searches=0;
  const engine=fakeEngine((command,emit)=>{
    if(command==='stop'){
      emit('info depth 2 multipv 1 score cp 999 pv a1a2');
      emit('bestmove a1a2');
      return;
    }
    if(++searches===1){wakeFirst();return;}
    emit('info depth 3 multipv 1 score cp 11 pv e4e5 a10a9');
    emit('bestmove e4e5');
  });
  const analyzer=createJanggiAnalyzer({openEngine:async()=>engine});
  t.after(()=>analyzer.dispose());
  const first=analyzer.analyze({game:new Janggi(),lineCount:1});
  const firstRejected=assert.rejects(first,{name:'AbortError'});
  await firstPosted;
  const result=await analyzer.analyze({game:new Janggi(),lineCount:1});
  await firstRejected;
  assert.equal(searches,2);
  assert.deepEqual(result.lines[0].score,{type:'cp',value:11});
  assert.deepEqual(result.lines[0].moves.map(move=>move.uci),['e4e5','a10a9']);
});

test('engine output is filtered to legal root moves and legal continuations', async()=>{
  const engine=fakeEngine((command,emit)=>{
    if(!command.startsWith('go '))return;
    emit('info depth 2 multipv 1 score cp 20 pv e4e5 a1a2');
    emit('info depth 2 multipv 2 score cp 500 pv a1b1');
    emit('info depth 3 multipv 1 score cp 999 lowerbound pv a1a2');
    emit('bestmove e4e5');
  });
  const analyzer=createJanggiAnalyzer({openEngine:async()=>engine});
  const result=await analyzer.analyze({game:new Janggi(),lineCount:2});
  assert.equal(result.depth,2);
  assert.equal(result.lines.length,1);
  assert.equal(result.lines[0].score,null);
  assert.deepEqual(result.lines[0].moves.map(move=>move.uci),['e4e5']);
});
