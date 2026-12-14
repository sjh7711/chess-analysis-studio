import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { handleGameRequest } from '../online/game-service.mjs';
import { choosePuzzle } from '../online/puzzle-duel.mjs';
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { parseGame } from '../src/chess-core.js';
import {tokenHash} from '../online/auth-service.mjs';
import puzzleCatalog from '../online/puzzle-catalog.json' with {type:'json'};

function fixture(){
  let time=1_800_000_000_000;
  const sqlite=new DatabaseSync(':memory:');const migrationDir=new URL('../sites/chess-analysis/drizzle/',import.meta.url);
  for(const file of readdirSync(migrationDir).filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL(file,migrationDir),'utf8'));
  const db={prepare(sql){return {bind(...args){return {
    async first(){return sqlite.prepare(sql).get(...args)||null;},
    async all(){return {results:sqlite.prepare(sql).all(...args)};},
    async run(){return sqlite.prepare(sql).run(...args);}
  };}};}};
  for(const user of ['alice','bob','eve','new-user']){
    sqlite.prepare('INSERT INTO accounts (user_id,nickname_key,password_hash,created_at) VALUES (?,?,?,?)').run(user,user,'fixture',time);
    sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,1,?,?,?)').run(tokenHash(tokenHash(user)),user,'password',time,time+86400000);
  }
  const call=async(user,path,body,extra={})=>{const request=new Request('https://chess.test/api/play/'+path,{method:body===undefined?'GET':'POST',headers:{...(user?{Cookie:'__Host-chess-session='+tokenHash(user)}:{}),...(body===undefined?{}:{Origin:'https://chess.test','Content-Type':'application/json'}),...extra},body:body===undefined?undefined:JSON.stringify(body)}),response=await handleGameRequest(request,db,{now:()=>time});return {status:response.status,...await response.json()};};
  const players=async()=>{for(const [user,nickname] of [['alice','알리스'],['bob','보브'],['eve','관전자']])sqlite.prepare('INSERT OR IGNORE INTO players VALUES (?,?,?,?)').run(user,nickname,tokenHash(user).slice(0,12).toUpperCase(),time);};
  const start=async(mode='invite',timeControl='10')=>{await players();const bob=await call('bob','me');const made=await call('alice','games',{mode,color:'w',timeControl,friendCode:bob.profile.friendCode});assert.equal(made.status,201);const joined=await call('bob','games/'+made.game.id+'/join',{},mode==='invite'?{'x-invite-token':made.game.inviteToken}:{});assert.equal(joined.status,200);return made.game.id;};
  const action=async(user,id,body)=>{const current=await call(user,'games/'+id);return call(user,'games/'+id+'/action',{revision:current.game.revision,...body});};
  return {sqlite,db,call,players,start,action,now:()=>time,tick:ms=>{time+=ms;}};
}

