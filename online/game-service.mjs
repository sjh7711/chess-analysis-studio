import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { getAccountSession, handleAuthRequest, accountView, readBody } from './auth-service.mjs';
import { PUBLIC_VARIANTS, PUZZLE_TARGETS, defaultRuleSet, gameVariant, hasChessBoard, isChessVariant, isFogOfWar, isJanggiSetup, isRuleSet, isVariant, janggiSetupTurn, puzzleDifficultyName, sideName, variantAt, variantName } from '../src/game-variants.js';
import { FogChess, fogPlayerView } from '../src/fog-chess.js';
import { createSetupChess, placeSetupChessPiece, setupChessBoard, setupChessInCheck, setupChessStartFen } from '../src/setup-chess.js';
import { applyPuzzleAction, choosePuzzle, puzzleView } from './puzzle-duel.mjs';

const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const id = () => crypto.randomUUID().replaceAll('-','');
const profileView = p => p && ({nickname:p.nickname,friendCode:p.friend_code});
// Apply the allowlist before limits, quota checks, or any game replay. A
// missing or null variant is the original Chess format. Keep old game rows.
const publicGame = `CASE WHEN json_valid(state_json) THEN json_type(state_json)='object'
  AND COALESCE(json_extract(state_json,'$.variant'),'chess') IN (${PUBLIC_VARIANTS.map(variant=>`'${variant}'`).join(',')}) ELSE 0 END`;
