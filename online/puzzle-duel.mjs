import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { PUZZLE_RETRY_SECONDS } from '../src/game-variants.js';
import catalog from './puzzle-catalog.json' with {type:'json'};
import analysis from './puzzle-analysis.json' with {type:'json'};

const START_DELAY_MS=3000;
const legalUci=/^[a-h][1-8][a-h][1-8][qrbn]?$/;
function puzzlePools(groups){
  return Object.fromEntries(Object.entries(groups).map(([difficulty,rows])=>[
    difficulty,new Map(rows.map(([id,fen,solution,,leadMove])=>[id,{fen,solution:solution.split(' '),leadMove}])),
  ]));
}
const puzzles=puzzlePools(catalog.puzzles);
const retiredPuzzles=puzzlePools(catalog.retired??{});

export function choosePuzzle(difficulty,seenOldestFirst,reserved=new Set()){
  const pool=puzzles[difficulty],seen=new Set(seenOldestFirst);
  const unseen=[...pool.keys()].filter(id=>!seen.has(id)&&!reserved.has(id));
  if(!unseen.length)return seenOldestFirst.find(id=>pool.has(id)&&!reserved.has(id));
  return unseen[crypto.getRandomValues(new Uint32Array(1))[0]%unseen.length];
}

export function puzzleSeat(row,user){
  return row.owner_user===user?'host':row.guest_user===user?'guest':null;
}

const otherSeat=seat=>seat==='host'?'guest':'host';
const selectedPuzzle=(difficulty,puzzleId)=>puzzles[difficulty]?.get(puzzleId)??retiredPuzzles[difficulty]?.get(puzzleId);
const puzzleForSeat=(state,seat)=>state.race?.ids[state.race.round[seat]]??state.puzzleId;
const seatName=(state,seat)=>seat==='host'?state.hostName:state.guestName;

function puzzleGoal(puzzle){
  if(!puzzle.goal){
    const position=new Chess(puzzle.fen);
    for(const uci of puzzle.solution)position.move(uci);
    puzzle.goal=position.isCheckmate()?'mate':'best-move';
  }
  return puzzle.goal;
}

function puzzleReview(id,puzzle,solution){
  const review={fen:puzzle.fen,leadMove:puzzle.leadMove,solution};
  const [alternative,continuation]=analysis[id]??[];
  if(alternative)review.alternative=alternative.split(' ');
  if(continuation&&solution.join(' ')===puzzle.solution.join(' '))review.continuation=continuation.split(' ');
  return review;
}

export function puzzleView(row,state,user,{invited,now,summary}){
  const seat=puzzleSeat(row,user);
  const base={id:row.id,variant:'puzzle',difficulty:state.difficulty,puzzleTarget:state.puzzleTarget??1,host:state.hostName,
    status:row.status,createdAt:row.created_at,updatedAt:row.updated_at};
  if(!seat)return {...base,invited,canJoin:row.status==='waiting'&&(invited||row.target_user===user)};
  Object.assign(base,{seat,guest:state.guestName,revision:row.revision,mode:state.mode,
    outcome:state.winner?(state.winner===seat?'win':'loss'):null,finishReason:state.finishReason??null});
  if(summary)return base;
  const opponent=otherSeat(seat);
  Object.assign(base,{ready:state.ready[seat],opponentReady:state.ready[opponent],
    serverNow:now,startedAt:state.startedAt,inviteToken:row.status==='waiting'&&seat==='host'&&state.mode==='invite'?state.inviteToken:undefined});
  const revealed=state.startedAt!==null&&(row.status==='finished'?row.updated_at>=state.startedAt:now>=state.startedAt);
  if(revealed){
    const id=puzzleForSeat(state,seat),puzzle=selectedPuzzle(state.difficulty,id),moves=state.progress[seat];
    const progress={
      total:Math.ceil(puzzle.solution.length/2),
      mine:Math.ceil(moves.length/2),
      opponent:Math.ceil(state.progress[opponent].length/2),
    };
    Object.assign(base,{fen:puzzle.fen,moves,leadMove:puzzle.leadMove,goal:puzzleGoal(puzzle),progress});
    const race=state.race,solved=state.finishReason==='solved';
    if(race){
      const raceProgress=player=>({round:race.round[player],solved:race.round[player]+Number(solved&&state.winner===player)});
      base.race={mine:raceProgress(seat),opponent:raceProgress(opponent)};
      const otherPuzzle=selectedPuzzle(state.difficulty,puzzleForSeat(state,opponent));
      progress.opponentTotal=Math.ceil(otherPuzzle.solution.length/2);
    }
    if(row.status==='active'){
      const retryAt=player=>state.retryAt?.[player]>now?state.retryAt[player]:null;
      base.retryAt=retryAt(seat);
      base.opponentRetryAt=retryAt(opponent);
    }
    if(row.status==='finished'){
      if(race){
        const last=Math.max(race.round.host,race.round.guest);
        base.reviewPuzzles=race.ids.slice(0,last+1).map((id,index)=>{
          const entry=selectedPuzzle(state.difficulty,id);
          const solution=solved&&index===race.round[state.winner]?state.progress[state.winner]:race.alternate[index]??entry.solution;
          return puzzleReview(id,entry,solution);
        });
        base.reviewIndex=race.round[solved?state.winner:seat];
        Object.assign(base,base.reviewPuzzles[race.round[seat]]);
      }else Object.assign(base,puzzleReview(id,puzzle,solved?state.progress[state.winner]:puzzle.solution));
    }
  }
  if(state.winner){
    base.winner=seatName(state,state.winner);
    if(state.finishReason==='solved')base.elapsedMs=Math.max(0,state.finishedAt-state.startedAt);
  }
  return base;
}