function seedRetiredRoom(f,i,status,{
  mode='friend',guest=status==='waiting'?null:'bob',target=mode==='friend'?'bob':null,
  createdAt=f.now(),updatedAt=createdAt,
  stateJson,
}={}) {
  const id=(0x8000+i).toString(16).padStart(32,'0'),inviteToken='legacy-omok-invitation';
  const result=status==='finished'?{
    moves:['h8','a15','i8','c15','j8','e15','k8','g15','l8'],
    result:'1-0',reason:'오목 완성',winningLine:['h8','i8','j8','k8','l8'],
  }:{moves:status==='waiting'?[]:['h8','o15'],result:'*',reason:null};
  const state={variant:'omok',ruleSet:'renju',mode,hostName:'알리스',whiteUser:'alice',blackUser:guest,whiteName:'알리스',blackName:'보브',
    ...result,
    request:null,inviteToken,timeControl:'10',clock:{initial:600000,increment:0,white:600000,black:600000,startedAt:status==='active'?createdAt:null}};
  f.sqlite.prepare('INSERT INTO games (id,owner_user,guest_user,target_user,status,revision,state_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id,'alice',guest,target,status,3,stateJson??JSON.stringify(state),createdAt,updatedAt);
  return {id,inviteToken};
}

test('a selected puzzle difficulty stays with the friend invitation and link invitation',async()=>{
  const f=fixture();await f.players();
  const {profile}=await f.call('bob','me');
  const create={variant:'puzzle',mode:'friend',friendCode:profile.friendCode};
  for(const difficulty of [undefined,'expert',['easy'],'constructor']){
    assert.equal((await f.call('alice','games',{...create,difficulty})).status,400);
  }
  for(const puzzleTarget of [null,0,2,4,6,'3',[3]]){
    assert.equal((await f.call('alice','games',{...create,difficulty:'easy',puzzleTarget})).status,400);
  }
  const made=await f.call('alice','games',{...create,difficulty:'easy',timeControl:'10'});
  assert.equal(made.status,201);
  assert.equal(made.game.difficulty,'easy');
  assert.equal(made.game.puzzleTarget,1);
  assert.equal(made.game.timeControl,undefined);
  assert.equal(made.game.fen,undefined);
  const inbox=await f.call('bob','invitations');
  assert.equal(inbox.invitations[0].difficulty,'easy');
  assert.equal(inbox.recentInvitations[0].variant,'puzzle');
  assert.equal((await f.call('eve',`games/${made.game.id}`)).status,404);

  const link=(await f.call('alice','games',{variant:'puzzle',mode:'invite',difficulty:'extreme',puzzleTarget:5})).game;
  const route=`games/${link.id}`,headers={'x-invite-token':link.inviteToken};
  assert.equal((await f.call('bob',route)).status,404);
  const invited=(await f.call('bob',route,undefined,headers)).game;
  assert.equal(invited.difficulty,'extreme');
  assert.equal(invited.puzzleTarget,5);
  assert.equal(invited.goal,undefined);
  assert.equal((await f.call('bob',`${route}/join`,{},headers)).game.status,'setup');
  assert.equal((await f.call('eve',`${route}/join`,{},headers)).status,409);
  assert.equal((await f.call('eve',route,undefined,headers)).game.fen,undefined);
});

test('a puzzle race has no deadline, independent boards, and a single winner on concurrent completion',async()=>{
  const f=fixture();await f.players();
  const {profile}=await f.call('bob','me');
  const made=await f.call('alice','games',{variant:'puzzle',mode:'friend',difficulty:'normal',friendCode:profile.friendCode});
  const id=made.game.id,route=`games/${id}`;
  assert.equal((await f.call('bob',`${route}/join`,{})).game.status,'setup');
  const [puzzleId,fen,line]=[...puzzleCatalog.puzzles.normal,...(puzzleCatalog.retired?.normal??[])].find(puzzle=>puzzle[0]==='003S3');
  const row=f.sqlite.prepare('SELECT state_json FROM games WHERE id=?').get(id);
  f.sqlite.prepare('UPDATE games SET state_json=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.state_json),puzzleId}),id);
  const moves=line.split(' ');
  const submit=(user,body)=>f.call(user,`${route}/action`,body);
  const before=await Promise.all(['alice','bob'].map(user=>submit(user,{type:'ready'})));
  assert.ok(before.every(response=>response.status===200&&response.game.fen===undefined&&response.game.solution===undefined));
  assert.equal((await submit('alice',{type:'move',ply:0,uci:moves[0]})).status,409);

  f.tick(7200000);
  const [alice,bob]=await Promise.all(['alice','bob'].map(user=>f.call(user,route)));
  for(const {game} of [alice,bob]){
    assert.equal(game.status,'active');
    assert.equal(game.fen,fen);
    assert.deepEqual(game.moves,[]);
    assert.equal(game.solution,undefined);
    assert.equal(game.alternative,undefined);
    assert.equal(game.continuation,undefined);
    assert.equal(game.clock,undefined);
    assert.deepEqual(game.progress,{total:(moves.length+1)/2,mine:0,opponent:0});
  }
  const wrong=new Chess(fen).moves({verbose:true}).find(move=>move.lan!==moves[0]&&!move.san.endsWith('#'));
  const rejected=await submit('alice',{type:'move',ply:0,uci:wrong.lan});
  assert.equal(rejected.feedback,'wrong');
  assert.deepEqual(rejected.game.moves,[]);
  assert.equal(rejected.game.progress.mine,0);
  assert.equal((await submit('alice',{type:'move',ply:0,uci:moves[0]})).feedback,'cooldown');
  f.tick(10000);
  const first=await submit('alice',{type:'move',ply:0,uci:moves[0]});
  assert.equal(first.feedback,'correct');
  assert.deepEqual(first.game.moves,moves.slice(0,2));
  assert.equal(first.game.progress.mine,1);
  const otherView=(await f.call('bob',route)).game;
  assert.deepEqual(otherView.moves,[]);
  assert.deepEqual(otherView.progress,{total:(moves.length+1)/2,mine:0,opponent:1});
  assert.equal((await submit('alice',{type:'move',ply:0,uci:moves[0]})).feedback,'stale');
  await submit('bob',{type:'move',ply:0,uci:moves[0]});
  for(let ply=2;ply<moves.length-1;ply+=2){
    const progress=await Promise.all(['alice','bob'].map(user=>submit(user,{type:'move',ply,uci:moves[ply]})));
    assert.ok(progress.every(result=>result.feedback==='correct'));
  }
  const results=await Promise.all(['alice','bob'].map(user=>submit(user,{type:'move',ply:moves.length-1,uci:moves.at(-1)})));
  assert.deepEqual(results.map(({game})=>game.outcome).sort(),['loss','win']);
  assert.equal(results[0].game.winner,results[1].game.winner);
  assert.deepEqual(results[0].game.solution,moves);
  assert.equal(results[0].game.elapsedMs,f.now()-alice.game.startedAt);
  const total=(moves.length+1)/2;
  for(const {game} of results){
    assert.deepEqual(game.progress,game.outcome==='win'?{total,mine:total,opponent:total-1}:{total,mine:total-1,opponent:total});
    assert.equal(game.alternative?.[0],'b7d8');
    assert.ok(game.continuation?.length);
  }
  const record=(await f.call('bob','history')).games[0];
  assert.equal(record.id,id);
  assert.equal(record.solution,undefined);
  assert.equal(record.alternative,undefined);
  assert.equal(record.continuation,undefined);
  assert.equal(record.fen,undefined);
  const rematch=(await f.call('alice','games',{rematchOf:id})).game;
  assert.equal(rematch.difficulty,'normal');
  await f.call('bob',`games/${rematch.id}/join`,{});
  const next=f.sqlite.prepare('SELECT state_json FROM games WHERE id=?').get(rematch.id);
  assert.notEqual(JSON.parse(next.state_json).puzzleId,puzzleId);
});

test('three- and five-puzzle races share an order, preserve solves after a miss, and review every reached puzzle',async()=>{
  const ids=['003S3','000Zo','001cr','001wb','003IX'];
  const catalog=[...puzzleCatalog.puzzles.normal,...puzzleCatalog.retired.normal];
  const puzzles=ids.map(id=>catalog.find(item=>item[0]===id));
  for(const puzzleTarget of [3,5]){
    const f=fixture();await f.players();
    const {profile}=await f.call('bob','me');
    const {game}=await f.call('alice','games',{variant:'puzzle',mode:'friend',difficulty:'normal',friendCode:profile.friendCode,puzzleTarget});
    const route=`games/${game.id}`, read=user=>f.call(user,route).then(result=>result.game);
    const submit=(user,body)=>f.call(user,`${route}/action`,body);
    const sendMove=(user,round,ply,uci)=>submit(user,{type:'move',round,ply,uci});
    assert.equal((await f.call('bob','invitations')).recentInvitations[0].puzzleTarget,puzzleTarget);
    const joined=(await f.call('bob',`${route}/join`,{})).game;
    assert.equal(joined.status,'setup');
    assert.equal(joined.fen,undefined);
    const state=JSON.parse(f.sqlite.prepare('SELECT state_json FROM games WHERE id=?').get(game.id).state_json);
    assert.equal(state.race.ids.length,puzzleTarget);
    assert.equal(new Set(state.race.ids).size,puzzleTarget);
    state.race.ids=ids.slice(0,puzzleTarget);
    state.puzzleId=ids[0];
    f.sqlite.prepare('UPDATE games SET state_json=? WHERE id=?').run(JSON.stringify(state),game.id);
    await Promise.all(['alice','bob'].map(user=>submit(user,{type:'ready'})));
    f.tick(3000);

    const solve=async(user,round,from=0)=>{
      const steps=puzzles[round][2].split(' ');
      let result;
      for(let ply=from;ply<steps.length;ply+=2)result=await sendMove(user,round,ply,steps[ply]);
      return result;
    };
    const first=await read('alice');
    assert.equal(first.goal,'best-move');
    assert.equal(first.fen,(await read('bob')).fen);
    assert.equal(first.reviewPuzzles,undefined);
    const advance=await solve('alice',0);
    assert.equal(advance.feedback,'puzzle-complete');
    assert.equal(advance.game.goal,'mate');
    assert.equal(advance.game.fen,puzzles[1][1]);
    assert.deepEqual(advance.game.race,{mine:{round:1,solved:1},opponent:{round:0,solved:0}});
    assert.equal((await read('bob')).fen,first.fen);
    assert.equal((await sendMove('alice',0,0,puzzles[0][2].split(' ')[0])).feedback,'stale');
    assert.equal((await solve('bob',0)).game.fen,advance.game.fen);

    const second=puzzles[1][2].split(' ');
    const partial=(await sendMove('alice',1,0,second[0])).game;
    const position=new Chess(partial.fen);
    for(const uci of partial.moves)position.move(uci);
    const wrong=position.moves({verbose:true}).find(move=>move.lan!==second[2]&&!move.san.endsWith('#'));
    const miss=await sendMove('alice',1,2,wrong.lan);
    assert.equal(miss.feedback,'wrong');
    assert.equal(miss.game.race.mine.solved,1);
    assert.deepEqual(miss.game.moves,partial.moves);
    assert.equal((await sendMove('alice',1,2,second[2])).feedback,'cooldown');
    f.tick(10000);
    assert.equal((await solve('alice',1,2)).game.race.mine.solved,2);
    for(let round=2;round<puzzleTarget;round++){
      const response=await solve('alice',round);
      assert.equal(response.game.status,round===puzzleTarget-1?'finished':'active');
      assert.equal(response.game.race.mine.solved,round+1);
    }
    const [winner,loser]=await Promise.all([read('alice'),read('bob')]);
    assert.equal(winner.outcome,'win');
    assert.equal(loser.outcome,'loss');
    assert.equal(loser.race.mine.solved,1);
    assert.equal(loser.race.opponent.solved,puzzleTarget);
    assert.equal(loser.reviewIndex,puzzleTarget-1);
    assert.deepEqual(loser.reviewPuzzles,winner.reviewPuzzles);
    assert.deepEqual(winner.reviewPuzzles.map(review=>review.fen),puzzles.slice(0,puzzleTarget).map(puzzle=>puzzle[1]));
    const rematch=(await f.call('bob','games',{rematchOf:game.id})).game;
    assert.equal(rematch.puzzleTarget,puzzleTarget);
    assert.equal(rematch.difficulty,'normal');
  }
});

test('the wrong-move delay follows the selected difficulty and only locks the player who missed',async()=>{
  for(const [difficulty,delay] of [['easy',3000],['normal',10000],['hard',20000],['veryHard',20000],['extreme',20000]]){
    const f=fixture();await f.players();
    const {game}=await f.call('alice','games',{variant:'puzzle',mode:'invite',difficulty});
    const path=`games/${game.id}`;
    await f.call('bob',`${path}/join`,{}, {'x-invite-token':game.inviteToken});
    const [puzzleId,fen,line]=puzzleCatalog.puzzles[difficulty].find(row=>row[2].includes(' '));
    f.sqlite.prepare(`UPDATE games SET state_json=json_set(state_json,'$.puzzleId',?) WHERE id=?`).run(puzzleId,game.id);
    const move=(user,uci)=>f.call(user,`${path}/action`,{type:'move',ply:0,uci});
    await f.call('alice',`${path}/action`,{type:'ready'});
    await f.call('bob',`${path}/action`,{type:'ready'});
    f.tick(3000);
    const answer=line.split(' ')[0];
    const wrong=new Chess(fen).moves({verbose:true}).find(move=>move.lan!==answer&&!move.san.endsWith('#')).lan;
    const illegal=await move('alice','a1a1');
    assert.equal(illegal.feedback,'illegal');
    assert.equal(illegal.game.retryAt,null);
    const missed=await move('alice',wrong),retryAt=f.now()+delay;
    assert.equal(missed.game.retryAt,retryAt);
    assert.equal(missed.game.opponentRetryAt,null);
    assert.equal((await f.call('alice',path)).game.retryAt,retryAt);
    const other=await move('bob',answer);
    assert.equal(other.feedback,'correct');
    assert.equal(other.game.retryAt,null);
    assert.equal(other.game.opponentRetryAt,retryAt);
    f.tick(delay-1);
    assert.equal((await move('alice',answer)).feedback,'cooldown');
    assert.equal((await f.call('bob',path)).game.opponentRetryAt,retryAt);
    f.tick(1);
    assert.equal((await f.call('bob',path)).game.opponentRetryAt,null);
    const retried=await move('alice',answer);
    assert.equal(retried.feedback,'correct');
    assert.equal(retried.game.retryAt,null);
  }
});

test('a puzzle resignation finishes both views without showing an unopened puzzle',async()=>{
  const f=fixture();await f.players();
  const made=await f.call('alice','games',{variant:'puzzle',mode:'invite',difficulty:'hard'});
  const route=`games/${made.game.id}`;
  await f.call('bob',`${route}/join`,{}, {'x-invite-token':made.game.inviteToken});
  const resigned=await f.call('bob',`${route}/action`,{type:'resign'});
  assert.equal(resigned.game.finishReason,'resigned');
  assert.equal(resigned.game.outcome,'loss');
  const other=(await f.call('alice',route)).game;
  assert.equal(other.outcome,'win');
  assert.equal(other.fen,undefined);
  assert.equal(other.solution,undefined);
});

test('a retired puzzle can be played and reviewed by its original room, but is skipped in the active rotation',async()=>{
  const f=fixture();await f.players();
  const [puzzleId,fen,line]=puzzleCatalog.retired.normal.find(item=>item[2].includes(' '));
  const activeIds=puzzleCatalog.puzzles.normal.map(item=>item[0]);
  assert.equal(choosePuzzle('normal',[puzzleId,...activeIds]),activeIds[0]);
  const {game}=await f.call('alice','games',{variant:'puzzle',mode:'invite',difficulty:'normal'});
  const route=`games/${game.id}`;
  assert.equal((await f.call('bob',`${route}/join`,{}, {'x-invite-token':game.inviteToken})).status,200);
  f.sqlite.prepare(`UPDATE games SET state_json=json_set(state_json,'$.puzzleId',?) WHERE id=?`).run(puzzleId,game.id);
  for(const player of ['alice','bob'])assert.equal((await f.call(player,`${route}/action`,{type:'ready'})).status,200);
  f.tick(3000);
  assert.equal((await f.call('alice',route)).game.fen,fen);
  const moves=line.split(' ');
  for(let ply=0;ply<moves.length;ply+=2){
    const result=await f.call('alice',`${route}/action`,{type:'move',uci:moves[ply],ply});
    assert.equal(result.feedback,'correct');
  }
  const review=(await f.call('bob',route)).game;
  assert.equal(review.status,'finished');
  assert.deepEqual(review.solution,moves);
});

test('puzzle selection uses both players’ full history and rotates the oldest puzzle when all have appeared',async()=>{
  const f=fixture();await f.players();
  const [[unseen],...used]=puzzleCatalog.puzzles.easy;
  const insert=f.sqlite.prepare(`INSERT INTO games (id,owner_user,guest_user,status,state_json,created_at,updated_at)
    VALUES (?,?,?,'finished',?,?,?)`);
  for(const [index,[puzzleId]] of used.entries()){
    const owner=index%2?'alice':'eve',guest=index%2?'eve':'bob',time=f.now()-100000+index;
    insert.run(index.toString(16).padStart(32,'0'),owner,guest,JSON.stringify({variant:'puzzle',difficulty:'easy',puzzleId}),time,time);
  }
  const request={variant:'puzzle',mode:'invite',difficulty:'easy'};
  async function nextPuzzle(){
    const {game}=await f.call('alice','games',request);
    assert.equal((await f.call('bob',`games/${game.id}/join`,{}, {'x-invite-token':game.inviteToken})).status,200);
    const row=f.sqlite.prepare('SELECT state_json FROM games WHERE id=?').get(game.id);
    return JSON.parse(row.state_json).puzzleId;
  }
  assert.equal(await nextPuzzle(),unseen);
  assert.equal(await nextPuzzle(),used[0][0]);
});

test('Setup Chess alternates legal placements, then plays and saves from the chosen position',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'setup-chess',mode:'invite',color:'w',timeControl:'10+5'});
  const id=game.id,route=`games/${id}`,headers={'x-invite-token':game.inviteToken};
  assert.equal(game.variant,'setup-chess');
  assert.deepEqual(game.placement.remaining,{w:39,b:39});
  const invite=(await f.call('bob',route,undefined,headers)).game;
  assert.equal(invite.variant,'setup-chess');
  assert.equal(invite.placement,undefined);
  let current=(await f.call('bob',`${route}/join`,{},headers)).game;
  assert.equal(current.status,'setup');
  assert.equal(current.turn,'w');
  assert.equal(current.clock.startedAt,f.now());
  f.tick(9000);
  assert.equal((await f.call('alice',route)).game.clock.white,591000);
  const place=(user,piece,square,revision=current.revision)=>f.call(user,`${route}/action`,{type:'place',piece,square,revision});
  assert.equal((await place('bob','k','e8')).status,409);
  assert.equal((await place('alice','p','a1')).status,400);
  assert.equal((await place('alice','q','a4')).status,400);
  const pieces=['k','q','r','r','b','b','n','n','p','p','p','p','p','p','p','p'];
  const white=['e1','d1','a1','h1','c1','f1','b1','g1','a2','b2','c2','d2','e2','f2','g2','h2'];
  const black=['e8','d8','a8','h8','c8','f8','b8','g8','a7','b7','c6','d7','e7','f7','g7','h7'];
  for(let i=0;i<pieces.length;i++){
    for(const [user,square] of [['alice',white[i]],['bob',black[i]]]){
      if(i===0&&user==='bob')f.tick(6000);
      const response=await place(user,pieces[i],square);
      assert.equal(response.status,200,response.error);
      current=response.game;
    }
    if(i===0){
      assert.equal((await place('alice','k','f1')).status,400);
      assert.equal((await place('alice','p','a2',current.revision-1)).status,409);
    }
  }
  const initial='rnbqkbnr/pp1ppppp/2p5/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';
  assert.equal(current.status,'active');
  assert.equal(current.turn,'w');
  assert.equal(current.initialFen,initial);
  assert.equal(current.fen,initial);
  assert.equal(current.analysisAvailable,true);
  assert.deepEqual(current.placement.remaining,{w:0,b:0});
  assert.deepEqual(current.moves,[]);
  assert.equal(current.clock.white,671000);
  assert.equal(current.clock.black,674000);
  f.tick(1000);
  const moved=(await f.action('alice',id,{type:'move',uci:'e2e4'})).game;
  assert.equal(moved.history[0].san,'e4');
  assert.equal(moved.clock.white,675000);
  const undo=(await f.action('alice',id,{type:'offer',kind:'undo'})).game;
  const restored=(await f.action('bob',id,{type:'respond',requestId:undo.request.id,accept:true})).game;
  assert.equal(restored.fen,initial);
  await f.action('alice',id,{type:'move',uci:'d2d4'});
  const finished=(await f.action('bob',id,{type:'resign'})).game;
  assert.equal(finished.status,'finished');
  const saved=parseGame(finished.pgn);
  assert.equal(saved.headers.Variant,'Setup Chess');
  assert.equal(saved.startFen,initial);
  assert.deepEqual(saved.moves.map(move=>move.san),['d4']);
  const rematch=(await f.call('alice','games',{rematchOf:id})).game;
  assert.equal(rematch.variant,'setup-chess');
  assert.equal(rematch.color,'b');
  assert.deepEqual(rematch.placement.pieces,[]);
});

