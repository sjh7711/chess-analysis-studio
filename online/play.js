import { Chess } from '../src/chess-core.js';
import { pieceSvg, pieceSnapshot, pieceTransitions, capturedPieces, capturedMarkup } from '../src/pieces.js';
import { BoardAnnotations } from '../src/annotations.js';
import { materialBalance } from '../src/study.js';
import { MoveSounds, hasNewConfirmedMove } from '../src/move-sounds.js';
import { variantMoveCue } from '../src/variant-move-sounds.js';
import { mountAccount } from './account.js';
import { gameVariant, hasChessBoard, isChessVariant, isFogOfWar, isVariant, janggiSetupTurn, PUZZLE_DIFFICULTIES, PUZZLE_RETRY_SECONDS, PUZZLE_TARGETS, puzzleDifficultyName, sideName, variantAt, variantName, variantRuleName, variantRules } from '../src/game-variants.js';
import { FogChess, previewFogMove } from '../src/fog-chess.js';
import { SETUP_CHESS_COST, setupChessBoard, setupChessInCheck, setupChessSquares } from '../src/setup-chess.js';
import { JANGGI_SETUPS, janggiPlayerMaterial } from '../src/janggi.js';
import { bindVariantBoard, drawVariantBoard, variantMoveText, variantPieceMarkup } from './variant-board.js';
import { mountVariantReview, mountVariantStudy, variantReviewGrade } from './variant-study.js';
import { CHESS_PIECE_NAMES as names, chessBoardMarkup } from './chess-board.js';
import { mountPuzzleRoom, puzzleResultDetail } from './puzzle-play.js';
import '../src/piece-settings.js';

const $=id=>document.getElementById(id), esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const noticeHome=document.createComment('notice lobby position');$('notice').before(noticeHome);
const roomDialogHomes=['action-dialog','promotion-dialog'].map(id=>{const node=$(id),home=document.createComment(id+' default position');node.before(home);node.addEventListener('close',syncActionLayers);return{node,home};});
const moveSounds=new MoveSounds({button:$('move-sound')});
let me,game,roomId=new URL(location.href).searchParams.get('room'),inviteToken=new URLSearchParams(location.hash.slice(1)).get('invite')||'',selected=null,pending=null,promoting=null,sending=false,flipped=false,pollTimer,refreshBusy=false,rendered=null,boardKey='',drag=null,suppressClick=0,dialogAction=null;
let mode='confirm';try{mode=localStorage.getItem('chessreview.move-mode')||'confirm';}catch{}
let clockReceived=performance.now();
let olderGames=[],historyCursor=null,latestGames=[],renderedFriends='';
let reviewPly=null,pgnFilename='friendly-chess.pgn',fogPerspective='all';
let recordRequested=new URL(location.href).searchParams.get('view')==='record';
let setupPreview='inner',setupChessPiece='k',setupChessTargets=[];
const presentedResults=new Set();
const timeLabel=value=>value?.includes('+')?value:(value?value+'분':'시간 제한 없음');
const isChess=state=>hasChessBoard(gameVariant(state));
const isFog=state=>isFogOfWar(gameVariant(state));
const isSetupChess=state=>gameVariant(state)==='setup-chess';
const placing=state=>isSetupChess(state)&&!state.initialFen;
const placementRecord=state=>placing(state)&&state.status==='finished';
const historyLength=state=>placementRecord(state)?state.placement.pieces.length:state?.fog?state.history.length:state?.moves?.length??0;
const canAnalyze=state=>isChessVariant(gameVariant(state))&&(!isSetupChess(state)||state.analysisAvailable);
const canPlaceSetupChess=()=>game?.status==='setup'&&isSetupChess(game)&&game.placement.turn===game.color&&!sending;
const annotations=new BoardAnnotations($('online-board'),{isFlipped:()=>flipped,toggleButton:$('annotation-mode'),clearButton:$('annotation-clear'),enabled:()=>!placing(game)});
const isPuzzle=state=>gameVariant(state)==='puzzle';
const isSupportedGame=state=>!!state&&isVariant(gameVariant(state));
const recordUrl=id=>'/play?room='+id+'&view=record';
const hasRecordView=state=>!isChess(state)||isFog(state)||placementRecord(state);
const isRecord=state=>recordRequested&&state?.color&&state.status==='finished'&&hasRecordView(state);
const variantLabel=state=>isPuzzle(state)
  ?[variantName('puzzle'),puzzleDifficultyName(state.difficulty),`${state.puzzleTarget??1}문제`].filter(Boolean).join(' · ')
  :[variantName(gameVariant(state)),variantRuleName(gameVariant(state),state.ruleSet)].filter(Boolean).join(' · ');