export function applyPuzzleAction(row,state,user,body,{now,requestTime,fail}){
  const seat=puzzleSeat(row,user);
  if(!seat||!row.guest_user)fail(409,'두 사람이 참가해야 퍼즐 대결을 시작할 수 있습니다.');
  if(row.status==='finished')return {status:row.status,changed:false};

  if(body.type==='ready'){
    if(state.ready[seat])return {status:row.status,changed:false};
    if(row.status!=='setup')fail(409,'준비할 수 없는 대결입니다.');
    state.ready[seat]=true;
    if(!state.ready[otherSeat(seat)])return {status:'setup',changed:true};
    state.startedAt=now()+START_DELAY_MS;
    return {status:'active',changed:true};
  }

  if(body.type==='resign'){
    state.winner=otherSeat(seat);
    state.finishReason='resigned';
    return {status:'finished',changed:true};
  }
  if(body.type!=='move')fail(400,'지원하지 않는 퍼즐 동작입니다.');
  if(row.status!=='active'||requestTime<state.startedAt)fail(409,'두 사람이 준비하고 대결이 시작된 뒤 수를 둘 수 있습니다.');
  if(!Number.isSafeInteger(body.ply)||body.ply<0||typeof body.uci!=='string'||!legalUci.test(body.uci))fail(400,'올바른 이동을 입력해 주세요.');

  const moves=state.progress[seat],race=state.race,round=race?.round[seat];
  // Opponent updates may change the room revision without changing this player's position.
  if(body.ply!==moves.length||(race&&body.round!==round))return {status:'active',changed:false,feedback:'stale'};
  if(requestTime<(state.retryAt?.[seat]??0))return {status:'active',changed:false,feedback:'cooldown'};
  const puzzle=selectedPuzzle(state.difficulty,puzzleForSeat(state,seat)),position=new Chess(puzzle.fen);
  for(const move of moves)position.move(move);
  try{position.move(body.uci);}catch{return {status:'active',changed:false,feedback:'illegal'};}
  const mate=position.isCheckmate();
  if(!mate&&body.uci!==puzzle.solution[moves.length]){
    state.retryAt??={};
    state.retryAt[seat]=now()+PUZZLE_RETRY_SECONDS[state.difficulty]*1000;
    return {status:'active',changed:true,feedback:'wrong'};
  }
  if(state.retryAt)delete state.retryAt[seat];
  moves.push(body.uci);
  const reply=puzzle.solution[moves.length];
  if(!mate&&reply){
    moves.push(reply);
    return {status:'active',changed:true,feedback:'correct'};
  }
  if(race&&round+1<state.puzzleTarget){
    if(moves.join(' ')!==puzzle.solution.join(' '))race.alternate[round]??=moves;
    race.round[seat]++;
    state.progress[seat]=[];
    return {status:'active',changed:true,feedback:'puzzle-complete'};
  }
  state.winner=seat;
  state.finishReason='solved';
  state.finishedAt=requestTime;
  return {status:'finished',changed:true,feedback:'correct'};
}