test('Setup Chess records mate by placement with the checked king and game result',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'setup-chess',mode:'invite',color:'w',timeControl:'10'});
  await f.call('bob',`games/${game.id}/join`,{}, {'x-invite-token':game.inviteToken});
  for(const [user,piece,square] of [['alice','k','e1'],['bob','k','e6'],['alice','r','e3']]){
    const result=await f.action(user,game.id,{type:'place',piece,square});
    assert.equal(result.status,200,result.error);
  }
  const {game:finished}=await f.call('bob',`games/${game.id}`);
  assert.equal(finished.status,'finished');
  assert.equal(finished.reason,'기물 배치 중 체크메이트');
  assert.equal(finished.result,'1-0');
  assert.deepEqual(finished.checkedColors,['b']);
  assert.equal(finished.placement.pieces.length,3);
  assert.equal(finished.analysisAvailable,false);
});

test('the current player can run out of time while placing, before a normal starting position exists',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'setup-chess',mode:'invite',color:'w',timeControl:'10'});
  await f.call('bob',`games/${game.id}/join`,{}, {'x-invite-token':game.inviteToken});
  f.tick(1234);
  await f.action('alice',game.id,{type:'place',piece:'k',square:'e1'});
  f.tick(600001);
  const {game:finished}=await f.call('alice',`games/${game.id}`);
  assert.equal(finished.status,'finished');
  assert.equal(finished.result,'1-0');
  assert.equal(finished.reason,'흑 시간 초과');
  assert.equal(finished.clock.white,598766);
  assert.equal(finished.clock.black,0);
  assert.equal(finished.clock.startedAt,null);
});

test('only the supported variants may create new invitations',async()=>{
  const f=fixture();await f.players();
  const {profile}=await f.call('bob','me');
  for(const mode of ['invite','friend'])for(const ruleSet of ['renju','exact-five','freestyle',undefined]){
    const request={mode,color:'random',friendCode:profile.friendCode,variant:'omok',ruleSet};
    assert.equal((await f.call('alice','games',request)).status,400);
  }
  assert.equal((await f.call('alice','games',{mode:'invite',color:'w',variant:'go'})).status,400);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM games').get().count,0);
});