const puzzleJson = `CASE WHEN json_valid(state_json) THEN state_json ELSE '{}' END`;
const puzzleGame = `json_extract(${puzzleJson},'$.variant')='puzzle'`;
const gameById = (db,gameId) => db.prepare(`SELECT * FROM games WHERE id=? AND ${publicGame}`).bind(gameId).first();
function publicState(row) {
  const state=JSON.parse(row.state_json);
  if(!isVariant(gameVariant(state)))fail(404,'대국을 찾을 수 없습니다.');
  return state;
}
function chessAt(state){
  const Position=isFogOfWar(gameVariant(state))?FogChess:Chess;
  const position=new Position(state.initialFen);
  for(const move of state.moves)position.move(move);
  return position;
}
function positionAt(state){
  if(state.placement&&!state.initialFen)return setupChessBoard(state.placement);
  return hasChessBoard(gameVariant(state))?chessAt(state):variantAt(state);
}
function ruleView(state){
  if(state.variant==='puzzle')return {variant:'puzzle',difficulty:state.difficulty,puzzleTarget:state.puzzleTarget??1};
  return gameVariant(state)==='chess'?{}:{variant:state.variant,ruleSet:state.ruleSet};
}
async function puzzlesForPair(db,state,owner,guest){
  const seen=await db.prepare(`SELECT drawn.value AS puzzle_id FROM games
    CROSS JOIN json_each(COALESCE(json_extract(${puzzleJson},'$.race.ids'),json_array(json_extract(${puzzleJson},'$.puzzleId')))) AS drawn
    WHERE ${puzzleGame} AND json_extract(${puzzleJson},'$.difficulty')=? AND drawn.value IS NOT NULL
    AND status IN ('setup','active','finished') AND (owner_user IN (?,?) OR guest_user IN (?,?))
    AND (status<>'finished' OR CAST(drawn.key AS INTEGER)<=MAX(COALESCE(json_extract(${puzzleJson},'$.race.round.host'),0),COALESCE(json_extract(${puzzleJson},'$.race.round.guest'),0)))
    GROUP BY puzzle_id ORDER BY MAX(updated_at),MAX(CAST(drawn.key AS INTEGER)),puzzle_id`).bind(state.difficulty,owner,guest,owner,guest).all();
  const previous=seen.results.map(row=>row.puzzle_id),selected=new Set();
  for(let i=0;i<(state.puzzleTarget??1);i++)selected.add(choosePuzzle(state.difficulty,previous,selected));
  return [...selected];
}
const timeLoss = (state,position,loser) => {
  const winner=loser==='w'?'b':'w',variant=gameVariant(state);
  const canWin=!isChessVariant(variant)||(state.placement&&!state.initialFen)||position.board().flat().some(p=>p&&p.color===winner&&p.type!=='k');
  return {result:canWin?(winner==='w'?'1-0':'0-1'):'1/2-1/2',reason:canWin?`${sideName(variant,loser)} 시간 초과`:'시간 초과 · 상대 체크메이트 기물 부족'};
};
const names={p:'폰',n:'나이트',b:'비숍',r:'룩',q:'퀸',k:'킹'};
export const TIME_CONTROLS={'3+2':{minutes:3,increment:2,label:'3+2'},'10':{minutes:10,increment:0,label:'10분'},'10+5':{minutes:10,increment:5,label:'10+5'},'15+10':{minutes:15,increment:10,label:'15+10'},'20':{minutes:20,increment:0,label:'20분'},'30':{minutes:30,increment:0,label:'30분'},'60':{minutes:60,increment:0,label:'60분'}};
function clockAt(s,time,position){
  if(!s.clock)return null;
  const clock={...s.clock};
  if(clock.startedAt!==null&&s.result==='*'){
    const side=s.placement&&!s.initialFen?s.placement.turn:(position??positionAt(s)).turn();
    if(!side)return clock;
    const key=side==='w'?'white':'black';clock[key]=Math.max(0,clock[key]-Math.max(0,time-clock.startedAt));
    clock.startedAt=time;
  }
  return clock;
}
function undoPosition(row,until,change){
  if(row.status!=='active')return null;
  const state=JSON.parse(row.state_json);
  return {revision:row.revision,ply:state.moves.length,clock:state.clock,until,change};
}
function rememberUndoPosition(row,state,time,change){
  const before=JSON.parse(row.state_json);
  // An accepted undo starts a new history branch; old revision targets must not cross it.
  if(state.moves.length<before.moves.length){state.undoPositions=[];return;}
  const position=undoPosition(row,time,change);
  if(position)state.undoPositions=[...(state.undoPositions||[]),position].slice(-32);
}
async function expireGame(row,db,time){
  if(row.status!=='active'&&row.status!=='setup')return row;
  const s=publicState(row),placing=row.status==='setup'&&s.variant==='setup-chess';
  if(!s.clock||row.status==='setup'&&(!placing||s.clock.startedAt===null))return row;
  const c=positionAt(s),clock=clockAt(s,time,c),loser=placing?s.placement.turn:c.turn(),key=loser==='w'?'white':'black';if(clock[key]>0)return row;
  s.clock={...clock,startedAt:null};Object.assign(s,timeLoss(s,c,loser));
  if(s.request?.kind!=='undo')s.request=null;
  if(!isFogOfWar(gameVariant(s)))rememberUndoPosition(row,s,time,'timeout');
  const changed=await db.prepare(`UPDATE games SET state_json=?,status='finished',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND ${publicGame} RETURNING *`).bind(JSON.stringify(s),time,row.id,row.revision).first();
  return changed||await gameById(db,row.id);
}
function moveLabel(move,variant) {
  const side=sideName(variant,move.color);
  if(variant==='janggi')return `${side} ${move.san}`;
  return `${side} ${names[move.piece]} ${move.from} → ${move.to}${move.captured?' · 잡기':''}${move.promotion?' · 승격':''}`;
}
function resultOf(c,{fog=false,last}={}) {
  if(fog){
    if(last?.captured==='k')return {result:last.color==='w'?'1-0':'0-1',reason:'상대 왕 포획'};
  }else if(c.isCheckmate())return {result:c.turn()==='w'?'0-1':'1-0',reason:'체크메이트'};
  if(c.isStalemate())return {result:'1/2-1/2',reason:'스테일메이트'};
  if(!fog&&c.isInsufficientMaterial())return {result:'1/2-1/2',reason:'기물 부족'};
  if(c.isThreefoldRepetition())return {result:'1/2-1/2',reason:'같은 국면 3회 반복'};
  if(c.isDrawByFiftyMoves())return {result:'1/2-1/2',reason:'50수 규칙'};
  return null;
}
function restoreUndo(s,c,recipient,time) {
  const request=s.request,target=request.ply-1,history=c.history({verbose:true});
  if(!Number.isInteger(target)||target<0||target>=history.length)fail(409,'되돌릴 요청 국면을 찾을 수 없습니다.');
  if(s.clock){
    for(const [color,key] of [['w','white'],['b','black']]){
      const restoreTime=(color==='w'?s.whiteUser:s.blackUser)===recipient&&Number.isFinite(request.clock?.[key]);
      // The recipient recovers request-time thinking time; the requester keeps all elapsed time.
      const removed=restoreTime?[history[target]]:history.slice(target);
      const increment=removed.filter(move=>move.color===color).length*s.clock.increment;
      s.clock[key]=Math.max(0,(restoreTime?request.clock[key]:s.clock[key])-increment);
    }
    s.clock.startedAt=time;
  }
  s.moves=s.moves.slice(0,target);s.result='*';s.reason=null;s.lastOffer=null;
  // A requester who has exhausted their own time does not regain it by undoing.
  if(s.clock){
    const requesterColor=s.whiteUser===request.from?'w':'b';
    if(s.clock[requesterColor==='w'?'white':'black']===0){
      Object.assign(s,timeLoss(s,positionAt(s),requesterColor));
    }
  }
  return s.result==='*'?'active':'finished';
}
function pgnFor(s,created) {
  const c=chessAt(s),variant=gameVariant(s);
  for(const [key,value] of Object.entries({Event:variant==='chess'?'친구와 1대1 대국':variantName(variant),Site:'Chess Review Studio',Date:new Date(created).toISOString().slice(0,10).replaceAll('-','.'),White:s.whiteName,Black:s.blackName,Result:s.result||'*',TimeControl:s.clock?`${s.clock.initial/1000}+${s.clock.increment/1000}`:'-'}))c.setHeader(key,value);
  if(variant!=='chess')c.setHeader('Variant',variantName(variant));
  if(s.initialFen){c.setHeader('SetUp','1');c.setHeader('FEN',s.initialFen);}
  if(s.reason)c.setHeader('Termination',s.reason);
  return c.pgn();
}
function view(row,user,{invited=false,now=Date.now(),summary=false}={}) {
  const s=publicState(row),member=row.owner_user===user||row.guest_user===user;
  if(s.variant==='puzzle')return puzzleView(row,s,user,{invited,now,summary});
  const variant=gameVariant(s),rules=ruleView(s);
  const color=member?(s.whiteUser===user?'w':'b'):null;
  if(!member)return {id:row.id,status:row.status,host:s.hostName,timeControl:s.timeControl,invited,canJoin:row.status==='waiting'&&(invited||row.target_user===user),createdAt:row.created_at,...rules};
  const common={id:row.id,status:row.status,revision:row.revision,mode:s.mode,color,host:s.hostName,white:s.whiteName,black:s.blackName,timeControl:s.timeControl,serverNow:now,result:s.result,reason:s.reason,request:s.request?{...s.request,from:undefined,clock:undefined,mine:s.request.from===user}:null,createdAt:row.created_at,updatedAt:row.updated_at,inviteToken:row.status==='waiting'&&row.owner_user===user&&s.mode==='invite'?s.inviteToken:undefined,...rules};
  const fog=isFogOfWar(variant);
  if(fog&&summary)return common;
  const c=positionAt(s),history=c.history({verbose:true});
  const setup=s.placement&&!s.initialFen;
  const turn=row.status==='setup'?(s.placement?s.placement.turn:janggiSetupTurn(s.setup)):c.turn();
  const clock=clockAt(s,now,c);
  const describe=m=>({san:m.san,label:moveLabel(m,variant),from:m.from,to:m.to,color:m.color});
  if(fog&&row.status!=='finished'){
    const captures={w:[],b:[]};
    for(const move of history)if(move.captured)captures[move.color].push(move.captured);
    return {...common,clock,turn,
      fog:fogPlayerView(c,color,{canMove:row.status==='active',last:history.at(-1)}),
      captures,
      history:history.map(move=>move.color===color?describe(move):{san:'?',label:'가려진 상대 수',color:move.color}),
    };
  }
  const checkedColors=setup?['w','b'].filter(side=>setupChessInCheck(c,side)):undefined;
  const pgn=hasChessBoard(variant)&&!setup&&row.status==='finished'?pgnFor(s,row.created_at):undefined;
  return {...common,clock,fen:c.fen(),turn,check:setup?checkedColors.includes(turn):c.isCheck(),moves:s.moves,history:history.map(describe),pgn,...(variant==='janggi'?{setup:s.setup}:{}),
    ...(fog&&s.initialFen?{initialFen:s.initialFen}:{}),
    ...(s.placement?{placement:s.placement,initialFen:s.initialFen,checkedColors,analysisAvailable:!!s.initialFen}:{})};
}
export async function handleGameRequest(request,db,{now=Date.now,undoRetries=2,requestTime=now()}={}) {
  try {
    const url=new URL(request.url),path=url.pathname.replace(/^\/api\/play\/?/,'').split('/').filter(Boolean),method=request.method;
    if(method!=='GET'){
      if(request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')fail(403,'이 사이트에서 요청해 주세요.');
      if(!request.headers.get('content-type')?.startsWith('application/json'))fail(415,'JSON 요청이 필요합니다.');
    }
    const retryRequest=method==='POST'&&path[2]==='action'&&undoRetries>0?request.clone():null;
    const body=method==='GET'?{}:await readBody(request);
    if(path[0]==='auth'&&path.length===2)return await handleAuthRequest(request,db,path[1],body,now());
    const account=await getAccountSession(request,db,now()),user=account?.user_id;
    if(!user){if(method==='GET'&&path[0]==='me')return json({signedIn:false});if(method==='GET'&&path[0]==='invitations')return json({invitations:[],recentInvitations:[],accountKey:null});fail(401,'로그인한 뒤 이용해 주세요.');}
    const profile=await db.prepare('SELECT * FROM players WHERE user_id = ?').bind(user).first();
    if(path[0]==='me'){
      if(method==='GET')return json({signedIn:true,profile:profileView(profile),account:accountView(account,now()),chatgptAvailable:!!request.headers.get('oai-authenticated-user-id'),chatgptLabel:request.headers.get('oai-authenticated-user-email')||'현재 로그인한 ChatGPT 계정'});
      fail(405,'닉네임은 로그인 ID로 사용됩니다.');
    }
    if(path[0]==='invitations'&&path.length===1&&method==='GET'){
      if(!profile)return json({invitations:[],recentInvitations:[],accountKey:null});
      const rows=await db.prepare(`SELECT * FROM games WHERE target_user=? AND status='waiting' AND ${publicGame} ORDER BY created_at DESC,id DESC`).bind(user).all();
      const recent=await db.prepare(`SELECT * FROM games WHERE target_user=? AND ${publicGame} ORDER BY created_at DESC,id DESC LIMIT 30`).bind(user).all();
      const recentInvitations=recent.results.map(row=>{
        const state=publicState(row);
        return {id:row.id,host:state.hostName,timeControl:state.timeControl,createdAt:row.created_at,status:row.status==='cancelled'?(state.reason==='대국 요청 거절'?'declined':'cancelled'):row.status,...ruleView(state)};
      });
      return json({invitations:rows.results.map(row=>view(row,user,{summary:true})),recentInvitations,accountKey:profile.friend_code});
    }
    if(!profile)fail(428,'먼저 대국에 사용할 닉네임을 정해 주세요.');
    const friendsList=async()=>{
      const rows=await db.prepare('SELECT p.nickname,p.friend_code,f.created_at FROM friends f JOIN players p ON p.user_id=f.friend_user WHERE f.owner_user=? ORDER BY f.created_at DESC,p.friend_code').bind(user).all();
      return rows.results.map(p=>({nickname:p.nickname,friendCode:p.friend_code,addedAt:p.created_at}));
    };
    if(path[0]==='friends'){
      if(method==='GET'&&path.length===1)return json({friends:await friendsList()});
      if(method!=='POST'||(path.length>1&&path[1]!=='remove'))fail(405,'지원하지 않는 요청입니다.');
      const code=String(body.friendCode||'').replaceAll('-','').replaceAll(' ','').toUpperCase();
      if(path[1]==='remove'){
        await db.prepare('DELETE FROM friends WHERE owner_user=? AND friend_user=(SELECT user_id FROM players WHERE friend_code=?)').bind(user,code).run();
      }else{
        const target=await db.prepare('SELECT p.* FROM players p JOIN accounts a ON a.user_id=p.user_id WHERE p.friend_code=?').bind(code).first();
        if(!target)fail(404,'친구 코드를 찾을 수 없습니다. 상대의 코드를 확인해 주세요.');
        if(target.user_id===user)fail(400,'자신을 친구 목록에 추가할 수 없습니다.');
        await db.prepare('INSERT INTO friends (owner_user,friend_user,created_at) VALUES (?,?,?) ON CONFLICT(owner_user,friend_user) DO NOTHING').bind(user,target.user_id,now()).run();
      }
      return json({friends:await friendsList()});
    }
    const historyPage=async()=>{
      const cursor=url.searchParams.get('cursor')||'',match=/^(\d+):([a-f0-9]{32})$/.exec(cursor);if(cursor&&!match)fail(400,'기록 페이지를 확인해 주세요.');
      const before=match?Number(match[1]):Number.MAX_SAFE_INTEGER,beforeId=match?.[2]||'ffffffffffffffffffffffffffffffff';
      const rows=await db.prepare(`SELECT * FROM games WHERE (owner_user=? OR guest_user=?) AND status='finished' AND (updated_at<? OR (updated_at=? AND id<?)) AND ${publicGame} ORDER BY updated_at DESC,id DESC LIMIT 21`).bind(user,user,before,before,beforeId).all();
      const page=rows.results.slice(0,20),last=page.at(-1);return {games:page.map(r=>view(r,user,{now:now(),summary:true})),nextCursor:rows.results.length>20?`${last.updated_at}:${last.id}`:null};
    };
    if(path[0]==='history'&&method==='GET')return json(await historyPage());
    if(path[0]==='lobby'&&method==='GET'){
      const rows=await db.prepare(`SELECT * FROM games WHERE (owner_user=? OR guest_user=? OR target_user=?) AND status IN ('waiting','setup','active') AND ${publicGame} ORDER BY updated_at DESC LIMIT 80`).bind(user,user,user).all();
      const games=[];for(const r of rows.results){const current=await expireGame(r,db,now());if(current&&current.status!=='finished')games.push(view(current,user,{now:now(),summary:true}));}
      const history=await historyPage();return json({profile:profileView(profile),friends:await friendsList(),games:[...games,...history.games],nextCursor:history.nextCursor});
    }
    if(path[0]==='games'&&path.length===1&&method==='POST'){
      // Derive rematch settings from a finished game owned by this participant.
      if(body.rematchOf!==undefined){
        if(typeof body.rematchOf!=='string'||!/^[a-f0-9]{32}$/.test(body.rematchOf))fail(400,'재대국할 경기 기록을 확인해 주세요.');
        const previous=await gameById(db,body.rematchOf);
        if(!previous||(previous.owner_user!==user&&previous.guest_user!==user))fail(404,'재대국할 경기 기록을 찾을 수 없습니다.');
        if(previous.status!=='finished'||!previous.guest_user)fail(409,'종료된 대국에서만 재대국을 요청할 수 있습니다.');
        const previousState=publicState(previous),opponent=previous.owner_user===user?previous.guest_user:previous.owner_user;
        const target=await db.prepare('SELECT p.* FROM players p JOIN accounts a ON a.user_id=p.user_id WHERE p.user_id=?').bind(opponent).first();
        if(!target)fail(404,'상대방 계정을 찾을 수 없습니다.');
        body.mode='friend';body.friendCode=target.friend_code;body.variant=gameVariant(previousState);
        if(body.variant==='puzzle'){
          body.difficulty=previousState.difficulty;
          body.puzzleTarget=previousState.puzzleTarget??1;
        }
        else{
          if(!TIME_CONTROLS[previousState.timeControl])fail(400,'이 경기의 시간 규칙으로 재대국할 수 없습니다.');
          body.color=previousState.whiteUser===user?'b':'w';body.timeControl=previousState.timeControl;body.ruleSet=previousState.ruleSet;
        }
      }
      const variant=body.variant===undefined?'chess':body.variant;
      if(!isVariant(variant))fail(400,'지원하는 종목을 선택해 주세요.');
      const puzzle=variant==='puzzle';
      const puzzleTarget=body.puzzleTarget===undefined?1:body.puzzleTarget;
      if(!['invite','friend'].includes(body.mode)||(!puzzle&&!['w','b','random'].includes(body.color)))fail(400,'대국 설정을 확인해 주세요.');
      const ruleSet=body.ruleSet===undefined?defaultRuleSet(variant):body.ruleSet;
      if(puzzle&&!puzzleDifficultyName(body.difficulty))fail(400,'퍼즐 난이도를 선택해 주세요.');
      if(puzzle&&!PUZZLE_TARGETS.includes(puzzleTarget))fail(400,'승리에 필요한 문제 수는 1, 3, 5 중에서 선택해 주세요.');
      if(!puzzle&&(hasChessBoard(variant)?ruleSet!==undefined:!isRuleSet(variant,ruleSet)))fail(400,'이 종목의 대국 규칙을 선택해 주세요.');
      const timeControl=body.timeControl||(isFogOfWar(variant)?'3+2':'10');
      const supportedTime=typeof timeControl==='string'&&Object.hasOwn(TIME_CONTROLS,timeControl)
        &&(timeControl!=='3+2'||isFogOfWar(variant));
      const control=supportedTime?TIME_CONTROLS[timeControl]:null;
      if(!puzzle&&!control)fail(400,'지원하는 대국 시간을 선택해 주세요.');
      const recent=await db.prepare(`SELECT COUNT(*) AS count FROM games WHERE owner_user=? AND created_at>? AND ${publicGame}`).bind(user,now()-60000).first();
      if(recent.count>=5)fail(429,'잠시 후 다시 요청해 주세요.');
      const open=await db.prepare(`SELECT COUNT(*) AS count FROM games WHERE owner_user=? AND status='waiting' AND ${publicGame}`).bind(user).first();
      if(open.count>=5)fail(409,'기다리는 초대가 5개 있습니다. 기존 초대를 취소하거나 이용해 주세요.');
      let target=null;
      if(body.mode==='friend'){
        const code=String(body.friendCode||'').replaceAll('-','').replaceAll(' ','').toUpperCase();
        target=await db.prepare('SELECT p.* FROM players p JOIN accounts a ON a.user_id=p.user_id WHERE p.friend_code=?').bind(code).first();
        if(!target)fail(404,'친구 코드를 찾을 수 없습니다. 상대가 닉네임을 등록했는지 확인해 주세요.');
        if(target.user_id===user)fail(400,'자신에게 대국을 요청할 수 없습니다.');
        const sameMode=puzzle?puzzleGame:`NOT COALESCE(${puzzleGame},0)`;
        const duplicate=await db.prepare(`SELECT id FROM games WHERE status='waiting' AND ((owner_user=? AND target_user=?) OR (owner_user=? AND target_user=?)) AND ${publicGame} AND ${sameMode}`).bind(user,target.user_id,target.user_id,user).first();
        if(duplicate)fail(409,puzzle?'이 친구의 응답을 기다리는 퍼즐 대결 요청이 이미 있습니다.':'이 친구와 기다리는 대국 요청이 이미 있습니다.');
      }
      const gameId=id(),created=now(),s={mode:body.mode,hostName:profile.nickname,inviteToken:id()+id()};
      if(puzzle){
        Object.assign(s,{variant,difficulty:body.difficulty,puzzleTarget,guestName:target?.nickname??null,
          ready:{host:false,guest:false},progress:{host:[],guest:[]},startedAt:null});
      }else{
        const white=body.color==='random'?(crypto.getRandomValues(new Uint8Array(1))[0]%2===0):body.color==='w';
        Object.assign(s,{whiteUser:white?user:null,blackUser:white?null:user,whiteName:white?profile.nickname:(target?.nickname||'참가 대기'),blackName:white?(target?.nickname||'참가 대기'):profile.nickname,moves:[],result:'*',reason:null,request:null,timeControl,clock:{initial:control.minutes*60000,increment:control.increment*1000,white:control.minutes*60000,black:control.minutes*60000,startedAt:null}});
        if(isFogOfWar(variant))s.variant=variant;
        if(variant==='janggi')Object.assign(s,{variant,ruleSet,setup:{w:null,b:null}});
        if(variant==='setup-chess')Object.assign(s,{variant,placement:createSetupChess()});
      }
      await db.prepare('INSERT INTO games (id,owner_user,guest_user,target_user,status,revision,state_json,created_at,updated_at) VALUES (?,?,NULL,?,?,0,?,?,?)').bind(gameId,user,target?.user_id||null,'waiting',JSON.stringify(s),created,created).run();
      return json({game:view({id:gameId,owner_user:user,guest_user:null,status:'waiting',revision:0,state_json:JSON.stringify(s),created_at:created,updated_at:created},user)},201);
    }
    if(path[0]!=='games'||!/^[a-f0-9]{32}$/.test(path[1]||''))fail(404,'대국을 찾을 수 없습니다.');
    let row=await gameById(db,path[1]);
    if(!row)fail(404,'대국을 찾을 수 없습니다.');
    let s=publicState(row);const member=row.owner_user===user||row.guest_user===user;
    const invited=s.mode==='invite'&&request.headers.get('x-invite-token')===s.inviteToken;
    if(!member&&row.target_user!==user&&!invited)fail(404,'참가 권한이 없거나 초대 링크가 올바르지 않습니다.');
    if(member){row=await expireGame(row,db,now());if(!row)fail(404,'대국을 찾을 수 없습니다.');s=publicState(row);}
    if(method==='GET')return json({game:view(row,user,{invited,now:now()})});
    if(method!=='POST')fail(405,'지원하지 않는 요청입니다.');
    const variant=gameVariant(s),fog=isFogOfWar(variant);
    let status=row.status,guest=row.guest_user,undoResponse=false,undoOffer=false,feedback;
    if(path[2]==='join'){
      if(row.status!=='waiting'||member)fail(409,'이미 참가했거나 시작된 대국입니다.');
      guest=user;
      if(variant==='puzzle'){
        s.guestName=profile.nickname;
        const ids=await puzzlesForPair(db,s,row.owner_user,user);
        s.puzzleId=ids[0];
        if(ids.length>1)s.race={ids,round:{host:0,guest:0},alternate:{}};
        status='setup';
      }else{
        if(!s.whiteUser){s.whiteUser=user;s.whiteName=profile.nickname;}else{s.blackUser=user;s.blackName=profile.nickname;}
        status=variant==='janggi'||variant==='setup-chess'?'setup':'active';
        if(s.clock&&(status==='active'||variant==='setup-chess'))s.clock.startedAt=now();
      }
    }else if(path[2]==='decline'){
      if(row.status!=='waiting'||row.target_user!==user)fail(409,'거절할 수 없는 요청입니다.');
      status='cancelled';s.reason='대국 요청 거절';
    }else if(path[2]==='cancel'){
      if(row.status!=='waiting'||row.owner_user!==user)fail(409,'취소할 수 없는 초대입니다.');
      status='cancelled';s.reason='초대 취소';
    }else if(path[2]==='action'){
      if(!member)fail(403,'대국 참가자만 조작할 수 있습니다.');
      if(fog&&body.type==='offer'&&body.kind==='undo')fail(400,'Fog of War에서는 무르기를 사용할 수 없습니다.');
      if(variant==='puzzle'){
        const action=applyPuzzleAction(row,s,user,body,{now,requestTime,fail});
        status=action.status;feedback=action.feedback;
        if(!action.changed)return json({game:view(row,user,{now:now()}),feedback});
      }else if(body.type==='place'){
        if(variant!=='setup-chess'||status!=='setup'||body.revision!==row.revision)fail(409,'현재 기물 배치 상태를 확인해 주세요.');
        const color=s.whiteUser===user?'w':'b';
        if(s.placement.turn!==color)fail(409,'상대가 기물을 배치할 차례입니다.');
        const time=now();
        s.clock=clockAt(s,time);
        try{s.placement=placeSetupChessPiece(s.placement,color,body.piece,body.square);}catch(error){fail(400,error.message);}
        if(s.clock){
          s.clock[color==='w'?'white':'black']+=s.clock.increment;
          s.clock.startedAt=time;
        }
        if(s.placement.setupWinner){
          s.result=s.placement.setupWinner==='w'?'1-0':'0-1';
          s.reason='기물 배치 중 체크메이트';
          status='finished';
        }else if(s.placement.startTurn){
          s.initialFen=setupChessStartFen(s.placement);
          const end=resultOf(chessAt(s));
          if(end){Object.assign(s,end);status='finished';}
          else status='active';
        }
      }else if(body.type==='setup'){
        if(variant!=='janggi'||status!=='setup'||body.revision!==row.revision)fail(409,'현재 상차림을 확인해 주세요.');
        const color=s.whiteUser===user?'w':'b';
        if(janggiSetupTurn(s.setup)!==color)fail(409,'상대가 상차림을 확정한 뒤 선택해 주세요.');
        if(!isJanggiSetup(body.setup))fail(400,'지원하는 장기 상차림을 선택해 주세요.');
        s.setup[color]=body.setup;
        if(!janggiSetupTurn(s.setup)){status='active';if(s.clock)s.clock.startedAt=now();}
      }else if(body.type==='resign'&&status==='setup'){
        if(body.revision!==row.revision)fail(409,'현재 배치 상태를 확인해 주세요.');
        const color=s.whiteUser===user?'w':'b';
        if(variant==='setup-chess')s.clock=clockAt(s,now());
        s.result=color==='w'?'0-1':'1-0';s.reason=`${sideName(variant,color)} 기권`;status='finished';
      }else{
        undoResponse=body.type==='respond'&&s.request?.kind==='undo'&&s.request.id===body.requestId;
        undoOffer=body.type==='offer'&&body.kind==='undo';
        const undoBasis=undoOffer?(body.revision===row.revision?undoPosition(row,requestTime):s.undoPositions?.find(position=>position.revision===body.revision)):null;
        const previous=s.undoPositions?.at(-1);
        // If the undo offer won the race, the opponent's simultaneous move is still valid.
        const moveAfterUndoOffer=body.type==='move'&&s.request?.kind==='undo'&&row.revision===body.revision+1&&previous?.revision===body.revision&&previous.change==='undo-offer'&&previous.ply===s.moves.length;
        const undoWithdrawal=body.type==='withdraw'&&s.request?.kind==='undo'&&s.request.from===user;
        if(row.status!=='active'&&!(row.status==='finished'&&(undoResponse||undoWithdrawal||undoBasis)))fail(409,'진행 중인 대국이 아닙니다.');
        if(body.revision!==row.revision&&!undoResponse&&!undoBasis&&!moveAfterUndoOffer)fail(409,'대국이 변경되었습니다. 최신 상태를 확인한 뒤 다시 시도해 주세요.');
        const color=s.whiteUser===user?'w':'b',c=positionAt(s);
        s.clock=clockAt(s,now(),c);
        if(body.type==='move'){
          if(c.turn()!==color)fail(409,'상대방의 차례입니다.');
          if(typeof body.uci!=='string'||body.uci.length>12||hasChessBoard(variant)&&!/^([a-h][1-8]){2}[qrbn]?$/.test(body.uci))fail(400,'올바르지 않은 이동입니다.');
          let move;
          try{move=c.move(body.uci);}catch(error){fail(400,hasChessBoard(variant)?'그 위치로 이동할 수 없습니다.':error.message);}
          s.moves.push(body.uci);if(s.request?.kind!=='undo')s.request=null;
          if(s.clock)s.clock[color==='w'?'white':'black']+=s.clock.increment;
          const end=hasChessBoard(variant)?resultOf(c,{fog,last:move}):c.outcome();if(end){Object.assign(s,end);status='finished';}
        }else if(body.type==='resign'){
          s.result=color==='w'?'0-1':'1-0';s.reason=`${sideName(variant,color)} 기권`;if(s.request?.kind!=='undo')s.request=null;status='finished';
        }else if(body.type==='offer'){
          if(!['draw','undo'].includes(body.kind))fail(400,'잘못된 요청입니다.');
          if(s.request)fail(409,'응답을 기다리는 요청이 있습니다.');
          const ply=undoBasis?.ply??s.moves.length;
          if(body.kind==='undo'&&!ply)fail(409,'되돌릴 수가 없습니다.');
          if(s.lastOffer?.from===user&&s.lastOffer.ply===ply)fail(409,'이 국면에서는 이미 요청했습니다. 다음 이동 후 다시 요청해 주세요.');
          const last=c.history({verbose:true})[ply-1];
          const requestClock=undoBasis?clockAt({...s,moves:s.moves.slice(0,ply),clock:undoBasis.clock,result:'*'},Math.min(requestTime,undoBasis.until)):null;
          s.request={id:id(),kind:body.kind,from:user,ply,label:body.kind==='undo'?moveLabel(last,variant):'무승부',createdAt:requestTime,...(requestClock?{clock:requestClock}:{})};
          s.lastOffer={from:user,ply};
        }else if(body.type==='respond'){
          if(!s.request||s.request.id!==body.requestId||s.request.from===user)fail(409,'응답할 요청이 없습니다.');
          if(typeof body.accept!=='boolean')fail(400,'수락 여부가 필요합니다.');
          if(body.accept){
            if(s.request.kind==='draw'){s.result='1/2-1/2';s.reason='무승부 합의';status='finished';}
            else status=restoreUndo(s,c,user,now());
          }
          s.request=null;
        }else if(body.type==='withdraw'){
          if(!s.request||s.request.from!==user)fail(409,'취소할 요청이 없습니다.');s.request=null;
        }else fail(400,'지원하지 않는 대국 동작입니다.');
      }
    }else fail(404,'요청을 찾을 수 없습니다.');
    const changed=now();
    if(status==='finished'&&s.clock)s.clock.startedAt=null;
    if(variant!=='puzzle'&&!fog)rememberUndoPosition(row,s,changed,undoOffer?'undo-offer':body.type||path[2]);
    const updated=await db.prepare(`UPDATE games SET guest_user=?,status=?,state_json=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND ${publicGame} RETURNING *`).bind(guest,status,JSON.stringify(s),changed,row.id,row.revision).first();
    if(!updated){
      // Revalidate the original revision/target after a concurrent move or undo offer.
      if((variant==='puzzle'||undoResponse||undoOffer||body.type==='move')&&retryRequest)return handleGameRequest(retryRequest,db,{now,undoRetries:undoRetries-1,requestTime});
      fail(409,'상대방의 요청이 먼저 반영되었습니다. 최신 상태에서 다시 시도해 주세요.');
    }
    return json({game:view(updated,user,{now:now()}),feedback});
  }catch(error){if(error.status)return json({error:error.message},error.status);console.error('Online chess request failed',error);return json({error:'대국 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'},500);}
}
