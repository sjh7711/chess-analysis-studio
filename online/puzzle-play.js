import { Chess } from '../src/chess-core.js';
import { PUZZLE_RETRY_SECONDS } from '../src/game-variants.js';
import { pieceSvg } from '../src/pieces.js';
import { CHESS_PIECE_NAMES, chessBoardMarkup } from './chess-board.js';
import { explainPuzzleSolution, explainPuzzleStep } from './puzzle-explanation.js';

const ARROWS={ArrowUp:-8,ArrowDown:8,ArrowLeft:-1,ArrowRight:1};
const elapsedLabel=ms=>{
  const seconds=Math.floor(ms/100)/10,minutes=Math.floor(seconds/60);
  const remainder=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1}).format(seconds-minutes*60);
  return `${minutes?`${minutes}분 `:''}${remainder}초`;
};

export function puzzleResultDetail(game){
  if(game.finishReason==='solved')return `${game.winner}님이 ${elapsedLabel(game.elapsedMs)} 만에 ${game.puzzleTarget??1}문제를 먼저 풀었습니다.`;
  return game.outcome==='win'?'상대가 대결을 포기했습니다.':'대결을 포기했습니다.';
}

export function mountPuzzleRoom(root,{action,copy,cancel,confirmResign,rematch,refresh}){
  const $=id=>root.querySelector('#puzzle-'+id);
  const board=$('board'),promotion=$('promotion');
  let game=null,position=null,selected=null,boardKey='',reviewPly=null,promotionMoves=[];
  let receivedAt=0,countdownTimer,retryTimer,startRefreshed=null,activeAction=null;
  let cueTimer,progressFlash;
  let reviewIndex=0,explainedPly=null,reviewLine='answer';
  const explanations=new Map();
  const reviewPuzzle=index=>game?.reviewPuzzles?.[index]??game;
  function reviewGuide(index=reviewIndex){
    if(game?.status!=='finished')return null;
    if(!explanations.has(index)){
      let guide=null;
      try{guide=explainPuzzleSolution({...reviewPuzzle(index),status:'finished'});}catch{}
      explanations.set(index,guide);
    }
    return explanations.get(index);
  }
  function displayedLine(){
    const guide=reviewGuide();
    if(reviewLine==='alternative')return guide?.alternative?.moves;
    if(reviewLine==='continuation')return guide?.extension;
    return guide?.moves;
  }
  const retryRemaining=until=>game?.status==='active'&&until?
    Math.max(0,until-game.serverNow-(performance.now()-receivedAt)):0;
  const canPlay=()=>game?.status==='active'&&!!game.fen&&!activeAction&&retryRemaining(game.retryAt)===0;

  function showFeedback(message='',wrong=false){
    $('feedback').textContent=message;
    $('feedback').classList.toggle('wrong',wrong);
  }

  function startCountdown(){
    clearTimeout(countdownTimer);
    if(game?.status!=='active'||game.fen)return;
    const remaining=game.startedAt-game.serverNow-(performance.now()-receivedAt);
    $('status-title').textContent=remaining>0?`${Math.ceil(remaining/1000)}초 후 시작`:'문제 불러오는 중…';
    if(remaining>0)countdownTimer=setTimeout(startCountdown,Math.min(200,remaining));
    else if(startRefreshed!==game.startedAt){
      startRefreshed=game.startedAt;
      countdownTimer=setTimeout(refresh,0);
    }
  }

  function renderRetry(){
    clearTimeout(retryTimer);
    const remaining=retryRemaining(game?.retryAt),opponentRemaining=retryRemaining(game?.opponentRetryAt);
    const mine=$('retry-status'),opponent=$('opponent-retry');
    mine.hidden=remaining===0;
    opponent.hidden=opponentRemaining===0;
    if(remaining>0){
      const text=`오답입니다. ${Math.ceil(remaining/1000)}초 뒤에 다시 둘 수 있습니다.`;
      if(mine.textContent!==text)mine.textContent=text;
    }
    if(opponentRemaining>0)opponent.textContent=`오답 대기 ${Math.ceil(opponentRemaining/1000)}초 남음`;
    const active=[remaining,opponentRemaining].filter(ms=>ms>0);
    if(!active.length)return;
    const nextSecond=Math.max(16,Math.min(...active.map(ms=>ms-(Math.ceil(ms/1000)-1)*1000)));
    retryTimer=setTimeout(()=>{
      renderRetry();
      board.setAttribute('aria-readonly',String(!canPlay()));
    },nextSecond);
  }

  function clearOpponentCue(){
    clearTimeout(cueTimer);
    progressFlash?.cancel();
    progressFlash=null;
    $('opponent-cue').textContent='';
  }

  function showOpponentCue(completed){
    clearOpponentCue();
    const {opponent,total,opponentTotal}=game.progress;
    $('opponent-cue').textContent=completed?`상대 ${game.race.opponent.solved} / ${game.puzzleTarget}문제 완료`
      :`상대 정답 ${opponent} / ${opponentTotal??total}수`;
    cueTimer=setTimeout(clearOpponentCue,2400);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      progressFlash=$('progress-flash').animate([{opacity:0},{opacity:1,offset:.22},{opacity:0}],{duration:1000,easing:'ease-out'});
    }
  }

  function paintSelection(){
    const moves=selected&&canPlay()?position.moves({square:selected,verbose:true}):[];
    for(const button of board.querySelectorAll('[data-square]')){
      const square=button.dataset.square,targets=moves.filter(move=>move.to===square);
      button.classList.toggle('selected',square===selected);
      button.classList.toggle('legal',targets.length>0);
      button.classList.toggle('legal-capture',targets.some(move=>move.captured));
      button.setAttribute('aria-selected',String(square===selected));
    }
  }

  function renderBoard(){
    if(!game.fen)return;
    const puzzle=reviewPly===null?game:reviewPuzzle(reviewIndex);
    const moves=reviewPly===null?game.moves:displayedLine().slice(0,reviewPly).map(move=>move.lan);
    const key=JSON.stringify([puzzle.fen,moves,reviewPly]);
    if(key!==boardKey){
      boardKey=key;
      const focused=board.contains(document.activeElement)?document.activeElement.dataset.square:null;
      const focusSquare=focused||board.querySelector('[tabindex="0"]')?.dataset.square||'e4';
      position=new Chess(puzzle.fen);
      const flipped=position.turn()==='b';
      $('side').textContent=`${flipped?'흑':'백'}으로 푸는 문제`;
      for(const move of moves)position.move(move);
      const last=moves.at(-1)||puzzle.leadMove;
      board.innerHTML=chessBoardMarkup(position,{flipped,last:{from:last.slice(0,2),to:last.slice(2,4)},focusSquare});
      if(focused)board.querySelector(`[data-square="${focused}"]`)?.focus({preventScroll:true});
    }
    board.setAttribute('aria-readonly',String(!canPlay()));
    paintSelection();
  }

  function renderProgress(progress){
    $('progress').hidden=!progress;
    if(!progress)return;
    for(const [side,count,total,race] of [['my',progress.mine,progress.total,game.race?.mine],
      ['opponent',progress.opponent,progress.opponentTotal??progress.total,game.race?.opponent]]){
      const bar=$(`${side}-progress`);
      const text=race?`${race.solved} / ${game.puzzleTarget}문제 완료`:`${count} / ${total}수`;
      bar.max=race?game.puzzleTarget:total;
      bar.value=race?race.solved:count;
      bar.setAttribute('aria-valuetext',text);
      $(`${side}-progress-text`).textContent=text;
      const caption=$(`${side}-round`);
      caption.hidden=!race||game.status!=='active';
      if(!caption.hidden)caption.textContent=`${race.round+1}번째 문제 · ${count} / ${total}수`;
    }
  }

  function renderExplanation(){
    const guide=reviewGuide();
    $('explanation').hidden=!guide;
    if(!guide)return;
    $('review-picker').hidden=(game.reviewPuzzles?.length??0)<2;
    $('explanation-first').textContent=`첫 수 · ${guide.first}`;
    $('explanation-text').textContent=guide.purpose;
    for(const [section,value] of [['defense',guide.response],['payoff',guide.outcome],['alternative',guide.alternative?.text]]){
      $(`explanation-${section}`).hidden=!value;
      $(`explanation-${section}-text`).textContent=value||'';
    }
    const line=reviewPly===null?guide.moves:displayedLine();
    $('explanation-line').textContent=line.map(move=>move.san).join(' → ');
    $('explanation-continuation').hidden=!guide.extension;
    $('explanation-counterline').hidden=!guide.alternative;
    for(const [id,kind] of [['answer','answer'],['continuation','continuation'],['counterline','alternative']]){
      $(`explanation-${id}`).setAttribute('aria-pressed',String(reviewPly!==null&&reviewLine===kind));
    }
    const current=reviewPly>0?`${reviewIndex}:${reviewLine}:${reviewPly}`:null;
    if(current!==explainedPly){
      explainedPly=current;
      $('explanation-step').hidden=current===null;
      if(current!==null)$('explanation-step').textContent=explainPuzzleStep(line,reviewPly);
    }
  }

  function render(){
    if(!game)return;
    const {status,seat,host,guest,ready,opponentReady,fen,outcome,puzzleTarget=1}=game;
    const finished=status==='finished',setup=status==='setup',reviewing=reviewPly!==null;
    root.classList.toggle('has-position',!!fen);
    $('position').hidden=!fen;
    $('players').textContent=guest?(seat==='host'?`${host} · 나  /  ${guest}`:`${guest} · 나  /  ${host}`):host;
    $('ready').hidden=!setup||ready;
    $('ready').disabled=!!activeAction;
    $('cancel').hidden=status!=='waiting';
    $('resign').hidden=!setup&&status!=='active';
    $('resign').disabled=!!activeAction;
    $('rematch').hidden=!finished;
    $('show-result').hidden=!finished;
    $('review').hidden=!reviewGuide();
    $('review').textContent=reviewing?'내가 푼 국면 보기':'정답 수순 보기';
    $('review').setAttribute('aria-pressed',String(reviewing));
    $('review-nav').hidden=!reviewing;
    const line=displayedLine();
    const lineName=reviewLine==='alternative'?'다른 수순':reviewLine==='continuation'?'후속 수순':'정답 수순';
    $('review-step').textContent=reviewing?`${lineName} · ${reviewPly} / ${line.length}`:'';
    $('prev').disabled=reviewPly===0;
    $('next').disabled=reviewPly===line?.length;
    const showLink=status==='waiting'&&!!game.inviteToken;
    $('invite-wrap').hidden=!showLink;
    if(showLink)$('invite-link').value=`${location.origin}/play?room=${game.id}#invite=${game.inviteToken}`;

    let title='',detail='';
    if(status==='waiting'){
      title='친구의 참가를 기다립니다';
      detail=`두 사람은 같은 퍼즐 ${puzzleTarget}문제를 풉니다.`;
    }else if(status==='cancelled')title='퍼즐 대결 초대가 종료되었습니다';
    else if(setup){
      title=ready?'상대가 준비 중입니다':'시작할 준비가 됐나요?';
      detail=opponentReady?'상대가 준비했습니다. 준비를 마치면 동시에 시작합니다.':'두 사람이 준비를 마치면 3초 뒤에 시작합니다.';
    }else if(status==='active'){
      title=fen?(game.goal==='mate'?'상대를 체크메이트하세요':'최선의 수를 두세요'):'곧 시작합니다';
      detail=`시간 제한 없이 ${puzzleTarget}문제를 먼저 풀면 승리합니다. 오답을 두면 ${PUZZLE_RETRY_SECONDS[game.difficulty]}초 뒤에 이어서 풉니다.`;
    }else if(finished){
      title=outcome==='win'?'승리했습니다':'패배했습니다';
      detail=puzzleResultDetail(game);
    }
    $('status-title').textContent=title;
    $('status').textContent=detail;
    $('status').hidden=!detail;
    if(finished)showFeedback();
    renderProgress(game.progress);
    renderExplanation();
    startCountdown();
    renderRetry();
    renderBoard();
  }

  function update(next){
    const roomChanged=game?.id!==next?.id;
    const opponentCompleted=next?.race?.opponent.solved>game?.race?.opponent.solved;
    const opponentAdvanced=!roomChanged&&game?.status==='active'&&next?.status==='active'&&
      (opponentCompleted||next.progress?.opponent>game.progress?.opponent);
    if(roomChanged){
      selected=null;boardKey='';reviewPly=null;reviewLine='answer';activeAction=null;startRefreshed=null;
      reviewIndex=0;explanations.clear();explainedPly=null;$('explanation-step').hidden=true;
      board.replaceChildren();showFeedback();
    }
    if(next?.status==='finished'&&(roomChanged||game?.status!=='finished')){
      reviewIndex=next.reviewIndex??0;
      const picker=$('review-select');
      picker.replaceChildren(...(next.reviewPuzzles??[]).map((_,i)=>new Option(`${i+1}번째 문제`,i)));
      picker.value=String(reviewIndex);
    }
    if(roomChanged||next?.status!=='active')clearOpponentCue();
    if(next?.status!=='active'||next.fen!==game?.fen||next.moves?.length!==game?.moves?.length){
      selected=null;
      if(promotion.open)promotion.close();
    }
    game=next;
    root.hidden=!game;
    if(!game){clearTimeout(countdownTimer);clearTimeout(retryTimer);return;}
    receivedAt=performance.now();
    render();
    if(opponentAdvanced)showOpponentCue(opponentCompleted);
  }

  function selectReview(line='answer'){
    const guide=reviewGuide();
    if(!guide)return;
    reviewLine=line;
    reviewPly=line==='continuation'?guide.moves.length:0;
    render();
  }

  function showSolution(){
    reviewIndex=game?.reviewIndex??0;
    $('review-select').value=String(reviewIndex);
    selectReview();
    $('next').focus({preventScroll:true});
  }

  async function submit(body){
    if(!game||activeAction)return;
    const request={};activeAction=request;
    selected=null;showFeedback();render();
    try{
      const feedback=await action(body);
      if(activeAction!==request||game.status==='finished')return;
      if(feedback==='illegal')showFeedback('이동할 수 없는 칸입니다.',true);
      if(feedback==='correct')showFeedback('정답입니다. 다음 수를 이어서 두세요.');
      if(feedback==='puzzle-complete')showFeedback('정답입니다. 다음 문제로 넘어갔습니다.');
    }catch(error){if(activeAction===request)showFeedback(error.message,true);}
    finally{if(activeAction===request){activeAction=null;render();}}
  }

  const submitMove=uci=>submit({type:'move',uci,ply:game.moves.length,round:game.race?.mine.round});

  function chooseSquare(square){
    if(!canPlay())return;
    const choices=selected?position.moves({square:selected,verbose:true}).filter(move=>move.to===square):[];
    if(!choices.length){
      selected=square!==selected&&position.get(square)?.color===position.turn()?square:null;
      paintSelection();
      return;
    }
    if(choices.length===1){void submitMove(choices[0].lan);return;}
    promotionMoves=choices;
    for(const button of promotion.querySelectorAll('[data-piece]')){
      const piece=button.dataset.piece;
      button.innerHTML=pieceSvg(piece,position.turn())+CHESS_PIECE_NAMES[piece];
    }
    promotion.showModal();
  }

  board.onclick=event=>{
    const square=event.target.closest('[data-square]');
    if(square)chooseSquare(square.dataset.square);
  };
  board.onfocusin=event=>{
    const square=event.target.closest('[data-square]');
    if(!square)return;
    const last=board.querySelector('[tabindex="0"]');
    if(last&&last!==square)last.tabIndex=-1;
    square.tabIndex=0;
  };
  board.onkeydown=event=>{
    const step=ARROWS[event.key];
    if(!step||!event.target.matches('[data-square]'))return;
    event.preventDefault();
    const squares=Array.from(board.children),from=squares.indexOf(event.target),to=from+step;
    if(Math.abs(step)===1&&Math.floor(from/8)!==Math.floor(to/8))return;
    squares[to]?.focus();
  };
  promotion.onclick=event=>{
    if(event.target.closest('#puzzle-promotion-close')){promotion.close();return;}
    const choice=event.target.closest('[data-piece]');
    const move=choice&&promotionMoves.find(move=>move.promotion===choice.dataset.piece);
    if(!move)return;
    promotion.close();
    if(canPlay())void submitMove(move.lan);
  };
  $('ready').onclick=()=>submit({type:'ready'});
  $('resign').onclick=()=>confirmResign(()=>submit({type:'resign'}));
  $('cancel').onclick=cancel;
  $('copy-link').onclick=()=>copy($('invite-link').value);
  $('rematch').onclick=event=>rematch(event.currentTarget);
  $('review').onclick=()=>{
    if(reviewPly===null)selectReview();
    else{reviewPly=null;reviewLine='answer';render();}
  };
  $('review-select').onchange=event=>{
    reviewIndex=Number(event.currentTarget.value);
    selectReview();
  };
  $('explanation-answer').onclick=()=>selectReview();
  $('explanation-continuation').onclick=()=>selectReview('continuation');
  $('explanation-counterline').onclick=()=>selectReview('alternative');
  $('prev').onclick=()=>{reviewPly=Math.max(0,reviewPly-1);render();};
  $('next').onclick=()=>{reviewPly=Math.min(displayedLine().length,reviewPly+1);render();};
  function resultExplanation(){
    const guide=reviewGuide(game?.reviewIndex??0);
    return guide?`${guide.first} · ${guide.summary}`:'';
  }
  return {update,showSolution,resultExplanation};
}