test('Fog of War masks active board data, last move and history for both seats and invited spectators',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'fog-of-war',mode:'invite',color:'w'});
  const route='games/'+game.id,invite={'x-invite-token':game.inviteToken};
  assert.equal(game.timeControl,'3+2');
  assert.equal(game.clock.initial,180000);
  assert.equal(game.fog.legalMoves.length,0);
  assert.ok(!Object.hasOwn(game,'fen')&&!Object.hasOwn(game,'moves'));
  assert.equal((await f.call('bob',route,undefined,invite)).game.fog,undefined);
  const {game:black}=await f.call('bob',route+'/join',{},invite);
  assert.equal(black.turn,'w');
  assert.equal(black.fog.legalMoves.length,0);
  assert.ok(black.fog.pieces.every(piece=>piece.color==='b'));
  let white=(await f.call('alice',route)).game;
  assert.equal(white.fog.legalMoves.length,20);
  assert.ok(white.fog.pieces.every(piece=>piece.color==='w'));

  const afterE4=(await f.action('alice',game.id,{type:'move',uci:'e2e4'})).game;
  assert.equal(afterE4.clock.white,182000);
  assert.equal(afterE4.history[0].san,'e4');
  const afterH6=await f.action('bob',game.id,{type:'move',uci:'h7h6'});
  assert.equal(afterH6.game.history[0].san,'?');
  assert.equal(afterH6.game.history[1].san,'h6');
  assert.equal((await f.action('alice',game.id,{type:'offer',kind:'undo'})).status,400);

  white=(await f.call('alice',route)).game;
  assert.deepEqual(white.history[1],{san:'?',label:'가려진 상대 수',color:'b'});
  assert.deepEqual(white.fog.lastMove,{});
  assert.ok(!white.fog.visible.includes('h6'));
  assert.ok(!white.fog.pieces.some(piece=>piece.square==='h6'));
  assert.ok(white.fog.legalMoves.every(move=>!Object.hasOwn(move,'before')&&!Object.hasOwn(move,'after')));
  for(const key of ['fen','initialFen','pgn','moves','check'])assert.ok(!Object.hasOwn(white,key));
  const guestView=(await f.call('eve',route,undefined,invite)).game;
  assert.equal(guestView.canJoin,false);
  assert.ok(!Object.hasOwn(guestView,'fog')&&!Object.hasOwn(guestView,'history'));
  const lobby=(await f.call('alice','lobby')).games.find(row=>row.id===game.id);
  assert.ok(!Object.hasOwn(lobby,'fog')&&!Object.hasOwn(lobby,'history'));
});

test('capturing the king ends Fog of War and unlocks the full record and same-variant rematch',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'fog-of-war',mode:'invite',color:'w'});
  const route='games/'+game.id,invite={'x-invite-token':game.inviteToken};
  await f.call('bob',route+'/join',{},invite);
  const moves=['e2e4','e7e5','g1f3','d7d6','f1c4','c8g4','a2a3','g4f3','g2f3','d8g5','e1g1','g5g1'];
  let response;
  for(const [index,uci] of moves.entries()){
    response=await f.action(index%2?'bob':'alice',game.id,{type:'move',uci});
    assert.equal(response.status,200,response.error);
    assert.equal(response.game.status,index===moves.length-1?'finished':'active');
  }
  for(const user of ['alice','bob']){
    const {game:done}=await f.call(user,route);
    assert.equal(done.result,'0-1');
    assert.equal(done.reason,'상대 왕 포획');
    assert.equal(done.fog,undefined);
    assert.deepEqual(done.moves,moves);
    assert.equal(done.history[10].san,'O-O');
    assert.equal(done.history[11].san,'Qxg1#');
    assert.match(done.pgn,/\[Variant "Fog of War"\]/);
    assert.match(done.pgn,/Qxg1# 0-1/);
  }
  assert.equal((await f.action('alice',game.id,{type:'move',uci:'h1g1'})).status,409);
  assert.notEqual((await f.action('alice',game.id,{type:'offer',kind:'undo'})).status,200);
  const {game:rematch}=await f.call('alice','games',{rematchOf:game.id});
  assert.equal(rematch.variant,'fog-of-war');
  assert.equal(rematch.timeControl,'3+2');
  assert.equal(rematch.color,'b');
});

test('bare kings can continue in Fog of War and a flag still loses the game',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'fog-of-war',mode:'invite',color:'w'});
  const route='games/'+game.id;
  await f.call('bob',route+'/join',{}, {'x-invite-token':game.inviteToken});
  f.sqlite.prepare("UPDATE games SET state_json=json_set(state_json,'$.initialFen',?) WHERE id=?")
    .run('7k/8/8/8/8/8/8/K7 w - - 0 1',game.id);
  const white=await f.action('alice',game.id,{type:'move',uci:'a1a2'});
  assert.equal(white.game.status,'active');
  const black=await f.action('bob',game.id,{type:'move',uci:'h8h7'});
  assert.equal(black.game.status,'active');
  f.tick(182001);
  const {game:done}=await f.call('bob',route);
  assert.equal(done.status,'finished');
  assert.equal(done.result,'0-1');
  assert.equal(done.reason,'백 시간 초과');
  assert.equal(done.clock.white,0);
});

test('Fog of War adjudicates true stalemate and counts repeated and quiet positions',async()=>{
  for(const {startFen,moves,reason} of [
    {startFen:'7k/8/8/8/p1pp4/P1P5/PB1P4/KNB5 b - - 0 1',moves:['d4d3'],reason:'스테일메이트'},
    {startFen:'7k/8/8/8/8/8/8/K7 w - - 99 50',moves:['a1a2'],reason:'50수 규칙'},
    {moves:['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8'],reason:'같은 국면 3회 반복'},
  ]){
    const f=fixture();await f.players();
    const {game}=await f.call('alice','games',{variant:'fog-of-war',mode:'invite',color:'w'});
    await f.call('bob',`games/${game.id}/join`,{}, {'x-invite-token':game.inviteToken});
    if(startFen)f.sqlite.prepare("UPDATE games SET state_json=json_set(state_json,'$.initialFen',?) WHERE id=?").run(startFen,game.id);
    const startsBlack=startFen?.split(' ')[1]==='b';
    let response;
    for(const [i,uci] of moves.entries()){
      response=await f.action((i+Number(startsBlack))%2?'bob':'alice',game.id,{type:'move',uci});
      assert.equal(response.status,200,response.error);
    }
    assert.equal(response.game.status,'finished');
    assert.equal(response.game.result,'1/2-1/2');
    assert.equal(response.game.reason,reason);
  }
});

test('retired Omok rooms are hidden from their members and invitees and cannot be changed or rematched',async()=>{
  const f=fixture();await f.players();
  const friend=seedRetiredRoom(f,1,'waiting'),share=seedRetiredRoom(f,2,'waiting',{mode:'invite'});
  const active=seedRetiredRoom(f,3,'active'),finished=seedRetiredRoom(f,4,'finished');
  const invalid=seedRetiredRoom(f,5,'finished',{stateJson:'{invalid'});
  const list=()=>f.sqlite.prepare('SELECT * FROM games ORDER BY id').all(),original=list();
  f.tick(900000);
  for(const user of ['alice','bob']){
    for(const {id} of [friend,active,finished,invalid]){
      assert.equal((await f.call(user,`games/${id}`)).status,404);
    }
    assert.deepEqual((await f.call(user,'lobby')).games,[]);
    assert.deepEqual((await f.call(user,'history')).games,[]);
    const inbox=await f.call(user,'invitations');
    assert.deepEqual(inbox.invitations,[]);
    assert.deepEqual(inbox.recentInvitations,[]);
    assert.equal((await f.call(user,'games',{rematchOf:finished.id,variant:'chess'})).status,404);
    assert.equal((await f.call(user,`games/${active.id}/action`,{revision:3,type:'resign'})).status,404);
  }
  assert.equal((await f.call('alice',`games/${friend.id}/cancel`,{})).status,404);
  assert.equal((await f.call('bob',`games/${friend.id}/decline`,{})).status,404);
  assert.equal((await f.call('bob',`games/${friend.id}/join`,{})).status,404);
  const header={'x-invite-token':share.inviteToken};
  assert.equal((await f.call('bob',`games/${share.id}`,undefined,header)).status,404);
  assert.equal((await f.call('bob',`games/${share.id}/join`,{},header)).status,404);
  assert.deepEqual(list(),original);
});