const ruleDescriptions={
  friendly:'빅장과 연속 쉼은 무승부로 처리합니다. 같은 국면을 세 번 반복해도 무승부입니다.',
  points:'빅장과 연속 쉼은 남은 기물 점수로 승부를 가릅니다. 한에 1.5점을 더합니다. 같은 국면을 세 번 반복하면 무승부입니다.',
};
const otherSide=color=>color==='w'?'b':'w';
const lastConfirmedMove=state=>state.fog?state.fog.lastMove:isChess(state)?chessFor(state).history({verbose:true}).at(-1):variantAt(state).history({verbose:true}).at(-1);
const fogRules='내 기물과 이동 가능한 칸만 보입니다. 상대 왕을 잡으면 승리합니다.';
if(!['direct','confirm'].includes(mode))mode='confirm';
if(roomId&&inviteToken)try{sessionStorage.setItem('chessreview.invite.'+roomId,inviteToken);}catch{}
if(roomId&&!inviteToken)try{inviteToken=sessionStorage.getItem('chessreview.invite.'+roomId)||'';}catch{}
function chessFor(g){
  if(placing(g))return setupChessBoard(g.placement);
  if(g?.fog){
    const board=new FogChess();
    board.clear();
    for(const piece of g.fog.pieces)board.put(piece,piece.square);
    return board;
  }
  const Position=isFog(g)?FogChess:Chess;
  const c=new Position(g?.initialFen);
  for(const uci of g?.moves||[])c.move(uci);
  return c;
}
function displayedChess(){
  if(game.fog)return chessFor(game);
  if(placementRecord(game))return setupChessBoard({pieces:game.placement.pieces.slice(0,reviewPly??undefined)});
  return chessFor({...game,moves:game.moves.slice(0,reviewPly??game.moves.length)});
}
const variantStudy=mountVariantStudy($('variant-study'),{onPreview:renderRoom,onLayout:scheduleGameLayout});
const variantReview=mountVariantReview($('variant-review'),{
  onBusy:variantStudy.setReviewRunning,onMove:markReviewGrades,
  onPreview:variantStudy.showReviewLine,onLayout:scheduleGameLayout,
});
function syncNoticePlacement(){
  const element=$('notice'),inGame=!$('room').hidden&&!$('game-area').hidden;
  if(inGame){if(element.parentElement!==$('room-overlays'))$('room-overlays').prepend(element);}
  else{if(element.previousSibling!==noticeHome)noticeHome.after(element);element.inert=false;element.classList.remove('covered-alert');}
  for(const {node,home} of roomDialogHomes){if(inGame){if(node.parentElement!==$('room-overlays'))$('room-overlays').append(node);}else{if(node.previousSibling!==home){node.close();home.after(node);}node.inert=false;node.classList.remove('covered-alert');}}
  window.dispatchEvent(new Event('room-alert-placement'));
  syncActionLayers();
}
function syncActionLayers(){
  const tray=$('room-overlays'),isVisible=node=>node&&node.parentElement===tray&&(node.tagName==='DIALOG'?node.open:!node.hidden);
  const order=[$('promotion-dialog'),$('action-dialog'),$('notice').classList.contains('error')?$('notice'):null,$('request-panel'),$('invitation-tray'),$('notice')];
  const front=order.find(isVisible);
  for(const node of tray.children){const covered=isVisible(node)&&node!==front;node.classList.toggle('covered-alert',covered);node.inert=covered;}
  $('pending-panel').inert=false;
}
window.addEventListener('invitation-tray-changed',syncActionLayers);
function showRoomDialog(id){syncNoticePlacement();const dialog=$(id);if(!dialog.open){if(dialog.parentElement===$('room-overlays'))dialog.show();else dialog.showModal();}syncActionLayers();}
function revealActionSlot(){
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const content=document.querySelector('.room-sidebar-content'),slot=$('move-action-slot');
    if($('room').hidden||$('game-area').hidden||content.scrollHeight<=content.clientHeight)return;
    const bounds=content.getBoundingClientRect(),target=slot.getBoundingClientRect();
    if(target.top<bounds.top)content.scrollTop-=bounds.top-target.top;
    else if(target.bottom>bounds.bottom)content.scrollTop+=target.bottom-bounds.bottom;
  }));
}
function notice(text,error=false){$('notice-text').textContent=text;$('notice').classList.toggle('error',error);$('notice').hidden=!text;syncNoticePlacement();}
$('notice-dismiss').onclick=()=>notice('');
async function api(path,body){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetch('/api/play/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(inviteToken?{'X-Invite-Token':inviteToken}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:controller.signal});
    const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error||'요청에 실패했습니다.'),{status:response.status});return data;
  }catch(error){if(error.name==='AbortError')throw new Error('응답이 늦어지고 있습니다. 연결을 확인해 주세요.');throw error;}finally{clearTimeout(timer);}
}
const accountUI=mountAccount({api,onSignedIn:applyAccount,onSignedOut:resetAccount});
const puzzleRoom=mountPuzzleRoom($('puzzle-room'),{
  action:async body=>{
    const target=roomId,accountCode=me.friendCode;
    const {game:next,feedback}=await api('games/'+target+'/action',body);
    if(roomId===target&&me?.friendCode===accountCode)acceptState(next);
    return feedback;
  },
  copy,cancel:cancelInvitation,refresh,
  confirmResign:confirm=>ask('퍼즐 대결을 포기할까요?','상대의 승리로 기록됩니다.',confirm),
  rematch:button=>void runButton(button,async()=>{
    const data=await api('games',{rematchOf:game.id});
    await openRoom(data.game.id);
  }),
});
function resetAccount(){
  closeVariantAnalysis();
  puzzleRoom.update(null);
  clearTimeout(pollTimer);cleanupDrag();me=null;game=null;pending=null;selected=null;rendered=null;boardKey='';olderGames=[];latestGames=[];renderedFriends='';
  $('room').hidden=true;$('lobby').hidden=true;$('login-panel').hidden=false;$('account-label').textContent='';$('online-board').replaceChildren();$('variant-board').replaceChildren();$('online-history').replaceChildren();
  scheduleGameLayout();
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();accountUI.update(null);
}
async function applyAccount(data){
  if(!data.signedIn){resetAccount();return;}
  me=data.profile;accountUI.update(data);$('login-panel').hidden=true;
  $('account-label').textContent=me.nickname;$('my-name').textContent=me.nickname;$('my-code').textContent=me.friendCode;await refresh();
}
async function initialize(){try{await applyAccount(await api('me'));}catch(error){notice(error.message,true);}}
async function refresh(){
  if(!me||refreshBusy)return;refreshBusy=true;clearTimeout(pollTimer);
  const target=roomId,accountCode=me.friendCode;
  try{
    if(target){const data=await api('games/'+target);if(roomId===target&&me?.friendCode===accountCode)acceptState(data.game);}
    else {const data=await api('lobby');if(!roomId&&me?.friendCode===accountCode){if(!olderGames.length)historyCursor=data.nextCursor;latestGames=data.games.filter(isSupportedGame);renderFriends(data.friends);renderLobby(latestGames);}}
    const recovered=$('connection-status').classList.contains('offline');
    $('connection-status').textContent='연결됨 · 자동 저장';$('connection-status').classList.remove('offline');
    if(recovered)renderJanggiControls();
  }catch(error){$('connection-status').textContent='연결 확인 중…';$('connection-status').classList.add('offline');renderJanggiControls();if(error.status===401){resetAccount();notice('로그인이 만료되었습니다. 다시 로그인해 주세요.',true);}else if(error.status===404&&target&&roomId===target)showUnavailableRoom(error.message);else if(error.status===404||error.status===428)notice(error.message,true);}
  finally{
    refreshBusy=false;
    const waitingForPuzzle=isPuzzle(game)&&game.status==='active'&&Number.isFinite(game.startedAt)&&!game.fen;
    const interval=waitingForPuzzle?Math.max(120,Math.min(1500,game.startedAt-game.serverNow)):1500;
    pollTimer=setTimeout(refresh,document.hidden?12000:roomId?interval:5000);
  }
}
function showUnavailableRoom(message){
  closeVariantAnalysis();cleanupDrag();
  puzzleRoom.update(null);
  game=null;pending=null;selected=null;promoting=null;rendered=null;boardKey='';
  $('game-result-dialog').close();
  $('lobby').hidden=true;$('room').hidden=false;$('game-area').hidden=true;
  $('join-panel').hidden=true;$('room-variant').hidden=true;
  notice(message,true);scheduleGameLayout();
}
function acceptState(next){
  if(!isSupportedGame(next)){showUnavailableRoom('이 종목의 대국은 더 이상 지원하지 않습니다.');return;}
  if(game?.id===next.id&&next.revision!==undefined&&game.revision>next.revision)return;
  if(isPuzzle(next)){
    if(game?.id===next.id&&game.revision===next.revision&&game.serverNow>next.serverNow)return;
    const justFinished=game?.id===next.id&&next.seat&&game.status!=='finished'&&next.status==='finished';
    game=next;renderRoom();
    if(justFinished&&!presentedResults.has(next.id)){
      dialogAction=null;$('action-dialog').close();showGameResult();
    }
    return;
  }
  if(recordRequested&&next.color&&next.status!=='finished'){
    recordRequested=false;
    history.replaceState(null,'','/play?room='+next.id);
  }
  const entering=game?.id!==next.id||(!game?.color&&next.color),record=isRecord(next);
  const fog=isFog(next);
  const moved=fog?game?.id===next.id&&game.status==='active'&&historyLength(next)>historyLength(game)
    :Array.isArray(game?.moves)&&Array.isArray(next.moves)&&hasNewConfirmedMove(game,next);
  const changed=game?.id!==next.id||game?.revision!==next.revision||game?.status!==next.status;
  clockReceived=performance.now();
  if(!changed){game.clock=next.clock;game.serverNow=next.serverNow;renderClocks();return;}
  if(game?.id===next.id&&(historyLength(next)<historyLength(game)||game.status==='finished'&&next.status==='active')){
    reviewPly=null;rendered=null;$('game-result-dialog').close();presentedResults.delete(next.id);
    olderGames=olderGames.filter(saved=>saved.id!==next.id);
    notice(next.status==='active'?'무르기를 수락해 요청 당시의 한 수 전으로 돌아갔습니다.':'요청한 수를 되돌렸습니다. 사용한 시간이 모두 소진되어 대국은 종료 상태입니다.');
  }
  if(entering){rendered=null;reviewPly=record&&historyLength(next)?0:null;flipped=next.color==='b';fogPerspective='all';setupPreview='inner';setupChessPiece='k';$('janggi-setup').value=setupPreview;}
  if(reviewPly!==null&&reviewPly>=historyLength(next))reviewPly=null;
  const positionChanged=game?.id!==next.id||game?.status!==next.status||
    (fog?historyLength(game)!==historyLength(next):JSON.stringify(game?.moves)!==JSON.stringify(next.moves));
  if(positionChanged){if(pending||promoting){pending=null;promoting=null;$('promotion-dialog').close();notice('대국 상태가 변경되어 이동 선택을 취소했습니다.');}cleanupDrag();selected=null;}
  else{if(pending)pending.revision=next.revision;if(promoting)promoting.revision=next.revision;}
  game=next;
  if(next.status==='finished'){
    dialogAction=null;$('action-dialog').close();
    if(!record&&!presentedResults.has(next.id))reviewPly=null;
  }
  renderRoom();
  if(moved)void moveSounds.play(lastConfirmedMove(next),{cue:variantMoveCue(next)});
  if(entering&&record)focusRecord();
  if(next.status==='finished'&&next.color&&!record&&!presentedResults.has(next.id))showGameResult();
}
function resultLabel(){return game.result==='1/2-1/2'?'무승부':sideName(gameVariant(game),game.result==='1-0'?'w':'b')+' 승리';}
function showGameResult(){
  const puzzle=isPuzzle(game);
  if(game?.status!=='finished'||!(puzzle?game.seat:game.color))return;
  const draw=!puzzle&&game.result==='1/2-1/2';
  const winner=draw?null:game.result==='1-0'?'w':'b';
  const won=puzzle?game.outcome==='win':winner===game.color;
  const dialog=$('game-result-dialog');
  dialog.dataset.outcome=draw?'draw':won?'win':'loss';
  $('game-result-title').textContent=draw?'무승부입니다':won?'승리했습니다!':'패배했습니다';
  if(puzzle){
    const hosting=game.seat==='host';
    $('game-result-reason').textContent=puzzleResultDetail(game);
    $('game-result-emblem').innerHTML=pieceSvg('k',game.fen?.split(' ')[1]??'w');
    $('result-kicker').textContent=variantLabel(game)+' · 대결 종료';
    $('result-white-side').textContent='나';$('result-black-side').textContent='상대';
    $('result-white-name').textContent=hosting?game.host:game.guest;
    $('result-black-name').textContent=hosting?game.guest:game.host;
    const series=(game.puzzleTarget??1)>1;
    $('result-white-score').textContent=series?(game.race?.mine.solved??0):Number(won);
    $('result-black-score').textContent=series?(game.race?.opponent.solved??0):Number(!won);
    $('result-undo-panel').hidden=true;
    $('result-rematch').textContent='같은 조건으로 다시 대결';
    $('result-rematch').title='같은 난이도와 문제 수로 다시 대결을 요청합니다.';
  }else{
    $('game-result-reason').textContent=game.reason;
    const variant=gameVariant(game),emblem=color=>isChess(game)?pieceSvg('k',color):variantPieceMarkup({type:'k',color});
    $('game-result-emblem').innerHTML=draw?emblem('w')+emblem('b'):emblem(winner);
    $('result-kicker').textContent=variant==='chess'?'대국 종료':variantLabel(game)+' · 대국 종료';
    $('result-white-side').textContent=sideName(variant,'w');
    $('result-black-side').textContent=sideName(variant,'b');
    $('result-white-name').textContent=game.white+(game.color==='w'?' · 나':'');
    $('result-black-name').textContent=game.black+(game.color==='b'?' · 나':'');
    $('result-white-score').textContent=draw?'½':winner==='w'?'1':'0';
    $('result-black-score').textContent=draw?'½':winner==='b'?'1':'0';
  }
  $('result-analyze-link').hidden=!canAnalyze(game);
  if(canAnalyze(game))$('result-analyze-link').href='/?onlineGame='+game.id;
  const explanation=puzzle?puzzleRoom.resultExplanation():'';
  $('puzzle-result-explanation').hidden=!explanation;
  $('puzzle-result-explanation-text').textContent=explanation;
  const review=$('review-finished-game');
  review.hidden=puzzle&&!game.solution?.length;
  review.textContent=puzzle?'정답 수순과 해설 보기':placementRecord(game)?'배치 기보 보기':hasRecordView(game)?'기보 보기':'기보 살펴보기';
  review.classList.toggle('primary',hasRecordView(game));
  presentedResults.add(game.id);
  if(!dialog.open)dialog.showModal();
}
function closeGameResult(){
  $('game-result-dialog').close();
  if(game?.status!=='finished'||$('room').hidden)return;
  const resultButton=isPuzzle(game)?'puzzle-show-result':isRecord(game)?'record-result':'show-result';
  $(resultButton).focus({preventScroll:true});
}
function focusRecord(){
  ($('history-next').disabled?$('record-title'):$('history-next')).focus({preventScroll:true});
}
function openFinishedRecord(){
  if(game?.status!=='finished'||!game.color||!hasRecordView(game))return;
  $('game-result-dialog').close();
  recordRequested=true;
  history.pushState(null,'',recordUrl(game.id));
  showHistory(0,{sound:false});
  focusRecord();
}
function rowMarkup(g){
  const puzzle=isPuzzle(g),invited=g.canJoin,inProgress=['active','setup'].includes(g.status);
  const ended=g.status==='finished',kind=puzzle?'퍼즐 대결':'대국';
  const status=g.status==='setup'?(puzzle?'준비 중':'상차림 중'):g.status==='active'?'진행 중':invited?`받은 ${kind} 요청`:g.status==='waiting'?'참가 대기':g.reason||'종료';
  const result=puzzle?(g.outcome==='win'?'승리':'패배'):g.result;
  const title=puzzle&&g.guest?`${g.host} vs ${g.guest}`:g.white?`${g.white} vs ${g.black}`:`${g.host}님의 ${kind} 요청`;
  const undo=g.request?.kind==='undo';
  let actions;
  if(invited)actions=`<button class="button primary" data-join="${g.id}">${puzzle?'수락하고 준비':'수락하고 대국'}</button><button class="button" data-decline="${g.id}">거절</button>`;
  else if(ended&&puzzle)actions=`<button class="button primary" data-open="${g.id}">퍼즐 결과 보기</button>`;
  else if(ended&&(!isChess(g)||isFog(g)))actions=`<a class="button primary" href="${recordUrl(g.id)}">기보 보기</a>${undo?`<button class="button" data-open="${g.id}">무르기 요청 확인</button>`:''}`;
  else if(ended)actions=`${canAnalyze(g)?`<a class="button primary" href="/?onlineGame=${g.id}">분석하기</a>`:''}<button class="button" data-open="${g.id}">${undo?'무르기 요청 확인':'기보 보기'}</button>`;
  else actions=`<button class="button" data-open="${g.id}">${inProgress?(puzzle?'퍼즐 대결로 돌아가기':'대국으로 돌아가기'):'초대 확인'}</button>`;
  return `<article class="list-row"><div><strong>${esc(title)}</strong><small>${new Date(g.updatedAt||g.createdAt).toLocaleString('ko-KR')} · ${esc(variantLabel(g))} · ${esc(timeLabel(g.timeControl))} · ${esc(status)}${ended?' · '+esc(result):''}${undo?' · 무르기 응답 대기':''}</small></div><div class="list-actions">${actions}</div></article>`;
}
function syncFriendActionLabels(){
  const label=$('friend-variant').value==='puzzle'?'퍼즐 대결 신청':'대국 신청';
  for(const button of $('friends-list').querySelectorAll('[data-friend]')){
    button.textContent=label;
    button.setAttribute('aria-label',`${button.parentElement.querySelector('strong').textContent}님에게 ${label}`);
  }
}
function renderFriends(friends=[]){
  const html=friends.length?friends.map(friend=>`<article class="friend-row"><span class="friend-avatar" aria-hidden="true">♟</span><strong>${esc(friend.nickname)}</strong><button class="button primary small" data-friend="${esc(friend.friendCode)}" aria-label="${esc(friend.nickname)}님에게 대국 신청">대국 신청</button><button class="friend-remove" data-remove-friend="${esc(friend.friendCode)}" data-name="${esc(friend.nickname)}" aria-label="${esc(friend.nickname)}님을 친구 목록에서 제거" title="목록에서 제거"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button></article>`).join(''):'<p class="empty">친구를 추가하면 여기서 바로 대국을 신청할 수 있습니다.</p>';
  if(renderedFriends!==html){renderedFriends=html;$('friends-list').innerHTML=html;syncFriendActionLabels();}
}
function renderLobby(games){
  closeVariantAnalysis();
  puzzleRoom.update(null);
  $('lobby').hidden=false;$('room').hidden=true;
  olderGames=olderGames.filter(saved=>!games.some(current=>current.id===saved.id));
  const active=games.filter(g=>['waiting','setup','active'].includes(g.status)),done=[...new Map([...games.filter(g=>g.status==='finished'),...olderGames].map(g=>[g.id,g])).values()].filter(isSupportedGame);
  $('inbox').innerHTML=active.length?active.map(rowMarkup).join(''):'<p class="empty">아직 요청이 없습니다. 친구와 첫 대국을 시작해 보세요.</p>';
  $('history').innerHTML=done.length?done.map(rowMarkup).join(''):'<p class="empty">대국을 마치면 경기 기록이 여기에 남습니다.</p>';
  $('more-history').hidden=!historyCursor;scheduleGameLayout();
}
function janggiCapturedMarkup(captured,color){
  if(!captured.length)return '';
  const capturedSide=otherSide(color),names={a:'사',r:'차',c:'포',n:'마',e:'상',p:capturedSide==='w'?'졸':'병'};
  const counts=new Map();
  for(const type of captured)counts.set(type,(counts.get(type)??0)+1);
  const groups=[...counts];
  const description=`${color==='w'?'초가':'한이'} 잡은 기물 · ${sideName('janggi',capturedSide)} ${groups.map(([type,count])=>`${names[type]} ${count}개`).join(', ')}`;
  const icons=groups.map(([type,count])=>`<span class="janggi-capture" aria-hidden="true">${variantPieceMarkup({type,color:capturedSide})}${count>1?`<b>×${count}</b>`:''}</span>`).join('');
  return `<span class="janggi-captures" role="img" aria-label="${esc(description)}" title="${esc(description)}"><span aria-hidden="true" class="janggi-captures-label">잡은 기물</span>${icons}</span>`;
}
function playerMarkup(name,color,captured,material,janggiMaterial){
  const variant=gameVariant(game),side=sideName(variant,color);
  if(janggiMaterial){
    const {points,captured}=janggiMaterial[color],adjustment=color==='b'&&game.ruleSet==='points'?' · 한의 후수 보정 1.5점 포함':'';
    return `<div class="player-info variant-player">${variantPieceMarkup({type:'k',color})}<strong>${esc(name)}</strong><span>${side}${color===game.color?' · 나':''}</span><span class="material-score" data-material="${color}" aria-label="${side} 기물 점수 ${points}점${adjustment}" title="남은 기물 점수${adjustment}">기물 ${points}점</span>${janggiCapturedMarkup(captured,color)}</div><time data-clock="${color}" aria-label="${side} 남은 시간"></time>`;
  }
  const advantage=material?material[color]-material[otherSide(color)]:0;
  const score=material?`<span class="material-score" data-material="${color}" aria-label="${side} 기물 점수 ${material[color]}점${advantage>0?`, ${advantage}점 우세`:''}" title="남은 기물의 합계 · 폰 1, 나이트·비숍 3, 룩 5, 퀸 9점 · 킹 제외">기물 ${material[color]}점${advantage>0?` (+${advantage})`:''}</span>`:'';
  return `<div class="player-info"><strong>${esc(name)}</strong><span>${side}${color===game.color?' · 나':''}</span>${score}${capturedMarkup(captured[color],color)}</div><time data-clock="${color}" aria-label="${side} 남은 시간"></time>`;
}
function renderClocks(){
  if(!game?.color)return;
  const running=game.status==='active'||game.status==='setup'&&isSetupChess(game)&&game.clock?.startedAt!=null;
  for(const element of document.querySelectorAll('[data-clock]')){
    const color=element.dataset.clock,key=color==='w'?'white':'black',active=running&&game.turn===color;
    const ms=game.clock?Math.max(0,game.clock[key]-(active?performance.now()-clockReceived:0)):null;
    const seconds=ms===null?0:Math.ceil(ms/1000);
    element.textContent=ms===null?'—':`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
    element.classList.toggle('running',active);
    element.classList.toggle('low',ms!==null&&ms<30000);
  }
}
setInterval(renderClocks,200);
function renderJanggiSetup(){
  const setup=game.status==='setup'&&gameVariant(game)==='janggi',turn=janggiSetupTurn(game.setup);
  $('janggi-setup-panel').hidden=!setup;
  if(!setup)return;
  const choosing=turn===game.color;
  const saved=['b','w'].filter(color=>game.setup?.[color]).map(color=>sideName('janggi',color)+' '+JANGGI_SETUPS[game.setup[color]]).join(' · ');
  $('janggi-setup-status').textContent=(saved?saved+' 확정. ':'')+(choosing?'마와 상의 배치를 골라 판에서 확인한 뒤 확정하세요.':sideName('janggi',turn)+'의 상차림을 기다립니다.');
  $('janggi-setup-actions').hidden=!choosing;
  $('janggi-setup-confirm').disabled=sending;
}
const setupChessButtons=Object.entries(SETUP_CHESS_COST).map(([piece,cost])=>{
  const button=document.createElement('button');
  button.type='button';button.className='button';button.dataset.piece=piece;
  button.innerHTML=`<span class="setup-chess-piece-icon" aria-hidden="true"></span><span>${names[piece]} ${cost}점</span>`;
  button.onclick=()=>{setupChessPiece=piece;renderSetupChess();renderBoard();};
  $('setup-chess-pieces').append(button);
  return [piece,button];
});
function renderSetupChess(){
  const setup=isSetupChess(game)&&game.status==='setup';
  $('setup-chess-panel').hidden=!setup;
  if(!setup){setupChessTargets=[];return;}
  const {color,placement}=game,mine=placement.turn===color,canPlace=canPlaceSetupChess();
  let message=mine?'내 배치 차례입니다.':'상대방의 배치를 기다립니다.';
  if(game.check)message=mine?'체크입니다. 왕을 지킬 기물을 배치하세요.':'상대가 체크를 막을 기물을 배치할 차례입니다.';
  $('setup-chess-status').textContent=sending?'기물을 배치하고 있습니다.':message;
  $('setup-chess-self-points').textContent=`${placement.remaining[color]}점`;
  $('setup-chess-opponent-points').textContent=`${placement.remaining[otherSide(color)]}점`;
  const available=new Map(setupChessButtons.map(([piece])=>[piece,canPlace?setupChessSquares(placement,piece):[]]));
  if(canPlace&&!available.get(setupChessPiece).length)setupChessPiece=setupChessButtons.find(([piece])=>available.get(piece).length)?.[0]??setupChessPiece;
  setupChessTargets=available.get(setupChessPiece);
  for(const [piece,button] of setupChessButtons){
    const icon=pieceSvg(piece,color);
    if(button.dataset.icon!==icon){button.firstElementChild.innerHTML=icon;button.dataset.icon=icon;}
    button.disabled=!available.get(piece).length;
    button.setAttribute('aria-pressed',String(!button.disabled&&setupChessPiece===piece));
  }
}
function renderRoom(){
  $('lobby').hidden=true;$('room').hidden=false;
  if(isPuzzle(game)){
    $('room').dataset.variant='puzzle';$('room').classList.remove('record-view');
    $('room-variant').hidden=false;$('room-variant').textContent=variantLabel(game);
    $('game-area').hidden=true;$('join-panel').hidden=!!game.seat;
    $('request-panel').hidden=true;
    if(!game.seat){
      $('join-title').textContent=game.canJoin?`${game.host}님과 퍼즐 대결을 할까요?`:'이미 시작되었거나 종료된 퍼즐 대결입니다.';
      $('join-description').textContent=`${puzzleDifficultyName(game.difficulty)} · 먼저 ${game.puzzleTarget??1}문제 완료 시 승리 · 시간 제한 없음 · 오답 시 ${PUZZLE_RETRY_SECONDS[game.difficulty]}초 대기`;
      $('join-game').textContent='퍼즐 대결 참가';$('join-game').disabled=!game.canJoin;
    }
    puzzleRoom.update(game.seat?game:null);
    scheduleGameLayout();return;
  }
  puzzleRoom.update(null);
  $('join-game').textContent='대국 참가';
  const variant=gameVariant(game),chess=isChess(game),label=variantLabel(game),record=isRecord(game);
  const placementOnly=placementRecord(game),viewed=reviewPly??historyLength(game);
  variantStudy.update(record&&!chess?{...game,moves:game.moves.slice(0,viewed)}:null);
  variantReview.update(record&&!chess?game:null,viewed);
  const studyLine=variantStudy.preview();
  $('room').dataset.variant=variant;
  $('room').classList.toggle('record-view',!!record);
  $('room-variant').hidden=variant==='chess';$('room-variant').textContent=label;
  $('join-panel').hidden=!!game.color;$('game-area').hidden=!game.color;
  if(!game.color){
    $('join-title').textContent=game.status==='waiting'?`${game.host}님과 ${timeLabel(game.timeControl)} ${variant==='chess'?'대국':variantName(variant)+' 대국'}할까요?`:'이미 시작되었거나 종료된 대국입니다.';
    const rule=variantRuleName(variant,game.ruleSet);
    $('join-description').textContent=isSetupChess(game)?'참가하면 양쪽이 39점씩 받아 기물을 번갈아 배치합니다.':isFog(game)?fogRules:rule?`${rule} · ${ruleDescriptions[game.ruleSet]}`:'참가하면 두 사람의 대국이 시작됩니다.';
    $('join-game').disabled=!game.canJoin;scheduleGameLayout();return;
  }
  const active=game.status==='active',waiting=game.status==='waiting',ended=game.status==='finished',setup=game.status==='setup';
  $('waiting-panel').hidden=!waiting;$('result-panel').hidden=!ended||record;$('game-actions').hidden=!active&&!setup;
  $('offer-undo').hidden=!active||isFog(game);
  $('offer-draw').hidden=!active;
  $('room-move-mode').hidden=setup||record;
  $('turn-caption').hidden=!!record;
  $('record-header').hidden=!record;
  $('fog-review-perspective').hidden=!record||!isFog(game);
  $('fog-review-perspective').value=fogPerspective;
  $('record-download-pgn').hidden=!record||!isFog(game)||!game.pgn;
  syncRecordSound(record);
  $('history-title').hidden=!!record;
  if(record){
    $('record-title').textContent=variantName(variant)+(placementOnly?' 배치 기보':' 기보');
    $('record-outcome').textContent=[resultLabel(),game.reason].filter(Boolean).join(' · ');
  }
  $('online-board').hidden=!chess;$('variant-board').hidden=chess;
  $('annotation-mode').hidden=!chess||placing(game);$('annotation-clear').hidden=!chess||placing(game);
  $('board-tools').querySelector('.annotation-tools').setAttribute('aria-label',chess?'체스판 도구':'대국판 도구');
  $('flip-board').title=chess?'체스판 방향 바꾸기':'대국판 방향 바꾸기';
  setBoardToolsLabel();
  renderJanggiSetup();
  renderSetupChess();
  $('online-history').closest('.history-panel').hidden=setup&&isSetupChess(game);
  $('waiting-text').textContent=game.mode==='friend'?'상대방이 대국함에서 요청을 수락하면 시작합니다.':'초대 링크로 참가한 첫 번째 친구와 대국합니다.';
  $('invite-link-wrap').hidden=!game.inviteToken;
  if(game.inviteToken)$('invite-link').value=location.origin+'/play?room='+game.id+'#invite='+game.inviteToken;
  const bottom=flipped?'b':'w',top=otherSide(bottom),position=chess?displayedChess():displayedVariant(studyLine);
  const captured=game.fog?game.captures:chess?capturedPieces(position.history({verbose:true})):null;
  const material=chess&&!game.fog&&(!isFog(game)||!record||fogPerspective==='all')?materialBalance(position.board().flat()):null;
  const janggiMaterial=chess?null:janggiPlayerMaterial(position);
  $('opponent-player').innerHTML=playerMarkup(top==='w'?game.white:game.black,top,captured,material,janggiMaterial);
  $('self-player').innerHTML=playerMarkup(bottom==='w'?game.white:game.black,bottom,captured,material,janggiMaterial);
  if(chess)annotations.sync(game.id+':'+(game.fog?viewed:game.moves.slice(0,viewed).join(',')));
  renderClocks();
  const currentJanggi=variant==='janggi'&&active?variantPosition():null;
  const checkText=game.check?(chess?' · 체크':' · 장군'):currentJanggi?.bikjang()?' · 빅장':'';
  $('turn-caption').textContent=waiting?'친구가 참가하면 시작됩니다.':setup?'상차림 선택 중':ended?'대국 종료 · '+resultLabel():game.status==='cancelled'?'취소된 대국입니다.':(game.turn===game.color?'내 차례입니다':'상대방의 차례입니다')+checkText;
  $('turn-caption').classList.toggle('my-turn',active&&game.turn===game.color);
  $('turn-caption').classList.toggle('finished',ended);
  $('analyze-game-link').hidden=!canAnalyze(game);$('download-pgn').hidden=!game.pgn;
  $('view-finished-record').hidden=!hasRecordView(game);
  if(ended){$('result-title').textContent=resultLabel();$('result-reason').textContent=game.reason;if(canAnalyze(game))$('analyze-game-link').href='/?onlineGame='+game.id;for(const id of ['rematch-game','result-rematch']){$(id).textContent=`재대국 요청 · ${timeLabel(game.timeControl)}`;$(id).title=chess?'같은 종목과 시간으로 백과 흑을 바꿔 요청합니다.':'종목·규칙·시간을 유지하고 선후공을 바꿉니다.';}}
  $('offer-undo').disabled=sending||!historyLength(game)||!!game.request;$('offer-draw').disabled=sending||!!game.request;$('resign-game').disabled=sending;
  renderRequest();renderBoard(chess?null:position);renderPending();
  const moves=placementOnly?game.placement.pieces.map(({color,piece,square})=>({
    color,san:`${names[piece]} ${square}`,label:`${sideName(variant,color)} ${names[piece]} ${square} 배치`,
  })):game.history||[];
  const positionLabel=placementOnly?'기물 배치':record?(viewed===0?'시작 배치':reviewPly===null?'마지막 국면':'수순'):reviewPly===null?'현재':'기록';
  $('history-position').textContent=`${positionLabel} · ${viewed} / ${moves.length}`;
  $('history-position').classList.toggle('reviewing',reviewPly!==null);
  $('history-first').disabled=$('history-prev').disabled=!!game.fog||viewed===0;$('history-last').disabled=$('history-next').disabled=!!game.fog||viewed===moves.length;
  const lastLabel=record?'마지막 국면':'현재 대국의 최신 국면';
  $('history-last').title=lastLabel;
  $('history-last').setAttribute('aria-label',lastLabel);
  const boardLabel=reviewPly===null?'대국 체스보드':`이전 기록 체스보드 · ${viewed}번째 ${placementOnly?'배치':'이동'} 이후`;
  const fogView=game.fog?game.color:record&&isFog(game)?fogPerspective:null;
  $('online-board').setAttribute('aria-label',fogView?`Fog of War · ${fogView==='all'?'전체 보드':sideName(variant,fogView)+' 시야'} · ${viewed}번째 이동 이후`:boardLabel);
  $('variant-board').setAttribute('aria-label',`${variantName(variant)}판`+(studyLine?` · ${studyLine.label} ${studyLine.moves.length}수`:reviewPly===null?'':` · ${viewed}번째 수 이후`));
  const list=$('online-history'),focusInList=list.contains(document.activeElement);
  const rows=[];
  const sides=chess?['w','b']:['b','w'];
  for(const [index,move] of moves.entries()){
    if(!rows.length||move.color===sides[0]||rows.at(-1)[move.color]!==undefined)rows.push({});
    rows.at(-1)[move.color]=index;
  }
  list.innerHTML=rows.map((row,i)=>`<div class="notation-row"><small>${i+1}.</small>${sides.map(side=>{
    const n=row[side],move=moves[n];
    if(!move)return '<span></span>';
    if(game.fog)return `<span class="fog-notation" title="${esc(move.label)}" aria-label="${esc(move.label)}">${esc(move.san)}</span>`;
    return `<button data-ply="${n+1}" title="${esc(move.label)}" aria-label="${esc(move.label)} 이후 보기" aria-current="${n===viewed-1?'step':'false'}">${esc(move.san)}</button>`;
  }).join('')}</div>`).join('')||'<p class="empty">둔 수가 없습니다.</p>';
  if(record&&!chess)markReviewGrades();
  if(focusInList)(list.querySelector('[aria-current="step"]')??$('history-next')).focus({preventScroll:true});
  scheduleGameLayout();
}
function closeVariantAnalysis(){
  variantStudy.update(null);
  variantReview.update(null);
}
function markReviewGrades(entry){
  const list=$('online-history');
  const targets=entry?[list.querySelector(`[data-ply="${entry.ply}"]`)]:list.querySelectorAll('[data-ply]');
  for(const control of targets){
    if(!control)continue;
    const analysis=entry??variantReview.entry(Number(control.dataset.ply));
    if(analysis){
      const [symbol,label]=variantReviewGrade(analysis.grade);
      control.dataset.reviewGrade=analysis.grade;
      control.dataset.reviewBadge=symbol;
      control.setAttribute('aria-label',`${control.title} · ${label} · 이후 보기`);
    }else{
      delete control.dataset.reviewGrade;
      delete control.dataset.reviewBadge;
      control.setAttribute('aria-label',`${control.title} 이후 보기`);
    }
  }
}
function showHistory(ply,{sound=true}={}){
  if(!game?.color||game.fog)return;
  const length=historyLength(game),previous=reviewPly??length;
  cleanupDrag();selected=null;pending=null;promoting=null;$('promotion-dialog').close();
  variantStudy.endPreview({refresh:false});
  const target=Math.max(0,Math.min(length,ply));reviewPly=target===length?null:target;renderRoom();
  if(placementRecord(game))return;
  if(sound&&target===previous+1){
    const state={...game,moves:game.moves.slice(0,target)};
    void moveSounds.play(lastConfirmedMove(state),{cue:variantMoveCue(state)});
  }else if(sound&&target===previous-1)void moveSounds.play({});
}
function renderRequest(){
  const r=game.request;
  for(const id of ['request-panel','result-undo-panel'])$(id).classList.toggle('incoming-request',!!r&&!r.mine);
  $('request-panel').dataset.requestId=r?.id||'';
  $('request-panel').hidden=!r;
  $('result-undo-panel').hidden=game.status!=='finished'||r?.kind!=='undo';
  if(!r){syncActionLayers();return;}
  const title=r.mine?'상대방의 응답을 기다립니다':r.kind==='undo'?'한 수 무르기 요청':'무승부 요청';
  const later=Math.max(0,historyLength(game)-r.ply);
  const description=r.kind==='undo'?`${r.label} 직전으로 돌아갑니다.${later?` 요청 이후 둔 ${later}번의 이동도 취소됩니다.`:''} 요청받은 사람의 시간은 요청 시점으로 복구하고, 요청한 사람의 사용 시간은 유지합니다. 취소한 수의 추가 시간은 회수합니다.`:'수락하면 이 대국은 무승부로 끝납니다. 응답 중에도 시간은 흐릅니다.';
  $('request-title').textContent=title;
  $('request-description').textContent=r.kind==='undo'?`${r.label} 직전으로${later?` · 이후 ${later}수도 취소`:''} · ${r.mine?'상대':'내'} 시간 복구`:description;
  $('request-description').title=description;$('request-description').setAttribute('aria-label',description);
  $('request-response').hidden=r.mine;$('withdraw-request').hidden=!r.mine;
  $('result-undo-title').textContent=title;$('result-undo-description').textContent=description;
  $('result-undo-response').hidden=r.mine;$('result-withdraw-request').hidden=!r.mine;
  for(const id of ['accept-request','decline-request','withdraw-request','result-accept-undo','result-decline-undo','result-withdraw-request'])$(id).disabled=sending;
  syncActionLayers();
}
function renderPending(){
  const isNewMove=pending&&$('pending-panel').dataset.move!==pending.uci;$('pending-panel').dataset.move=pending?.uci||'';
  $('pending-panel').hidden=mode!=='confirm';$('action-slot-empty').hidden=mode==='confirm';
  $('move-action-slot').hidden=game?.status!=='active';
  $('pending-title').textContent=pending?'이 위치에 둘까요?':'이동 확인';
  $('pending-description').textContent=pending?(isChess(game)?`${names[pending.piece]} ${pending.from} → ${pending.to}${pending.promotion?' · '+names[pending.promotion]+' 승격':''}`:variantMoveText(pending)):'둘 위치를 선택하세요.';
  $('confirm-move').disabled=$('cancel-move').disabled=!pending||sending;
  renderJanggiControls();
  syncActionLayers();scheduleGameLayout();
  if(isNewMove)revealActionSlot();
}
function renderJanggiControls(){
  const janggi=gameVariant(game)==='janggi'&&game.status==='active';
  $('janggi-controls').hidden=!janggi;
  if(janggi){
    const position=variantPosition(),canPlay=canInteract()&&!pending;
    const facing=position.bikjang();
    $('janggi-pass').hidden=facing;$('janggi-pass').disabled=!canPlay||position.isCheck();
    $('janggi-bikjang').hidden=!facing;$('janggi-bikjang').disabled=!canPlay||position.isCheck();
  }
}
function renderBoard(janggiPosition){
  if(!game?.color)return;
  const studyLine=variantStudy.preview();
  const placement=placing(game);
  const key=JSON.stringify([game.id,game.fog?game.revision:game.moves,flipped,selected,pending?.uci,reviewPly,game.status,game.setup,setupPreview,fogPerspective,!isChess(game)&&canInteract(),studyLine?.prefixPly,studyLine?.moves.map(move=>move.uci),placement?[game.placement.pieces,setupChessTargets]:game.initialFen]);if(boardKey===key)return;boardKey=key;
  if(!isChess(game)){renderVariantBoard(janggiPosition??displayedVariant(studyLine));return;}
  const c=displayedChess(),snapshot=pieceSnapshot(c),board=$('online-board');
  const lastPlacement=placement&&game.placement.pieces[(reviewPly??game.placement.pieces.length)-1];
  const last=lastPlacement?{to:lastPlacement.square}:game.fog?.lastMove??c.history({verbose:true}).at(-1);
  const visible=game.fog?new Set(game.fog.visible):isFog(game)&&isRecord(game)&&fogPerspective!=='all'?c.visibleSquares(fogPerspective):undefined;
  let preview=c;
  if(pending){
    if(game.fog)preview=previewFogMove(c,pending,game.color);
    else{preview=new Chess(c.fen());preview.move(pending.uci);}
  }
  const checkedColors=placement?['w','b'].filter(color=>setupChessInCheck(c,color)):undefined;
  board.innerHTML=chessBoardMarkup(c,{preview,flipped,last,pendingTo:pending?.to,checkedColors,visible});
  if(placement){
    const targets=new Set(setupChessTargets);
    for(const square of board.querySelectorAll('[data-square]'))square.classList.toggle('legal',targets.has(square.dataset.square));
  }else paintMoveHints(drag?.from||selected);
  if(!visible&&!placement&&rendered&&rendered.flipped===flipped&&rendered.fen!==c.fen()&&!pending&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const size=board.clientWidth/8,xy=sq=>{let x=sq.charCodeAt(0)-97,y=8-Number(sq[1]);return flipped?[7-x,7-y]:[x,y];};
    for(const {from,to} of pieceTransitions(rendered.snapshot,snapshot))if(from&&to&&from.square!==to.square){
      const [fx,fy]=xy(from.square),[tx,ty]=xy(to.square),target=board.querySelector(`[data-square="${to.square}"] .piece`);if(!target)continue;
      target.animate([{transform:`translate(${(fx-tx)*size}px,${(fy-ty)*size}px)`},{transform:'translate(0,0)'}],{duration:210,easing:'ease-out'});
    }
  }
  if(!pending)rendered={snapshot,fen:c.fen(),flipped};
}
const canInteract=()=>reviewPly===null&&game?.status==='active'&&game.turn===game.color&&!sending&&!promoting&&!$('connection-status').classList.contains('offline');
const canMove=()=>canInteract()&&!pending;
let cacheState,cachedPosition;
function variantPosition(){
  if(cacheState!==game){
    cacheState=game;
    cachedPosition=variantAt(game);
  }
  return cachedPosition;
}
function displayedVariant(studyLine){
  const choosing=game.status==='setup'&&janggiSetupTurn(game.setup)===game.color;
  if(!choosing&&reviewPly===null&&!studyLine)return variantPosition();
  const moves=game.moves.slice(0,studyLine?.prefixPly??reviewPly??game.moves.length);
  if(studyLine)moves.push(...studyLine.moves.map(move=>move.uci));
  return variantAt({...game,moves,setup:choosing?{...game.setup,[game.color]:setupPreview}:game.setup});
}
function renderVariantBoard(position){
  const preview=pending?.to?variantAt({...game,moves:[...game.moves,pending.uci]}):position;
  drawVariantBoard($('variant-board'),{position,preview,flipped,selected,pending,canSelect:canInteract()});
}
function stageVariantMove(uci){
  let move;
  try{move=variantAt(game).move(uci);}catch(error){notice(error.message,true);return;}
  notice('');
  selected=null;
  if(mode==='confirm'){
    pending={...move,uci,revision:game.revision};
    renderBoard();renderPending();
  }else void action({type:'move',uci});
}
function chooseVariantSquare(square){
  if(!canInteract())return;
  const position=variantPosition();
  const from=pending?.to===square?pending.from:square;
  const grid=position.board();
  const piece=from?grid[grid.length-Number(from.slice(1))]?.[from.charCodeAt(0)-97]:null;
  if(selected&&selected!==square){
    const token=selected+square;
    if(position.moves({square:selected}).includes(token)){stageVariantMove(token);return;}
  }
  if(piece?.color===game.color){
    pending=null;
    selected=selected===from?null:from;
    notice('');renderBoard();renderPending();
  }else if(selected)notice('이 교차점으로 이동할 수 없습니다.',true);
}
function pickedPiece(square){const from=pending?.to===square?pending.from:square,piece=chessFor(game).get(from);return piece?.color===game.color?{from,piece}:null;}
function cancelPendingForSelection(){if(!pending)return false;pending=null;selected=null;renderPending();renderBoard();return true;}
function movesFrom(from,position){
  return game.fog?game.fog.legalMoves.filter(move=>move.from===from)
    :(position??chessFor(game)).moves({square:from,verbose:true});
}
function paintMoveHints(from){
  if(!isChess(game))return;
  const moves=from&&canMove()?movesFrom(from):[];
  const destinations=new Set(moves.map(move=>move.to)),captures=new Set(moves.filter(move=>move.captured).map(move=>move.to));
  for(const square of $('online-board').querySelectorAll('[data-square]')){
    square.classList.toggle('selected',square.dataset.square===from);
    square.classList.toggle('legal',destinations.has(square.dataset.square));
    square.classList.toggle('legal-capture',captures.has(square.dataset.square));
  }
}
function choose(square){
  if(placing(game)){
    if(canPlaceSetupChess()&&setupChessTargets.includes(square))void action({type:'place',piece:setupChessPiece,square});
    return;
  }
  if(!canInteract())return;
  if(pending){const picked=pickedPiece(square);if(!picked)return;cancelPendingForSelection();selected=picked.from;renderBoard();return;}
  const c=chessFor(game),piece=c.get(square);
  if(selected&&selected!==square&&movesFrom(selected,c).some(m=>m.to===square)){stageMove(selected,square);return;}
  selected=piece?.color===game.color?(selected===square?null:square):null;renderBoard();
}
function stageMove(from,to,promotion){
  if(!canMove())return;
  const choices=movesFrom(from).filter(move=>move.to===to);
  if(!choices.length){selected=null;renderBoard();return;}
  if(choices.some(m=>m.promotion)&&!promotion){promoting={from,to,revision:game.revision};for(const b of $('promotion-options').children)b.innerHTML=pieceSvg(b.dataset.promotion,game.color)+`<span>${names[b.dataset.promotion]}</span>`;showRoomDialog('promotion-dialog');return;}
  const uci=from+to+(promotion||''),move=choices.find(candidate=>candidate.promotion===promotion);
  if(!move)return;
  selected=null;
  if(mode==='confirm'){pending={...move,uci,revision:game.revision};renderBoard();renderPending();}else void action({type:'move',uci});
}
async function action(body){if(sending)return;sending=true;renderPending();renderRequest();if(isSetupChess(game)&&game.status==='setup'){renderSetupChess();renderBoard();}$('confirm-move').disabled=true;$('janggi-setup-confirm').disabled=true;try{const {game:next}=await api('games/'+roomId+'/action',{revision:game.revision,...body});pending=null;notice('');acceptState(next);}catch(error){pending=null;notice(error.message,true);await refresh();renderBoard();renderPending();}finally{sending=false;$('confirm-move').disabled=false;if(game?.color)renderRoom();}}
async function openRoom(id){closeVariantAnalysis();puzzleRoom.update(null);$('game-result-dialog').close();cleanupDrag();pending=null;promoting=null;selected=null;game=null;rendered=null;roomId=id;recordRequested=false;inviteToken='';history.pushState(null,'','/play?room='+id);notice('');await refresh();}
function ask(title,description,fn){$('action-title').textContent=title;$('action-description').textContent=description;dialogAction=fn;showRoomDialog('action-dialog');}
async function runButton(button,fn){if(button.disabled)return;button.disabled=true;try{await fn();}catch(error){notice(error.message,true);}finally{button.disabled=false;}}
async function copy(text){try{await navigator.clipboard.writeText(text);notice('복사했습니다. 친구에게 보내 주세요.');}catch{notice('복사하지 못했습니다. 표시된 코드를 직접 선택해 복사해 주세요.',true);}}
function savePgn(){
  if(!game?.pgn)return;
  pgnFilename=(isFog(game)?'fog-of-war-':'friendly-chess-')+game.id.slice(0,8)+'.pgn';
  $('pgn-content').value=game.pgn;$('pgn-message').textContent='';$('pgn-dialog').showModal();
}
function setTimeControl(prefix,timeControl){
  $(`${prefix}-time`).value=timeControl;
  for(const option of $(`${prefix}-time-options`).querySelectorAll('[data-time-control]')){
    option.setAttribute('aria-pressed',String(option.dataset.timeControl===timeControl));
  }
}
function configureVariantPicker(prefix,resetRule=false){
  const variant=$(`${prefix}-variant`).value,rules=variantRules(variant);
  const select=$(`${prefix}-rule`),note=$(`${prefix}-rule-note`);
  if(resetRule)select.replaceChildren(...rules.map(rule=>new Option(rule.label,rule.id)));
  $(`${prefix}-rule-row`).hidden=rules.length<2;
  const fog=isFogOfWar(variant);
  note.hidden=rules.length===0&&variant!=='setup-chess'&&!fog;
  note.textContent=variant==='setup-chess'?'39점으로 기물을 배치한 뒤 체스 대국을 시작합니다.':fog?fogRules:ruleDescriptions[select.value]||'';
  const puzzle=variant==='puzzle',colorPicker=$(`${prefix}-color`);
  colorPicker.hidden=puzzle;
  document.querySelector(`label[for="${prefix}-color"]`).hidden=puzzle;
  $(`${prefix}-time-options`).hidden=puzzle;
  $(`${prefix}-time-options`).querySelector('[data-time-control="3+2"]').hidden=!fog;
  if(fog&&resetRule)setTimeControl(prefix,'3+2');
  if(!fog&&$(`${prefix}-time`).value==='3+2')setTimeControl(prefix,'10');
  $(`${prefix}-difficulty-options`).hidden=!puzzle;
  $(`${prefix}-puzzle-target-options`).hidden=!puzzle;
  if(prefix==='friend')syncFriendActionLabels();
  if(puzzle)return;
  const colors=colorPicker.options;
  colors[1].textContent=sideName(variant,'w')+' · 먼저 두기';
  colors[2].textContent=sideName(variant,'b')+' · 나중에 두기';
}
function createOptions(prefix){
  const variant=$(`${prefix}-variant`).value,ruleSet=$(`${prefix}-rule`).value;
  if(variant==='puzzle')return {variant,mode:prefix,difficulty:$(`${prefix}-difficulty-options`).dataset.difficulty,
    puzzleTarget:Number($(`${prefix}-puzzle-target-options`).dataset.target)};
  return {variant,ruleSet:ruleSet||undefined,mode:prefix,color:$(`${prefix}-color`).value,timeControl:$(`${prefix}-time`).value};
}
for(const prefix of ['friend','invite']){
  const picker=$(`${prefix}-difficulty-options`),buttons=picker.querySelector('.time-buttons');
  function selectDifficulty(value){
    picker.dataset.difficulty=value;
    for(const button of buttons.children)button.setAttribute('aria-pressed',String(button.dataset.difficulty===value));
    $(`${prefix}-puzzle-retry-note`).textContent=`오답 시 ${PUZZLE_RETRY_SECONDS[value]}초 후 다시 둘 수 있습니다.`;
  }
  for(const [value,label] of Object.entries(PUZZLE_DIFFICULTIES)){
    const button=document.createElement('button');
    button.type='button';button.textContent=label;button.dataset.difficulty=value;
    buttons.append(button);
  }
  buttons.onclick=event=>{
    const selected=event.target.closest('[data-difficulty]');
    if(selected)selectDifficulty(selected.dataset.difficulty);
  };
  selectDifficulty('normal');
  const targetPicker=$(`${prefix}-puzzle-target-options`),targetButtons=targetPicker.querySelector('.time-buttons');
  targetPicker.dataset.target='1';
  for(const value of PUZZLE_TARGETS){
    const button=document.createElement('button');
    button.type='button';button.textContent=`${value}문제`;
    button.setAttribute('aria-pressed',String(value===1));
    button.onclick=()=>{
      targetPicker.dataset.target=String(value);
      for(const option of targetButtons.children)option.setAttribute('aria-pressed',String(option===button));
    };
    targetButtons.append(button);
  }
  $(`${prefix}-variant`).onchange=()=>configureVariantPicker(prefix,true);
  $(`${prefix}-rule`).onchange=()=>configureVariantPicker(prefix);
  configureVariantPicker(prefix,true);
}
$('invite-form').onsubmit=event=>{event.preventDefault();void runButton(event.submitter,async()=>{const data=await api('games',createOptions('invite'));await openRoom(data.game.id);});};
$('add-friend-form').onsubmit=event=>{event.preventDefault();void runButton(event.submitter,async()=>{const data=await api('friends',{friendCode:$('friend-code').value});renderFriends(data.friends);$('friend-code').value='';notice('친구 목록에 저장했습니다. 이제 이름 옆에서 대국을 신청하세요.');});};
$('friends-list').onclick=event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.dataset.friend)void runButton(button,async()=>{const data=await api('games',{...createOptions('friend'),friendCode:button.dataset.friend});await openRoom(data.game.id);});
  if(button.dataset.removeFriend)ask(`${button.dataset.name}님을 목록에서 제거할까요?`,'경기 기록은 유지되며, 친구 코드로 다시 추가할 수 있습니다.',async()=>{const data=await api('friends/remove',{friendCode:button.dataset.removeFriend});renderFriends(data.friends);notice('친구 목록에서 제거했습니다.');});
};
$('copy-code').onclick=()=>copy(me.friendCode);$('copy-link').onclick=()=>copy($('invite-link').value);$('refresh-lobby').onclick=()=>refresh();
$('more-history').onclick=event=>runButton(event.currentTarget,async()=>{const data=await api('history?cursor='+encodeURIComponent(historyCursor));olderGames.push(...data.games);historyCursor=data.nextCursor;renderLobby(latestGames);});
$('lobby').onclick=event=>{const button=event.target.closest('button');if(!button)return;if(button.dataset.open)void openRoom(button.dataset.open);else if(button.dataset.join)void runButton(button,async()=>{await api('games/'+button.dataset.join+'/join',{});await openRoom(button.dataset.join);});else if(button.dataset.decline)void runButton(button,async()=>{await api('games/'+button.dataset.decline+'/decline',{});await refresh();});};
$('join-game').onclick=event=>runButton(event.currentTarget,async()=>{const data=await api('games/'+roomId+'/join',{});acceptState(data.game);});
function cancelInvitation(){ask('초대를 취소할까요?','상대는 이 초대로 참가할 수 없게 됩니다.',async()=>{await api('games/'+roomId+'/cancel',{});await backLobby();});}
$('cancel-invite').onclick=cancelInvitation;
async function backLobby(){closeVariantAnalysis();puzzleRoom.update(null);$('game-result-dialog').close();cleanupDrag();roomId=null;recordRequested=false;game=null;pending=null;rendered=null;inviteToken='';history.pushState(null,'','/play');notice('');await refresh();}
$('back-lobby').onclick=backLobby;
for(const id of ['flip-board','record-flip'])$(id).onclick=()=>{flipped=!flipped;rendered=null;renderRoom();};
$('janggi-setup').replaceChildren(...Object.entries(JANGGI_SETUPS).map(([id,label])=>new Option(label,id)));
$('janggi-setup').onchange=()=>{setupPreview=$('janggi-setup').value;renderBoard();};
$('janggi-setup-confirm').onclick=()=>{
  if(game?.status==='setup'&&janggiSetupTurn(game.setup)===game.color)void action({type:'setup',setup:setupPreview});
};
for(const [control,token] of [['janggi-pass','pass'],['janggi-bikjang','bikjang']])$(control).onclick=()=>{
  if(canMove()&&gameVariant(game)==='janggi'&&variantPosition().moves().includes(token))stageVariantMove(token);
};
bindVariantBoard($('variant-board'),chooseVariantSquare);
$('confirm-move').onclick=()=>{if(pending&&pending.revision===game.revision)void action({type:'move',uci:pending.uci});};
$('cancel-move').onclick=()=>{pending=null;renderBoard();renderPending();};
$('promotion-options').onclick=event=>{const button=event.target.closest('[data-promotion]');if(!button||!promoting)return;const {from,to,revision}=promoting;promoting=null;$('promotion-dialog').close();if(game.revision===revision)stageMove(from,to,button.dataset.promotion);};
$('promotion-cancel').onclick=()=>{promoting=null;$('promotion-dialog').close();};$('promotion-dialog').addEventListener('cancel',()=>{promoting=null;});
$('offer-undo').onclick=()=>{
  const revision=game.revision,targetRoom=roomId;
  ask('한 수 무르기를 요청할까요?',`${game.history.at(-1).label} 직전으로 돌아갑니다. 요청 후 수가 진행되거나 대국이 끝나도 상대방이 수락하면 함께 되돌립니다. 상대의 시간은 요청 시점으로 복구하고, 내가 사용한 시간은 유지합니다.`,()=>{if(roomId===targetRoom)return action({type:'offer',kind:'undo',revision});});
};
$('offer-draw').onclick=()=>ask('무승부를 요청할까요?','상대방이 수락하면 대국이 무승부로 끝납니다.',()=>action({type:'offer',kind:'draw'}));
$('resign-game').onclick=()=>ask('기권할까요?','기권하면 상대방의 승리로 대국이 종료됩니다.',()=>action({type:'resign'}));
function respondToRequest(accept){if(game?.request)void action({type:'respond',requestId:game.request.id,accept});}
for(const id of ['accept-request','result-accept-undo'])$(id).onclick=()=>respondToRequest(true);
for(const id of ['decline-request','result-decline-undo'])$(id).onclick=()=>respondToRequest(false);
for(const id of ['withdraw-request','result-withdraw-request'])$(id).onclick=()=>{if(game?.request)void action({type:'withdraw'});};
$('action-confirm').onclick=async()=>{const fn=dialogAction;dialogAction=null;$('action-dialog').close();try{await fn?.();}catch(error){notice(error.message,true);}};$('action-cancel').onclick=()=>{$('action-dialog').close();dialogAction=null;};
$('action-dialog').addEventListener('cancel',()=>{dialogAction=null;});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||document.querySelector('dialog:modal'))return;
  const dialog=$('room-overlays').querySelector('dialog[open]:not(.covered-alert)');
  if(dialog){event.preventDefault();if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();}
});
$('download-pgn').onclick=$('record-download-pgn').onclick=savePgn;
$('fog-review-perspective').onchange=event=>{fogPerspective=event.target.value;rendered=null;renderRoom();};
$('pgn-close').onclick=()=>$('pgn-dialog').close();
$('pgn-copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('pgn-content').value);$('pgn-message').textContent='PGN을 복사했습니다.';}
  catch{$('pgn-content').focus();$('pgn-content').select();$('pgn-message').textContent='Ctrl+C로 선택된 PGN을 복사하세요.';}
};
$('pgn-download').onclick=()=>{
  const url=URL.createObjectURL(new Blob([$('pgn-content').value],{type:'application/x-chess-pgn;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=pgnFilename;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
for(const id of ['rematch-game','result-rematch'])$(id).onclick=event=>runButton(event.currentTarget,async()=>{
  if(game?.status!=='finished')return;
  $('rematch-game').disabled=$('result-rematch').disabled=true;
  try{const data=await api('games',{rematchOf:game.id});await openRoom(data.game.id);}catch(error){$('game-result-dialog').close();throw error;}finally{$('rematch-game').disabled=$('result-rematch').disabled=false;}
});
for(const prefix of ['friend','invite'])$(`${prefix}-time-options`).addEventListener('click',event=>{
  const button=event.target.closest('[data-time-control]');if(!button)return;
  setTimeControl(prefix,button.dataset.timeControl);
});
for(const id of ['show-result','record-result','puzzle-show-result'])$(id).onclick=showGameResult;
$('close-result').onclick=closeGameResult;
$('view-finished-record').onclick=openFinishedRecord;
$('review-finished-game').onclick=()=>{
  if(isPuzzle(game)){closeGameResult();puzzleRoom.showSolution();}
  else if(isRecord(game)){closeGameResult();focusRecord();}
  else if(hasRecordView(game))openFinishedRecord();
  else{closeGameResult();if(!$('history-prev').disabled)$('history-prev').focus({preventScroll:true});}
};
$('game-result-dialog').addEventListener('cancel',event=>{event.preventDefault();closeGameResult();});
$('history-first').onclick=()=>showHistory(0);
$('history-prev').onclick=()=>showHistory((reviewPly??historyLength(game))-1);
$('history-next').onclick=()=>showHistory((reviewPly??historyLength(game))+1);
$('history-last').onclick=()=>showHistory(historyLength(game));
$('online-history').onclick=event=>{const button=event.target.closest('[data-ply]');if(button)showHistory(Number(button.dataset.ply));};
document.addEventListener('keydown',event=>{if(!game?.color||game.fog||$('room').hidden||document.querySelector('dialog[open]')||event.target.closest('input,select,textarea,[contenteditable="true"]')||event.altKey||event.ctrlKey||event.metaKey)return;if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();showHistory((reviewPly??historyLength(game))+(event.key==='ArrowLeft'?-1:1));}});
function updateMode(){for(const button of $('move-mode').querySelectorAll('[data-move-mode]'))button.setAttribute('aria-pressed',String(button.dataset.moveMode===mode));}
$('move-mode').onclick=event=>{const button=event.target.closest('[data-move-mode]');if(!button||button.dataset.moveMode===mode)return;mode=button.dataset.moveMode;try{localStorage.setItem('chessreview.move-mode',mode);}catch{}pending=null;renderPending();renderBoard();updateMode();};
$('online-board').onclick=event=>{if(suppressClick){suppressClick=false;return;}const square=event.target.closest('[data-square]');if(square)choose(square.dataset.square);};
$('online-board').onpointerdown=event=>{if(event.button!==0||!event.isPrimary||!canInteract())return;cleanupDrag();const square=event.target.closest('[data-square]');if(!square)return;const picked=pickedPiece(square.dataset.square);if(!picked)return;const size=square.getBoundingClientRect().width,reselected=cancelPendingForSelection();drag={...picked,reselected,startX:event.clientX,startY:event.clientY,pointerId:event.pointerId,node:null,size};paintMoveHints(drag.from);};
$('online-board').onpointermove=event=>{if(!drag||drag.pointerId!==event.pointerId)return;if(!drag.node&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>6){$('online-board').setPointerCapture(event.pointerId);drag.node=document.createElement('div');drag.node.className='drag-piece';drag.node.style.width=drag.node.style.height=drag.size+'px';drag.node.innerHTML=pieceSvg(drag.piece.type,drag.piece.color);document.body.append(drag.node);document.querySelector(`[data-square="${drag.from}"]`)?.classList.add('drag-source');}if(drag.node){event.preventDefault();drag.node.style.left=event.clientX-drag.size/2+'px';drag.node.style.top=event.clientY-drag.size/2+'px';}};
document.addEventListener('pointerup',event=>{if(!drag||drag.pointerId!==event.pointerId)return;const {from,reselected}=drag,didDrag=!!drag.node,target=document.elementFromPoint(event.clientX,event.clientY)?.closest('#online-board [data-square]');cleanupDrag();if(didDrag||reselected){suppressClick=true;setTimeout(()=>{suppressClick=false;},0);if(didDrag){if(target)stageMove(from,target.dataset.square);else{selected=null;renderBoard();}}else choose(from);}});
function cancelDrag(){if(!drag)return;cleanupDrag();selected=null;renderBoard();}
document.addEventListener('pointercancel',event=>{if(drag?.pointerId===event.pointerId)cancelDrag();});
$('online-board').addEventListener('lostpointercapture',event=>{if(drag?.pointerId===event.pointerId)cancelDrag();});
$('online-board').addEventListener('dragstart',event=>event.preventDefault());
window.addEventListener('blur',cancelDrag);
document.addEventListener('keydown',event=>{if(event.key==='Escape')cancelDrag();});
function cleanupDrag(){const previous=drag;drag=null;previous?.node?.remove();for(const node of document.querySelectorAll('.drag-piece'))node.remove();for(const square of $('online-board').querySelectorAll('.drag-source'))square.classList.remove('drag-source');if(previous){try{$('online-board').releasePointerCapture(previous.pointerId);}catch{}}paintMoveHints(selected);}
window.addEventListener('popstate',()=>{
  $('game-result-dialog').close();
  const params=new URL(location.href).searchParams,previousRoom=roomId;
  roomId=params.get('room');recordRequested=params.get('view')==='record';
  if(game&&roomId===previousRoom&&game.status==='finished'&&!isPuzzle(game)){
    showHistory(isRecord(game)?0:historyLength(game),{sound:false});
    if(isRecord(game))focusRecord();
    return;
  }
  closeVariantAnalysis();
  puzzleRoom.update(null);
  game=null;pending=null;rendered=null;inviteToken=new URLSearchParams(location.hash.slice(1)).get('invite')||'';void refresh();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelDrag();else void refresh();});
window.addEventListener('pagehide',()=>{clearTimeout(pollTimer);cleanupDrag();closeVariantAnalysis();});
window.addEventListener('pageshow',event=>{if(event.persisted&&isRecord(game))renderRoom();});
window.addEventListener('invitations-changed',()=>{void refresh();});
let layoutFrame,mobileControls=false;
const mobileControlHomes=[['turn-caption','mobile-turn-slot'],['move-sound','mobile-tool-extras'],['account-open','mobile-tool-extras']].map(([id,target])=>{
  const node=$(id),anchor=document.createComment(id+' desktop position');node.before(anchor);return{node,anchor,target:$(target)};
});
function setBoardTools(open,focus=false){
  $('board-tools').classList.toggle('is-open',open);
  $('board-tools-toggle').setAttribute('aria-expanded',String(open));
  setBoardToolsLabel();
  if(focus)$('board-tools-toggle').focus({preventScroll:true});
}
function setBoardToolsLabel(){
  const toggle=$('board-tools-toggle'),board=isChess(game)?'체스판':'대국판';
  toggle.setAttribute('aria-label',board+(toggle.getAttribute('aria-expanded')==='true'?' 도구 닫기':' 도구 열기'));
}
$('board-tools-toggle').onclick=()=>setBoardTools($('board-tools-toggle').getAttribute('aria-expanded')!=='true');
document.addEventListener('pointerdown',event=>{if(mobileControls&&!event.target.closest('#board-tools,#board-tools-toggle'))setBoardTools(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&mobileControls&&$('board-tools').classList.contains('is-open')){setBoardTools(false,true);event.preventDefault();}});
function syncMobileControls(){
  syncNoticePlacement();
  const narrow=matchMedia('(max-width:700px)').matches&&!$('room').hidden;
  const mobile=narrow&&!$('game-area').hidden;
  const puzzleMobile=narrow&&!$('puzzle-room').hidden&&!$('puzzle-position').hidden;
  document.body.classList.toggle('mobile-game',mobile||puzzleMobile);
  if(mobile===mobileControls)return;
  mobileControls=mobile;setBoardTools(false);
  for(const {node,anchor,target}of mobileControlHomes){
    if(node.id==='move-sound'&&isRecord(game))continue;
    if(mobile)target.append(node);else anchor.after(node);
  }
}
function syncRecordSound(record){
  const {node,anchor,target}=mobileControlHomes.find(home=>home.node.id==='move-sound');
  const parent=record?$('record-sound-slot'):mobileControls?target:anchor.parentElement;
  if(node.parentElement!==parent){
    if(record||mobileControls)parent.append(node);else anchor.after(node);
  }
}
function syncHistoryScroll(){
  const list=$('online-history');
  if(reviewPly===null){if(mobileControls)list.scrollLeft=list.scrollWidth;else list.scrollTop=list.scrollHeight;return;}
  const current=list.querySelector('[aria-current="step"]');
  if(!current){list.scrollLeft=0;list.scrollTop=0;return;}
  const item=current.getBoundingClientRect(),bounds=list.getBoundingClientRect();
  if(mobileControls){
    if(item.left<bounds.left)list.scrollLeft-=bounds.left-item.left+6;else if(item.right>bounds.right)list.scrollLeft+=item.right-bounds.right+6;
  }else{
    if(item.top<bounds.top)list.scrollTop-=bounds.top-item.top+6;else if(item.bottom>bounds.bottom)list.scrollTop+=item.bottom-bounds.bottom+6;
  }
}
function scheduleGameLayout(){cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(fitGameLayout);}
function fitGameLayout(){
  syncMobileControls();
  const puzzle=!$('puzzle-room').hidden&&!$('puzzle-position').hidden;
  const area=puzzle?document.querySelector('.puzzle-layout'):$('game-area');
  if(area.hidden||$('room').hidden)return;
  const main=document.querySelector('.play-main'),style=getComputedStyle(main);
  const availableWidth=main.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  const availableHeight=Math.max(0,Math.floor((window.visualViewport?.height||innerHeight)-(area.getBoundingClientRect().top+scrollY)-parseFloat(style.paddingBottom)));
  const stacked=document.body.classList.contains('mobile-game'),gap=stacked?8:20;
  const sidebarWidth=stacked?availableWidth:Math.min(360,Math.max(280,availableWidth*.3));
  const actualPlayerHeight=puzzle?0:$('opponent-player').offsetHeight+$('self-player').offsetHeight;
  let actualControlsHeight=0,expandedHeight=0;
  if(stacked&&!puzzle){
    const content=document.querySelector('.room-sidebar-content'),sidebar=document.querySelector('.room-sidebar');
    const visible=[...content.children].filter(node=>!node.hidden&&getComputedStyle(node).display!=='none');
    actualControlsHeight=visible.reduce((sum,node)=>sum+node.offsetHeight,0)+Math.max(0,visible.length-1)*parseFloat(getComputedStyle(content).gap);
    if(!$('game-actions').hidden)actualControlsHeight+=$('game-actions').offsetHeight+parseFloat(getComputedStyle(sidebar).gap);
    expandedHeight=['variant-study-content','variant-study-preview','variant-review-content'].reduce((height,id)=>{
      const panel=$(id),size=panel.offsetHeight;
      return size?height+size+parseFloat(getComputedStyle(panel).marginTop):height;
    },0);
  }
  const janggi=gameVariant(game)==='janggi',boardHeightRatio=janggi?10/9:1;
  // Both chess modes reserve the regular room's two player rows and mobile controls.
  // The sidebar scrolls if its content changes height.
  const playerRowHeight=stacked?44:60;
  const playerHeight=janggi?actualPlayerHeight:2*playerRowHeight;
  const controlsHeight=janggi?actualControlsHeight-expandedHeight:stacked?312:0;
  const boardWidth=stacked?availableWidth:availableWidth-sidebarWidth-gap;
  const remainingHeight=availableHeight-playerHeight-(stacked?controlsHeight+gap:0);
  const naturalBoardSize=Math.max(0,Math.floor(Math.min(boardWidth,remainingHeight/boardHeightRatio)));
  // On short phones, scroll the controls instead of shrinking the board to a thumbnail.
  const minimumBoardSize=stacked?Math.max(0,Math.min(200,availableWidth,Math.floor((availableHeight-playerHeight-gap-128)/boardHeightRatio))):0;
  const boardSize=Math.max(naturalBoardSize,minimumBoardSize);
  document.body.classList.toggle('compact-game-controls',stacked&&!puzzle&&(naturalBoardSize<minimumBoardSize||actualControlsHeight+actualPlayerHeight+boardSize*boardHeightRatio+gap>availableHeight));
  area.style.setProperty('--game-height',availableHeight+'px');
  area.style.setProperty('--board-size',boardSize+'px');
  area.style.setProperty('--sidebar-width',sidebarWidth+'px');
  area.style.setProperty('--room-width',(stacked?availableWidth:boardSize+sidebarWidth+gap)+'px');
  if(puzzle)area.style.setProperty('--player-row-height',playerRowHeight+'px');
  else syncHistoryScroll();
}
const layoutObserver=new ResizeObserver(scheduleGameLayout);
for(const element of [document.querySelector('.play-main'),document.querySelector('.play-header'),document.querySelector('.room-heading'),$('notice'),$('opponent-player'),$('self-player')])layoutObserver.observe(element);
window.addEventListener('resize',scheduleGameLayout);window.visualViewport?.addEventListener('resize',scheduleGameLayout);
document.fonts.ready.then(scheduleGameLayout);
window.addEventListener('storage',event=>{if(event.key==='chessreview.auth-changed')location.reload();});
updateMode();void initialize().then(()=>accountUI.resume());