test('retired invitations do not take waiting slots, suppress friend requests or hide recent supported invitations',async()=>{
  const f=fixture();await f.players();
  const {profile}=await f.call('bob','me');
  for(let i=0;i<81;i++)seedRetiredRoom(f,i,'waiting',{
    createdAt:f.now()+1,
  });
  const created=await f.call('alice','games',{mode:'friend',variant:'janggi',color:'w',friendCode:profile.friendCode});
  assert.equal(created.status,201);
  const {id}=created.game;
  const inbox=await f.call('bob','invitations');
  assert.deepEqual(inbox.invitations.map(game=>game.id),[id]);
  assert.deepEqual(inbox.recentInvitations.map(game=>game.id),[id]);
  assert.deepEqual((await f.call('bob','lobby')).games.map(game=>game.id),[id]);
  assert.equal((await f.call('bob',`games/${id}/join`,{})).game.status,'setup');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM games').get().count,82);
});

test('Janggi setup runs Han then Cho and starts the clocks on the first turn',async()=>{
  const f=fixture();await f.players();
  const {game}=await f.call('alice','games',{variant:'janggi',mode:'invite',color:'w',timeControl:'10+5'});
  assert.equal(game.ruleSet,'friendly');
  const joined=await f.call('bob',`games/${game.id}/join`,{}, {'x-invite-token':game.inviteToken});
  assert.equal(joined.game.status,'setup');
  assert.equal(joined.game.turn,'b');
  assert.equal(joined.game.clock.startedAt,null);
  assert.equal((await f.action('alice',game.id,{type:'setup',setup:'outer'})).status,409);
  assert.equal((await f.action('bob',game.id,{type:'setup',setup:'unknown'})).status,400);
  assert.equal((await f.action('bob',game.id,{type:'move',uci:'pass'})).status,409);
  f.tick(30000);
  const han=await f.action('bob',game.id,{type:'setup',setup:'right'});
  assert.deepEqual(han.game.setup,{w:null,b:'right'});
  assert.equal(han.game.turn,'w');
  assert.equal(han.game.clock.startedAt,null);
  assert.equal((await f.call('alice','lobby')).games[0].status,'setup');
  const cho=await f.action('alice',game.id,{type:'setup',setup:'outer'});
  assert.equal(cho.game.status,'active');
  assert.deepEqual(cho.game.setup,{w:'outer',b:'right'});
  assert.equal(cho.game.clock.startedAt,cho.game.serverNow);
  assert.equal(cho.game.clock.white,600000);
  f.tick(2000);
  const first=await f.action('alice',game.id,{type:'move',uci:'a4a5'});
  assert.equal(first.status,200);
  assert.equal(first.game.clock.white,603000);
  assert.equal(first.game.history[0].color,'w');
  assert.equal((await f.action('bob',game.id,{type:'move',uci:'pass'})).status,200);
  assert.equal((await f.action('alice',game.id,{type:'move',uci:'pass'})).game.result,'1/2-1/2');
});

test('Janggi point scoring and resignation during setup persist the correct outcomes',async()=>{
  const f=fixture();await f.players();
  for(const resign of [false,true]){
    const {game}=await f.call('alice','games',{variant:'janggi',ruleSet:'points',mode:'invite',color:'w'});
    const joined=await f.call('bob',`games/${game.id}/join`,{}, {'x-invite-token':game.inviteToken});
    assert.equal(joined.game.ruleSet,'points');
    let result;
    if(resign){
      result=await f.action('alice',game.id,{type:'resign'});
      assert.equal(result.game.reason,'초 기권');
    }else{
      await f.action('bob',game.id,{type:'setup',setup:'inner'});
      await f.action('alice',game.id,{type:'setup',setup:'inner'});
      await f.action('alice',game.id,{type:'move',uci:'pass'});
      result=await f.action('bob',game.id,{type:'move',uci:'pass'});
      assert.match(result.game.reason,/점수 판정.*73.5/);
    }
    assert.equal(result.game.status,'finished');
    assert.equal(result.game.result,'0-1');
    assert.equal(result.game.pgn,undefined);
  }
});

test('login and nickname required; game records exclude private account identifiers',async()=>{const f=fixture();assert.equal((await f.call(null,'me')).signedIn,false);assert.equal((await f.call(null,'lobby')).status,401);assert.equal((await f.call('alice','lobby')).status,428);const id=await f.start();const state=await f.call('alice','games/'+id);assert.equal(state.game.color,'w');assert.ok(!JSON.stringify(state).includes('alice'));assert.equal((await f.call('eve','games/'+id)).status,404);});
test('notification inbox is private, pending only, and removes joined, declined and cancelled requests',async()=>{
  const f=fixture();assert.deepEqual((await f.call(null,'invitations')).invitations,[]);assert.deepEqual((await f.call('new-user','invitations')).invitations,[]);
  await f.players();const bob=(await f.call('bob','me')).profile;
  for(const action of ['join','decline','cancel']){
    const {game}=await f.call('alice','games',{mode:'friend',color:'w',friendCode:bob.friendCode,timeControl:'15+10'});
    const list=(await f.call('bob','invitations')).invitations;assert.equal(list.length,1);assert.equal(list[0].id,game.id);assert.equal(list[0].host,'알리스');assert.equal(list[0].timeControl,'15+10');
    assert.deepEqual((await f.call('alice','invitations')).invitations,[]);assert.deepEqual((await f.call('eve','invitations')).invitations,[]);
    assert.equal(list[0].inviteToken,undefined);assert.equal(list[0].pgn,undefined);
    assert.equal((await f.call(action==='cancel'?'alice':'bob',`games/${game.id}/${action}`,{})).status,200);
    assert.deepEqual((await f.call('bob','invitations')).invitations,[]);
    const recent=await f.call('bob','invitations');assert.equal(recent.accountKey,bob.friendCode);
    const notification=recent.recentInvitations.find(item=>item.id===game.id);assert.equal(notification.status,{join:'active',decline:'declined',cancel:'cancelled'}[action]);
    assert.deepEqual(Object.keys(notification).sort(),['createdAt','host','id','status','timeControl']);
    assert.deepEqual((await f.call('eve','invitations')).recentInvitations,[]);
  }
  await f.call('alice','games',{mode:'invite',color:'w'});assert.deepEqual((await f.call('bob','invitations')).invitations,[]);
});
test('invite token admits exactly one opponent; expired or missing invitation cannot join',async()=>{const f=fixture();await f.players();const {game}=await f.call('alice','games',{mode:'invite',color:'w'});assert.equal((await f.call('bob','games/'+game.id+'/join',{})).status,404);const results=await Promise.all(['bob','eve'].map(u=>f.call(u,'games/'+game.id+'/join',{}, {'x-invite-token':game.inviteToken})));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);});
test('friend request appears only in recipient inbox and can be accepted without invite token',async()=>{const f=fixture();await f.players();const bob=await f.call('bob','me');const made=await f.call('alice','games',{mode:'friend',color:'b',friendCode:bob.profile.friendCode});assert.equal(made.game.inviteToken,undefined);assert.equal((await f.call('bob','lobby')).games[0].canJoin,true);assert.equal((await f.call('eve','lobby')).games.length,0);assert.equal((await f.call('eve','games/'+made.game.id+'/join',{})).status,404);const joined=await f.call('bob','games/'+made.game.id+'/join',{});assert.equal(joined.game.color,'w');});
test('friend decline and owner cancellation prevent joining',async()=>{const f=fixture();await f.players();const bob=await f.call('bob','me'),made=await f.call('alice','games',{mode:'friend',color:'w',friendCode:bob.profile.friendCode});assert.equal((await f.call('alice','games/'+made.game.id+'/decline',{})).status,409);assert.equal((await f.call('bob','games/'+made.game.id+'/decline',{})).status,200);assert.equal((await f.call('bob','games/'+made.game.id+'/join',{})).status,409);const invite=await f.call('alice','games',{mode:'invite',color:'w'});await f.call('alice','games/'+invite.game.id+'/cancel',{});assert.equal((await f.call('bob','games/'+invite.game.id+'/join',{}, {'x-invite-token':invite.game.inviteToken})).status,409);});
test('server rejects illegal moves, wrong turn and stale revisions',async()=>{const f=fixture(),id=await f.start();assert.equal((await f.action('bob',id,{type:'move',uci:'e7e5'})).status,409);assert.equal((await f.action('alice',id,{type:'move',uci:'e2e5'})).status,400);const a=await f.action('alice',id,{type:'move',uci:'e2e4'});assert.equal(a.game.moves.length,1);const old=await f.call('bob','games/'+id+'/action',{type:'move',uci:'e7e5',revision:1});assert.equal(old.status,409);assert.equal((await f.action('bob',id,{type:'move',uci:'e7e5'})).game.moves.length,2);});
test('concurrent move submissions apply at most once',async()=>{const f=fixture(),id=await f.start();const results=await Promise.all(['e2e4','d2d4'].map(uci=>f.call('alice','games/'+id+'/action',{type:'move',uci,revision:1})));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await f.call('alice','games/'+id)).game.moves.length,1);});
test('an undo offer racing the opponent move keeps the clicked revision in either write order',async()=>{
  for(const offerFirst of [false,true]){
    const f=fixture(),id=await f.start();
    const first=await f.action('alice',id,{type:'move',uci:'e2e4'}),revision=first.game.revision;
    const offer=()=>f.call('alice','games/'+id+'/action',{type:'offer',kind:'undo',revision});
    const move=()=>f.call('bob','games/'+id+'/action',{type:'move',uci:'e7e5',revision});
    const outcomes=await Promise.all(offerFirst?[offer(),move()]:[move(),offer()]);
    assert.deepEqual(outcomes.map(result=>result.status),[200,200]);
    const latest=(await f.call('bob','games/'+id)).game;
    assert.deepEqual(latest.moves,['e2e4','e7e5']);assert.equal(latest.request.ply,1);assert.match(latest.request.label,/백 폰 e2/);
    const accepted=await f.action('bob',id,{type:'respond',requestId:latest.request.id,accept:true});
    assert.equal(accepted.status,200);assert.deepEqual(accepted.game.moves,[]);assert.equal(accepted.game.turn,'w');
  }
});
test('an in-flight undo offer uses server-held clocks and its original target after a reply',async()=>{
  const f=fixture(),id=await f.start('invite','10+5');
  f.tick(3000);const first=await f.action('alice',id,{type:'move',uci:'e2e4'});
  f.tick(2000);await f.action('bob',id,{type:'move',uci:'e7e5'});
  f.tick(1000);
  const offered=await f.call('alice','games/'+id+'/action',{type:'offer',kind:'undo',revision:first.game.revision,ply:99,clock:{white:999999,black:999999}});
  assert.equal(offered.status,200);assert.equal(offered.game.request.ply,1);
  assert.equal(offered.game.request.clock,undefined);assert.equal(offered.game.undoPositions,undefined);
  f.tick(4000);const accepted=await f.action('bob',id,{type:'respond',requestId:offered.game.request.id,accept:true});
  assert.deepEqual(accepted.game.moves,[]);
  assert.equal(accepted.game.clock.white,592000); // Requester keeps 3s + 5s spent; removed increment is not recovered.
  assert.equal(accepted.game.clock.black,598000); // Recipient recovers the state before the racing reply, without its increment.
});
test('an undo offer can arrive just after a finishing move and still resume the clicked position',async()=>{
  for(const ending of ['mate','repetition']){
    const f=fixture(),id=await f.start();
    const moves=ending==='mate'?['f2f3','e7e5','g2g4']:['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1'];
    for(let i=0;i<moves.length;i++)await f.action(i%2?'bob':'alice',id,{type:'move',uci:moves[i]});
    const before=(await f.call('alice','games/'+id)).game;
    const end=await f.action('bob',id,{type:'move',uci:ending==='mate'?'d8h4':'f6g8'});assert.equal(end.game.status,'finished');
    const offered=await f.call('alice','games/'+id+'/action',{type:'offer',kind:'undo',revision:before.revision});
    assert.equal(offered.status,200);assert.equal(offered.game.request.ply,moves.length);
    const accepted=await f.action('bob',id,{type:'respond',requestId:offered.game.request.id,accept:true});
    assert.equal(accepted.game.status,'active');assert.deepEqual(accepted.game.moves,moves.slice(0,-1));
  }
});
test('undo revision recovery never targets another history branch or bypasses pending/duplicate guards',async()=>{
  const f=fixture(),id=await f.start();
  const first=await f.action('alice',id,{type:'move',uci:'e2e4'}),revision=first.game.revision;
  const offerBody={type:'offer',kind:'undo',revision};
  const offer=await f.call('alice','games/'+id+'/action',offerBody);
  assert.equal((await f.call('alice','games/'+id+'/action',offerBody)).status,409);
  await f.action('bob',id,{type:'respond',requestId:offer.game.request.id,accept:false});
  assert.equal((await f.call('alice','games/'+id+'/action',offerBody)).status,409);
  await f.action('bob',id,{type:'move',uci:'e7e5'});
  const next=await f.action('alice',id,{type:'offer',kind:'undo'});
  await f.action('bob',id,{type:'respond',requestId:next.game.request.id,accept:true});
  // The same board/ply exists again, but references predating the accepted undo are invalid.
  assert.equal((await f.call('alice','games/'+id+'/action',offerBody)).status,409);
  assert.equal((await f.call('eve','games/'+id+'/action',offerBody)).status,404);
  assert.equal((await f.call('alice','games/'+id+'/action',{...offerBody,revision:999999})).status,409);
});
test('undo needs the opponent acceptance and restores exactly one ply and side to move',async()=>{const f=fixture(),id=await f.start();await f.action('alice',id,{type:'move',uci:'e2e4'});await f.action('bob',id,{type:'move',uci:'e7e5'});const offered=await f.action('alice',id,{type:'offer',kind:'undo'});assert.equal(offered.game.moves.length,2);assert.match(offered.game.request.label,/흑 폰 e7/);assert.equal((await f.action('alice',id,{type:'respond',requestId:offered.game.request.id,accept:true})).status,409);const accepted=await f.action('bob',id,{type:'respond',requestId:offered.game.request.id,accept:true});assert.deepEqual(accepted.game.moves,['e2e4']);assert.equal(accepted.game.turn,'b');const c=new Chess();c.move('e4');assert.equal(accepted.game.fen,c.fen());});
test('declining or withdrawing undo leaves the board unchanged and rejects stale acceptance',async()=>{
  const f=fixture(),id=await f.start();await f.action('alice',id,{type:'move',uci:'e2e4'});
  let offer=await f.action('alice',id,{type:'offer',kind:'undo'});
  const denied=await f.action('bob',id,{type:'respond',requestId:offer.game.request.id,accept:false});
  assert.deepEqual(denied.game.moves,['e2e4']);assert.equal(denied.game.request,null);
  assert.equal((await f.action('alice',id,{type:'offer',kind:'undo'})).status,409);
  await f.action('bob',id,{type:'move',uci:'e7e5'});
  offer=await f.action('alice',id,{type:'offer',kind:'undo'});
  await f.action('alice',id,{type:'withdraw'});
  assert.equal((await f.action('bob',id,{type:'respond',requestId:offer.game.request.id,accept:true})).status,409);
  assert.deepEqual((await f.call('bob','games/'+id)).game.moves,['e2e4','e7e5']);
});
test('agreed draw is saved with complete PGN and is available only to participants',async()=>{const f=fixture(),id=await f.start();await f.action('alice',id,{type:'move',uci:'e2e4'});const offer=await f.action('alice',id,{type:'offer',kind:'draw'});assert.equal(offer.game.status,'active');const end=await f.action('bob',id,{type:'respond',requestId:offer.game.request.id,accept:true});assert.equal(end.game.result,'1/2-1/2');assert.equal(end.game.status,'finished');const c=new Chess();c.loadPgn(end.game.pgn);assert.equal(c.getHeaders().White,'알리스');assert.equal(c.getHeaders().Black,'보브');assert.equal(c.getHeaders().Result,'1/2-1/2');assert.equal(c.history().length,1);assert.equal((await f.call('bob','lobby')).games[0].status,'finished');assert.equal((await f.call('eve','games/'+id)).status,404);});
test('resignation declares opponent winner and prevents further changes',async()=>{const f=fixture(),id=await f.start();const end=await f.action('alice',id,{type:'resign'});assert.equal(end.game.result,'0-1');assert.equal(end.game.reason,'백 기권');assert.equal((await f.action('bob',id,{type:'move',uci:'e7e5'})).status,409);});
test('checkmate ends and persists the game automatically',async()=>{const f=fixture(),id=await f.start();for(const [u,uci]of [['alice','f2f3'],['bob','e7e5'],['alice','g2g4'],['bob','d8h4']])assert.equal((await f.action(u,id,{type:'move',uci})).status,200);const end=(await f.call('alice','games/'+id)).game;assert.equal(end.result,'0-1');assert.equal(end.reason,'체크메이트');assert.equal(end.history.at(-1).san,'Qh4#');assert.ok(end.pgn.includes('[Result "0-1"]'));});
test('threefold repetition includes full move history',async()=>{const f=fixture(),id=await f.start();for(let i=0;i<2;i++)for(const [u,uci]of [['alice','g1f3'],['bob','g8f6'],['alice','f3g1'],['bob','f6g8']])await f.action(u,id,{type:'move',uci});const end=(await f.call('alice','games/'+id)).game;assert.equal(end.result,'1/2-1/2');assert.equal(end.reason,'같은 국면 3회 반복');});

test('undo keeps its request-time target after later moves and accepts an older revision only once',async()=>{
  const f=fixture(),id=await f.start();
  await f.action('alice',id,{type:'move',uci:'e2e4'});await f.action('bob',id,{type:'move',uci:'e7e5'});
  const offer=await f.action('alice',id,{type:'offer',kind:'undo'}),requestId=offer.game.request.id;
  for(const [user,uci] of [['alice','g1f3'],['bob','b8c6']]){
    const next=await f.action(user,id,{type:'move',uci});assert.equal(next.game.request.id,requestId);assert.equal(next.game.request.ply,2);
  }
  const response={type:'respond',requestId,accept:true,revision:offer.game.revision};
  const accepted=await f.call('bob','games/'+id+'/action',response);
  assert.equal(accepted.status,200);assert.deepEqual(accepted.game.moves,['e2e4']);assert.equal(accepted.game.turn,'b');
  assert.equal(accepted.game.request,null);assert.equal(accepted.game.result,'*');
  assert.equal((await f.call('bob','games/'+id+'/action',response)).status,409);
});

test('pending undo survives threefold termination, restores its target and replaces the saved result',async()=>{
  const f=fixture(),id=await f.start();
  const sequence=[['alice','g1f3'],['bob','g8f6'],['alice','f3g1'],['bob','f6g8'],['alice','g1f3'],['bob','g8f6'],['alice','f3g1']];
  for(const [user,uci] of sequence)await f.action(user,id,{type:'move',uci});
  const offer=await f.action('alice',id,{type:'offer',kind:'undo'}),requestId=offer.game.request.id;
  const ended=await f.action('bob',id,{type:'move',uci:'f6g8'});
  assert.equal(ended.game.status,'finished');assert.equal(ended.game.reason,'같은 국면 3회 반복');assert.equal(ended.game.request.id,requestId);
  const resumed=await f.call('bob','games/'+id+'/action',{type:'respond',requestId,accept:true,revision:offer.game.revision});
  assert.equal(resumed.status,200);assert.equal(resumed.game.status,'active');assert.equal(resumed.game.result,'*');assert.equal(resumed.game.reason,null);
  assert.deepEqual(resumed.game.moves,sequence.slice(0,6).map(([,uci])=>uci));assert.equal(resumed.game.pgn,undefined);
  assert.equal((await f.call('alice','history')).games.length,0);
  assert.equal((await f.action('alice',id,{type:'move',uci:'e2e4'})).status,200);
  const final=await f.action('bob',id,{type:'resign'}),pgn=new Chess();pgn.loadPgn(final.game.pgn);
  assert.equal(pgn.getHeaders().Result,'1-0');assert.equal(pgn.history().length,7);
  assert.equal((await f.call('alice','history')).games.length,1);
});

test('pending undo survives checkmate and resignation; finished requests can also be declined or withdrawn',async()=>{
  for(const finish of ['mate','resign'])for(const reply of ['accept','decline','withdraw']){
    const f=fixture(),id=await f.start();
    for(const [user,uci] of [['alice','f2f3'],['bob','e7e5'],['alice','g2g4']])await f.action(user,id,{type:'move',uci});
    const offer=await f.action('alice',id,{type:'offer',kind:'undo'}),requestId=offer.game.request.id;
    const ended=await f.action('bob',id,finish==='mate'?{type:'move',uci:'d8h4'}:{type:'resign'});
    assert.equal(ended.game.status,'finished');assert.equal(ended.game.request.id,requestId);
    assert.equal((await f.action('alice',id,{type:'respond',requestId,accept:true})).status,409);
    assert.equal((await f.action('alice',id,{type:'offer',kind:'undo'})).status,409);
    assert.equal((await f.call('eve','games/'+id+'/action',{type:'respond',requestId,accept:true,revision:ended.game.revision})).status,404);
    const result=await f.action(reply==='withdraw'?'alice':'bob',id,reply==='withdraw'?{type:'withdraw'}:{type:'respond',requestId,accept:reply==='accept'});
    assert.equal(result.status,200);assert.equal(result.game.request,null);
    if(reply==='accept'){
      assert.equal(result.game.status,'active');assert.equal(result.game.reason,null);assert.deepEqual(result.game.moves,['f2f3','e7e5']);
    }else{assert.equal(result.game.status,'finished');assert.deepEqual(result.game.moves,ended.game.moves);assert.equal(result.game.result,ended.game.result);}
  }
});

test('undo restores only the recipient clock and removes increments for every discarded move',async()=>{
  for(const requester of ['alice','bob']){
    const f=fixture(),id=await f.start('invite','10+5');
    f.tick(3000);await f.action('alice',id,{type:'move',uci:'e2e4'});
    f.tick(2000);await f.action('bob',id,{type:'move',uci:'e7e5'});
    f.tick(1000);const offer=await f.action(requester,id,{type:'offer',kind:'undo'});
    f.tick(4000);await f.action('alice',id,{type:'move',uci:'g1f3'});
    f.tick(6000);await f.action('bob',id,{type:'move',uci:'b8c6'});
    f.tick(3000);const recipient=requester==='alice'?'bob':'alice';
    const {game}=await f.action(recipient,id,{type:'respond',requestId:offer.game.request.id,accept:true});
    assert.deepEqual(game.moves,['e2e4']);assert.equal(game.turn,'b');
    assert.equal(game.clock.white,requester==='alice'?594000:601000);
    assert.equal(game.clock.black,requester==='alice'?598000:592000);
    f.tick(2000);const later=(await f.call(recipient,'games/'+id)).game;
    assert.equal(later.clock.white,game.clock.white);assert.equal(later.clock.black,game.clock.black-2000);
  }
});

test('recipient timeout can be undone with the pending request and the recipient clock is restored',async()=>{
  const f=fixture(),id=await f.start();f.tick(2000);await f.action('alice',id,{type:'move',uci:'e2e4'});
  const offer=await f.action('alice',id,{type:'offer',kind:'undo'});f.tick(600001);
  const ended=(await f.call('bob','games/'+id)).game;assert.equal(ended.reason,'흑 시간 초과');assert.equal(ended.request.id,offer.game.request.id);
  const {game}=await f.call('bob','games/'+id+'/action',{type:'respond',requestId:offer.game.request.id,accept:true,revision:offer.game.revision});
  assert.equal(game.status,'active');assert.equal(game.clock.white,598000);assert.equal(game.clock.black,600000);assert.deepEqual(game.moves,[]);
  f.tick(1000);assert.equal((await f.call('alice','games/'+id)).game.clock.white,597000);
  assert.equal((await f.action('alice',id,{type:'move',uci:'d2d4'})).status,200);
});

test('requester time is not recovered after their own timeout',async()=>{
  const f=fixture(),id=await f.start();await f.action('alice',id,{type:'move',uci:'e2e4'});await f.action('bob',id,{type:'move',uci:'e7e5'});
  const offer=await f.action('alice',id,{type:'offer',kind:'undo'});f.tick(600001);
  const {game}=await f.call('bob','games/'+id+'/action',{type:'respond',requestId:offer.game.request.id,accept:true,revision:offer.game.revision});
  assert.deepEqual(game.moves,['e2e4']);assert.equal(game.clock.white,0);assert.equal(game.status,'finished');assert.equal(game.reason,'백 시간 초과');assert.equal(game.request,null);
});

test('undo acceptance racing a subsequent move still reaches the request-time board',async()=>{
  for(const acceptFirst of [false,true]){
    const f=fixture(),id=await f.start();await f.action('alice',id,{type:'move',uci:'e2e4'});await f.action('bob',id,{type:'move',uci:'e7e5'});
    const offer=await f.action('alice',id,{type:'offer',kind:'undo'}),revision=offer.game.revision;
    const accept=()=>f.call('bob','games/'+id+'/action',{type:'respond',requestId:offer.game.request.id,accept:true,revision});
    const move=()=>f.call('alice','games/'+id+'/action',{type:'move',uci:'g1f3',revision});
    const outcomes=await Promise.all(acceptFirst?[accept(),move()]:[move(),accept()]);
    assert.equal(outcomes[acceptFirst?0:1].status,200);
    assert.deepEqual((await f.call('alice','games/'+id)).game.moves,['e2e4']);
  }
});
test('server rejects cross-origin changes and accidental self invitations',async()=>{const f=fixture();await f.players();assert.equal((await f.call('alice','me',{nickname:'변경'},{Origin:'https://evil.test'})).status,403);const p=await f.call('alice','me');assert.equal((await f.call('alice','games',{mode:'friend',color:'w',friendCode:p.profile.friendCode})).status,400);});
test('exactly the six requested time controls are accepted',async()=>{for(const [preset,minutes,increment]of [['10',10,0],['10+5',10,5],['15+10',15,10],['20',20,0],['30',30,0],['60',60,0]]){const f=fixture(),id=await f.start('invite',preset),g=(await f.call('alice','games/'+id)).game;assert.equal(g.clock.white,minutes*60000);assert.equal(g.clock.black,minutes*60000);assert.equal(g.clock.increment,increment*1000);assert.equal((await f.call('alice','games',{mode:'invite',color:'w',timeControl:'3+2'})).status,400);}});
test('either player can request a rematch with the same clock rules, swapped colors and untouched history',async()=>{
  for(const preset of ['10','10+5','15+10','20','30','60'])for(const requester of ['alice','bob']){
    const f=fixture(),id=await f.start('invite',preset);f.tick(2500);await f.action('alice',id,{type:'move',uci:'e2e4'});await f.action('bob',id,{type:'resign'});
    const original=f.sqlite.prepare('SELECT * FROM games WHERE id=?').get(id),oldState=JSON.parse(original.state_json),opponent=requester==='alice'?'bob':'alice';
    const eve=(await f.call('eve','me')).profile;
    const created=await f.call(requester,'games',{rematchOf:id,mode:'invite',timeControl:'60',color:'random',friendCode:eve.friendCode});
    assert.equal(created.status,201);assert.notEqual(created.game.id,id);assert.equal(created.game.mode,'friend');assert.equal(created.game.status,'waiting');assert.equal(created.game.timeControl,preset);
    assert.equal(created.game.color,requester==='alice'?'b':'w');assert.deepEqual(created.game.moves,[]);assert.equal(created.game.clock.startedAt,null);
    assert.equal(created.game.clock.white,oldState.clock.initial);assert.equal(created.game.clock.black,oldState.clock.initial);assert.equal(created.game.clock.increment,oldState.clock.increment);
    assert.deepEqual(f.sqlite.prepare('SELECT * FROM games WHERE id=?').get(id),original);
    assert.equal((await f.call(opponent,'invitations')).invitations[0].id,created.game.id);assert.equal((await f.call('eve','games/'+created.game.id)).status,404);
    assert.equal((await f.call(requester,'games',{rematchOf:id})).status,409);
    const joined=await f.call(opponent,'games/'+created.game.id+'/join',{});assert.equal(joined.status,200);assert.equal(joined.game.status,'active');assert.equal(joined.game.color,requester==='alice'?'w':'b');
    assert.equal(joined.game.clock.white,oldState.clock.initial);assert.equal(joined.game.clock.black,oldState.clock.initial);
  }
});
test('rematch creation rejects unfinished games, outsiders, missing games and malformed IDs',async()=>{
  const f=fixture(),id=await f.start();
  assert.equal((await f.call('alice','games',{rematchOf:id})).status,409);
  await f.action('bob',id,{type:'resign'});
  assert.equal((await f.call('eve','games',{rematchOf:id})).status,404);
  assert.equal((await f.call(null,'games',{rematchOf:id})).status,401);
  assert.equal((await f.call('alice','games',{rematchOf:'0'.repeat(32)})).status,404);
  for(const invalid of [null,{},'bad-id'])assert.equal((await f.call('alice','games',{rematchOf:invalid})).status,400);
});
test('only side to move loses time; increment applies once and PGN retains time control',async()=>{const f=fixture(),id=await f.start('invite','10+5');f.tick(3000);const g=(await f.action('alice',id,{type:'move',uci:'e2e4'})).game;assert.equal(g.clock.white,602000);assert.equal(g.clock.black,600000);f.tick(2000);const after=(await f.call('alice','games/'+id)).game;assert.equal(after.clock.white,602000);assert.equal(after.clock.black,598000);const end=(await f.action('bob',id,{type:'resign'})).game;assert.ok(end.pgn.includes('[TimeControl "600+5"]'));f.tick(20000);assert.deepEqual((await f.call('alice','games/'+id)).game.clock,end.clock);});
test('undo keeps requester elapsed time and removes the restored move increment',async()=>{const f=fixture(),id=await f.start('invite','10+5');f.tick(3000);await f.action('alice',id,{type:'move',uci:'e2e4'});f.tick(2000);await f.action('bob',id,{type:'move',uci:'e7e5'});f.tick(1000);const offered=await f.action('alice',id,{type:'offer',kind:'undo'});f.tick(1000);const undone=(await f.action('bob',id,{type:'respond',requestId:offered.game.request.id,accept:true})).game;assert.equal(undone.clock.white,600000);assert.equal(undone.clock.black,598000);assert.equal(undone.turn,'b');f.tick(2000);assert.equal((await f.call('alice','games/'+id)).game.clock.black,596000);});
test('server declares time loss even without a client timeout message and refuses a late move',async()=>{const f=fixture(),id=await f.start();f.tick(600001);const late=await f.call('alice','games/'+id+'/action',{type:'move',uci:'e2e4',revision:1});assert.equal(late.status,409);const end=(await f.call('bob','games/'+id)).game;assert.equal(end.status,'finished');assert.equal(end.result,'0-1');assert.equal(end.reason,'백 시간 초과');assert.equal(end.moves.length,0);assert.equal(end.clock.white,0);});
test('waiting room clock does not run before opponent joins',async()=>{const f=fixture();await f.players();const {game}=await f.call('alice','games',{mode:'invite',color:'w',timeControl:'10'});f.tick(3600000);assert.equal((await f.call('alice','games/'+game.id)).game.clock.white,600000);const joined=await f.call('bob','games/'+game.id+'/join',{}, {'x-invite-token':game.inviteToken});assert.equal(joined.game.clock.white,600000);});

test('saved game pagination is stable, private and complete with interspersed retired rooms',async()=>{
  const f=fixture(),id=await f.start();await f.action('bob',id,{type:'resign'});
  const original=f.sqlite.prepare('SELECT * FROM games WHERE id=?').get(id);
  for(let i=1;i<=25;i++)f.sqlite.prepare('INSERT INTO games (id,owner_user,guest_user,target_user,status,revision,state_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(i.toString(16).padStart(32,'0'),original.owner_user,original.guest_user,null,'finished',original.revision,original.state_json,original.created_at,original.updated_at);
  for(let i=0;i<42;i++)seedRetiredRoom(f,i,'finished',{createdAt:original.created_at,updatedAt:original.updated_at+(i%2)});
  const first=await f.call('alice','lobby');assert.equal(first.games.length,20);assert.ok(first.nextCursor);
  const second=await f.call('alice','history?cursor='+first.nextCursor);assert.equal(second.games.length,6);assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.games,...second.games].map(g=>g.id)).size,26);
  assert.ok([...first.games,...second.games].every(g=>g.pgn?.includes('[Result "1-0"]')));
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM games').get().count,68);
  assert.equal((await f.call('eve','history')).games.length,0);
  assert.equal((await f.call('alice','history?cursor=invalid')).status,400);
});

test('nickname login IDs cannot be renamed through the old profile endpoint; friend codes remain fixed',async()=>{
  const f=fixture();await f.players();const before=(await f.call('bob','me')).profile;
  assert.equal((await f.call('bob','me',{nickname:'새 보브'})).status,405);
  assert.equal((await f.call('bob','me')).profile.friendCode,before.friendCode);
});
test('saved friends persist, are private, deduplicate and follow nickname changes',async()=>{
  const f=fixture();await f.players();const bob=(await f.call('bob','me')).profile;
  assert.equal((await f.call('alice','friends',{friendCode:bob.friendCode.toLowerCase()})).friends.length,1);
  assert.equal((await f.call('alice','friends',{friendCode:bob.friendCode})).friends.length,1);
  assert.deepEqual((await f.call('eve','friends')).friends,[]);assert.deepEqual((await f.call('bob','friends')).friends,[]);
  f.sqlite.prepare('UPDATE players SET nickname=? WHERE user_id=?').run('이름 변경','bob');
  const list=(await f.call('alice','lobby')).friends;assert.equal(list[0].nickname,'이름 변경');assert.equal(list[0].friendCode,bob.friendCode);
  assert.deepEqual(Object.keys(list[0]).sort(),['addedAt','friendCode','nickname']);
});
test('friend validation and owner-only removal preserve completed games',async()=>{
  const f=fixture(),id=await f.start();const bob=(await f.call('bob','me')).profile,alice=(await f.call('alice','me')).profile;
  assert.equal((await f.call('alice','friends',{friendCode:alice.friendCode})).status,400);
  assert.equal((await f.call('alice','friends',{friendCode:'no-such-code'})).status,404);
  await f.call('alice','friends',{friendCode:bob.friendCode});await f.call('eve','friends/remove',{friendCode:bob.friendCode});
  assert.equal((await f.call('alice','friends')).friends.length,1);
  await f.action('bob',id,{type:'resign'});await f.call('alice','friends/remove',{friendCode:bob.friendCode});
  assert.equal((await f.call('alice','friends')).friends.length,0);assert.equal((await f.call('alice','history')).games[0].id,id);
});
test('a saved friend starts a recipient-only match with chosen time and color',async()=>{
  const f=fixture();await f.players();const bob=(await f.call('bob','me')).profile;
  await f.call('alice','friends',{friendCode:bob.friendCode});const friend=(await f.call('alice','friends')).friends[0];
  const made=await f.call('alice','games',{mode:'friend',friendCode:friend.friendCode,color:'b',timeControl:'15+10'});
  assert.equal(made.game.color,'b');assert.equal(made.game.timeControl,'15+10');
  const inbox=(await f.call('bob','lobby')).games;assert.equal(inbox[0].id,made.game.id);assert.equal(inbox[0].canJoin,true);
});
