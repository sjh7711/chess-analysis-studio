import { Chess, classifyMove, assessedMoveResult, illustrativeOffer, sacrificeCandidates, counterattacksSacrificeTaker, isRecapture, GRADING_BASIS, formatScore, gameAt, scoreValue, uciMove } from './chess-core.js';
import { AnalysisLine, PIECE_NAMES, cloneChess, materialBalance, moveText } from './study.js';
import { positionalPawnPurpose } from './positional-purpose.js';
import { isPassedPawn } from './endgame-evidence.js';
import { backRankMate, between, tacticalPatterns } from './tactical-patterns.js';
import { matingNet } from './review-context.js';

const side = color => color === 'w' ? '백' : '흑';
const object = type => PIECE_NAMES[type]+(type === 'n' ? '를' : '을');
export const moveTurn = move => `${side(move.color)}의 ${move.before.split(' ')[5]}번째 수`;
export const moveLabel = move => `${moveTurn(move)} · ${PIECE_NAMES[move.piece]} ${move.from}에서 ${move.to}로`;
const mateWinner = score => score?.type === 'mate' ? (scoreValue(score) > 0 ? 'w' : 'b') : null;
const assessedInsightResult=(before,after,move,context={})=>assessedMoveResult(before,after,move,
  context.game && Number.isInteger(context.index)?{moves:context.game.moves,moveIndex:context.index-1}:context);
const insightGradeContext=(context={})=>context.game && Number.isInteger(context.index)
  ?{...context,moves:context.game.moves,moveIndex:context.index-1}:context;

// Explanation searches are separate from game grading. Bind their cache to
// the original position, history and completed review, never a refined insight.
export function insightIdentity({game,index,before,after,insight},kind) {
  if (!['response','alternative','sacrifice'].includes(kind) || !Number.isInteger(index) || index<1 || !before || !after) return null;
  const move=game?.moves[index-1];
  if (!move) return null;
  try {
    const afterMove=kind!=='alternative',count=afterMove?index:index-1,fen=afterMove?move.after:move.before;
    if(gameAt(game,count).fen()!==fen)return null;
    const signature=result=>({score:result.score,depth:result.depth,bestmove:result.bestmove,configKey:result.configKey,
      pv:result.lines?.find(line=>line.pv?.[0]===result.bestmove)?.pv||[],moveReview:result.moveReview});
    return JSON.stringify({version:2,kind,index,fen,startFen:game.startFen,history:game.moves.slice(0,count).map(uciMove),
      move:{before:move.before,after:move.after,uci:uciMove(move)},before:signature(before),after:signature(after),
      primary:signature(assessedInsightResult(before,after,move,{game,index})),evidence:insight?.grade?.evidence?.branches[kind]});
  } catch { return null; }
}

function refinedContinuation(context,kind,result) {
  const identity=insightIdentity(context,kind),{before,after}=context,move=context.game?.moves[context.index-1];
  if(!identity || result?.explanationIdentity!==identity || result.multipvComplete!==true || !Number.isInteger(result.depth)
    || !Array.isArray(result.lines) || result.lines.length!==1 || !['cp','mate'].includes(result.score?.type)
    || !Number.isFinite(result.score.value) || result.score.type==='mate' && !['w','b'].includes(result.score.winner))return null;
  try { result=structuredClone(result); } catch { return null; }
  const primary=assessedInsightResult(before,after,move,context),proof=kind==='sacrifice'?illustrativeOffer(before,after,move):null;
  const evidence=context.insight?.grade?.evidence?.branches[kind];
  if(evidence?.exactMate)return null;
  const originalDepth=evidence?.depth??(kind==='sacrifice'?proof?.branch.depth:kind==='alternative'?before.depth:Math.max(0,primary.depth-1));
  if(!Number.isInteger(originalDepth) || result.depth<=originalDepth)return null;
  const candidate=result.lines[0],sameScore=(a,b)=>a?.type===b?.type && a.value===b.value && (a.winner||null)===(b.winner||null);
  if(candidate.multipv!==1 || candidate.depth!==result.depth || !sameScore(candidate.score,result.score)
    || !Array.isArray(candidate.pv) || !candidate.pv.length || candidate.pv[0]!==result.bestmove)return null;
  const line=continuation(gameAt(context.game,kind==='alternative'?context.index-1:context.index),result);
  if(line.pv.length!==candidate.pv.length)return null;
  if(evidence && !evidence.pv.slice(0,evidence.end).every((step,index)=>line.pv[index]===step))return null;
  if(kind==='sacrifice') {
    if(!proof)return null;
    const offers=sacrificeCandidates(move),captures=[...new Set(offers.flatMap(offer=>offer.captures))].sort();
    const restricted=[...new Set(result.searchGoal?.restrictedMoves||[])].sort();
    if(captures.length!==restricted.length || captures.some((capture,index)=>capture!==restricted[index]))return null;
    const offer=offers.find(offer=>offer.captures.includes(result.bestmove));
    if(!offer)return null;
    const source=sacrificeLine(move,before,after,{offer,branch:{...candidate,capture:result.bestmove}},result,line,null,context);
    return source?{...keepEvidenceFocus(source,evidence,context.insight.grade),binding:identity,result:{...result,conditional:true,bestResponse:false}}:null;
  }
  const restricted=result.searchGoal?.restrictedMoves||[];
  if(restricted.length && (kind!=='alternative' || !evidence || restricted.length!==1 || restricted[0]!==evidence.pv[0]))return null;
  const source=focusContinuation(move,line,kind==='alternative',MAX_INSIGHT_PLIES,{...context,reviewGrade:context.insight?.grade});
  if(kind==='alternative')criticalAlternative(move,source,context.insight?.grade);
  return {...keepEvidenceFocus(source,evidence,context.insight?.grade),binding:identity,result:{...result}};
}

export function refineInsight(context,kind,result) {
  if(!context.insight)return null;
  const source=refinedContinuation(context,kind,result);
  if(!source)return null;
  const {insight,before,after}=context,move=context.game.moves[context.index-1];
  const verdict=insight.grade.evidence?.reason;
  if(kind==='sacrifice') {
    const sacrificeFact=sacrificeExplanation(move,source);
    return {...insight,sacrifice:source,sacrificeFact,summary:verdict||sacrificeFact||insight.purposeFact||insight.summary};
  }
  if(kind==='alternative') {
    const details=insight.kind==='mistake'?mistakeDetails(move,before,assessedInsightResult(before,after,move,context),insight.grade,insight.response,source):null;
    const alternativeFact=alternativeExplanation(move,source,details?.alternativeFact,insight.kind==='move');
    return {...insight,alternative:source,alternativeFact,summary:verdict||(details?details.summary
      :goodMoveSummary(move,insight.purposeFact,insight.response,insight.sacrificeFact,insight.riskFact,insight.grade,source))};
  }
  const draw=insight.kind==='move' && drawnReply(source);
  if(draw)return {...insight,response:source,responseFact:draw,riskFact:'',materialFact:'',
    summary:verdict||[insight.purposeFact,draw].filter(Boolean).join(' ')};
  const consequence=source.consequence;
  const details=insight.kind==='mistake'?mistakeDetails(move,before,assessedInsightResult(before,after,move,context),insight.grade,source,insight.alternative):null;
  const mate=verifiedMate(source),mateFact=verifiedMateFact(source,move.color),opponentMate=mate&&mate.winner!==move.color;
  const openedRisk=insight.kind==='move'&&!insight.sacrificeFact?nearMaterialRisk(move,source):'';
  const responseFact=details?.responseFact||(opponentMate?mateFact:source.offer&&source.focus.payoff?sacrificeExplanation(move,source):mateFact||source.focus.initiative||openedRisk||source.focus.replyTrade?.text||source.focus.plan||firstMoveFact(source));
  const purposeFact=insight.kind==='mistake'?insight.purposeFact:endingMovePurpose(move,insight.grade)||basicMoveComment(move,{...context,continuation:source});
  const summary=verdict||details?.summary||goodMoveSummary(move,purposeFact,source,insight.sacrificeFact,openedRisk,insight.grade,insight.alternative);
  return {...insight,response:source,responseFact,summary,purposeFact,riskFact:details?.riskFact||(opponentMate?mateFact:openedRisk||(source.score.type!=='mate' && consequence?.distant?distantRisk(consequence):'')),
    materialFact:source.score.type!=='mate'?nearMaterialNote(source):''};
}

// Both branches stay anchored to the reviewed move, even when switching during playback.
export function createInsightLine(context, kind, scope='core') {
  const {game,index,insight,before,after}=context;
  if (!insight || !['response','alternative','sacrifice'].includes(kind) || !['core','full'].includes(scope)) return null;
  const move=game.moves[index-1];
  if (!move) return null;
  const response = kind === 'response', sacrifice=kind==='sacrifice', afterMove=response||sacrifice;
  // Revalidate the current identity instead of trusting an old explanation
  // object after a new analysis or game has replaced its source result.
  const selected=sacrifice?insight.sacrifice:response?insight.response:insight.alternative;
  const source = selected?.binding ? refinedContinuation(context,kind,selected.result)
    : sacrifice ? sacrificeContinuation(move,before,after,context,insight.grade) : selected;
  if (!source?.focus || !source.pv?.length) return null;
  const result = source.materialProof || source.exactMate ? null : source.result || (response ? assessedInsightResult(before,after,move,context) : before);
  const count=scope==='core' ? source.focus.length : source.pv.length;
  const line = new AnalysisLine(gameAt(game,afterMove ? index : index-1),source.pv.slice(0,count),result);
  if (!line.steps.length) return null;
  if(source.exactMate)line.exactMate=true;
  for (const [stepIndex,step] of line.steps.entries()) step.explanation=exampleStepComment(step,{previousMove:line.steps[stepIndex-1]||line.prefixMoves.at(-1),
    continuation:{...source,moves:source.moves.slice(stepIndex+1)}});
  line.kind = 'pv';
  line.sourceScore = source.score;
  line.sourceDepth = result?.depth;
  line.title = sacrifice ? `상대가 희생을 받아들이면 · ${scope==='core'?'핵심 예시':'전체 예시 수순'}`
    : `${response ? '실전 수 이후 응수' : '실전 수 대신 대안'} · ${scope==='core'?'핵심 장면':'전체 예상 수순'}`;
  line.reviewIndex = index;
  line.reviewKind = kind;
  line.reviewScope = scope;
  line.fullLength = source.pv.length;
  line.focusNote = source.focus.note;
  line.focusLength = source.focus.length;
  line.focusResult = resultAtFocus(source);
  line.startLabel = `${moveTurn(move)} ${afterMove ? '이후' : '직전'} · ${line.base.turn() === 'w' ? '백' : '흑'} 차례${sacrifice?' · 희생 수락을 가정한 예시':''}`;
  if (sacrifice) { line.conditional=true;line.bestResponse=false; }
  return line;
}

function resultAtFocus(line) {
  const {focus}=line;
  if(focus.evidenceNote)return focus.evidenceNote;
  if(focus.incomplete)return focus.note;
  if(focus.payoff?.end===focus.length) {
    if(focus.payoff.kind==='mate')return mateFact(line.moves[focus.payoff.index]);
    return focus.payoff.gain>0?`교환 후 기물 점수 ${focus.payoff.gain}점의 이득을 얻는 예시입니다.`:'내준 기물의 점수를 이어지는 교환에서 회복하는 예시입니다.';
  }
  if(focus.replyTrade?.end===focus.length)return focus.replyTrade.result;
  if(focus.counterplay?.end===focus.length)return focus.counterplay.result;
  if(focus.pawnPin?.end===focus.length)return focus.pawnPin.result;
  return focus.note;
}

// Only describe a legal continuation belonging to the engine's chosen move.
// Partial/corrupt cached PVs must never produce invented moves or tactics.
function continuation(position, result) {
  const chess = typeof position==='string'?new Chess(position):cloneChess(position), moves = [];
  const candidate = result?.lines?.find(line => line.pv?.[0] === result.bestmove);
  const pv = candidate?.pv || (result?.bestmove ? [result.bestmove] : []);
  let invalid=false;
  for (const uci of chess.isGameOver()&&!result?.drawClaim?[]:pv) {
    try { moves.push(chess.move(uci)); } catch { invalid=true;break; }
    if (chess.isGameOver()) break;
  }
  return { moves, pv:moves.map(uciMove), final:chess, score:result?.score, drawClaim:Boolean(result?.drawClaim),
    invalid, complete:!invalid && moves.length===pv.length };
}

function insightPosition(move,afterMove,context={}) {
  const expected=afterMove?move.after:move.before;
  try {
    if(context.game && Number.isInteger(context.index)) {
      const chess=gameAt(context.game,context.index-(afterMove?0:1));
      if(chess.fen()===expected)return chess;
    }
    if(Array.isArray(context.moves) && Number.isInteger(context.moveIndex) && context.moveIndex>=0) {
      const chess=new Chess(context.moves[0]?.before||move.before),count=context.moveIndex+(afterMove?1:0);
      for(const step of context.moves.slice(0,count))chess.move(uciMove(step));
      if(chess.fen()===expected)return chess;
    }
  } catch { /* A missing or unrelated history cannot replace the move's board. */ }
  return new Chess(expected);
}

function sacrificeContinuation(move,before,after,context={},grade) {
  const evidence=illustrativeOffer(before,after,move);
  if (!evidence) return null;
  const branch=grade?.evidence?.branches.sacrifice;
  if (evidence.kind && (!branch || grade.evidence.kind!==evidence.kind || branch.end!==evidence.end
    || branch.pv.length<branch.end || Boolean(branch.materialProof)!==Boolean(evidence.branch.materialProof)))return null;
  if (branch && (branch.depth!==evidence.branch.depth || formatScore(branch.score)!==formatScore(evidence.branch.score)
    || !branch.pv.every((step,index)=>step===evidence.branch.pv[index]))) return null;
  const source=branch?{...evidence,branch:{...evidence.branch,pv:branch.pv}}:evidence;
  const line=sacrificeLine(move,before,after,source,null,null,insightPosition(move,true,context),context);
  if (line && branch?.materialProof) {
    line.materialProof=true;
    line.focus.note=evidence.kind==='acceptance-forces-mate'?'기물을 잡는 경우에 한해 강제 체크메이트를 확인했습니다.'
      :evidence.kind==='promotion-after-checks'?'승격 위협 뒤의 합법 응수를 모두 확인했습니다. 그중 한 수순을 보여줍니다.'
      :'체크 뒤 가능한 모든 응수에서 기물 이득을 확인했습니다. 그중 한 수순을 보여줍니다.';
  }
  return line&&keepEvidenceFocus(line,branch,grade);
}

function sacrificeLine(move,before,after,evidence,refinedResult=null,preparedLine=null,basePosition=null,context={}) {
  const {offer,branch}=evidence;
  const primary=assessedInsightResult(before,after,move,context);
  if(branch.capture===primary.bestmove)return null;
  const result=refinedResult||{...primary,score:branch.score,depth:branch.depth,
    bestmove:branch.capture,lines:[{...branch,multipv:1}],conditional:true,bestResponse:false};
  const line=preparedLine||continuation(basePosition||move.after,result),capture=line.moves[0];
  if (line.moves.length!==branch.pv.length || line.moves.length<2 || !capture?.captured
    || capture.color===move.color || capturedSquare(capture)!==offer.square || capture.captured!==offer.piece) return null;
  // A small pawn capture is not the payoff for offering a rook. Stop early
  // only at mate or a settled exchange recovering the pre-sacrifice balance.
  const payoff=compensationPayoff(move,line);
  let length=payoff ? payoff.end : Math.min(line.moves.length,NEAR_CONSEQUENCE_PLIES);
  if(!payoff && length) {
    const tail=exchangeEnd(line,length-1);
    if(!tail.incomplete && tail.end<=MAX_INSIGHT_PLIES)length=tail.end;
  }
  const last=line.moves[length-1],position=new Chess(last.after);
  const incomplete=position.isCheck() || !!last.captured && position.moves({verbose:true}).some(reply=>reply.captured && capturedSquare(reply)===last.to);
  line.focus={length,incomplete,payoff,note:'상대가 이 포획을 선택한 경우의 예시이며, 다른 응수를 선택할 수도 있습니다.'};
  line.result=result;line.offer={...offer};line.conditional=true;line.bestResponse=false;
  return line;
}

function exampleStepComment(move,context={}) {
  const action=concreteMoveText(move),purpose=basicMoveComment(move,context);
  // The route is shown by the moving piece and the move label already. Keep
  // one useful purpose instead of repeating the same capture/check twice.
  return purpose!==moveText(move) && !/에서 .*로 옮깁니다\.$/.test(purpose) ? purpose : action;
}

function captureHasMultipleOrigins(move) {
  if(!move.captured || move.flags.includes('e'))return false;
  try {
    const candidates=new Chess(move.before).moves({verbose:true}).filter(candidate=>candidate.piece===move.piece
      && candidate.to===move.to && candidate.captured===move.captured && (candidate.promotion||null)===(move.promotion||null));
    return candidates.length>1;
  } catch { /* Do not infer origins from a malformed move record. */ }
  return false;
}

function concreteMoveText(move,form='statement') {
  const checkers=move.san.endsWith('#')?mateCheckers(move):[];
  const separateMate=move.san.endsWith('#') && !(checkers.length===1 && checkers[0].square===move.to && checkers[0].type===move.piece);
  let text=moveText(separateMate?{...move,san:move.san.slice(0,-1)}:move,form);
  if(move.promotion)text=text.replace('승격해 상대 왕을','승격하며 상대 왕을');
  if(captureHasMultipleOrigins(move)) {
    const subject=`${side(move.color)} ${PIECE_NAMES[move.piece]}${move.piece==='n'?'가':'이'} `;
    text=text.replace(subject,`${subject}${move.from}에서 `);
  }
  if(separateMate)text+=` ${mateFact(move).replace('체크메이트합니다.',form==='possible'?'체크메이트할 수 있습니다.':form==='alternative'?'체크메이트했어야 합니다.':'체크메이트합니다.')}`;
  return text;
}

function checkSetup(step) {
  const position=new Chess(step.after),king=pieces(position).find(piece=>piece.type==='k' && piece.color!==step.color);
  const checker=king && position.attackers(king.square,step.color).map(square=>({square,...position.get(square)}))[0];
  return checker ? `${checker.square}의 ${PIECE_NAMES[checker.type]}${checker.type==='n'?'로':'으로'} 체크한 뒤, ` : '체크한 뒤, ';
}

function mateCheckers(step) {
  const position=new Chess(step.after);
  if(!position.isCheckmate())return [];
  const king=pieces(position).find(piece=>piece.type==='k' && piece.color!==step.color);
  return king?position.attackers(king.square,step.color).map(square=>({square,...position.get(square)})):[];
}

// Explain the actual mating net on the final board. Occupied flight squares
// and a defended checking piece are different reasons a king cannot escape.
function matePattern(move) {
  const board=new Chess(move.after);
  if(!board.isCheckmate())return '';
  const king=pieces(board).find(p=>p.type==='k' && p.color!==move.color);
  const checkers=board.attackers(king.square,move.color);
  if(checkers.length!==1)return matingNet(move);
  const square=checkers[0],checker=board.get(square);
  const file=king.square.charCodeAt(0),rank=Number(king.square[1]),neighbours=[];
  for(let i=file-1;i<=file+1;i++)for(let j=rank-1;j<=rank+1;j++) {
    const target=String.fromCharCode(i)+j;
    if(target!==king.square && /^[a-h][1-8]$/.test(target))neighbours.push(target);
  }
  const blocked=target=>board.get(target)?.color===king.color;
  if(checker.type==='n' && neighbours.every(blocked))return `${king.square}의 왕이 자기 기물에 둘러싸여 나이트 체크를 피할 칸이 없습니다.`;
  if(['q','r'].includes(checker.type) && [1,8].includes(rank) && square[1]===king.square[1]) {
    const exits=neighbours.filter(target=>target[1]!==king.square[1]);
    if(backRankMate(board))return matingNet(move);
    const barrier=pieces(board).find(p=>p.color===move.color && p.square!==square && ['q','r'].includes(p.type)
      && p.square[1]===exits[0][1] && exits.every(target=>blocked(target) || board.attackers(target,move.color).includes(p.square)));
    if(barrier)return `${barrier.square}의 ${PIECE_NAMES[barrier.type]}이 앞줄을 막아 왕이 물러설 수 없습니다.`;
  }
  const support=neighbours.includes(square) && board.attackers(square,move.color)[0];
  if(!support)return matingNet(move);
  const type=board.get(support).type;
  return `${support}의 ${PIECE_NAMES[type]}${type==='n'?'가':'이'} ${square} 칸을 지켜 왕으로 ${object(checker.type)} 잡을 수 없습니다.`;
}

function mateFact(step) {
  const checkers=mateCheckers(step);
  if(checkers.length===1) {
    const checker=checkers[0];
    return `${PIECE_NAMES[checker.type]}${checker.type==='n'?'가':'이'} ${checker.square}에서 체크메이트합니다.`;
  }
  return '상대 왕을 체크메이트합니다.';
}

function concreteStepFact(step) {
  const purpose=exampleStepComment(step);
  if(!step.captured && !step.promotion && !/[+#]$/.test(step.san) && !purpose.includes(step.to)) {
    return `${side(step.color)} ${PIECE_NAMES[step.piece]}${step.piece==='n'?'를':'을'} ${step.to}에 놓습니다. ${purpose}`;
  }
  return purpose;
}

// When a sound sacrifice does not immediately recover the material, show
// what the mover actually obtains in the selected defensive line.
function sacrificeInitiative(move,line,offer) {
  const [capture,next,retake,follow]=line.moves;
  if(!line.complete || line.invalid || !next || line.score?.type!=='cp' || scoreValue(line.score,move.color)<0
    || capturedSquare(capture)!==offer.square || capture.captured!==offer.piece)return null;
  const check=move.san.endsWith('+')?'상대 왕을 체크합니다. ':new Chess(move.before).isCheck()?`${checkEvasion(move,new Chess(move.before),new Chess(move.after))} `:'';
  const lead=check+`상대가 ${capture.piece==='k'?'왕':PIECE_NAMES[capture.piece]}${capture.piece==='n'?'로':'으로'} ${offer.square}의 ${object(offer.piece)} 잡으면`;
  if(next.piece==='p' && !next.captured && !next.promotion && !next.san.endsWith('+')) {
    const targets=attackedBy(new Chess(next.after),next.to,move.color).filter(t=>['n','b','r','q'].includes(t.type));
    if(targets.length===2) {
      const [a,b]=targets;
      return {end:2,text:`${lead} ${next.san}로 폰을 밀어 ${a.square}의 ${PIECE_NAMES[a.type]}${a.type==='n'?'와':'과'} ${b.square}의 ${object(b.type)} 동시에 공격하는 포크를 겁니다.`};
    }
  }
  let checks=0;
  while(checks<3 && line.moves[2*checks+1]?.san.endsWith('+') && line.moves[2*checks+2]?.piece==='k')checks++;
  if(checks>=2) {
    const route=line.moves.slice(1,checks*2+1);
    const squares=route.filter(m=>m.color===move.color).map(m=>m.to).join('·');
    return {end:route.length+1,text:`${lead} ${squares}에서 연달아 체크할 수 있습니다. 이 수순에서 상대 왕은 ${route.at(-1).to}까지 밀려납니다.`};
  }
  if(next.piece==='p' && !next.captured && !next.promotion && positionalPawnPurpose(next).startsWith('통과 폰')
    && ['q','r'].includes(move.piece) && move.to[0]===next.to[0]
    && (Number(next.to[1])-Number(move.to[1]))*(move.color==='w'?1:-1)>0) {
    const board=new Chess(next.after);
    if(board.attackers(next.to,move.color).includes(move.to) && canSupport(board,move.to,next.to,move.color))
      return {end:2,text:`${lead} ${positionalPawnPurpose(next)} ${move.to}의 ${PIECE_NAMES[move.piece]}이 이 폰을 뒤에서 지킵니다.`};
  }
  if(next.from===move.to && next.captured && VALUES[next.captured]>=3 && next.to!==capture.to
    && legalCaptures(new Chess(move.after),move.color).some(m=>uciMove(m)===uciMove(next))) {
    return {end:2,text:`${move.to}에서 ${next.to}의 ${object(next.captured)} 공격합니다. ${lead} ${next.san}로 그 ${object(next.captured)} 잡을 수 있습니다.`};
  }
  if(capture.piece==='q' && next.piece==='q' && isReplyCapture(capture,next) && isReplyCapture(next,retake)
    && follow?.captured && follow.piece!=='k') {
    const after=new Chess(follow.after);
    const shared=attackedBy(after,follow.to,move.color).find(target=>target.type!=='k' && legalCaptures(after,move.color)
      .some(m=>m.from!==follow.to && capturedSquare(m)===target.square));
    if(shared) {
      const partner=legalCaptures(after,move.color).find(m=>m.from!==follow.to && capturedSquare(m)===shared.square);
      return {end:4,text:`${lead} ${capture.to}에서 퀸을 교환할 수 있습니다. 이어서 ${follow.san}로 ${object(follow.captured)} 잡으면 ${partner.from}의 ${PIECE_NAMES[partner.piece]}${partner.piece==='n'?'와':'과'} ${follow.to}의 ${PIECE_NAMES[follow.piece]}${follow.piece==='n'?'가':'이'} ${shared.square}의 ${object(shared.type)} 함께 노립니다.`};
    }
  }
  if(next.captured || !legalCaptures(new Chess(next.after),move.color).some(m=>m.from===next.to && m.to===capture.to))return null;
  const recovery=line.moves.slice(2,NEAR_CONSEQUENCE_PLIES).find(m=>m.from===next.to && m.to===capture.to && m.captured===capture.piece);
  if(!recovery || line.moves.slice(2,line.moves.indexOf(recovery)).some(m=>[capture.to,next.to].includes(m.from) || [capture.to,next.to].includes(m.to)))return null;
  return {end:line.moves.indexOf(recovery)+1,text:`${lead} ${next.san}로 ${capture.to}의 ${object(capture.piece)} 겨냥합니다. 이 예시에서는 ${recovery.san}로 그 ${object(capture.piece)} 잡아 손해를 줄입니다.`};
}

function sacrificeExplanation(move,line) {
  const capture=line.moves[0],offer=line.offer;
  if(!capture?.captured || !offer)return '';
  if(line.materialProof)return line.moves.map(step=>step.san).join(' ')+' 순으로 진행할 수 있습니다.';
  const value=scoreValue(line.score,move.color),mate=mateWinner(line.score),payoff=line.focus.payoff;
  const acceptance=`상대가 ${offer.square}의 ${PIECE_NAMES[offer.piece]}${offer.piece==='n'?'를':'을'} ${captureHasMultipleOrigins(capture)?`${capture.from}의 `:''}${PIECE_NAMES[capture.piece]}${capture.piece==='n'?'로':'으로'} 잡으면, `;
  const checking=line.moves.slice(1,Math.min(line.focus.length,NEAR_CONSEQUENCE_PLIES)).filter(step=>step.color===move.color && /[+#]$/.test(step.san));
  let scene;
  if(payoff) {
    const finish=line.moves[payoff.index],distant=payoff.index+1>NEAR_CONSEQUENCE_PLIES;
    const recapture=line.moves[payoff.index+1],follow=line.moves[payoff.index+2];
    if(payoff.index===1 && payoff.end>=4 && line.focus.length>=4 && isReplyCapture(finish,recapture)
      && follow?.captured && !follow.promotion && follow.to!==finish.to && VALUES[follow.captured]>=3) {
      return `${acceptance}${finish.san}로 ${object(finish.captured)} 잡습니다. 이어서 ${recapture.san}로 상대가 되잡아도 ${follow.san}로 ${follow.to}의 ${object(follow.captured)} 잡을 수 있습니다.`;
    }
    const beforeCapture=new Chess(capture.before),afterCapture=new Chess(capture.after);
    const deflection=finish.captured && finish.to!==capture.to && legalGuard(beforeCapture,capturedSquare(finish),capture.from,capture.color)
      && !legalGuard(afterCapture,capturedSquare(finish),capture.to,capture.color);
    const firstOwn=line.moves[1],quietPurpose=firstOwn?basicMoveComment(firstOwn):'';
    const openedCheck=firstOwn!==finish?openedBySacrificeCapture(capture,firstOwn):'';
    const route=checking.find(step=>(!openedCheck||step!==firstOwn) && line.moves.indexOf(step)<payoff.index);
    const quietSetup=firstOwn && firstOwn.color===move.color && !firstOwn.captured && !firstOwn.promotion && !/[+#]$/.test(firstOwn.san) && firstOwn!==finish
      && !/에서 .*로 옮깁니다\.$/.test(quietPurpose)?`${concreteStepFact(firstOwn)} `:'';
    const setup=openedCheck || (deflection ? `${capturedSquare(finish)}의 ${PIECE_NAMES[finish.captured]}${finish.captured==='n'?'를':'을'} 지키던 ${PIECE_NAMES[capture.piece]}${capture.piece==='n'?'가':'이'} 자리를 떠납니다. ` : quietSetup);
    const timing=distant?`${route?checkSetup(route):''}이어지는 긴 예상 수순에서는 `:setup?'그 틈에 ':route?checkSetup(route):'';
    const result=payoff.kind==='mate' ? mateFact(finish)
      : concreteMoveText(finish);
    scene=acceptance+setup+timing+result;
  } else {
    const first=line.moves.find((step,index)=>index>0 && index<NEAR_CONSEQUENCE_PLIES && step.color===move.color);
    const fact=first ? concreteStepFact(first) : '뒤의 응수가 부족해 내준 기물에 대한 보상은 아직 확인되지 않았습니다.';
    scene=acceptance+fact;
  }
  // The board proves a played example, not that the opponent must accept or
  // that an engine score is material compensation. Keep those claims apart.
  if(value<0 && line.conditional===true)return `${scene} 다만 이 응수 뒤의 평가는 ${formatScore(line.score,move.color)} (${side(move.color)} 기준)로 ${value<=-100?'불리하며':'조금 불리하며'}, 이 교환만으로 좋은 수라고 볼 수는 없습니다.`;
  if(!payoff && mate)return `${scene} 이 응수에는 ${side(mate)}이 ${Math.abs(line.score.value)}수 안에 체크메이트할 것으로 분석됩니다. 핵심 장면 뒤에도 이어지는 예상 수순입니다.`;
  if(!payoff)return `${scene} 내준 기물을 모두 되찾는 결과는 이 장면에서 아직 확인되지 않습니다.`;
  return offer.square!==move.to && offer.existingLoss>0 && counterattacksSacrificeTaker(move,line.pv)
    ? `${sanNumber(move)}로 ${capture.from}의 퀸을 공격합니다. ${scene}` : scene;
}

function openedBySacrificeCapture(capture,reply) {
  if(!reply?.san.endsWith('+') || !['b','r','q'].includes(reply.piece))return '';
  const position=new Chess(reply.after);
  const king=position.findPiece({type:'k',color:capture.color})[0];
  if(!king || !between(reply.to,king,capture.from) || !position.attackers(king,reply.color).includes(reply.to))return '';
  return `${capture.from} 칸이 비어 ${concreteMoveText(reply)} `;
}

// When the next sentence explains who gives check, the lead-in only
// needs to describe the move. A discovered check comes from another piece.
function motifAction(move,motif,form) {
  const separate=motif && move.san.endsWith('+');
  return concreteMoveText(separate?{...move,san:move.san.slice(0,-1)}:move,form);
}

function firstMoveFact(line) {
  const move = line.moves[0];
  if (!move) return '';
  const action=`바로 다음 수에 ${concreteMoveText(move,'possible')}`;
  if(move.promotion || move.san.endsWith('#'))return action;
  const after = new Chess(move.after);
  const targets = attackedBy(after,move.to,move.color).filter(piece=>!['p','k'].includes(piece.type)).sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  const motif=attackMotif(move,after,targets,tacticalPatterns(move),{...line,moves:line.moves.slice(1)});
  if(motif)return `바로 다음 수에 ${motifAction(move,motif,'possible')} ${motif.text}`;
  if(move.captured || move.san.endsWith('+'))return action;
  if (targets.length) return `${action} 이 수는 ${targets.map(piece => `${piece.square}의 ${side(piece.color)} ${PIECE_NAMES[piece.type]}`).join('·')}${targets.at(-1).type === 'n' ? '를' : '을'} 공격합니다.`;
  return action;
}

function recommendedMove(line,optional=false) {
  const move = line.moves[0];
  if (!move) return '';
  return optional ? `다른 후보로는 ${concreteMoveText(move,'possible')}`
    : `대신 ${concreteMoveText(move,'alternative')}`;
}

// Six individual moves (three pairs) is a presentation boundary, never a
// mistake-grading rule or a claim that the continuation is forced.
export const NEAR_CONSEQUENCE_PLIES=6;
export const MAX_INSIGHT_PLIES=12;

function exchangeEnd(line,index) {
  let end=index+1;
  // Show recaptures, intervening captures and check replies before stopping.
  while(end<line.moves.length && (line.moves[end-1].san.endsWith('+')
    || line.moves[end-1].captured && (line.moves[end].captured || line.moves[end].san.endsWith('+'))
    || line.moves[end].captured && earlierCapturer(line,end,line.moves[end]))) end++;
  const last=line.moves[end-1];
  if(!last)return {end:0,incomplete:false};
  const position=new Chess(last.after);
  const incomplete=end===line.moves.length && !position.isGameOver() && (line.invalid || position.isCheck()
    || position.moves({verbose:true}).some(reply=>reply.captured
      && (last.captured && capturedSquare(reply)===last.to || earlierCapturer(line,end,reply))));
  return {end,incomplete};
}

const isReplyCapture = (capture,reply) => !!capture?.captured && !!reply?.captured
  && capture.color!==reply.color && (capture.promotion||capture.piece)===reply.captured
  && capturedSquare(reply)===capture.to;
const sanNumber = move => `${move.before.split(' ')[5]}${move.color==='w'?'.':'...'}${move.san}`;
const sanSequence = moves => moves.map((move,index)=>index && move.color==='b' ? move.san : sanNumber(move)).join(' ');

// Explain the result of a legal exchange in the selected example. A king
// recapture is important in the opening even when the material stays level.
function replyExchange(line,played) {
  if(!line.complete || line.invalid)return null;
  // The exchange can straddle the selected move. Count only the replies
  // after the board anchor so the lightbulb stops at the king recapture.
  const [reply,take,retake]=line.moves;
  if(isReplyCapture(played,reply)) {
    const direct=played.piece==='q' && played.captured==='q';
    const queen=direct?played:take,answer=direct?reply:retake;
    if(queen?.piece==='q' && queen.captured==='q' && isReplyCapture(queen,answer)) {
      const rights=new Chess(answer.before).getCastlingRights(answer.color);
      const lossOfCastling=answer.piece==='k' && (rights.k || rights.q);
      const result=lossOfCastling?`퀸이 교환되고 ${side(answer.color)}은 캐슬링 권리를 잃습니다.`:'양쪽 퀸이 교환됩니다.';
      const end=direct?1:3;
      const lead=direct?'':`${capturedSquare(reply)}에서 교환한 뒤 ${queen.to}에서 퀸까지 교환할 수 있습니다. `;
      const text=lead+`${side(answer.color)}이 ${answer.piece==='k'?'왕':PIECE_NAMES[answer.piece]}${answer.piece==='n'?'로':'으로'} ${answer.to}의 퀸을 되잡으면 ${lossOfCastling?'캐슬링 권리를 잃습니다.':result}`;
      return {end,direct,lossOfCastling,result,text};
    }
  }
  if(!isReplyCapture(reply,take))return null;
  const {end,incomplete}=exchangeEnd(line,0);
  if(incomplete || end>NEAR_CONSEQUENCE_PLIES)return null;
  const sequence=line.moves.slice(0,end);
  const queens=sequence.findIndex((move,index)=>move.piece==='q' && move.captured==='q' && isReplyCapture(move,sequence[index+1]));
  if(queens>=0) {
    const recapture=sequence[queens+1],rights=new Chess(recapture.before).getCastlingRights(recapture.color);
    const lostCastling=recapture.piece==='k' && (rights.k || rights.q);
    const result=lostCastling?`퀸이 교환되고 ${side(recapture.color)}은 캐슬링 권리를 잃습니다.`:'양쪽 퀸이 교환됩니다.';
    return {end,lossOfCastling:lostCastling,text:`${sanSequence(sequence)}로 이어지면 ${result}`,result};
  }
  const [first,second]=sequence;
  if(end!==2 || first.promotion || second.promotion || first.captured!=='p' || second.captured!=='p'
    || first.flags.includes('e') || second.flags.includes('e'))return null;
  return {end,lossOfCastling:false,text:`${sanSequence(sequence)}로 이어지면 ${capturedSquare(second)}에서 양쪽 폰이 교환됩니다.`,
    result:`${capturedSquare(second)}에서 양쪽 폰이 교환됩니다.`};
}

// Compare two legal responses to the same pawn attack, then show the next
// purposeful move in the engine's example when it has one.
function pawnCounterplay(move,line) {
  const [first,reply,follow]=line.moves;
  if(!line.complete || line.invalid || first?.piece!=='p' || first.captured!=='p'
    || first.flags.includes('e') || uciMove(first)===uciMove(move))return null;
  const threat=legalCaptures(new Chess(move.after),move.color==='w'?'b':'w')
    .some(capture=>capture.piece==='p' && capture.from===first.to && capture.to===first.from && capture.captured==='p');
  if(!threat)return null;
  const purpose=`${sanNumber(first)}는 ${first.from} 폰을 공격하던 ${first.to} 폰을 먼저 잡습니다.`;
  const captureOnly={end:1,text:purpose,result:`${first.to}의 공격 폰을 제거합니다.`};
  if(!follow)return captureOnly;
  const recapture=line.moves[3];
  if(reply.piece==='p' && !reply.captured && !reply.promotion && follow.from===first.to && follow.to===reply.to
    && follow.piece==='p' && follow.captured==='p' && !follow.promotion && isReplyCapture(follow,recapture)) {
    const {end,incomplete}=exchangeEnd(line,3);
    if(!incomplete && end===4) {
      const development=recapture.piece==='n' && recapture.from[1]===(recapture.color==='w'?'1':'8');
      const result=`${side(first.color)}이 이 교환에서 폰 하나를 얻${development?`고 ${side(recapture.color)}은 나이트를 ${recapture.to}로 전개합니다.`:'습니다.'}`;
      return {end,text:`${purpose} ${sanSequence(line.moves.slice(1,end))}로 이어지는 예시에서는 ${result}`,result};
    }
  }
  const followPosition=new Chess(follow.after);
  const centralPawn=follow.piece==='p' && !follow.captured && /^[de][45]$/.test(follow.to);
  const development=!follow.captured && ['n','b'].includes(follow.piece) && follow.from[1]===(follow.color==='w'?'1':'8');
  const queenTempo=reply.piece==='q' && isReplyCapture(first,reply) && development
    && attackedBy(followPosition,follow.to,follow.color).some(piece=>piece.square===reply.to && piece.type==='q');
  if(!queenTempo && !centralPawn)return captureOnly;
  const {end,incomplete}=exchangeEnd(line,2);
  if(incomplete || end>NEAR_CONSEQUENCE_PLIES)return captureOnly;
  let result=queenTempo?`${object(follow.piece)} 전개하며 ${reply.to}의 퀸을 공격합니다.`
    :`${side(follow.color)}이 ${follow.to}에 폰을 세워 중앙을 차지합니다.`;
  if(end>3) {
    const retake=line.moves[3];
    if(end!==4 || !centralPawn || !isReplyCapture(first,retake))return captureOnly;
    const rights=new Chess(retake.after).getCastlingRights(follow.color);
    const assets=`${follow.to}의 중앙 폰${rights.k || rights.q?'과 캐슬링 권리를':'을'}`;
    result=`${side(retake.color)}이 ${retake.to} 폰을 되잡은 뒤, ${side(follow.color)}은 ${assets} 유지합니다.`;
  }
  return {end,text:`${purpose} ${sanSequence(line.moves.slice(1,end))}로 이어지는 예시에서는 ${result}`,result};
}

function kingFilePawnPin(position,pawnSquare,color) {
  const king=position.findPiece({type:'k',color})[0];
  const pawn=position.get(pawnSquare);
  if(king?.[0]!==pawnSquare[0] || pawn?.type!=='p' || pawn.color!==color)return null;
  const opponent=color==='w'?'b':'w';
  const square=position.attackers(pawnSquare,opponent).find(square=>square[0]===pawnSquare[0]
    && ['q','r'].includes(position.get(square)?.type));
  if(!square)return null;
  const type=position.get(square).type;
  position.remove(pawnSquare);
  return position.attackers(king,opponent).includes(square)?{square,type}:null;
}

function pawnAdvancePin(move,line) {
  if(move.piece!=='p' || move.captured || move.promotion || !line.complete)return null;
  const position=new Chess(move.after),king=position.findPiece({type:'k',color:move.color})[0];
  if(king?.[0]!==move.from[0] || Math.abs(Number(move.from[1])-Number(king[1]))!==1)return null;
  const pin=kingFilePawnPin(position,move.to,move.color);
  if(!pin)return null;
  const threat=`${pin.square}의 ${PIECE_NAMES[pin.type]}`;
  const purpose=`왕 앞의 폰을 ${move.to}로 전진시킵니다. 이 폰은 ${threat}과 왕 사이에서 핀에 걸려 대각선으로 움직일 수 없습니다.`;
  const attackRank=Number(move.to[1])+(move.color==='w'?1:-1);
  const captureIndex=line.moves.slice(0,NEAR_CONSEQUENCE_PLIES).findIndex(step=>step.color!==move.color && step.captured
    && Number(step.to[1])===attackRank && Math.abs(step.to.charCodeAt(0)-move.to.charCodeAt(0))===1
    && kingFilePawnPin(new Chess(step.after),move.to,move.color)?.square===pin.square);
  if(captureIndex<0)return {purpose,end:0};
  const capture=line.moves[captureIndex],result=`${move.to}의 폰으로 ${capture.to}에서 되잡으면 ${threat}이 왕을 체크합니다.`;
  return {purpose,end:captureIndex+1,result,text:`${sanSequence(line.moves.slice(0,captureIndex+1))}로 이어지는 예시에서는 ${result}`};
}

function earlierCapturer(line,end,capture) {
  // Follow the victim backwards through its moves. A check and a quiet king
  // reply do not settle an exchange if that same capturing piece is then taken.
  let square=capturedSquare(capture),type=capture.captured;
  for(let index=end-1;index>=0;index--) {
    const step=line.moves[index];
    if(step.color===capture.color || step.to!==square || (step.promotion||step.piece)!==type)continue;
    if(step.captured)return true;
    square=step.from;type=step.piece;
  }
  return false;
}

function neutralExchange(move,reply,context={}) {
  if(!move || !reply?.complete || reply.invalid || reply.score?.type==='mate' || !['r','q'].includes(move.piece)
    || move.promotion || /[+#]$/.test(move.san) || /[kq]/.test(move.flags) || isRecapture(move,context))return null;
  const capture=reply.moves[0];
  if(!capture?.captured || capture.color===move.color || capture.captured!==move.piece
    || capturedSquare(capture)!==move.to || capture.promotion || /[+#]$/.test(capture.san))return null;
  if(move.captured) {
    if(move.captured!==move.piece)return null;
  } else {
    const recapture=reply.moves[1];
    if(capture.piece!==move.piece || !recapture?.captured || recapture.color!==move.color
      || recapture.captured!==capture.piece || capturedSquare(recapture)!==capture.to
      || recapture.promotion || /[+#]$/.test(recapture.san)
      || !attackedBy(new Chess(move.after),move.to,move.color).some(target=>target.square===capture.from&&target.type===capture.piece))return null;
  }
  const line={...reply,moves:[move,...reply.moves]},exchange=exchangeEnd(line,move.captured?0:1);
  if(exchange.incomplete || exchange.end>(move.captured?2:3))return null;
  const initial=materialBalance(pieces(new Chess(move.before))).difference;
  const final=materialBalance(pieces(new Chess(line.moves[exchange.end-1].after))).difference;
  if(initial!==final)return null;
  return {end:exchange.end,text:move.captured
    ? `${move.to}의 ${object(move.captured)} 잡아 ${PIECE_NAMES[move.piece]} 교환을 제안합니다.`
    : `${move.to}에서 ${PIECE_NAMES[move.piece]} 교환을 제안합니다.`};
}

function compensationPayoff(move,line) {
  const first=line.moves[0];
  if(!first?.captured || first.color===move.color)return null;
  const sign=move.color==='w'?1:-1,initial=materialBalance(pieces(new Chess(move.before))).difference*sign;
  for(let index=1;index<Math.min(line.moves.length,MAX_INSIGHT_PLIES);index++) {
    const step=line.moves[index];
    if(step.color!==move.color)continue;
    if(new Chess(step.after).isCheckmate())return {index,end:index+1,kind:'mate'};
    if(line.invalid || !step.captured && !step.promotion)continue;
    const {end,incomplete}=exchangeEnd(line,index);
    if(incomplete || end>MAX_INSIGHT_PLIES)continue;
    const final=materialBalance(pieces(new Chess(line.moves[end-1].after))).difference*sign;
    if(final>=initial)return {index,end,kind:'material',gain:final-initial};
  }
  return null;
}

function materialConsequence(move,line) {
  const initial=pieces(new Chess(move.before)), sign=move.color==='w'?1:-1;
  const initialMaterial=materialBalance(initial).difference*sign;
  // A knight exchanged for a bishop is not a lost minor piece. Match equal
  // material values before naming the victim that remains uncompensated.
  const balance=(list,type)=>list.filter(p=>VALUES[p.type]===VALUES[type]&&p.color===move.color).length
    -list.filter(p=>VALUES[p.type]===VALUES[type]&&p.color!==move.color).length;
  for(let index=0;index<line.moves.length;index++) {
    const capture=line.moves[index];
    if(capture.color===move.color || !capture.captured)continue;
    const {end,incomplete}=exchangeEnd(line,index);
    if(incomplete)continue;
    // A checking intermezzo can recover the offered piece after a quiet king
    // reply. Do not freeze that temporary capture into a final material loss.
    if(index===0 && sacrificeCandidates(move).some(offer=>offer.captures.includes(line.pv[0])) && compensationPayoff(move,line))continue;
    const final=pieces(new Chess(line.moves[end-1].after));
    const loss=initialMaterial-materialBalance(final).difference*sign;
    const local=pieces(new Chess(capture.before));
    if(loss>0 && balance(initial,capture.captured)>balance(final,capture.captured)
      && balance(local,capture.captured)>balance(final,capture.captured)) {
      return {capture,ply:index+1,end,loss,distant:index+1>NEAR_CONSEQUENCE_PLIES};
    }
  }
  return null;
}

function laterCapturerRecovery(line,index,end) {
  const capturer=line.moves[index];
  let square=capturer.to,type=capturer.promotion||capturer.piece;
  // A quiet intermediate move does not settle a trade when this same piece
  // is actually recaptured soon afterwards in the recorded legal example.
  for(let next=index+1;next<Math.min(line.moves.length,MAX_INSIGHT_PLIES);next++) {
    const step=line.moves[next];
    if(step.color!==capturer.color && step.captured===type && capturedSquare(step)===square)return next>=end?next:null;
    if(step.color===capturer.color && step.from===square && step.piece===type) {
      square=step.to;type=step.promotion||step.piece;
    }
  }
  return null;
}

function nearMaterialLoss(move,line,context={}) {
  if(!line.complete || line.invalid || !line.moves.length)return {loss:null,recoveryEnd:0};
  const baseline=recaptureBaseline(move,context),before=new Chess(move.before),initial=pieces(new Chess(baseline)),sign=move.color==='w'?1:-1;
  const start=materialBalance(initial).difference*sign;
  const replyStart=materialBalance(pieces(new Chess(move.after))).difference*sign;
  const balance=(list,type)=>list.filter(piece=>VALUES[piece.type]===VALUES[type]&&piece.color===move.color).length
    -list.filter(piece=>VALUES[piece.type]===VALUES[type]&&piece.color!==move.color).length;
  const found=[];let recoveryEnd=0;
  for(let index=0;index<Math.min(line.moves.length,NEAR_CONSEQUENCE_PLIES);index++) {
    const step=line.moves[index];
    if(step.color===move.color || !step.captured&&!step.promotion)continue;
    const promotion=!!step.promotion;
    if(!promotion && VALUES[step.captured]<3)continue;
    // Trace the victim through the actual move and intervening moves. A queen
    // just promoted from a pawn is not an original nine-point queen loss.
    let origin=capturedSquare(step),type=step.captured,promoted=false;
    for(const previous of [move,...line.moves.slice(0,index)].reverse()) {
      if(previous.color!==move.color || previous.to!==origin || (previous.promotion||previous.piece)!==type)continue;
      if(previous.promotion)promoted=true;
      origin=previous.from;type=previous.piece;
    }
    if(!promotion && (promoted || before.get(origin)?.color!==move.color || before.get(origin)?.type!==type))continue;
    // Include an immediate capture of a newly promoted piece before judging
    // the gain, even when the promotion itself did not capture anything.
    const next=line.moves[index+1],takesPromotion=promotion&&next?.captured===step.promotion
      && capturedSquare(next)===step.to;
    let {end,incomplete}=exchangeEnd(line,takesPromotion?index+1:index);
    const recovery=laterCapturerRecovery(line,index,end);
    if(recovery!==null) {
      ({end,incomplete}=exchangeEnd(line,recovery));
      recoveryEnd=Math.max(recoveryEnd,end);
    }
    if(incomplete || end>MAX_INSIGHT_PLIES)continue;
    const final=pieces(new Chess(line.moves[end-1].after)),loss=start-materialBalance(final).difference*sign;
    if(loss<=0 || !promotion&&balance(initial,type)<=balance(final,type))continue;
    found.push({capture:step,ply:index+1,end,loss,replyLoss:replyStart-materialBalance(final).difference*sign,
      includesPriorCapture:baseline!==move.before,distant:false,kind:promotion?'promotion':'material'});
  }
  return {loss:found.sort((a,b)=>b.loss-a.loss || VALUES[b.capture.captured||'p']-VALUES[a.capture.captured||'p'] || a.ply-b.ply)[0]||null,recoveryEnd};
}

// A short scene can end before an offered piece is compensated on a different
// square. Verify both a nearby settled recovery and the end of the completed
// example before turning that scene's temporary deficit into a final loss.
function settledMaterialRecovery(move,line,loss,context={}) {
  if(!loss?.capture?.captured || loss.kind!=='material' || !line.complete || line.invalid
    || line.score?.type==='mate' || !line.moves.length)return null;
  const sign=move.color==='w'?1:-1;
  const initial=materialBalance(pieces(new Chess(recaptureBaseline(move,context)))).difference*sign;
  const tail=exchangeEnd(line,line.moves.length-1);
  if(tail.incomplete || materialBalance(pieces(line.final)).difference*sign<initial)return null;
  for(let index=loss.end;index<Math.min(line.moves.length,MAX_INSIGHT_PLIES);index++) {
    const capture=line.moves[index];
    if(capture.color!==move.color || !capture.captured&&!capture.promotion)continue;
    const exchange=exchangeEnd(line,index);
    if(exchange.incomplete || exchange.end>MAX_INSIGHT_PLIES)continue;
    const final=materialBalance(pieces(new Chess(line.moves[exchange.end-1].after))).difference*sign;
    if(final>=initial)return {loss,capture,end:exchange.end};
  }
  return null;
}

function materialRecoveryFact(line) {
  const recovery=line.materialRecovery;
  if(!recovery)return '';
  const lost=recovery.loss.capture;
  return `이 예상 수순에서는 ${capturedSquare(lost)}의 ${object(lost.captured)} 먼저 내주지만, ${concreteMoveText(recovery.capture,'possible')} 이어지는 교환을 반영하면 기물 점수 손해는 남지 않습니다.`;
}

function verifiedMate(line) {
  const score=line?.score,winner=score?.winner,finish=line?.moves.at(-1);
  if(!line?.complete || line.invalid || score?.type!=='mate' || !['w','b'].includes(winner)
    || !Number.isInteger(score.value) || Math.abs(score.value)<1 || !finish || finish.color!==winner
    || mateWinner(score)!==winner || !new Chess(finish.after).isCheckmate()
    || line.moves.filter(step=>step.color===winner).length!==Math.abs(score.value))return null;
  return {finish,winner,distance:Math.abs(score.value)};
}

const verifiedMateFact=(line,perspective=null)=>{
  const mate=verifiedMate(line);
  if(!mate)return '';
  const text=`${line.moves.length>NEAR_CONSEQUENCE_PLIES?'전체 예상 수순에서는':'이 예상 수순에서는'} ${mate.winner===perspective?mateFact(mate.finish):concreteMoveText(mate.finish,'possible')}`;
  return [text,matePattern(mate.finish)].filter(Boolean).join(' ');
};

const missedMateTwo=(move,grade,alternative)=>grade.mateEvidence?.kind==='missed-verified-mate-in-two'
  && grade.mateEvidence.first===alternative.pv[0] && verifiedMate(alternative)?.winner===move.color
  && verifiedMate(alternative)?.distance===2;

function quietAlternativePayoff(line) {
  const first=line.moves[0];
  if(!line.complete || !first || first.captured || first.promotion || /[+#]$/.test(first.san) || /[kq]/.test(first.flags))return null;
  const targets=attackedBy(new Chess(first.after),first.to,first.color).filter(piece=>!['p','k'].includes(piece.type));
  const [,acceptance,recapture]=line.moves;
  const retake=isReplyCapture(acceptance,recapture) && recapture.from===first.to;
  if(!targets.length && !retake)return null;
  const before=new Chess(first.before),sign=first.color==='w'?1:-1;
  const initial=materialBalance(pieces(before)).difference*sign;
  if(retake && !legalGuard(before,capturedSquare(acceptance),first.from,first.color)) {
    const {end,incomplete}=exchangeEnd(line,2);
    const gain=materialBalance(pieces(new Chess(line.moves[end-1].after))).difference*sign-initial;
    if(!incomplete && end<=NEAR_CONSEQUENCE_PLIES && gain>=0)return {index:2,end,gain,defended:true};
  }
  if(!targets.length)return null;
  for(let index=1;index<Math.min(line.moves.length,NEAR_CONSEQUENCE_PLIES);index++) {
    const capture=line.moves[index];
    if(capture.color!==first.color || !capture.captured)continue;
    // Follow the attacked piece if it moves (including capturing our offered
    // pawn). Do not confuse another same-type piece with the original target.
    let square=capturedSquare(capture),type=capture.captured;
    for(let previous=index-1;previous>=1;previous--) {
      const step=line.moves[previous];
      if(step.color===capture.color || step.to!==square || (step.promotion||step.piece)!==type)continue;
      square=step.from;type=step.piece;
    }
    if(!targets.some(target=>target.square===square && target.type===type))continue;
    const {end,incomplete}=exchangeEnd(line,index);
    if(incomplete || end>NEAR_CONSEQUENCE_PLIES)continue;
    const gain=materialBalance(pieces(new Chess(line.moves[end-1].after))).difference*sign-initial;
    if(gain>0)return {index,end,gain};
  }
  return null;
}

// Locate a pawn chase, including an intervening check. Only name a trap
// if every legal move of that particular piece leaves it capturable.
function pawnTrap(line,start=0) {
  const push=line?.moves[start];
  if(!line?.complete || line.invalid || push?.piece!=='p' || push.captured || push.promotion || /[+#]$/.test(push.san))return null;
  let index=start+1;
  const interposed=line.moves[index];
  if(interposed?.san.endsWith('+') && !interposed.captured && !line.moves[index+1]?.captured)index+=2;
  const take=line.moves[index],recover=line.moves[index+1];
  if(!take || !['n','b','r','q'].includes(take.piece) || take.captured!=='p' || take.to!==push.to
    || !isReplyCapture(take,recover) || recover.piece!=='p')return null;
  if(index!==start+1 && (interposed.from===take.from || interposed.to===take.from))return null;
  const position=new Chess(push.after);
  if(position.get(take.from)?.type!==take.piece || !legalCaptures(position,push.color)
    .some(m=>m.from===push.to && m.to===take.from))return null;
  const choices=position.moves({square:take.from,verbose:true});
  if(!choices.length || choices.some(m=>!legallyAttacked(new Chess(m.after),m.to,push.color)))return null;
  const end=index+2;
  if(end>MAX_INSIGHT_PLIES || !line.moves[end] && exchangeEnd(line,index+1).incomplete)return null;
  return {push,take,recover,end};
}

// Replay the identical pawn push with and without the shielding move.
// The vacated square counts only if the retreat is legal and unopposed.
function freesRetreat(step,trap) {
  if(!step || !trap || step.captured || step.color!==trap.take.color || step.from===trap.take.from)return false;
  const {push,take}=trap,board=new Chess(step.after);
  try {
    board.move(uciMove(push));
    if(board.get(take.from)?.type!==take.piece || board.get(take.from).color!==take.color)return false;
    const escape=board.move({from:take.from,to:step.from});
    return !legallyAttacked(new Chess(escape.after),escape.to,push.color);
  } catch {return false;}
}

function retreatTiming(move,reply,alternative) {
  const first=alternative.moves[0],response=reply.moves[0];
  if(!first || !response || !reply.complete || !alternative.complete)return null;
  // The alternative itself proves the retreat was legal before the pawn
  // move. Check every escape after the chase, including taking the pawn.
  // The defender might be saved by a different piece, so do not promise
  // that the opponent wins it.
  if(move.piece==='p' && !move.captured && !move.promotion && first.to===move.to
    && ['b','n','r','q'].includes(first.piece) && response.piece==='p' && !response.captured
    && !response.promotion && !/[+#]$/.test(response.san)) {
    const chased=new Chess(response.after);
    const threat=legalCaptures(chased,response.color).some(step=>step.from===response.to && step.to===first.from);
    const escapes=chased.moves({square:first.from,verbose:true});
    if(threat && escapes.every(step=>legallyAttacked(new Chess(step.after),step.to,response.color))) {
      const alternatives=legalCaptures(new Chess(first.after),response.color).filter(step=>step.to===first.to);
      if(alternatives.every(take=>VALUES[take.piece]>=VALUES[first.piece]
        && new Chess(take.after).moves({verbose:true}).some(step=>isReplyCapture(take,step)))) {
        const [only]=escapes;
        const recapture=escapes.length===1 && only.captured==='p' && only.to===response.to
          && new Chess(only.after).moves({verbose:true}).find(step=>isReplyCapture(only,step));
        const problem=recapture
          ?`상대가 ${response.san}로 공격하면 ${PIECE_NAMES[first.piece]}${first.piece==='n'?'가':'이'} 갈 수 있는 곳은 ${response.to}뿐이고, ${only.san}에는 ${recapture.san}로 되잡힙니다.`
          :`상대가 ${response.san}로 공격하면 ${PIECE_NAMES[first.piece]}${first.piece==='n'?'가':'이'} 안전하게 피할 칸이 없습니다.`;
        const reason=`${move.to}에 폰을 두면서 ${first.from}의 ${PIECE_NAMES[first.piece]} 퇴로를 막았습니다. ${problem}`;
        const escape=alternatives.length
          ?`대신 ${first.san}로 피했다면 상대가 ${first.to}의 ${object(first.piece)} 잡아도 바로 되잡을 수 있습니다.`:null;
        return {reason,reply:reason,alternative:escape};
      }
    }
  }
  const trap=pawnTrap(alternative);
  if(trap && freesRetreat(response,trap)) {
    const {take,push}=trap;
    return {reason:`상대가 ${response.from}의 ${object(response.piece)} ${response.to}로 옮겨 퇴로를 엽니다. 이제 ${push.to}까지 폰을 밀어도 ${take.from}의 ${PIECE_NAMES[take.piece]}${take.piece==='n'?'가':'이'} ${response.from}로 빠질 수 있습니다.`};
  }
  const delayed=reply.focus.followUpTrap;
  if(trap && delayed && uciMove(trap.push)===uciMove(delayed.push) && delayed.take.from===trap.take.from
    && delayed.take.piece===trap.take.piece && isReplyCapture(move,response)) {
    return {reason:`예상 수순에서는 ${response.to}에서 교환한 뒤에도 ${trap.take.from}의 ${object(trap.take.piece)} 공격할 수 있습니다.`};
  }
  if(delayed && first.color===delayed.take.color && freesRetreat(first,delayed)) {
    const {take,push,recover}=delayed;
    const reason=`예상 수순에서 ${side(push.color)}이 폰을 ${push.to}로 밀어 ${take.from}의 ${object(take.piece)} 공격합니다. 이 폰을 잡으면 ${recover.from}의 폰이 되잡습니다.`;
    const escape=`먼저 ${first.from}의 ${object(first.piece)} ${first.to}로 옮기면 같은 공격에 ${PIECE_NAMES[take.piece]}${take.piece==='n'?'가':'이'} ${first.from}로 피할 수 있습니다.`;
    return {reason,reply:reason,alternative:escape};
  }
  const actual=pawnTrap(reply);
  if(actual && move.piece==='p' && !move.captured && move.to!==actual.take.from) {
    const {push,take,recover}=actual;
    try {
      const probe=new Chess(push.after);
      probe.remove(move.to);
      const escape=probe.move({from:take.from,to:move.to});
      if(legallyAttacked(new Chess(escape.after),escape.to,push.color))return null;
      const reason=`${move.to}에 자기 폰을 두어 ${take.from}의 ${PIECE_NAMES[take.piece]}${take.piece==='n'?'가':'이'} 물러날 길을 막았습니다. ${side(push.color)}이 폰을 ${push.to}로 밀면 ${PIECE_NAMES[take.piece]}${take.piece==='n'?'로':'으로'} 그 폰을 잡아도 ${recover.from}의 폰이 되잡습니다.`;
      return {reason,reply:reason};
    } catch {return null;}
  }
  return null;
}

function alternativePayoffFact(line) {
  const payoff=line.focus?.purposePayoff;
  if(!payoff)return '';
  if(payoff.fork)return payoff.fork.text;
  const first=line.moves[0],finish=line.moves[payoff.index],acceptance=line.moves[payoff.index-1];
  const recapture=acceptance?.captured && acceptance.color!==first.color && acceptance.captured===first.piece
    && capturedSquare(acceptance)===first.to && finish.to===acceptance.to && finish.captured===acceptance.piece;
  const result=`교환 후 ${side(first.color)}이 기물 점수 ${payoff.gain}점의 이득을 남기는 예시입니다.`;
  if(payoff.defended) {
    const outcome=payoff.gain>0?`기물 점수 ${payoff.gain}점의 이득을 남깁니다.`:'교환 뒤 기물 점수 차이를 유지합니다.';
    return `${sanSequence([acceptance,finish])}로 이어지면 ${acceptance.to}에서 되잡아 ${outcome}`;
  }
  return recapture ? `예상 응수에서는 상대가 ${first.to}의 ${object(first.piece)} ${PIECE_NAMES[acceptance.piece]}${acceptance.piece==='n'?'로':'으로'} 잡으면, ${PIECE_NAMES[finish.piece]}${finish.piece==='n'?'로':'으로'} 그 ${object(finish.captured)} 되잡아 ${result}`
    : `이어지는 예상 응수에서 ${concreteMoveText(finish)} ${result}`;
}

function alternativeCombination(line) {
  const first=line.moves[0];
  if(!first || !line.complete || line.invalid)return null;
  for(let index=1;index<Math.min(line.moves.length-1,NEAR_CONSEQUENCE_PLIES);index++) {
    const capture=line.moves[index],setup=line.moves[index-1],reply=line.moves[index+1];
    if(capture.color===first.color || setup.color!==first.color || reply.color!==first.color
      || !capture.captured || !reply.captured || setup.to!==capturedSquare(capture)
      || (setup.promotion||setup.piece)!==capture.captured || capturedSquare(reply)!==capture.to
      || reply.captured!==(capture.promotion||capture.piece) || !['n','b','r','q'].includes(capture.captured))continue;
    const kind=reply.promotion?'promotion-recapture'
      :setup.captured==='p' && capture.piece==='p' && reply.captured==='p' && /[+#]$/.test(reply.san)?'checking-pawn-exchange'
      :index===1 && !setup.captured && !/[+#]$/.test(setup.san) && ['r','q'].includes(setup.piece)
        && capture.piece===setup.piece && !reply.promotion?'equal-major-exchange':null;
    if(!kind)continue;
    let finish=index+1;
    // A promotion with check can be followed by a capture of the other queen.
    // Follow only this newly promoted piece, never a second same-type piece.
    if(reply.promotion && line.moves[index+3]?.color===first.color
      && line.moves[index+3].from===reply.to && line.moves[index+3].piece===reply.promotion
      && line.moves[index+3].captured==='q' && line.moves[index+2]?.color!==first.color
      && !(line.moves[index+2].captured && capturedSquare(line.moves[index+2])===reply.to))finish=index+3;
    const exchange=exchangeEnd(line,finish);
    if(exchange.incomplete || exchange.end>MAX_INSIGHT_PLIES)continue;
    return {kind,setup:index-1,capture:index,reply:index+1,finish,end:exchange.end};
  }
  return null;
}

function alternativeCombinationFact(line) {
  const proof=line.focus?.combination;
  if(!proof)return '';
  const setup=line.moves[proof.setup],capture=line.moves[proof.capture],reply=line.moves[proof.reply],finish=line.moves[proof.finish];
  const preparation=proof.setup>0?`이어지는 예시에서 ${concreteMoveText(setup)} `:'';
  const acceptance=`${preparation}예상 수순에서 상대가 ${capture.to}의 ${object(capture.captured)} ${PIECE_NAMES[capture.piece]}${capture.piece==='n'?'로':'으로'} 잡으면, `;
  if(proof.kind==='promotion-recapture')return `${acceptance}${reply.from}의 폰으로 되잡으며 ${PIECE_NAMES[reply.promotion]}${reply.promotion==='n'?'로':'으로'} 승격합니다.${finish!==reply?` 이어지는 예시에서 승격한 ${PIECE_NAMES[reply.promotion]}${reply.promotion==='n'?'로':'으로'} ${capturedSquare(finish)}의 ${object(finish.captured)} 잡습니다.`:''}`;
  if(proof.kind==='checking-pawn-exchange')return `${acceptance}${PIECE_NAMES[reply.piece]}${reply.piece==='n'?'로':'으로'} 그 폰을 되잡아 체크합니다. ${object(setup.piece)} 내주는 대신 폰 두 개를 잡으며 체크를 이어가는 예시입니다.`;
  return `${acceptance}${PIECE_NAMES[reply.piece]}${reply.piece==='n'?'로':'으로'} 되잡아 ${PIECE_NAMES[setup.piece]}${setup.piece==='n'?'가':'이'} 하나씩 교환됩니다.`;
}

// A recapture can change the position even when both sides give up a
// minor piece. Describe only changes visible at the end of this exchange.
function recaptureEffect(take,retake,exchange) {
  if(!isReplyCapture(take,retake) || retake.promotion || retake.san.endsWith('#'))return '';
  const color=retake.color,player=side(color),before=new Chess(retake.before),after=new Chess(retake.after);
  const men=pieces(after),file=retake.to[0];
  const lead=`${take.san}에 ${player}이 ${retake.san}로 되잡으면 ${exchange} 교환되고`;
  if(retake.piece==='k') {
    const rights=before.getCastlingRights(color);
    if(rights.k || rights.q)return lead+' 캐슬링 권리를 잃습니다.';
  }
  if(retake.piece==='p') {
    const ownPawns=men.filter(p=>p.type==='p' && p.color===color);
    const same=ownPawns.filter(p=>p.square[0]===file);
    const open=!men.some(p=>p.type==='p' && p.square[0]===retake.from[0])
      && men.some(p=>p.type==='r' && p.color===color && p.square[0]===retake.from[0]);
    if(same.length>1) {
      const squares=same.map(p=>p.square).join('·');
      const passed=frontPasser(after,retake.to,color) && !isPassedPawn(before,retake.from,color);
      const benefit=passed?` 대신 ${retake.to}의 폰은 통과 폰이 됩니다.`
        :open?` 대신 룩이 있는 ${retake.from[0]}파일은 오픈 파일이 됩니다.`:'';
      return lead+` ${squares}의 폰이 ${file}파일에 겹칩니다. 이 ${same.length===2?'더블폰은':'폰들은'} 서로를 지킬 수 없습니다.`+benefit;
    }
    if(isPassedPawn(after,retake.to,color) && !isPassedPawn(before,retake.from,color))
      return lead+` ${retake.to}에 통과 폰이 생깁니다.`;
    if(open)return lead+` 룩이 있는 ${retake.from[0]}파일에서 폰이 모두 사라져 오픈 파일이 됩니다.`;
    if(!ownPawns.some(p=>Math.abs(p.square.charCodeAt(0)-file.charCodeAt(0))===1))
      return lead+` 양옆 파일에 아군 폰이 없어 ${retake.to}의 폰이 고립됩니다.`;
  }
  if(retake.san.endsWith('+'))return lead+' 곧바로 체크가 됩니다.';
  if(['n','b'].includes(retake.piece) && retake.from[1]===(color==='w'?'1':'8')
    && retake.to[1]!==retake.from[1] && !legallyAttacked(after,retake.to,after.turn()))
    return lead+` ${retake.from}의 ${PIECE_NAMES[retake.piece]}도 함께 전개됩니다.`;
  if(retake.piece==='r' && !men.some(p=>p.type==='p' && p.square[0]===file) && retake.from[0]!==file)
    return lead+` 룩이 폰이 없는 ${file}파일(오픈 파일)을 차지합니다.`;
  return '';
}

function minorExchange(move,line) {
  if(!line.complete || line.invalid || line.score?.type==='mate')return null;
  const prefix=[move],initial=materialBalance(pieces(new Chess(move.before))).difference;
  for(const step of line.moves.slice(0,NEAR_CONSEQUENCE_PLIES)) {
    prefix.push(step);
    const captures=prefix.filter(next=>next.captured);
    if(captures.some(next=>!['n','b'].includes(next.captured)) || prefix.some(next=>next.promotion))return null;
    if(captures.length<2)continue;
    if(captures.length!==2 || captures[0].color===captures[1].color)return null;
    if(materialBalance(pieces(new Chess(step.after))).difference!==initial)return null;
    const lost=captures.find(next=>next.color!==move.color),gained=captures.find(next=>next.color===move.color);
    const own=`${side(move.color)} ${PIECE_NAMES[lost.captured]}`,enemy=`${side(gained.color==='w'?'b':'w')} ${PIECE_NAMES[gained.captured]}`;
    const join=lost.captured==='n'?'와':'과',subject=gained.captured==='n'?'가':'이';
    const where=capturedSquare(lost)===capturedSquare(gained)?`${capturedSquare(lost)}에서 ${own}${join} ${enemy}`
      :`${capturedSquare(lost)}의 ${own}${join} ${capturedSquare(gained)}의 ${enemy}`;
    const next=line.moves[prefix.length-1],follow=next?.captured && next.color!==step.color
      && capturedSquare(next)===step.to && next.captured===(step.promotion||step.piece)
      ?` 이어지는 예시에서 ${concreteMoveText(next,'possible')}`:'';
    const effect=!follow && captures[1]===step && prefix.at(-2)===captures[0]
      ?recaptureEffect(captures[0],step,own+join+' '+enemy+subject):'';
    const text=effect?(prefix.length>3?'이어지는 예상 수순에서 ':'')+effect
      :`예상 응수에서는 ${where}${subject} 교환됩니다.${follow}`;
    return {text,end:prefix.length-1+(follow?1:0)};
  }
  return null;
}

function recaptureBaseline(move,context={}) {
  const moves=context.game?.moves||context.moves,index=context.game&&Number.isInteger(context.index)?context.index-1:context.moveIndex;
  const actualContext=Array.isArray(moves)&&Number.isInteger(index)
    ? {...context,moves,moveIndex:index,previousMove:moves[index-1]}:context;
  const valid=step=>{
    try {const played=new Chess(step.before).move(uciMove(step));return played.after===step.after && played.captured===step.captured;} catch {return false;}
  };
  const takesPromotion=(capture,previous)=>!!capture?.captured && !!previous?.promotion
    && previous.color!==capture.color && previous.after===capture.before
    && capturedSquare(capture)===previous.to && capture.captured===previous.promotion;
  const promotion=takesPromotion(move,actualContext.previousMove);
  if(!isRecapture(move,actualContext) && !promotion)return move.before;
  if(Array.isArray(moves) && Number.isInteger(index) && moves[index]?.before===move.before && moves[index]?.after===move.after) {
    const target=capturedSquare(move);
    let anchor=index-1;
    while(!promotion && anchor>=0) {
      const previous=moves[anchor];
      if(previous.color!==move.color && previous.captured && previous.to===target && (previous.promotion||previous.piece)===move.captured)break;
      anchor--;
    }
    if(anchor>=0 && valid(moves[anchor])) {
      // Consecutive captures can exchange on several squares. Include those
      // already played captures rather than treating a recapture as free gain.
      while(anchor>0 && (moves[anchor-1]?.captured || takesPromotion(moves[anchor],moves[anchor-1]))
        && moves[anchor-1].after===moves[anchor].before && valid(moves[anchor-1]))anchor--;
      return moves[anchor].before;
    }
  }
  return actualContext.previousMove && valid(actualContext.previousMove)?actualContext.previousMove.before:move.before;
}

// Connect the immediate purpose to the first reply. Use only consecutive
// moves in the displayed branch, never the next move from the actual game.
// A pawn trade can open one file for each side. State the change only
// for a file whose last friendly pawn actually left in this exchange.
function pawnFileChange(step,position) {
  const file=step.from[0];
  if (step.piece!=='p' || !step.captured || step.to[0]===file || step.promotion) return '';
  const men=pieces(position);
  const pawns=men.filter(p=>p.type==='p' && p.square[0]===file);
  if (pawns.some(p=>p.color===step.color)) return '';
  if (!men.some(p=>p.color===step.color && p.type==='r')) return '';
  return pawns.length?`${file}파일에는 상대 폰만 남아 세미 오픈 파일이 됩니다.`:`양쪽 폰이 사라진 ${file}파일은 룩이 활용할 수 있는 오픈 파일입니다.`;
}

function pawnTradePlan(move,reply,next) {
  if (move.piece!=='p' || move.captured!=='p' || !isReplyCapture(move,reply)
    || /[+#]/.test(move.san+reply.san) || !next || next.captured || next.promotion) return null;
  const board=new Chess(reply.after);
  const start=`상대가 ${reply.san}로 되잡으면`;
  if (reply.piece==='q' && ['n','b'].includes(next.piece) && next.from[1]===(move.color==='w'?'1':'8')
    && attackedBy(new Chess(next.after),next.to,move.color).some(p=>p.square===reply.to))
    return {end:2,text:`${start} ${next.san}로 ${object(next.piece)} 전개하면서 퀸을 공격할 수 있습니다.`};
  if (reply.piece!=='p') return null;
  const file=move.from[0],other=reply.from[0];
  const pawns=pieces(board).filter(p=>p.type==='p');
  const half=(file,color)=>pawns.some(p=>p.square[0]===file && p.color!==color)
    && !pawns.some(p=>p.square[0]===file && p.color===color);
  if (file!==other && half(file,move.color) && half(other,reply.color)
    && ['w','b'].every(c=>pieces(board).some(p=>p.type==='r' && p.color===c)))
    return {end:1,text:`${start} ${side(move.color)}은 ${file}파일, ${side(reply.color)}은 ${other}파일에 자기 폰이 없어져 룩을 활용하기 쉬워집니다.`};
  const effect=pawnFileChange(move,board);
  return effect?{end:1,text:`${start} 폰을 하나씩 교환합니다. ${effect}`}:null;
}

// Connect the next action to the piece just moved or the check it answers.
// Never infer a material win from taking a piece partway through an exchange.
function linkedFollowUp(move,line) {
  const [reply,next,answer,finish]=line.moves;
  if (!next || !answer || next.promotion || answer.promotion || /#/.test(next.san+answer.san)
    || isReplyCapture(move,reply))return null;
  const evasion=move.piece==='k' && new Chess(move.before).isCheck();
  const startsCheck=move.san.endsWith('+'),checks=next.san.endsWith('+');
  const same=next.from===move.to;
  if (startsCheck && reply.piece==='k' && checks && !reply.captured && !reply.san.endsWith('+')) {
    const start=`왕이 ${reply.to}로 피하면 ${next.san}로 다시 체크합니다.`;
    if (finish?.captured && finish.from===next.to && !finish.promotion && !answer.captured
      && !finish.san.endsWith('#') && finish.captured!=='p') {
      return {end:4,text:`${start} ${answer.san} 뒤에는 ${finish.san}로 ${capturedSquare(finish)}의 ${object(finish.captured)} 잡을 수 있습니다.`};
    }
    if (answer.piece==='k' && !answer.captured)
      return {end:3,text:`${start} 예상 수순에서 상대 왕은 ${answer.to}까지 이동합니다.`};
  }
  if (same && next.captured && !reply.captured && !reply.san.endsWith('+')
    && legalCaptures(new Chess(move.after),move.color).some(m=>uciMove(m)===uciMove(next))) {
    const start=`${reply.san} 뒤 ${next.san}로 ${capturedSquare(next)}의 ${object(next.captured)} 잡을 수 있습니다.`;
    if (isReplyCapture(next,answer))return {end:3,text:`${reply.san} 뒤 ${next.san}로 ${object(next.captured)} 잡으면 상대는 ${answer.san}로 되잡습니다.`};
    if (!legallyAttacked(new Chess(next.after),next.to,reply.color))return {end:3,text:start};
  }
  if (evasion && !move.captured && !reply.san.endsWith('+')) {
    if (next.captured && next.to===reply.to && next.captured===reply.piece && reply.captured)
      return {end:2,text:`상대가 ${reply.san}로 ${object(reply.captured)} 잡아도 ${next.san}로 ${object(next.captured)} 되잡을 수 있습니다.`};
    if (checks && !same && !next.captured && !answer.captured && answer.piece==='k')
      return {end:3,text:`상대가 ${reply.san}로 이어가면 ${next.san}로 반격합니다. 이번에는 상대 왕이 ${answer.to}로 피합니다.`};
    if (same && next.captured && !reply.captured && !isReplyCapture(next,answer))
      return {end:2,text:`상대가 ${reply.san}로 두면 왕이 직접 ${next.to}의 ${object(next.captured)} 잡을 수 있습니다.`};
    if (next.piece==='p' && !next.captured && !next.promotion && !reply.captured
      && isPassedPawn(new Chess(next.after),next.to,move.color)
      && new Chess(next.after).attackers(next.to,move.color).includes(move.to))
      return {end:2,text:`${reply.san} 뒤 ${next.san}로 통과 폰을 밀면 ${move.to}의 왕이 폰을 지켜 줍니다.`};
  }
  if (!same && !move.captured && !reply.captured && !checks && !next.captured
    && !reply.san.endsWith('+') && !answer.captured && !answer.san.endsWith('+')
    && ['b','r','q','n','p'].includes(reply.piece)
    && legalCaptures(new Chess(move.after),move.color).some(step=>step.from===move.to && step.to===reply.from)
    && !legallyAttacked(new Chess(reply.after),reply.to,move.color)) {
    const target=legalCaptures(new Chess(next.after),move.color).find(step=>step.from===next.to && step.to===answer.from);
    if (target && target.captured!=='p')return {end:3,text:`${reply.san} 뒤에도 ${next.san}로 ${answer.from}의 ${object(answer.piece)} 공격합니다. 예상 수순에서는 상대가 ${answer.san}로 물러납니다.`};
  }
  return null;
}

// Tie a positional description to a visible consequence in this branch.
// Never imply that the opponent must choose this particular reply.
function positionalFollowUp(move,line) {
  const [reply,next,answer]=line.moves;
  if(!next || !answer || !line.complete || line.invalid || line.score?.type==='mate'
    || [move,reply,next,answer].some(m=>m.promotion || m.san.endsWith('#')))return null;
  const check=m=>m.san.endsWith('+');
  const pair=text=>({end:2,text});
  const route=sanSequence([reply,next]);
  if(isReplyCapture(move,reply)) {
    if (check(reply) || check(move) || next.captured || check(next))return null;
    if (move.piece==='p' && move.captured==='p' && reply.piece!=='p') {
      const change=pawnFileChange(move,new Chess(reply.after));
      if(change)return {end:1,text:`${reply.san}로 되잡으면 폰을 하나씩 교환합니다. ${change}`};
    }
    return null;
  }
  if(check(move) || check(reply))return null;
  if(reply.captured===move.captured && move.captured==='p' && reply.to!==move.to && !next.captured
    && !check(next) && [move.piece,reply.piece].every(p=>['r','q','k'].includes(p))) {
    return {end:1,text:`상대도 ${reply.san}로 ${capturedSquare(reply)}의 폰을 잡으면 양쪽이 폰을 하나씩 주고받습니다.`};
  }
  if(!reply.captured && next.piece==='p' && !next.captured && next.from===move.to
    && isPassedPawn(new Chess(next.after),next.to,next.color)) {
    const remaining=next.color==='w'?8-Number(next.to[1]):Number(next.to[1])-1;
    if (remaining<=2 && !isReplyCapture(next,answer) && !(answer.captured==='p' && capturedSquare(answer)===next.to)) {
      const stop=new Chess(next.after).get(next.to[0]+(next.color==='w'?'8':'1'));
      const goal=next.to[0]+(next.color==='w'?'8':'1');
      const close=remaining===1?`바로 앞 ${goal}이 승격 칸입니다.`:`${goal}에서 승격하려면 두 칸 더 전진해야 합니다.`;
      return pair(`${reply.san} 뒤에는 ${next.san}까지 밀어붙일 수 있습니다. ${stop?.color===reply.color?`다만 승격 칸 ${goal}은 상대 ${PIECE_NAMES[stop.type]}${stop.type==='n'?'가':'이'} 막고 있습니다.`:close}`);
    }
  }
  if(next.captured || check(next))return null;
  const own=new Chess(next.after);
  if(next.piece==='p' && isPassedPawn(own,next.to,move.color) && own.attackers(next.to,move.color).includes(move.to)
    && !reply.captured && canSupport(own,move.to,next.to,move.color) && !legallyAttacked(own,next.to,reply.color)) {
    const goal=next.to[0]+(next.color==='w'?'8':'1');
    if (move.to===goal)return pair(`${reply.san} 뒤 ${next.san}로 전진하면 ${goal}의 ${PIECE_NAMES[move.piece]}${move.piece==='n'?'가':'이'} 통과 폰을 지킵니다. 승격하려면 먼저 그 칸을 비워야 합니다.`);
    return pair(`${reply.san} 뒤 ${next.san}로 통과 폰을 밀어도 ${move.to}의 ${PIECE_NAMES[move.piece]}${move.piece==='n'?'가':'이'} 그 폰을 지켜 줍니다.`);
  }
  if(reply.captured || move.captured)return null;
  if(move.piece==='p' && ['b','q','r'].includes(next.piece) && between(next.from,next.to,move.from)) {
    return pair(`${reply.san} 뒤에는 폰이 비운 ${move.from} 칸을 지나 ${next.san}로 ${object(next.piece)} 꺼낼 수 있습니다.`);
  }
  if (/[kq]/.test(next.flags) && ['b','n','q'].includes(move.piece)
    && move.from[1]===next.from[1] && (next.flags.includes('k')?'fg':'bcd').includes(move.from[0])) {
    return pair(`${move.from}을 비워 두었기 때문에 ${reply.san} 뒤 ${next.san}로 캐슬링할 수 있습니다.`);
  }
  if (next.from===move.to && ['r','q','k','n','b'].includes(move.piece)) {
    const victim=legalCaptures(own,move.color).find(m=>m.from===next.to && m.to===answer.from);
    if (victim && !answer.captured && !check(answer) && !legallyAttacked(new Chess(answer.after),answer.to,move.color))
      return {end:3,text:`${reply.san} 뒤 ${next.san}로 ${answer.from}의 ${object(victim.captured)} 공격합니다. 예상 수순에서는 상대가 ${answer.san}로 피합니다.`};
    if(move.piece==='r' && move.to[0]===next.to[0] && next.to[1]===(move.color==='w'?'7':'2')
      && !legallyAttacked(own,next.to,reply.color))
      return pair(`${route} 수순에서 룩이 ${move.to[0]}파일을 타고 상대 진영의 ${next.to}까지 들어갑니다.`);
  }
  if (move.piece==='p' && next.piece==='p' && move.to[1]===next.to[1]
    && Math.abs(move.to.charCodeAt(0)-next.to.charCodeAt(0))===1
    && ['4','5'].includes(next.to[1]) && !legallyAttacked(own,next.to,reply.color)) {
    const rank=Number(next.to[1])+(move.color==='w'?1:-1);
    const center=['d','e'].map(file=>file+rank).filter(sq=>own.attackers(sq,move.color).some(from=>[move.to,next.to].includes(from)));
    if(center.length===2 && [4,5].includes(rank))return pair(`${reply.san} 뒤 ${next.san}로 두 폰을 나란히 세워 중앙의 ${center.join('·')} 칸을 제어합니다.`);
  }
  return null;
}

// Use the actual continuation to explain what the checking tempo buys.
// Do not imply that an engine reply is forced just because it is first.
function checkFollowUp(move,line) {
  const [reply,next,answer]=line.moves;
  if(!next || next.promotion || !answer || answer.promotion || reply.captured || reply.san.endsWith('+')
    || /[+#]/.test(next.san) || answer.san.endsWith('#'))return null;
  const checking=move.san.endsWith('+'),evading=move.piece==='k' && !move.captured && new Chess(move.before).isCheck();
  if (!checking && !evading)return null;
  const pair=text=>({end:2,text});
  if(checking && reply.piece==='k') {
    const start=`왕이 ${reply.to}로 피하면`;
    if(next.captured && next.from!==move.to && !isReplyCapture(next,answer))
      return pair(`${start} ${next.san}로 ${capturedSquare(next)}의 ${object(next.captured)} 잡을 수 있습니다.`);
    if(next.captured)return null;
    if(/[kq]/.test(next.flags))
      return pair(`${start} ${next.san}로 캐슬링해 내 왕도 안전한 곳으로 옮길 수 있습니다.`);
    if(next.from===move.to && next.to===move.from)
      return pair(`${reply.san} ${next.san}로 이어지면 체크를 건 ${PIECE_NAMES[move.piece]}${move.piece==='n'?'는':'은'} 원래 자리로 돌아오고 상대 왕만 ${reply.from}에서 ${reply.to}로 옮겨 갑니다.`);
    const position=new Chess(next.after);
    const target=legalCaptures(position,move.color).filter(m=>m.from===next.to && m.captured!=='p')
      .sort((a,b)=>VALUES[b.captured]-VALUES[a.captured])[0];
    if (target && !isReplyCapture(next,answer) && !legallyAttacked(position,next.to,reply.color))
      return pair(`${start} ${next.san}로 ${target.to}의 ${object(target.captured)} 공격할 수 있습니다.`);
    if (next.piece==='p' && isPassedPawn(position,next.to,move.color) && !isReplyCapture(next,answer))
      return pair(`${start} ${next.san}로 통과 폰을 전진시킬 수 있습니다.`);
    if (['n','b'].includes(next.piece) && next.from[1]===(move.color==='w'?'1':'8') && next.to[1]!==next.from[1]
      && !legallyAttacked(position,next.to,reply.color))
      return pair(`${start} ${next.san}로 ${object(next.piece)} 전개할 시간을 얻습니다.`);
    const checked=new Chess(move.after),replies=checked.moves({verbose:true});
    if (replies.length>1 && replies.every(r=>r.piece==='k' && !r.captured)) {
      const squares=replies.map(r=>r.to);
      if(squares.length<=3) return {end:1,text:`체크를 막거나 공격한 기물을 잡을 수 없어 왕이 ${squares.join('·')} 중 한 곳으로 피해야 합니다.`};
    }
  }
  if (evading && !checking && !next.captured && !answer.captured) {
    const after=new Chess(move.after);
    if (next.from===move.to && reply.piece==='p' && isPassedPawn(after,reply.from,reply.color)) {
      const stop=reply.to[0]+(reply.color==='w'?Number(reply.to[1])+1:Number(reply.to[1])-1);
      if(next.to===stop)return pair(`${reply.san}로 상대 통과 폰이 전진하면 ${next.san}로 왕이 직접 앞을 막습니다.`);
      if(new Chess(next.after).attackers(reply.to,move.color).includes(next.to))
        return pair(`${reply.san} 뒤에는 ${next.san}로 왕이 직접 ${reply.to}의 통과 폰을 공격합니다.`);
    }
    if(next.piece==='p' && next.to===move.from && after.attackers(next.to,move.color).includes(move.to))
      return pair(`${reply.san} 뒤 ${next.san}로 왕이 비운 칸에 폰을 밀어 넣습니다. ${move.to}의 왕이 그 폰을 지킵니다.`);
  }
  return null;
}

// Explain the opponent's actual answer to a threat. These sentences also
// set the stopping point of the short playback, so every SAN is visible.
function answerToThreat(move,line) {
  const [reply,next,answer]=line.moves;
  if(!line.complete || line.invalid || line.score?.type!=='cp' || !answer
    || [move,reply,next,answer].some(m=>m.promotion || m.san.endsWith('#'))
    || move.san.endsWith('+') || move.captured || /[kq]/.test(move.flags))return null;
  const {color,to}=move,enemy=reply.color;
  const before=new Chess(move.before),after=new Chess(move.after);
  const check=step=>step.san.endsWith('+');
  const fact=(end,text)=>({end,text});
  if(move.piece==='k' && before.isCheck() && check(reply) && !reply.captured) {
    if (next.captured && capturedSquare(next)===reply.to)
      return fact(2,`상대가 ${reply.san}로 다시 체크하면 ${next.san}로 체크를 건 ${object(reply.piece)} 잡을 수 있습니다.`);
    if(next.piece!=='k' && !next.captured && !check(next)) {
      if(answer.captured && capturedSquare(answer)===next.to) {
        const retake=line.moves[3];
        if(isReplyCapture(answer,retake) && !retake.promotion && !retake.san.endsWith('#'))
          return fact(4,`${reply.san}로 다시 체크하면 ${next.san}로 막습니다. 이어 ${answer.san}로 잡으면 ${retake.san}로 되잡습니다.`);
        return fact(3,`${reply.san}로 다시 체크하면 ${next.san}로 막을 수 있지만 ${answer.san}로 ${object(next.piece)} 잡힙니다.`);
      }
      return fact(2,`${reply.san}로 다시 체크해도 이번에는 ${next.san}로 ${object(next.piece)} 사이에 놓아 막을 수 있습니다.`);
    }
    if(next.piece==='k' && !next.captured && check(answer) && !answer.captured && answer.from===reply.to) {
      if(next.to===move.from && answer.to===reply.from && before.fen().split(' ')[0]===answer.after.split(' ')[0])
        return fact(3,`${reply.san}에 ${next.san}로 돌아가면 ${answer.san}로 같은 체크를 다시 받습니다.`);
      return fact(3,`${reply.san}에 왕이 ${next.to}로 피하면 ${answer.san}로 체크가 이어집니다.`);
    }
    if(next.piece==='k')return null;
  }
  if(reply.captured || /[kq]/.test(reply.flags))return null;
  const targets=attackedBy(after,to,color).filter(p=>p.type!=='k').sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  const defended=new Chess(reply.after);
  for(const target of targets.slice(0,2)) {
    if(VALUES[target.type]<VALUES[targets[0].type] && target.type==='p')continue;
    const sq=target.square;
    if(reply.from===sq) {
      if(check(reply)) {
        if(next.captured && capturedSquare(next)===reply.to)continue;
        return fact(2,`공격받은 ${PIECE_NAMES[reply.piece]}${reply.piece==='n'?'가':'이'} ${reply.san}로 피하면서 체크하면 ${next.san}로 대응할 수 있습니다.`);
      }
      if(legallyAttacked(defended,reply.to,color) || next.captured || check(next))continue;
      const attacks=attackedBy(new Chess(next.after),next.to,color);
      const threat=attacks.find(p=>p.square===reply.to);
      if(threat && !answer.captured && answer.from===reply.to && !legallyAttacked(new Chess(answer.after),answer.to,color))
        return fact(3,`${reply.san}로 피하면 ${next.san}로 다시 공격합니다. 예상 수순에서는 ${answer.san}로 한 번 더 피합니다.`);
      if(next.piece==='p' && isPassedPawn(new Chess(next.after),next.to,color))
        return fact(2,`상대가 ${reply.san}로 ${object(reply.piece)} 피하는 동안 ${next.san}로 통과 폰을 밀 수 있습니다.`);
      if(reply.piece==='p' && move.piece==='p' && reply.to[1]===to[1]) {
        const newTarget=attackedBy(defended,reply.to,enemy).find(p=>p.square===next.from);
        if(newTarget)return fact(2,`상대 폰이 ${reply.san}로 전진하며 ${next.from}의 ${object(next.piece)} 공격하면 ${next.san}로 대응합니다.`);
        if(isPassedPawn(defended,reply.to,enemy))return fact(1,`다만 ${reply.san}로 폰이 지나가면 ${reply.to}에 상대 통과 폰이 남습니다.`);
      }
      continue;
    }
    if(check(reply))continue;
    if(['r','q','b'].includes(move.piece) && between(to,sq,reply.to)
      && !defended.attackers(sq,color).includes(to) && !next.captured)
      return fact(1,`상대는 ${reply.san}로 ${to}와 ${sq} 사이를 가로막아 ${sq}의 ${object(target.type)} 지킬 수 있습니다.`);
    const capture=legalCaptures(defended,color).find(m=>m.from===to && capturedSquare(m)===sq && !m.promotion);
    if(capture && !next.captured && !check(next) && !after.attackers(sq,enemy).includes(reply.from)
      && defended.attackers(sq,enemy).includes(reply.to)
      && new Chess(capture.after).moves({verbose:true}).some(m=>m.from===reply.to && m.to===capture.to && m.captured))
      return fact(1,`상대가 ${reply.san}로 ${sq}의 ${object(target.type)} 지키면, 그 칸에서 잡아도 ${reply.to}의 ${reply.piece==='k'?'왕':PIECE_NAMES[reply.piece]}${reply.piece==='n'?'가':'이'} 되잡을 수 있습니다.`);
  }
  if (check(reply) || check(next) || next.captured)return null;
  if (['r','b','q'].includes(next.piece) && between(next.from,next.to,move.from)
    && next.from!==to && move.piece!=='p')
    return fact(2,`${move.from} 칸이 비어 ${reply.san} 뒤 ${next.san}로 ${object(next.piece)} 옮길 길이 열립니다.`);
  if (move.piece==='r' && next.piece==='r' && next.from!==to && next.to[0]===to[0]
    && !pieces(after).some(p=>p.type==='p' && p.square[0]===to[0])
    && new Chess(next.after).attackers(next.to,color).includes(to))
    return fact(2,`${reply.san} 뒤 ${next.san}로 다른 룩까지 합류하면 열린 ${to[0]}파일(오픈 파일)에서 두 룩이 서로를 지킵니다.`);
  return null;
}

// Link a fork to its proceeds only when the two targets are the actual
// escaping and captured pieces. Count a recapture in the same PV. Stop at
// an unfinished exchange, a check, or any unrelated source of material.
function forkPayoff(move,line) {
  const [escape,take,retake]=line.moves;
  if(!line.complete || line.invalid || line.score?.type==='mate' || move.captured || move.promotion
    || !take?.captured || take.promotion || take.from!==move.to || take.piece!==move.piece
    || escape.captured || escape.promotion || escape.before!==move.after || escape.san.endsWith('+')
    || escape.piece==='p' || take.captured==='p' || take.san.endsWith('#'))return null;
  const targets=attackedBy(new Chess(move.after),move.to,move.color);
  if(!targets.some(p=>p.square===escape.from && p.type===escape.piece)
    || !targets.some(p=>p.square===take.to && p.type===take.captured))return null;
  const {end,incomplete}=exchangeEnd(line,1);
  if(incomplete || end>3 || end===3 && (!isReplyCapture(take,retake) || retake.promotion || /[+#]$/.test(retake.san)))return null;
  const finish=new Chess(line.moves[end-1].after);
  if(finish.isGameOver() || finish.isCheck() || end===2 && legallyAttacked(finish,take.to,finish.turn()))return null;
  const gain=VALUES[take.captured]-(end===3?VALUES[move.piece]:0);
  if(gain<=0)return null;
  const opening=`${escape.san}로 ${escape.piece==='k'?'왕을':object(escape.piece)} 피하면 ${take.san}로 ${object(take.captured)} 잡습니다.`;
  const outcome=end===3?`상대가 ${retake.san}로 ${object(move.piece)} 되잡아도 이 교환에서 ${gain}점 이득입니다.`
    :`이 수순에서는 바로 되잡히지 않아 기물 점수 ${gain}점을 얻습니다.`;
  return {end,text:`${opening} ${outcome}`};
}

function immediatePlan(move,line) {
  const [reply,next]=line.moves;
  if(!reply || !line.complete || line.invalid || move.promotion || /#/.test(move.san)
    || reply.promotion || reply.san.endsWith('#') || line.score?.type==='mate')return null;
  const fork=forkPayoff(move,line);
  if(fork)return fork;
  if(move.san.endsWith('+') && !move.captured) {
    const checked=new Chess(move.after);
    if(checked.moves().length===1)return {end:1,text:`체크를 벗어날 유일한 수는 ${reply.san}입니다.`};
    if(!reply.captured && reply.piece!=='k' && !reply.san.endsWith('+')) {
      const counter=legalCaptures(new Chess(reply.after),reply.color).some(step=>step.from===reply.to && step.to===move.to);
      if(checked.attackers(pieces(checked).find(p=>p.type==='k' && p.color===reply.color).square,move.color).includes(move.to))
        return {end:1,text:`상대는 ${reply.san}로 체크를 막${counter?`으면서 ${move.to}의 ${object(move.piece)} 공격할 수 있습니다.`:'을 수 있습니다.'}`};
    }
  }
  if(!next || next.promotion || next.san.endsWith('#'))return null;
  if(move.captured)return pawnTradePlan(move,reply,next)||linkedFollowUp(move,line)||checkFollowUp(move,line);
  if(move.piece==='k')return linkedFollowUp(move,line)||checkFollowUp(move,line);
  const route=sanSequence([reply,next]);
  if (move.san.endsWith('+') || next.captured) {
    const continuation=linkedFollowUp(move,line)||checkFollowUp(move,line);
    if (continuation)return continuation;
  }
  // A pawn can chase a piece while gaining space. Name both squares when
  // the line actually moves that piece away from the pawn's attack.
  if(reply.piece==='p' && !reply.captured && !reply.san.endsWith('+') && next.from===move.to
    && !next.captured && !next.san.endsWith('+') && ['n','b','r','q'].includes(move.piece)
    && legalCaptures(new Chess(reply.after),reply.color).some(m=>m.from===reply.to && m.to===move.to)
    && !legallyAttacked(new Chess(next.after),next.to,reply.color))
    return {end:2,text:`상대가 ${reply.san}로 ${object(move.piece)} 공격하면 ${next.san}로 피할 수 있습니다.`};
  if(next.from===move.to && !next.captured && next.san.endsWith('+') && !reply.san.endsWith('+'))
    return {end:2,text:`예상 수순 ${route}에서는 ${move.to}에 둔 ${PIECE_NAMES[move.piece]}${move.piece==='n'?'로':'으로'} 체크합니다.`};
  if(reply.captured || /[+#]$/.test(reply.san) || next.captured || next.san.endsWith('+'))return null;
  if(['b','n','r','q'].includes(reply.piece) && !new Chess(move.before).attackers(reply.from,move.color).includes(move.from)
    && legalCaptures(new Chess(move.after),move.color).some(m=>m.from===move.to && m.to===reply.from)
    && !legallyAttacked(new Chess(reply.after),reply.to,move.color)) {
    const home=move.color==='w'?'1':'8';
    const benefit=['n','b'].includes(next.piece) && next.from[1]===home && next.to[1]!==home
      ? `${object(next.piece)} 전개할`
      : next.piece==='p' && ['d4','e4','d5','e5'].includes(next.to)?'중앙에 폰을 세울'
      : /[kq]/.test(next.flags)?'캐슬링할':'';
    if(benefit)return {end:2,text:`상대가 ${reply.san}로 ${object(reply.piece)} 피하는 동안 ${next.san}로 ${benefit} 수 있습니다.`};
    if (next.piece==='p' && ['c','d','e','f'].includes(next.from[0])) {
      const target=attackedBy(new Chess(next.after),next.to,move.color).find(p=>p.type==='p');
      if (target) return {end:2,text:`상대가 ${reply.san}로 물러나면 ${next.san}로 ${target.square}의 폰을 공격할 수 있습니다.`};
    }
  }
  return linkedFollowUp(move,line);
}

// When two moves seem to do the same thing, the reply often tells them
// apart. Include that reply and its immediate payoff in the short playback.
function comparisonLength(move,line,alternative) {
  const [first,second,third]=line.moves;
  if(!first || !second || line.invalid || !line.complete || line.score?.type!=='cp')return 0;
  if(alternative) {
    if(uciMove(first)===uciMove(move))return 0;
    if(second.san.endsWith('+') && third && !third.san.endsWith('+'))return 3;
    if(first.piece==='k' && move.piece==='k')return 2;
    if(first.to===move.to && first.captured && move.captured)return 2;
    if(third && first.from!==move.from && !first.captured && third.from===first.to && third.captured)return 3;
    return 0;
  }
  if(first.san.endsWith('+') && third?.san.endsWith('+'))return 3;
  if(third?.from===first.to && third.captured && !second.captured)return 3;
  if(move.piece==='k' && first.piece!=='k' && !first.captured)return 2;
  return 0;
}

// If a second queen is taken, a nine-point swing from the reply alone
// says little about the resulting board. Describe a single verifiable
// moment in both continuations, independent of the recapture baseline.
function secondQueenExchange(move,line,alternative,end) {
  const moves=alternative?line.moves.slice(0,end):[move,...line.moves.slice(0,end)];
  const i=moves.slice(0,3).findIndex(m=>m.captured==='q');
  if(i<0 || moves.slice(0,i+1).some(m=>m.promotion))return null;
  const capture=moves[i],lost=capture.color==='w'?'b':'w';
  let last=i;
  while(moves[last+1]?.captured)last++;
  if(moves.slice(i+1,last+1).some(m=>m.promotion || m.captured==='q'))return null;
  const remaining=pieces(new Chess(moves[last].after));
  const queens=remaining.filter(p=>p.type==='q');
  const queen=queens.find(q=>q.color===lost);
  if(queens.length!==2 || !queen || !queens.some(q=>q.color!==lost)
    || pieces(new Chess(move.before)).filter(p=>p.color===lost && p.type==='q').length!==2)return null;
  const {w,b}=materialBalance(remaining);
  const score=w===b?`기물 점수는 양쪽 모두 ${w}점입니다.`:`기물 점수는 백 ${w}점, 흑 ${b}점입니다.`;
  const note=`${sanSequence(moves.slice(i,last+1))} 직후에는 퀸이 하나씩 남습니다. ${score}`;
  if(alternative || i!==1 || lost!==move.color || last!==i || !new Chess(move.before).isCheck())return {note};
  const reply=moves[i+1];
  const counter=reply?.from===queen.square && reply.piece==='q' && reply.san.endsWith('+');
  const text=`${side(capture.color)}이 ${capture.san}로 ${capture.to}의 퀸을 잡아도 `
    +(counter?`${queen.square}의 퀸으로 ${reply.san} 체크를 걸 수 있습니다.`:`${side(lost)}에게는 ${queen.square}의 퀸이 남습니다.`);
  return {note,text};
}

function focusContinuation(move,line,alternative=false,maxPlies=NEAR_CONSEQUENCE_PLIES,context={}) {
  let consequence=alternative?null:materialConsequence(move,line);
  let {loss:nearLoss,recoveryEnd}=alternative?{loss:null,recoveryEnd:0}:nearMaterialLoss(move,line,context);
  const recovery=!alternative&&settledMaterialRecovery(move,line,nearLoss,context);
  if(recovery) {
    if(consequence?.capture===nearLoss.capture)consequence=null;
    nearLoss=null;recoveryEnd=Math.max(recoveryEnd,recovery.end);
    line.materialRecovery=recovery;
  }
  const offer=!alternative && line.moves[0]?.captured ? sacrificeCandidates(move).find(offer=>offer.captures.includes(line.pv[0])) : null;
  const payoff=offer?compensationPayoff(move,line):null;
  const initiative=offer && !payoff && context.reviewGrade?.key==='brilliant'?sacrificeInitiative(move,line,offer):null;
  const fork=alternative && line.moves.length>=3?forkPayoff(line.moves[0],{...line,moves:line.moves.slice(1)}):null;
  const purposePayoff=fork?{index:fork.end,end:fork.end+1,fork}:alternative?quietAlternativePayoff(line):null;
  const combination=alternative?alternativeCombination(line):null;
  const trade=alternative?neutralExchange(line.moves[0],{...line,moves:line.moves.slice(1)},context):null;
  const replyTrade=alternative?null:replyExchange(line,move);
  const minorTrade=!alternative && !context.reviewGrade?.evidence?.reason && !nearLoss && !payoff && !recovery
    ?minorExchange(move,line):null;
  const counterplay=alternative?pawnCounterplay(move,line):null;
  const pawnPin=alternative?null:pawnAdvancePin(move,line);
  const followUpTrap=!alternative && !nearLoss && !payoff && !replyTrade && (!consequence || consequence.distant)
    ?[1,2,4].map(start=>pawnTrap(line,start)).find(Boolean):null;
  const nearMate=line.moves.length<=MAX_INSIGHT_PLIES && verifiedMate(line);
  const plan=!alternative && !nearMate && context.reviewGrade?.severity===0 && !nearLoss && !replyTrade
    && !payoff && !recovery && !initiative && !offer && !followUpTrap
    ? immediatePlan(move,line)||positionalFollowUp(move,line)||answerToThreat(move,line) : null;
  const limit=payoff||combination||nearMate||followUpTrap||initiative?MAX_INSIGHT_PLIES:maxPlies;
  const mate=line.moves.findIndex((step,index)=>index<limit && new Chess(step.after).isCheckmate());
  const consequenceEnd=consequence&&(!consequence.distant||maxPlies>NEAR_CONSEQUENCE_PLIES&&consequence.end<=maxPlies)?consequence.ply:0;
  const chosen=mate>=0?mate:payoff?.index??purposePayoff?.index??combination?.finish
    ?? Math.max(1,plan?.end??0,trade?.end??0,nearLoss?.end??0,recoveryEnd,consequenceEnd,replyTrade?.end??0,counterplay?.end??0,pawnPin?.end??0,followUpTrap?.end??0,initiative?.end??0)-1;
  const comparison=context.reviewGrade?.severity>0 && !context.reviewGrade.evidence?.reason && !nearMate
    && !combination && !purposePayoff && !nearLoss && !recoveryEnd && !payoff && !replyTrade && !trade
    ?comparisonLength(move,line,alternative):0;
  const exchange=exchangeEnd(line,Math.max(chosen,comparison-1,Math.min(limit,minorTrade?.end??0)-1));
  // Complete a nearby tactical exchange, including a checking intermezzo,
  // rather than reporting the temporary material balance at the six-ply cut.
  const exchangeLimit=nearLoss || recoveryEnd || consequence && !consequence.distant?MAX_INSIGHT_PLIES:limit;
  const end=Math.min(exchange.end,exchangeLimit),incomplete=exchange.incomplete||exchange.end>exchangeLimit;
  let note='';
  if(mate>=0)note=`이 예상 수순에서는 ${mateFact(line.moves[mate])}`;
  else if(exchange.end>exchangeLimit) note='핵심 장면은 체크나 교환이 이어지는 도중에 끝납니다. 뒤의 응수는 전체 수순에서 확인할 수 있습니다.';
  else if(incomplete) note='후속 응수가 부족해 교환이나 체크 대응의 최종 결과는 아직 확인되지 않았습니다.';
  else if(end && (line.moves.slice(0,end).some(step=>step.captured) || !alternative && move.captured)) {
    const start=new Chess(alternative?move.before:recaptureBaseline(move,context)), final=new Chess(line.moves[end-1].after);
    const difference=(materialBalance(pieces(start)).difference-materialBalance(pieces(final)).difference)*(move.color==='w'?1:-1);
    note=difference>0 ? `이 구간의 기물 점수 차이: ${side(move.color)} ${difference}점 손해.`
      : difference<0 ? `이 구간의 기물 점수 차이: ${side(move.color)} ${-difference}점 이득.`
      : '교환을 반영하면 이 구간의 기물 점수 차이는 유지됩니다.';
  }
  const queenTrade=mate<0 && !incomplete && line.complete && !line.invalid && end
    ?secondQueenExchange(move,line,alternative,end):null;
  line.focus={length:end,note:queenTrade?.note||note,incomplete,payoff};
  if(queenTrade)line.focus.queenTrade=queenTrade;
  if(plan && plan.end<=end && !incomplete)line.focus.plan=plan.text;
  if(initiative && initiative.end<=end && !incomplete)line.focus.initiative=initiative.text;
  if(followUpTrap && followUpTrap.end<=end)line.focus.followUpTrap=followUpTrap;
  if(replyTrade && replyTrade.end<=end)line.focus.replyTrade=replyTrade;
  if(counterplay && counterplay.end<=end)line.focus.counterplay=counterplay;
  if(pawnPin && pawnPin.end<=end)line.focus.pawnPin=pawnPin;
  if(purposePayoff)line.focus.purposePayoff=purposePayoff;
  if(combination)line.focus.combination=combination;
  if(recoveryEnd)line.focus.recoveredExchange=true;
  if(offer)line.offer={...offer};
  line.consequence=consequence;
  line.nearLoss=nearLoss;
  return line;
}

function distantRisk(consequence) {
  const capture=consequence.capture;
  if(consequence.ply<=NEAR_CONSEQUENCE_PLIES) return `${concreteMoveText(capture,'possible')} 손익은 ${consequence.end}번 이동까지 이어지는 교환을 예상한 결과이며, 후속 수순에 따라 달라질 수 있습니다.`;
  return `긴 예상 수순이 이어질 경우, ${consequence.ply}번째 이동에서 ${concreteMoveText(capture,'possible')} 이후 선택에 따라 달라질 수 있습니다.`;
}

// A runner-up in a critical comparison is a cautionary line, not advice
// to play that move. The concrete reply must disappear (or lose its check)
// after the chosen move, and the playback should reach that very reply.
function criticalAlternative(move,line,grade) {
  const [candidate,reply]=line.moves;
  if(grade?.evidence?.kind!=='decisive-alternative' || !line.complete || line.invalid || !reply
    || candidate.before!==move.before || uciMove(candidate)===uciMove(move) || candidate.color!==move.color
    || new Chess(move.after).isGameOver())return;
  const check=reply.san.endsWith('+'),mate=reply.san.endsWith('#');
  if(!(check || mate || reply.promotion || reply.captured && VALUES[reply.captured]>=3))return;
  if(isReplyCapture(candidate,reply) && !check && !mate)return;
  const position=new Chess(move.after);
  const same=position.moves({square:reply.from,verbose:true}).find(step=>uciMove(step)===uciMove(reply)
    && step.piece===reply.piece && step.captured===reply.captured);
  if(same && (!mate || same.san.endsWith('#')) && (!check || /[+#]$/.test(same.san)))return;
  const exchange=exchangeEnd(line,1);
  if(exchange.end>MAX_INSIGHT_PLIES || exchange.incomplete && !check)return;
  const text=`${object(candidate.piece)} ${candidate.from}에서 ${candidate.to}로 옮겼다면 ${concreteMoveText(reply,'possible')}`;
  line.comparison=text;
  if(line.focus.length<exchange.end) {
    line.focus.length=exchange.end;
    line.focus.incomplete=exchange.incomplete;
    line.focus.note='';
  }
}

function keepEvidenceFocus(line,branch,grade) {
  if (!branch) return line;
  line.focus.length=Math.max(line.focus.length,branch.end);
  if (grade?.evidence?.reason) line.focus.evidenceNote=grade.evidence.reason;
  return line;
}

function gradingContinuation(move,kind,result,grade,context) {
  const alternative=kind==='alternative';
  const branch=grade.evidence?.branches[kind];
  const position=insightPosition(move,!alternative,context);
  if (branch) {
    const bound={score:branch.score,depth:branch.depth,bestmove:branch.pv[0],
      lines:[{multipv:1,score:branch.score,depth:branch.depth,pv:branch.pv}]};
    const line=continuation(position,bound);
    if (line.complete) {
      const focused=focusContinuation(move,line,alternative,NEAR_CONSEQUENCE_PLIES,{...context,reviewGrade:grade});
      if(alternative)criticalAlternative(move,focused,grade);
      if(branch.exactMate)focused.exactMate=true;
      else focused.result=bound;
      return keepEvidenceFocus(focused,branch,grade);
    }
  }
  return focusContinuation(move,continuation(position,result),alternative,NEAR_CONSEQUENCE_PLIES,{...context,reviewGrade:grade});
}

export function explainMistake(move, before, after, context = {}) {
  const grade = move && classifyMove(before,after,move,insightGradeContext(context));
  if (!grade || grade.severity < 1) return null;
  const ending=exactEndingInsight(move,grade,before,after,context);
  if(ending)return ending;
  after=assessedInsightResult(before,after,move,context);
  const player = side(move.color), opponent = side(move.color === 'w' ? 'b' : 'w');
  const response=gradingContinuation(move,'response',after,grade,context);
  const alternative=gradingContinuation(move,'alternative',before,grade,context);
  const verdict=grade.evidence?.reason;
  const sign = move.color === 'w' ? 1 : -1;
  const beforeValue = scoreValue(before.score)*sign, afterValue = scoreValue(after.score)*sign;
  const beforeMate = mateWinner(before.score), afterMate = mateWinner(after.score);
  const mateChanged = before.score.type === 'mate' || after.score.type === 'mate';
  const lossText = grade.evidence?.kind==='outside-passed-pawn' ? '통과폰 허용'
    : mateChanged ? '메이트 평가 변화' : `${player}의 평가 손실 ${(grade.loss/100).toFixed(2)}`;
  let reason;
  if(missedMateTwo(move,grade,alternative))reason='두 수로 끝낼 수 있는 체크메이트 기회를 놓쳤습니다.';
  else if (afterMate && afterMate !== move.color) {
    reason = verifiedMateFact(response,move.color)||'분석은 상대 메이트를 예상하지만, 전체 수순은 아직 확인되지 않았습니다.';
  } else if (beforeMate === move.color && afterMate !== move.color) {
    reason = new Chess(move.before).moves().some(san=>san.endsWith('#'))
      ?'한 수에 끝낼 수 있는 체크메이트 기회를 놓쳤습니다.'
      :'이 수 뒤에도 메이트가 이어지는지는 이번 수순에서 확인되지 않았습니다.';
  } else if (beforeValue >= 100 && afterValue <= -100) reason = `${player}이 유리하던 국면이 ${opponent}에게 유리한 국면으로 바뀌었습니다.`;
  else if (beforeValue >= 100 && afterValue < 100) reason = `${player}이 갖고 있던 우세를 살리지 못했습니다.`;
  else if (beforeValue > -100 && afterValue <= -100) reason = `버틸 수 있던 국면에서 ${player}이 불리해졌습니다.`;
  else if (afterValue <= -100) reason = `이미 불리한 국면에서 ${player}의 열세가 더 커졌습니다.`;
  else reason = '';

  const consequence=response.consequence;
  const details=mistakeDetails(move,before,after,grade,response,alternative);
  const responseFact=details.responseFact;
  const riskFact=details.riskFact||(!afterMate && consequence?.distant ? distantRisk(consequence) : '');
  const materialFact=!afterMate ? nearMaterialNote(response) : '';
  // The compact explanation pairs the opponent's reply with the better move.
  // Evaluation loss is already displayed in the heading.
  const alternativeFact=details.alternativeFact,summary=verdict||details.summary;
  return { grade, reason:verdict||reason, summary, responseFact, riskFact, materialFact, alternativeFact, lossText,
    evaluation:`수 전 ${formatScore(alternative.score??before.score)} → 수 후 ${formatScore(response.score??after.score)} (백 기준)`,
    response, alternative,
    basis:`예상 승점 ${(grade.pointsLoss*100).toFixed(1)}%p 감소. ${GRADING_BASIS} 평가 손실은 잃은 기물 점수나 손실까지의 이동 횟수가 아닙니다.`,
  };
}

function exactEndingInsight(move,grade,before,after,context) {
  if(!grade.evidence?.branches?.response?.exactMate || !grade.evidence.branches.alternative?.exactMate)return null;
  const response=gradingContinuation(move,'response',after,grade,context);
  const alternative=gradingContinuation(move,'alternative',before,grade,context);
  const real=verifiedMate(response),other=verifiedMate(alternative);
  if(!real || !other || real.winner!==other.winner)return null;
  const fact=(line,finish)=>{
    const start=line.moves.slice(0,3).map(step=>step.san).join(' ');
    const example=line.moves.length<=3?`${start} 수순으로 끝납니다.`:`${start} 순으로 이어지는 예시에서는 ${finish.san}로 끝납니다.`;
    return [example,matingNet(finish)].filter(Boolean).join(' ');
  };
  const faster=real.winner===move.color;
  const count=real.distance+Number(faster);
  return {grade,summary:grade.reason,reason:grade.reason,kind:grade.severity?'mistake':'move',moveFact:moveText(move),
    purposeFact:grade.reason,response,alternative,responseFact:fact(response,real.finish),
    alternativeFact:fact(alternative,other.finish),sacrifice:null,sacrificeFact:'',riskFact:'',materialFact:'',
    lossText:faster?'메이트까지 걸리는 수':'메이트까지 버티는 수',
    evaluation:`실전 ${count}수 · ${alternative.moves[0].san} 선택 시 ${other.distance}수`,
    basis:'기물 세 개가 남은 국면에서 모든 합법 수를 계산했습니다. 공격은 가장 빠른 메이트를, 수비는 가장 오래 버티는 수를 선택합니다. 메이트를 하는 쪽의 수만 셉니다.'};
}

// The lightbulb explains every completed move. The main defensive PV and an
// acceptance example are separate lines with separate scores and identities.
export function explainMove(move,before,after,context={}) {
  const grade=move && classifyMove(before,after,move,insightGradeContext(context));
  if (!grade) return null;
  const ending=exactEndingInsight(move,grade,before,after,context);
  if(ending)return ending;
  if (grade.severity>=1) return {...explainMistake(move,before,after,context),kind:'mistake',moveFact:moveText(move),sacrifice:null,sacrificeFact:''};
  const assessed=assessedInsightResult(before,after,move,context);
  const response=gradingContinuation(move,'response',assessed,grade,context);
  const alternative=gradingContinuation(move,'alternative',before,grade,context);
  const sacrifice=sacrificeContinuation(move,before,after,context,grade);
  const drawingDefense=grade.key==='great' && after.drawClaim && before.score.type==='cp' && before.score.value===0
    ? `${sanNumber(move)}로 ${after.drawClaim.includes('동형 반복')?'같은 국면을 되풀이해':'50수 규칙을 충족해'} 무승부를 지킬 수 있습니다.` : '';
  const purpose=drawingDefense||endingMovePurpose(move,grade)||basicMoveComment(move,{...context,continuation:response});
  const reason=grade.reason || (grade.key==='best' ? '분석한 후보 중 가장 높은 평가를 지키는 수입니다.'
    : grade.key==='excellent' ? '엔진이 예상한 승점을 거의 지키는 선택입니다.'
    : '최선수와 비교해 예상 승점의 감소를 작게 유지한 선택입니다.');
  const sacrificeFact=sacrifice ? sacrificeExplanation(move,sacrifice) : '';
  const primaryFact=response.offer && response.focus.payoff ? sacrificeExplanation(move,response) : '';
  const mate=verifiedMate(response),mateFact=verifiedMateFact(response,move.color),opponentMate=mate&&mate.winner!==move.color;
  const openedRisk=!sacrificeFact&&!primaryFact?nearMaterialRisk(move,response):'';
  const alternativeCoach=coachAlternative(alternative,true);
  const draw=drawnReply(response);
  const summary=grade.evidence?.reason||(draw?[purpose,draw].filter(Boolean).join(' ')
    :goodMoveSummary(move,purpose,response,sacrificeFact,openedRisk,grade,alternative,alternativeCoach));
  return {kind:'move',grade,moveFact:moveText(move),purposeFact:purpose,reason,summary,
    response,responseFact:draw||(opponentMate?mateFact:primaryFact||mateFact||response.focus.initiative||materialRecoveryFact(response)||openedRisk||response.focus.replyTrade?.text||response.focus.plan||firstMoveFact(response)),alternative,
    alternativeFact:alternativeExplanation(move,alternative,alternativeCoach?.text,true),
    sacrifice,sacrificeFact,riskFact:draw?'':opponentMate?mateFact:openedRisk,materialFact:!draw && (openedRisk||response.focus.recoveredExchange)?nearMaterialNote(response):'',lossText:'이 수의 의미',
    evaluation:`수 전 ${formatScore(before.score)} → 수 후 ${formatScore(assessed.score)} (백 기준)`,basis:GRADING_BASIS};
}

function endingOutcome(move,grade) {
  const evidence=grade?.endgameEvidence;
  if(evidence?.kind!=='preserved-king-rook-vs-king' || evidence.drawClaimsChecked!==true
    || !['w','b'].includes(evidence.winner) || evidence.maxHalfmove!==66)return '';
  const men=pieces(new Chess(move.after));
  if(men.length!==3 || men.filter(piece=>piece.type==='k').length!==2
    || men.filter(piece=>piece.type==='r' && piece.color===evidence.winner).length!==1)return '';
  return `룩을 가진 ${side(evidence.winner)}의 이론적 승리 국면은 유지됩니다.`;
}

function endingMovePurpose(move,grade) {
  if(!endingOutcome(move,grade) || grade.endgameEvidence.winner!==move.color || /[+#]$/.test(move.san))return '';
  const after=new Chess(move.after),men=pieces(after);
  const enemyKing=men.find(piece=>piece.type==='k' && piece.color!==move.color);
  const ownKing=men.find(piece=>piece.type==='k' && piece.color===move.color);
  if(move.piece==='k') {
    const distance=from=>Math.max(Math.abs(from.charCodeAt(0)-enemyKing.square.charCodeAt(0)),Math.abs(Number(from[1])-Number(enemyKing.square[1])));
    if(distance(move.to)<distance(move.from))return `왕을 ${move.to}로 가져가 상대 왕에게 접근합니다.`;
  }
  if(move.piece==='r') {
    // A bare enemy king cannot pass through a controlled rank/file on this
    // board. State the visible barrier, not a forced route or mating distance.
    if(move.to[1]!==move.from[1] && !['1','8'].includes(move.to[1]) && ownKing.square[1]!==move.to[1]
      && enemyKing.square[1]!==move.to[1])return `룩으로 ${move.to[1]}번째 가로줄을 제어해 상대 왕이 이동할 공간을 제한합니다.`;
    if(move.to[0]!==move.from[0] && !['a','h'].includes(move.to[0]) && ownKing.square[0]!==move.to[0]
      && enemyKing.square[0]!==move.to[0])return `룩으로 ${move.to[0]}파일을 제어해 상대 왕이 이동할 공간을 제한합니다.`;
  }
  return '';
}

function shortAlternativeMate(move,line,playedMate) {
  if (move.san.endsWith('#'))return '';
  const mate=line&&verifiedMate(line);
  if(!mate || mate.winner!==move.color || Math.abs(line.score.value)>4 || line.pv[0]===uciMove(move))return '';
  // Keep the main line's mating net in focus. The alternative's full
  // explanation is still available when playing through that branch.
  if (playedMate?.winner===mate.winner) {
    if (mate.distance===1)return `${mate.finish.san}로 바로 끝낼 수도 있었습니다.`;
    const option=line.moves[0].san;
    return `${option}로 시작하는 예상 수순도 ${mate.finish.san}로 끝납니다.`;
  }
  return `대신 ${concreteMoveText(line.moves[0],'possible')} ${verifiedMateFact(line,move.color)}`;
}

function shortAlternativePurpose(move,line,response,alternative=null) {
  if(!line?.complete || line.invalid || line.pv[0]===uciMove(move))return '';
  alternative=alternative||coachAlternative(line);
  const plan=alternative&&coachPlan(move,response);
  if(!alternative || !plan)return '';
  const combination=alternativeCombinationFact(line);
  if(combination)return `다른 후보로는 ${concreteMoveText(alternative.move,'possible')} ${combination}`;
  const escapingAttack=alternative.kind==='escape' && alternative.targets?.some(target=>VALUES[target.type]>=3
    && !plan.targets?.some(actual=>actual.square===target.square && actual.type===target.type));
  const relevant=['defend','develop','pawn-plan','discovered-defense','block','unpin','rook-connection'].includes(alternative.kind)
    || alternative.defendedPawns?.length || escapingAttack;
  if(!relevant || !alternative.benefit || alternative.kind===plan.kind && !alternative.defendedPawns?.length && !escapingAttack)return '';
  if(alternative.kind==='develop' && ['n','b'].includes(move.piece))return '';
  const after=new Chess(move.after),enemy=move.color==='w'?'b':'w';
  const protectedTargets=alternative.defendedPawns||alternative.kind==='defend'&&alternative.targets||[];
  if(protectedTargets.length && !protectedTargets.some(target=>after.get(target.square)?.color===move.color
    && legallyAttacked(after,target.square,enemy) && !legalGuard(after,target.square,move.to,move.color)))return '';
  const better=alternative.move;
  return `다른 후보로는 ${object(better.piece)} ${better.from}에서 ${better.to}로 옮겨 ${alternative.benefit} 수도 있었습니다.`;
}

function balancedContinuation(response,grade) {
  if (!['equal-endgame-candidates','level-confirmed-line'].includes(grade?.evidence?.kind)
    || !response.complete || response.invalid) return '';
  const line=response.moves.slice(0,response.focus.length);
  const [first,second,third,fourth]=line;
  if (first?.piece==='p' && first.to[1]===(first.color==='w'?'7':'2')
    && second?.san.endsWith('+') && fourth?.san.endsWith('+')) {
    return `상대가 ${first.san}로 승격을 한 칸 앞두면 ${second.san}로 체크합니다. ${third.san}에는 ${fourth.san}로 다시 체크해 균형을 지킬 수 있습니다.`;
  }
  if (first?.san.endsWith('+') && third?.san.endsWith('+') && fourth)
    return `상대가 연달아 체크해도 ${first.san}에 ${second.san}, ${third.san}에 ${fourth.san}로 대응하는 수순이 있습니다.`;
  if (grade.evidence.kind==='level-confirmed-line' && third?.san.endsWith('+') && fourth?.piece==='k')
    return `예상 수순에서 ${first.san} ${second.san} 뒤 ${third.san}로 체크가 들어오면 왕을 ${fourth.to}로 옮겨 균형을 지킵니다.`;
  return '';
}

// A short statement of intent often misses why a move earned a great
// grade. Use only the bound runner-up and the reply shown in the lightbulb.
// Never infer a forced loss just because one engine line ends badly.
function greatChoiceText(move,response,alternative,grade) {
  const evidence=grade?.evidence;
  if (grade?.key!=='great' || evidence?.kind!=='decisive-alternative' || !alternative?.complete
    || alternative.invalid || alternative.comparison || response.invalid || !response.complete
    || response.drawClaim || response.score?.type!=='cp' || response.focus.incomplete
    || !alternative.result || !alternative.moves[1] || !response.moves[1])return '';
  const [option,reply]=alternative.moves,[answer,next]=response.moves;
  const pv=evidence.branches?.alternative?.pv;
  if (!pv || pv.length!==alternative.pv.length || pv.some((u,i)=>u!==alternative.pv[i])
    || option.before!==move.before || uciMove(option)===uciMove(move) || answer.before!==move.after)return '';
  const show=(line,end,start=0)=>{
    line.focus.length=Math.max(line.focus.length,end);
    return line.moves.slice(start,end).map(s=>s.san).join(' ');
  };
  const mate=verifiedMate(alternative);
  if (mate && mate.winner!==move.color && alternative.moves.length<=6)
    return `${option.san}로 두면 ${show(alternative,alternative.moves.length,1)} 순으로 체크메이트를 당할 수 있습니다.`;
  if (alternative.score?.type!=='cp')return '';
  const player=scoreValue(response.score,move.color),other=scoreValue(alternative.score,move.color);
  if (player-other<50)return '';
  const promotion=alternative.moves.findIndex(s=>s.color!==move.color && s.promotion);
  if (promotion>0 && promotion<6 && !response.moves.slice(0,promotion+1).some(s=>s.promotion)
    && !alternative.moves[promotion+1]?.captured)
    return `${show(alternative,promotion+1)} 순으로 두면 상대 폰이 ${PIECE_NAMES[alternative.moves[promotion].promotion]}${alternative.moves[promotion].promotion==='n'?'로':'으로'} 승격합니다.`;
  // A concrete attack that the principal reply addresses by retreating.
  if (!answer.captured && !move.captured && !move.san.endsWith('+') && !answer.san.endsWith('+')
    && ['q','b','n','r'].includes(answer.piece) && !next.captured && !next.san.endsWith('+')
    && new Chess(move.after).attackers(answer.from,move.color).includes(move.to)
    && !new Chess(answer.after).attackers(answer.to,move.color).includes(move.to)) {
    show(response,2);
    return `${answer.san}로 ${object(answer.piece)} 피하는 사이 ${next.san}로 ${object(next.piece)} 움직일 수 있습니다.`;
  }
  const result=line=>{
    const focus=line.moves.slice(0,6);
    const capture=focus.findIndex(s=>s.captured || s.promotion);
    if (capture<0)return null;
    let {end,incomplete}=exchangeEnd(line,capture);
    if (incomplete || end>MAX_INSIGHT_PLIES)return null;
    // A second check can delay the recapture beyond the first evasion.
    // Follow forcing checks to the next actual recapture, including the
    // recapture of the recapturing piece. Do not publish a partial gain.
    let probe=end;
    while (probe<line.moves.length && line.moves[probe].san.endsWith('+')) {
      if (probe+2>MAX_INSIGHT_PLIES || !line.moves[probe+1])return null;
      probe+=2;
    }
    const delayed=line.moves.slice(end,probe+1).findIndex((s,i)=>s.captured && earlierCapturer(line,end+i,s));
    if (delayed>=0) {
      const continued=exchangeEnd(line,end+delayed);
      if (continued.incomplete || continued.end>MAX_INSIGHT_PLIES)return null;
      end=continued.end;
    }
    if (line.moves.slice(0,end).some(s=>s.promotion))return null;
    const last=line.moves[end-1],position=new Chess(last.after);
    if (position.isGameOver() || position.isCheck() || position.moves({verbose:true})
      .some(s=>s.captured && (isReplyCapture(last,s) || earlierCapturer(line,end,s))))return null;
    const difference=pos=>materialBalance(pieces(pos)).difference*(move.color==='w'?1:-1);
    return {end,gain:difference(position)-difference(new Chess(move.before))};
  };
  const cost=result(alternative);
  if (cost?.gain<=-2 && cost.end>=2 && !response.moves.slice(0,cost.end).some(s=>s.color!==move.color && s.captured)) {
    const sequence=show(alternative,cost.end,1);
    if (cost.end===2 && isReplyCapture(option,reply))
      return `바로 ${option.san}로 ${object(option.captured)} 잡으면 상대가 ${reply.san}로 되잡아 ${object(option.piece)} 잃습니다. 이 교환은 ${-cost.gain}점 손해입니다.`;
    return `${option.san}로 두면 ${sequence} 순으로 이어져 이 시점에 기물 점수 ${-cost.gain}점을 잃습니다.`;
  }
  const benefit=result(response);
  if (benefit?.gain>=2 && (!cost || cost.gain<benefit.gain) && !(move.captured && benefit.gain<=VALUES[move.captured])) {
    const steps=response.moves.slice(0,benefit.end);
    const target=steps.filter(m=>m.color===move.color && m.captured)
      .sort((a,b)=>VALUES[b.captured]-VALUES[a.captured])[0];
    if (target && VALUES[target.captured]>=3) {
      const taken=steps.slice(steps.indexOf(target)+1).find(m=>m.color!==move.color
        && m.captured===target.piece && capturedSquare(m)===target.to);
      const last=steps.at(-1);
      const clause=taken?` ${taken.san}로 ${object(taken.captured)} 내주`+
        (isReplyCapture(taken,last)?`고 ${last.san}로 되잡으면`:`는 ${last.san===taken.san?'시점까지':last.san+'까지'} 계산하면`):' 이 장면에서';
      show(response,benefit.end);
      return `예상 수순에서 ${target.san}로 ${capturedSquare(target)}의 ${object(target.captured)} 잡습니다.${clause} 기물 점수 차이가 ${benefit.gain}점 좋아집니다.`;
    }
  }
  if (player>=-35 && other<=-100 && !reply.captured && !answer.captured
    && ![next,reply].some(s=>s.promotion || s.san.endsWith('#'))) {
    const threat=attackedBy(new Chess(reply.after),reply.to,reply.color).find(p=>['q','r','b','n'].includes(p.type)
      && new Chess(move.after).get(p.square)?.color===move.color && !new Chess(move.after).attackers(p.square,reply.color).includes(reply.from));
    if (threat) {
      show(alternative,2);
      return `${option.san}로 두면 상대가 ${reply.san}로 ${threat.square}의 ${object(threat.type)} 노릴 수 있습니다.`;
    }
  }
  return '';
}


// A capture can be the point of a defensive resource. Do not call the
// material taken on the final ply a blunder after the game has ended.
function drawnReply(line){
  if(!line?.complete || line.invalid || !line.moves.length || line.moves.length>NEAR_CONSEQUENCE_PLIES)return '';
  const last=line.moves.at(-1);
  if(!last.captured && !line.result?.terminal)return '';
  const board=new Chess(last.after);
  if(!board.isInsufficientMaterial() && !board.isStalemate())return '';
  line.focus.length=line.moves.length;
  line.focus.note='';
  return `${line.moves.map(m=>m.san).join(' ')} 수순에서는 ${drawComment(board)}`;
}

function goodMoveSummary(move,purpose,response,sacrificeFact='',openedRisk='',grade=null,alternative=null,alternativeCoach=null) {
  const verified=verifiedMate(response);
  const ending=endingOutcome(move,grade);
  if(verified && verified.winner!==move.color)return [verifiedMateFact(response,move.color),ending].filter(Boolean).join(' ');
  if(sacrificeFact)return sacrificeFact;
  if(response.offer && response.focus.payoff)return sacrificeExplanation(move,response);
  if(response.focus.initiative)return response.focus.initiative;
  if(grade?.mateEvidence?.kind==='retained-verified-mate-in-two' && verified?.winner===move.color) {
    const first=alternative?.moves[0],faster=verifiedMate(alternative);
    const option=first&&faster?.winner===move.color&&faster.distance===2
      ? `더 빠른 메이트로는 ${concreteMoveText(first,'possible')}`:'';
    return [purpose,'강제 체크메이트로 이어지는 수순을 유지합니다.',option].filter(Boolean).join(' ');
  }
  if(response.materialRecovery)return [purpose,materialRecoveryFact(response)].filter(Boolean).join(' ');
  const otherMate=shortAlternativeMate(move,alternative,verified);
  if(verified)return [purpose,verifiedMateFact(response,move.color),otherMate,ending].filter(Boolean).join(' ');
  if(ending)return [purpose,ending].filter(Boolean).join(' ');
  if(response.focus.replyTrade?.direct)return [purpose,response.focus.replyTrade.text].join(' ');
  const balance=!openedRisk && balancedContinuation(response,grade);
  if (balance)return purpose+' '+balance;
  const mate=response.moves.slice(0,NEAR_CONSEQUENCE_PLIES).find(step=>step.color===move.color && new Chess(step.after).isCheckmate());
  const trade=!openedRisk?(minorExchange(move,response)?.text
    || (response.focus.replyTrade?.lossOfCastling ? response.focus.replyTrade.text : '')):'';
  if(response.focus.plan && !mate && !otherMate && !trade && !openedRisk && !alternative?.comparison)
    return purpose+' '+response.focus.plan;
  if(openedRisk && !mate && purpose.includes('되잡을 수 있습니다.') && guardedTrade(move,response))
    return [openedRisk,otherMate||alternative?.comparison].filter(Boolean).join(' ');
  if (!mate && !openedRisk && !trade && !otherMate && purpose.length<=55) {
    const comparison=greatChoiceText(move,response,alternative,grade);
    if (comparison)return purpose+' '+comparison;
  }
  return [mate?`이 예상 수순에서는 ${mateFact(mate)}`:openedRisk?`${purpose} ${openedRisk}`:purpose,trade,
    otherMate||alternative?.comparison||shortAlternativePurpose(move,alternative,response,alternativeCoach)].filter(Boolean).join(' ');
}

// A defender may allow an exchange that still costs material. Follow the
// actual recapture and any further captures before describing the loss.
function guardedTrade(move,line) {
  const [take,retake]=line.moves,loss=line.nearLoss;
  if(!loss || loss.capture!==take || loss.end<2 || move.captured || retake?.from!==move.to
    || !isReplyCapture(take,retake) || take.promotion || retake.promotion || take.to===move.to
    || !new Chess(move.after).attackers(take.to,move.color).includes(move.to))return '';
  const sequence=line.moves.slice(0,loss.end);
  if(sequence.some((m,i)=>i>0 && !isReplyCapture(sequence[i-1],m)))return '';
  const follow=sequence.slice(2).map(m=>m.san).join(' ');
  return `${move.san}로 ${take.to}의 ${object(take.captured)} 지켜 ${take.san}에 ${retake.san}로 되잡을 수 있습니다.`
    +(follow?` 다만 ${follow}로 교환이 더 이어질 수 있습니다.`:'');
}

function nearMaterialRisk(move,line) {
  const loss=line.nearLoss;
  if(line.focus?.queenTrade?.text && line.score?.type!=='mate' && !line.focus.payoff && loss?.capture===line.moves[0])return line.focus.queenTrade.text;
  if(!loss || line.score?.type==='mate' || line.focus?.incomplete || line.focus?.payoff)return '';
  if(!loss.includesPriorCapture && line.consequence?.capture===loss.capture && line.consequence.loss===loss.loss) {
    const opening=openedMajorRisk(move,line);
    if(opening)return opening;
  }
  const timing=loss.ply===1?'바로 다음 수에':'이어지는 예상 수순에서는';
  const promoted=line.moves.slice(0,loss.end).some(step=>step.promotion);
  // A newly selected later major loss is not proof that this move opened its
  // attack. Retain established causes for the original consequence only.
  const action=guardedTrade(move,line) || (loss.kind!=='promotion' && line.consequence?.capture===loss.capture
    ?lossCause(move,line,loss.capture):`${timing} ${concreteMoveText(loss.capture,'possible')}`);
  const amount=loss.includesPriorCapture?loss.replyLoss:loss.loss;
  const scope=loss.includesPriorCapture?'실전 수 직후를 기준으로':'이 예상 수순에서는';
  return amount>0?`${action} ${scope} ${promoted?'교환과 승격을 반영하면':'교환 후'} ${side(move.color)}이 기물 점수 ${amount}점 손해를 봅니다.`:'';
}

const nearMaterialNote=line=>!line.focus.queenTrade && line.nearLoss?.includesPriorCapture && line.focus.note
  ?`앞선 포획부터 이어진 교환을 포함한 결과입니다. ${line.focus.note}`:line.focus.note;

function openedMajorRisk(move,line) {
  const consequence=line.consequence,capture=consequence?.capture;
  if(!line.complete || line.invalid || line.score?.type==='mate' || line.focus?.incomplete || line.focus?.payoff
    || !capture || capture.captured==='p' || consequence.distant || consequence.end>NEAR_CONSEQUENCE_PLIES)return '';
  const target=capturedSquare(capture),before=new Chess(move.before),after=new Chess(move.after),prefix=line.moves.slice(0,consequence.ply-1);
  if(target===move.to || before.get(target)?.color!==move.color || before.get(target)?.type!==capture.captured
    || after.get(target)?.color!==move.color || after.get(target)?.type!==capture.captured
    || !['b','r','q'].includes(capture.piece) || before.get(capture.from)?.color!==capture.color
    || before.get(capture.from)?.type!==capture.piece || after.get(capture.from)?.color!==capture.color
    || after.get(capture.from)?.type!==capture.piece
    || prefix.some(step=>[target,capture.from].includes(step.from)||[target,capture.from].includes(step.to)))return '';
  const matches=step=>step.from===capture.from&&capturedSquare(step)===target&&step.captured===capture.captured;
  if(legalCaptures(before,capture.color).some(matches) || !legalCaptures(after,capture.color).some(matches))return '';
  return `${lossCause(move,line,capture)} 이 예상 수순에서는 교환 후 ${side(move.color)}이 기물 점수 ${consequence.loss}점 손해를 봅니다.`;
}

const VALUES = {p:1,n:3,b:3,r:5,q:9,k:100};
const pieces = chess => chess.board().flat().filter(Boolean);
const targetName = piece => `${piece.square}의 ${PIECE_NAMES[piece.type]}`;
const capturedSquare = move => move.flags.includes('e') ? move.to[0]+move.from[1] : move.to;
const legalMoveCache=new WeakMap();

// attackers() includes pinned pieces. A threat in a teaching sentence needs a
// legal capture, not just an unobstructed geometric ray. Changing the turn is
// only a local probe; never alter the real game or retain a stale en-passant.
function legalMoves(chess,color) {
  let cached=legalMoveCache.get(chess);
  if(!cached){cached=new Map();legalMoveCache.set(chess,cached);}
  if(cached.has(color))return cached.get(color);
  const fen=chess.fen().split(' ');
  if(fen[1]!==color){fen[1]=color;fen[3]='-';}
  const moves=new Chess(fen.join(' ')).moves({verbose:true});
  cached.set(color,moves);
  return moves;
}
const legalCaptures=(chess,color)=>legalMoves(chess,color).filter(move=>move.captured && move.captured!=='k');
const legallyAttacked = (chess,square,color) => legalCaptures(chess,color).some(move=>capturedSquare(move)===square);
const legalGuard = (chess,square,guard,color) => legalCaptures(chess,color==='w'?'b':'w')
  .filter(move=>capturedSquare(move)===square)
  .some(capture=>new Chess(capture.after).moves({verbose:true}).some(reply=>reply.from===guard && reply.to===capture.to && reply.captured));
const attackedBy = (chess,square,color) => {
  const targets=legalCaptures(chess,color).filter(move=>move.from===square).map(move=>({square:capturedSquare(move),...chess.get(capturedSquare(move))}));
  const unique=[...new Map(targets.map(piece=>[piece.square,piece])).values()];
  // Kings cannot be captured, but a verified check can form the first half of
  // a check-and-attack. Other pinned pseudo-attacks remain excluded above.
  const king=pieces(chess).find(piece=>piece.color!==color && piece.type==='k');
  if(king && chess.turn()!==color && chess.isCheck() && chess.attackers(king.square,color).includes(square))unique.push(king);
  return unique;
};

function canSupport(chess,from,target,color) {
  if(chess.get(target)?.type==='k')return false;
  const probe=new Chess(chess.fen()),enemy=color==='w'?'b':'w';
  // Treat the occupied friendly square as the destination of a possible
  // exchange, then verify that the new defender would be free to recapture.
  // A knight is a valid placeholder on every rank; a pawn on ranks 1 or 8
  // would make the probe's FEN invalid. Its type cannot change this capture's
  // legality: the placeholder is removed before checking the defender's king.
  probe.remove(target);probe.put({type:'n',color:enemy},target);
  return legalCaptures(probe,color).some(move=>move.from===from && move.to===target);
}

function pawnPurposePlan(move,before,after) {
  if(move.piece!=='p' || move.captured)return '';
  const attacked=attackedBy(after,move.to,move.color).filter(piece=>!['p','k'].includes(piece.type)
    && !before.attackers(piece.square,move.color).includes(move.from)).sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  if(attacked.length) {
    const action=`${targetName(attacked[0])}${attacked[0].type==='n'?'를':'을'} 공격`;
    const defended=pieces(after).filter(piece=>piece.color===move.color && piece.type==='p' && piece.square!==move.to
      && legallyAttacked(before,piece.square,move.color==='w'?'b':'w')
      && legalGuard(after,piece.square,move.to,move.color) && !legalGuard(before,piece.square,move.from,move.color));
    const support=defended.length?`공격받던 ${defended.map(piece=>piece.square).join('·')}의 폰을 지키면서 `:'';
    return {kind:'attack',text:support+action+'합니다.',benefit:support+action+'할',targets:[attacked[0]],defendedPawns:defended};
  }
  const home=move.color==='w'?'1':'8', bishops=pieces(after).filter(piece=>piece.color===move.color && piece.type==='b' && piece.square[1]===home);
  const supported=pieces(after).filter(piece=>piece.color===move.color && piece.type==='p' && piece.square!==move.to
    && after.attackers(piece.square,move.color).includes(move.to) && canSupport(after,move.to,piece.square,move.color));
  const opening=bishops.find(bishop=>legalMoves(after,move.color).some(step=>step.from===bishop.square && step.to===move.from)
    && !legalMoves(before,move.color).some(step=>step.from===bishop.square && step.to===move.from));
  const blocked=bishops.find(bishop=>legalMoves(before,move.color).some(step=>step.from===bishop.square && step.to===move.to)
    && !legalMoves(after,move.color).some(step=>step.from===bishop.square && step.to===move.to));
  if(!opening && !blocked)return '';
  const support=supported.length ? `${supported.map(piece=>piece.square).join('·')}의 폰을 뒷받침` : '';
  let text=opening ? `${support?`${support}하고 `:''}${opening.square}의 비숍이 나올 길을 엽니다.`
    : support ? `${support}합니다.` : '';
  if(blocked && text)text+=` ${blocked.square}의 비숍이 갈 수 있는 대각선은 좁아집니다.`;
  const benefit=opening?`${support?`${support}하고 `:''}${opening.square}의 비숍이 나올 길을 열`
    :support?`${support}할`:'';
  return text?{kind:'pawn-plan',text,benefit,cost:blocked&&opening?`${blocked.square}의 비숍이 갈 수 있는 대각선은 좁아집니다.`:''}:null;
}
const pawnPurpose=(move,before,after)=>pawnPurposePlan(move,before,after)?.text||'';

// A connection is useful board information, not a promise that doubling wins.
// Both rooks must be free to recapture on the other's square: an absolute pin
// or an intervening piece must not produce a fictitious mutual defence.
function rookConnection(move,before,after) {
  if(move.piece!=='r' || move.captured)return null;
  const partner=pieces(after).find(piece=>piece.color===move.color && piece.type==='r' && piece.square!==move.to
    && before.get(piece.square)?.type==='r' && before.get(piece.square)?.color===move.color
    && (piece.square[0]===move.to[0] || piece.square[1]===move.to[1])
    && canSupport(after,move.to,piece.square,move.color) && canSupport(after,piece.square,move.to,move.color)
    && !(canSupport(before,move.from,piece.square,move.color) && canSupport(before,piece.square,move.from,move.color)));
  if(!partner)return null;
  const line=partner.square[0]===move.to[0]?`${move.to[0]}파일`:`${move.to[1]}번째 가로줄`;
  return {kind:'rook-connection',text:`${line}에 두 룩을 연결해 서로 지키게 합니다.`,
    benefit:`${line}에 두 룩을 연결해 서로 지키게 할`,squares:[move.to,partner.square]};
}

function absolutePin(position,attackerSquare) {
  const attacker=position.get(attackerSquare);
  if(!attacker || !['b','r','q'].includes(attacker.type))return [];
  const [file,rank]=[attackerSquare.charCodeAt(0)-97,Number(attackerSquare[1])-1],pins=[];
  for(const [df,dr] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
    if(attacker.type==='b' && (!df||!dr) || attacker.type==='r' && df&&dr)continue;
    let target=null;
    for(let f=file+df,r=rank+dr;f>=0&&f<8&&r>=0&&r<8;f+=df,r+=dr) {
      const square=String.fromCharCode(97+f)+(r+1),piece=position.get(square);
      if(!piece)continue;
      if(piece.color===attacker.color)break;
      if(!target) {if(piece.type==='k')break;target={square,type:piece.type};continue;}
      if(piece.type==='k')pins.push({attackerSquare,attackerType:attacker.type,targetSquare:target.square,targetType:target.type,kingSquare:square});
      break;
    }
  }
  return pins;
}

// A relative pin is not a legal restriction. Verify a real move of the
// screen and a legal queen capture before describing the exposed line.
function screenedQueen(move,after,targets) {
  if (!['b','r'].includes(move.piece) || !targets.length || after.isCheck()) return '';
  const queen=pieces(after).find(p=>p.type==='q' && p.color!==move.color);
  if (!queen || after.attackers(queen.square,move.color).includes(move.to)) return '';
  for (const target of targets) {
    if (target.type==='q' || !between(move.to,queen.square,target.square)) continue;
    const exposed=after.moves({square:target.square,verbose:true}).some(step=>
      !step.captured && !step.promotion && !/[+#]/.test(step.san)
      && new Chess(step.after).moves({square:move.to,verbose:true}).some(t=>t.to===queen.square && t.captured==='q'));
    if (exposed) return `퀸 앞에 상대적 핀을 겁니다. ${target.square}의 ${PIECE_NAMES[target.type]}${target.type==='n'?'가':'이'} 공격선에서 벗어나면 ${queen.square}의 퀸이 공격받습니다.`;
  }
  return '';
}

// One short explanation for a move, whether it was played, recommended or
// reached in lightbulb playback. A pattern alone never promises a gain.
function attackMotif(move,after,targets,tactics,line) {
  if(!tactics || move.promotion || /[kq]/.test(move.flags) || after.isGameOver())return null;
  const reply=line?.complete && !line.invalid && line.moves[0];
  const checked=after.isCheck(),check=tactics.checks[0];
  const checkByMover=checked && after.attackers(after.findPiece({type:'k',color:after.turn()})[0],move.color).includes(move.to);
  const taken=reply?.captured && capturedSquare(reply)===move.to;
  const discovery=tactics.discovered.slice().sort((a,b)=>VALUES[b.targetType]-VALUES[a.targetType])[0];
  const attack=targets.filter(t=>t.type!=='p');
  if(check) {
    const target=attack[0],piece=PIECE_NAMES[check.attackerType];
    const extra=check.double?` ${move.to}의 ${PIECE_NAMES[move.piece]}도 함께 체크하는 더블 체크입니다.`
      :target?` 동시에 ${move.to}에서 ${target.square}의 ${object(target.type)} 노립니다.`:'';
    return {kind:'discovered-check',text:`${check.vacated} 칸을 비워 ${check.attackerSquare}의 ${piece}이 ${check.kingSquare}의 왕을 공격하는 디스커버드 체크입니다.${extra}`};
  }
  const skewer=tactics.skewers[0];
  if(skewer && !taken)return {kind:'skewer',
    text:`${skewer.attackerSquare}의 ${PIECE_NAMES[skewer.attackerType]}으로 체크하면서 ${skewer.kingSquare}의 왕 뒤 ${skewer.targetSquare}의 ${object(skewer.targetType)} 노리는 스큐어입니다.`};
  if(discovery && (!attack.length || checked || VALUES[discovery.targetType]>VALUES[attack[0].type])) {
    const start=checkByMover?`${move.to}에서 체크하면서 `:'';
    return {kind:'discovery',text:`${start}${move.from} 칸을 비워 ${discovery.attackerSquare}의 ${PIECE_NAMES[discovery.attackerType]}이 ${discovery.targetSquare}의 ${object(discovery.targetType)} 공격하는 디스커버드 어택입니다.`};
  }
  if(taken)return null;
  if(checkByMover && attack.length) {
    return {kind:'checking-fork',text:`체크하면서 ${attack.slice(0,2).map(targetName).join('·')}도 겨냥하는 포크입니다.`};
  }
  if(checked)return null;
  if(attack.length>=2) {
    const pair=attack.slice(0,2),aim=`${pair.map(targetName).join('·')}${pair[1].type==='n'?'를':'을'} 동시에 공격`;
    return {kind:'fork',targets:pair,text:`${aim}하는 포크입니다.`,benefit:`${aim}하는 포크를 걸`};
  }
  const front=tactics.pieceSkewers[0];
  if(front)return {kind:'skewer',text:`${front.frontSquare}의 ${object(front.frontType)} 공격하는 스큐어입니다. ${PIECE_NAMES[front.frontType]}이 비키면 뒤에 있는 ${front.targetSquare}의 ${object(front.targetType)} 노릴 수 있습니다.`};
  const back=tactics.backRank[0];
  if(back)return {kind:'back-rank',text:back.attack
    ?`${back.exits} 칸이 막힌 상대 왕을 노립니다. 상대가 막지 않으면 ${back.to}에서 ${PIECE_NAMES[back.type]}으로 백랭크 메이트를 할 수 있습니다.`
    :`왕이 ${move.from}로 피할 길을 열어 백랭크 메이트를 막습니다. 이제 ${back.to}에서 체크를 받아도 왕이 빠져나올 수 있습니다.`};
  return null;
}

function tracedVictim(line,setupIndex,target,capture) {
  let square=target.targetSquare;
  const color=capture.color==='w'?'b':'w',atSetup=new Chess(line.moves[setupIndex].after).get(square);
  if(atSetup?.color!==color || atSetup.type!==capture.captured || target.targetType!==capture.captured)return false;
  for(const step of line.moves.slice(setupIndex+1,line.moves.indexOf(capture))) {
    if(step.captured && capturedSquare(step)===square)return false;
    if(step.color===color && step.from===square)square=step.to;
  }
  return square===capturedSquare(capture);
}

function tracedAttacker(line,setupIndex,square,type,capture) {
  const attacker=new Chess(line.moves[setupIndex].after).get(square);
  if(attacker?.color!==capture.color || attacker.type!==type)return false;
  for(const step of line.moves.slice(setupIndex+1,line.moves.indexOf(capture))) {
    if(step.captured && capturedSquare(step)===square)return false;
    if(step.color===capture.color && step.from===square)square=step.to;
  }
  return square===capture.from && type===capture.piece;
}

// Explain the setup in the same legal PV as the capture, in chronological
// order. A motif elsewhere on the board cannot stand in for this victim, and
// the existence of a motif is never proof that every defence loses material.
function tacticalLossSetup(line,capture) {
  const end=line.moves.indexOf(capture);
  if(!line.complete || line.invalid || end<1 || end>=NEAR_CONSEQUENCE_PLIES)return '';
  for(const [index,step] of line.moves.slice(0,end).entries()) {
    if(step.color!==capture.color)continue;
    const tactics=tacticalPatterns(step),after=new Chess(step.after);
    const discovery=tactics?.discovered.find(target=>tracedVictim(line,index,target,capture)
      && tracedAttacker(line,index,target.attackerSquare,target.attackerType,capture));
    if(discovery) {
      const action=`${side(step.color)} ${object(step.piece)} ${step.from}에서 ${step.to}로 옮겨${after.isCheck()?' 체크하면서':''} ${discovery.attackerSquare}의 ${PIECE_NAMES[discovery.attackerType]}이 ${discovery.targetSquare}의 ${object(discovery.targetType)} 공격할 길을 엽니다.`;
      return `이 예상 수순에서는 ${action} 이런 전술을 디스커버드 어택이라고 합니다. 이어서 ${concreteMoveText(capture,'possible')}`;
    }
    const skewer=tactics?.skewers.find(target=>tracedVictim(line,index,target,capture)
      && tracedAttacker(line,index,target.attackerSquare,target.attackerType,capture)
      && line.moves.slice(index+1,end).some(reply=>reply.color!==step.color && reply.piece==='k' && reply.from===target.kingSquare));
    if(skewer)return `이 예상 수순에서는 ${side(step.color)} ${PIECE_NAMES[skewer.attackerType]}이 ${skewer.attackerSquare}에서 체크하면서 ${skewer.kingSquare}의 왕 뒤 ${skewer.targetSquare}의 ${PIECE_NAMES[skewer.targetType]}도 겨냥하는 스큐어를 겁니다. 왕이 피한 뒤 ${concreteMoveText(capture,'possible')}`;
    const pin=absolutePin(after,step.to).find(target=>tracedVictim(line,index,target,capture)
      && legalCaptures(after,step.color).some(attack=>attack.from===step.to && capturedSquare(attack)===target.targetSquare)
      && (tracedAttacker(line,index,target.attackerSquare,target.attackerType,capture)
        || line.moves[index+1]?.from===target.targetSquare && line.moves[index+1]?.to===target.attackerSquare
          && line.moves[index+1]?.captured===target.attackerType)
      && !absolutePin(new Chess(step.before),step.from).some(previous=>previous.targetSquare===target.targetSquare && previous.kingSquare===target.kingSquare));
    if(pin)return `이 예상 수순에서는 ${side(step.color)} ${PIECE_NAMES[pin.attackerType]}${pin.attackerType==='n'?'가':'이'} ${pin.attackerSquare}에서 ${pin.targetSquare}의 ${object(pin.targetType)} ${pin.kingSquare}의 왕 앞에 핀으로 묶습니다. 이어지는 교환에서 ${concreteMoveText(capture,'possible')}`;
  }
  return '';
}

function lossCause(move,line,capture) {
  const square=capturedSquare(capture), victim=PIECE_NAMES[capture.captured], attacker=PIECE_NAMES[capture.piece];
  const before=new Chess(move.before), current=new Chess(move.after), atCapture=new Chess(capture.before);
  const prefix=line.moves.slice(0,line.moves.indexOf(capture));
  const stationary=current.get(square)?.color===move.color && current.get(square)?.type===capture.captured
    && !prefix.some(step=>step.from===square || step.to===square);
  const timing=line.moves[0]===capture ? '바로 다음 수에' : '이어지는 응수에서';
  const ending=`${timing} ${concreteMoveText(capture,'possible')}`;
  // The previous position already forced the defence. Describing the
  // resulting loss as neglecting a piece blames a choice that did not exist.
  if (before.isCheck() && before.moves().length===1)return ending;
  if (capture.flags.includes('e')) return `이 수로 인해 상대에게 앙파상을 허용해, ${ending}`;
  const setup=tacticalLossSetup(line,capture);
  if(setup)return setup;
  if (stationary) {
    const guards=current.attackers(square,move.color);
    if(!guards.length && !atCapture.attackers(square,move.color).length
      && before.get(square)?.color===move.color && !before.attackers(square,move.color).length
      && before.get(capture.from)?.type===capture.piece && before.get(capture.from)?.color===capture.color) {
      try {
        const fen=move.before.split(' ');fen[1]=capture.color;fen[3]='-';
        const earlier=new Chess(fen.join(' ')).move(uciMove(capture));
        if(earlier.captured===capture.captured)return `이미 공격받던 ${square}의 ${object(capture.captured)} 지키지 않아, ${ending}`;
      } catch { /* A pseudo-attack or pinned attacker does not establish an earlier threat. */ }
    }
    if (before.get(square)?.color===move.color && before.attackers(square,move.color).includes(move.from) && !guards.length) {
      return `이 수로 인해 ${object(capture.captured)} 지키던 ${PIECE_NAMES[move.piece]}${move.piece==='n'?'가':'이'} 자리를 떠나, ${ending}`;
    }
    if (before.get(square)?.color===move.color && ['b','r','q'].includes(capture.piece)
      && current.get(capture.from)?.type===capture.piece && current.get(capture.from)?.color===capture.color
      && !before.attackers(square,capture.color).includes(capture.from) && current.attackers(square,capture.color).includes(capture.from)) {
      return `이 수로 인해 상대 ${attacker}의 공격길이 열려, ${ending}`;
    }
    if (move.to===square && !before.isAttacked(move.from,capture.color)
      && current.get(capture.from)?.type===capture.piece && current.attackers(square,capture.color).includes(capture.from)) {
      return `이 수로 인해 ${victim}${capture.captured==='n'?'가':'이'} 상대 ${attacker}의 공격 범위에 놓여, ${ending}`;
    }
  }
  const fork=prefix.find((step,index)=>{
    if (step.color!==capture.color || step.to!==capture.from || step.piece!==capture.piece
      || prefix.slice(index+1).some(next=>[square,step.to].includes(next.from) || [square,step.to].includes(next.to))) return false;
    const targets=attackedBy(new Chess(step.after),step.to,step.color);
    return targets.some(p=>p.square===square && p.type===capture.captured) && targets.some(p=>p.square!==square && p.type!=='p');
  });
  if (fork) return `이 수로 인해 ${fork.san}에 상대 ${PIECE_NAMES[fork.piece]}의 동시 공격(포크)을 허용해, ${ending}`;
  if (prefix.at(-2)?.color===capture.color && prefix.at(-2).san.endsWith('+')) {
    return `예상 수순에서 ${prefix.at(-2).san}에 ${prefix.at(-1).san}로 체크를 피하면 ${concreteMoveText(capture,'possible')}`;
  }
  const king=pieces(atCapture).find(p=>p.color===move.color && p.type==='k');
  const guards=atCapture.attackers(square,move.color);
  const pinned=guards.find(guard=>{
    if (!king || guard===king.square) return false;
    const probe=new Chess(capture.before); probe.remove(guard);
    return !atCapture.isAttacked(king.square,capture.color) && probe.isAttacked(king.square,capture.color);
  });
  const recaptures=new Chess(capture.after).moves({verbose:true}).some(step=>step.to===capture.to && step.captured && guards.includes(step.from));
  if (pinned && !recaptures) {
    const defender=atCapture.get(pinned).type;
    if(before.get(square)?.color===move.color && legallyAttacked(before,square,capture.color)
      && !legalGuard(before,square,pinned,move.color)) return `이미 ${square}의 ${victim}${capture.captured==='n'?'가':'이'} 공격받고 있었지만 핀에 걸린 ${pinned}의 ${PIECE_NAMES[defender]}${defender==='n'?'가':'이'} 왕을 보호하느라 되잡을 수 없어, ${ending}`;
    return `이 수로 인해 ${object(capture.captured)} 지키는 ${pinned}의 ${PIECE_NAMES[defender]}${defender==='n'?'가':'이'} 핀에 걸려 되잡을 수 없어, ${ending}`;
  }
  if (!guards.length) return `${stationary?'':'이 예상 수순에서 '}${square}의 ${victim}${capture.captured==='n'?'가':'이'} 수비 없이 남아, ${ending}`;
  return line.moves[0]===capture?`이 예상 수순에서는 ${ending}`:`이어지는 예상 수순에서는 ${concreteMoveText(capture,'possible')}`;
}

function drawComment(position, continues=false) {
  if(position.isStalemate())return '상대가 둘 수 있는 합법적인 수가 없어 스테일메이트로 무승부입니다.';
  if(position.isInsufficientMaterial())return '체크메이트에 필요한 기물이 남지 않아 무승부입니다.';
  if(position.isThreefoldRepetition())return continues
    ? '같은 국면이 세 번 이상 나와 무승부를 청구할 수 있습니다.' : '같은 배치가 세 번 반복되어 무승부입니다.';
  if(position.isDrawByFiftyMoves())return continues
    ? '50수 동안 폰 이동이나 포획이 없어 무승부를 청구할 수 있습니다.' : '50수 동안 폰 이동이나 포획이 없어 무승부입니다.';
  return '';
}

function checkEvasion(move,before,after) {
  if(!before.isCheck())return '';
  const king=pieces(before).find(piece=>piece.color===move.color && piece.type==='k'),enemy=move.color==='w'?'b':'w';
  const checkers=king?before.attackers(king.square,enemy).map(square=>({square,...before.get(square)})):[];
  const captured=checkers.find(piece=>piece.square===capturedSquare(move) && piece.type===move.captured);
  let purpose;
  if(captured)purpose=`${captured.square}의 ${object(captured.type)} 잡아 체크를 해소합니다.`;
  else if(move.piece==='k')purpose=move.captured
    ?`왕으로 ${capturedSquare(move)}의 ${object(move.captured)} 잡으면서 체크를 피합니다.`
    :`왕을 ${move.to}로 옮겨 체크를 피합니다.`;
  else {
    const checker=checkers.find(piece=>['b','r','q'].includes(piece.type));
    if(!checker)return '';
    purpose=`${move.to}에서 ${checker.square}의 ${PIECE_NAMES[checker.type]}${checker.type==='n'?'와':'과'} 왕 사이를 막아 체크를 해소합니다.`;
  }
  if(move.promotion)purpose=`폰을 ${PIECE_NAMES[move.promotion]}${move.promotion==='n'?'로':'으로'} 승격하면서 ${purpose}`;
  if(after.isCheck())purpose+=' 동시에 상대 왕도 체크합니다.';
  else if(!after.isGameOver() && move.piece==='k' && move.captured==='q') {
    const rights=before.getCastlingRights(move.color);
    if(rights.k || rights.q)purpose+=` 왕이 움직여 ${side(move.color)}은 캐슬링 권리를 잃습니다.`;
  } else if(!captured && move.piece!=='k') {
    const chased=checkers.find(p=>p.type!=='p' && legalCaptures(after,move.color)
      .some(step=>step.from===move.to && step.to===p.square));
    if(chased)purpose+=` 동시에 ${chased.square}의 ${object(chased.type)} 공격합니다.`;
  }
  return purpose;
}

function defensivePurpose(move,tactics=tacticalPatterns(move)) {
  if(move.captured)return null;
  const block=tactics?.blocks.slice().sort((a,b)=>VALUES[b.protectedType]-VALUES[a.protectedType])[0];
  if(block) {
    const placement=`${block.blockSquare}에 ${object(move.piece)} 놓아 ${block.protectedSquare}의 ${PIECE_NAMES[block.protectedType]}에 걸린 핀을 `;
    const obstruction=`${block.blockSquare}에서 ${block.attackerSquare}의 ${PIECE_NAMES[block.attackerType]}${block.attackerType==='n'?'가':'이'} ${block.protectedSquare}의 ${object(block.protectedType)} 공격하던 길을 `;
    return block.kind==='unpin'?{kind:'unpin',text:placement+'풉니다.',benefit:placement+'풀'}
      :{kind:'block',text:obstruction+'막습니다.',benefit:obstruction+'막을'};
  }
  const defense=tactics?.discoveredDefenses.slice().sort((a,b)=>VALUES[b.protectedType]-VALUES[a.protectedType])[0];
  if(!defense)return null;
  const purpose=`${move.from} 칸을 비워 ${defense.defenderSquare}의 ${PIECE_NAMES[defense.defenderType]}${defense.defenderType==='n'?'가':'이'} 공격받던 ${defense.protectedSquare}의 ${object(defense.protectedType)} `;
  return {kind:'discovered-defense',protectedType:defense.protectedType,text:purpose+'지키게 합니다.',benefit:purpose+'지키게 할'};
}

function recordedForkCapture(move,{game,index}) {
  if (move.piece!=='n' || !['r','q'].includes(move.captured) || !game || index<3)return '';
  const check=game.moves[index-3],escape=game.moves[index-2];
  if (check?.piece!=='n' || !check.san.endsWith('+') || check.to!==move.from
    || escape?.piece!=='k' || escape.captured || check.after!==escape.before || escape.after!==move.before)return '';
  const checked=new Chess(check.after);
  if (!checked.attackers(escape.from,move.color).includes(move.from)
    || !attackedBy(checked,move.from,move.color).some(p=>p.square===move.to && p.type===move.captured))return '';
  return `${sanNumber(check)}로 왕과 ${move.to}의 ${object(move.captured)} 동시에 공격하는 포크를 걸었습니다. 왕이 ${escape.to}로 피한 뒤 ${move.san}로 ${object(move.captured)} 잡습니다.`;
}

function recordedCountercheck(move,{game,index}) {
  const capture=game?.moves[index],check=game?.moves[index+1];
  if(!isReplyCapture(move,capture) || !check?.san.endsWith('+') || capture.before!==move.after || check.before!==capture.after)return '';
  const offer=sacrificeCandidates(move).find(candidate=>candidate.square===move.to && candidate.captures.includes(uciMove(capture)));
  if(!offer)return '';
  return `실전에서는 ${sanNumber(capture)}로 ${object(move.piece)} 내준 뒤 ${sanNumber(check)}로 체크하며 반격했습니다.`;
}

// Give quiet moves a verifiable purpose. Use legal reachability rather than
// geometry alone: a pinned knight may not jump, a blocked rook may not enter.
// File status concerns pawns. A confrontation needs a legal rook capture
// along that file, not just two rooks with the same file letter.
function rookFilePlan(move,after,targets) {
  if(move.piece!=='r' || move.captured || after.isCheck())return null;
  const file=move.to[0],pawns=pieces(after).filter(p=>p.type==='p' && p.square[0]===file);
  if(pawns.some(p=>p.color===move.color))return null;
  const plan=(text,benefit,active=false)=>({kind:'file',text,benefit,active});
  if(pawns.length) {
    const pawn=targets.find(p=>p.type==='p' && p.square[0]===file);
    return pawn?plan(`상대 폰만 남은 ${file}파일(세미 오픈 파일)에서 ${pawn.square}의 폰을 압박합니다.`,
      `세미 오픈 파일에서 ${pawn.square}의 폰을 압박할`,true):null;
  }
  const rival=targets.find(p=>p.type==='r' && p.square[0]===file);
  if(rival && move.from[0]!==file)return plan(`열린 ${file}파일(오픈 파일)에서 ${rival.square}의 상대 룩에 도전합니다.`,
    `열린 ${file}파일(오픈 파일)에서 ${rival.square}의 룩에 도전할`,true);
  const label=`폰이 없는 ${file}파일(오픈 파일)`;
  const forward=legalMoves(after,move.color).some(m=>m.from===move.to && m.to[0]===file
    && (m.to[1]-move.to[1])*(move.color==='w'?1:-1)>0);
  if(move.from[0]!==file && forward)return plan(`룩으로 ${label}을 차지합니다.`,`룩으로 ${label}을 차지할`);
  return plan(`${label}에 룩을 배치합니다.`,`${label}에 룩을 배치할`);
}

function quietActivity(move,before,after) {
  if(move.captured || move.promotion || /[+#]$/.test(move.san) || before.isCheck() || /[kq]/.test(move.flags))return null;
  const {piece,color,from,to}=move;
  const own=pieces(after).filter(p=>p.color===color && p.square!==to);
  const home=color==='w'?'1':'8';
  const legal=legalMoves(after,color).filter(m=>m.from===to && !m.captured && !m.promotion);
  const plan=(text,benefit)=>({kind:'activity',text,benefit});
  // Name the next move only as a possibility. The opponent gets a turn first.
  if(piece==='p') {
    const ahead=Number(to[1])+(color==='w'?1:-1);
    const squares=[-1,1].map(offset=>String.fromCharCode(to.charCodeAt(0)+offset)+ahead)
      .filter(square=>/^[a-h][2-7]$/.test(square) && !after.get(square) && canSupport(after,to,square,color));
    if(squares.length) {
      const enemy=color==='w'?'b':'w';
      const access=legalMoves(after,enemy).find(m=>squares.includes(m.to) && ['n','b','r','q'].includes(m.piece)
        && new Chess(m.after).moves({square:to,verbose:true}).some(capture=>capture.to===m.to && capture.captured===m.piece));
      if(access)return plan(`${to}의 폰이 ${access.to} 칸을 지킵니다. 상대가 ${access.from}의 ${object(access.piece)} 그곳에 두면 폰으로 잡을 수 있습니다.`,`${access.to} 칸을 지킬`);
      return plan(`폰을 ${from}에서 ${to}로 밀어 ${squares.join('·')} 칸을 지킵니다.`,`${squares.join('·')} 칸을 지킬`);
    }
  }
  const supported=own.filter(p=>p.type!=='k' && after.attackers(p.square,color).includes(to)
    && !before.attackers(p.square,color).includes(from) && canSupport(after,to,p.square,color))
    .sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  const guard=supported[0];
  if(guard && (['k','q','r'].includes(piece) || guard.type!=='p' || ![home,color==='w'?'2':'7'].includes(guard.square[1]))) {
    const target=`${guard.square}의 ${object(guard.type)}`;
    return plan(`${to}에서 ${target} 새로 지킵니다.`,`${target} 지킬`);
  }
  if(piece==='r') {
    const file=to[0],pawns=pieces(after).filter(p=>p.type==='p' && p.square[0]===file);
    const front=pawns.find(p=>p.color===color && (Number(p.square[1])-Number(to[1]))*(color==='w'?1:-1)>0
      && after.attackers(p.square,color).includes(to) && canSupport(after,to,p.square,color));
    if(front)return plan(`${front.square}의 폰을 뒤에서 룩으로 지킵니다.`,`${front.square} 폰을 뒤에서 지원할`);
  }
  if(piece==='k' && own.length<=6) {
    const distance=square=>Math.max(Math.abs(square.charCodeAt(0)-100.5),Math.abs(Number(square[1])-4.5));
    if(distance(to)<distance(from))return plan(`왕을 ${to}로 옮겨 중앙에 한 걸음 더 다가갑니다.`,'왕을 중앙에 더 가까이 둘');
  }
  const next=legal.filter(m=>!before.attackers(m.to,color).includes(from) && m.to!==from);
  const probe=next.find(m=>m.san.endsWith('+') && !legallyAttacked(new Chess(m.after),m.to,color));
  if(probe)return plan(`${to}에서 다음 수에 ${probe.to}로 가며 체크할 길을 만듭니다.`,`${probe.to}에서 체크할 길을 만들`);
  const jump=next.find(m=>['c4','c5','d3','d6','e3','e6','f4','f5'].includes(m.to));
  if(jump)return plan(`${object(piece)} ${to}로 옮겨 ${jump.to} 칸을 제어합니다.`,`${jump.to} 칸을 제어할`);
  return null;
}

// A conditional recapture is a board fact. Never infer it just from an
// attack map: taking the protected piece can uncover a check on the king.
function guardExample(move,after,target,line) {
  if (!line?.complete || line.invalid || !line.moves.length) return '';
  const attacker=line.moves[0];
  const takes=legalCaptures(after,after.turn()).filter(t=>capturedSquare(t)===target.square && !t.promotion);
  if (capturedSquare(attacker)===target.square) {
    const retake=line.moves[1];
    if (retake?.from===move.to && isReplyCapture(attacker,retake))
      return ` ${attacker.san}에 ${retake.san}로 되잡을 수 있습니다.`;
    return '';
  }
  for (const take of takes) {
    const answer=new Chess(take.after).moves({square:move.to,verbose:true})
      .find(m=>isReplyCapture(take,m) && !m.promotion);
    if (answer) return ` 상대가 ${take.from}의 ${PIECE_NAMES[take.piece]}${take.piece==='n'?'로':'으로'} 잡으면 ${move.to}의 ${PIECE_NAMES[answer.piece]}${answer.piece==='n'?'로':'으로'} 되잡을 수 있습니다.`;
  }
  return '';
}

function castlingPurpose(move,after,line) {
  const rank=move.color==='w'?'1':'8',rook=(move.flags.includes('k')?'f':'d')+rank;
  const purpose=`캐슬링해 왕을 ${move.to}로 옮기고 룩을 ${rook}로 꺼냅니다.`;
  if (!line?.complete || line.invalid || !line.moves.length) return purpose;
  if (after.isCheck()) return purpose+' 동시에 체크합니다.';
  const partner=pieces(after).find(p=>p.color===move.color && p.type==='r' && p.square!==rook
    && canSupport(after,rook,p.square,move.color) && canSupport(after,p.square,rook,move.color));
  if (partner) return purpose+` 이제 ${partner.square}·${rook}의 두 룩이 서로 지킵니다.`;
  const pawnRank=move.color==='w'?'2':'7';
  const shield=pieces(after).filter(p=>p.type==='p' && p.color===move.color && p.square[1]===pawnRank
    && Math.abs(p.square.charCodeAt(0)-move.to.charCodeAt(0))<=1);
  if (shield.length===3) return `캐슬링으로 왕을 ${shield.map(p=>p.square).join('·')} 폰 뒤에 두고 룩을 ${rook}로 꺼냅니다.`;
  const file=rook[0],pawns=pieces(after).filter(p=>p.type==='p' && p.square[0]===file);
  if (!pawns.some(p=>p.color===move.color)) return purpose+` 룩이 놓인 ${file}파일은 ${pawns.length?'상대 폰만 남은 세미 오픈':'양쪽 폰이 없는 오픈'} 파일입니다.`;
  return purpose;
}

function frontPasser(board,square,color) {
  return isPassedPawn(board,square,color) && !board.findPiece({type:'p',color}).some(other=>
    other[0]===square[0] && (other[1]-square[1])*(color==='w'?1:-1)>0);
}

function passerDetail(move,after,reply) {
  if(move.piece!=='p' || move.captured || move.promotion || after.isCheck()
    || reply?.captured && capturedSquare(reply)===move.to)return '';
  const step=move.color==='w'?1:-1,rank=Number(move.to[1]),left=step===1?8-rank:rank-1;
  if(left>3 || !frontPasser(after,move.to,move.color))return '';
  const stop=move.to[0]+(rank+step),block=after.get(stop);
  if(block && block.color!==move.color)
    return `통과 폰을 ${move.to}까지 밀었지만 ${stop}의 상대 ${PIECE_NAMES[block.type]}${block.type==='n'?'가':'이'} 앞을 막고 있습니다.`;
  const guard=after.attackers(move.to,move.color).find(p=>after.get(p).type==='p' && canSupport(after,p,move.to,move.color));
  if(guard)return `통과 폰을 ${move.to}까지 밀어붙입니다. ${guard}의 폰이 이 통과 폰을 지킵니다.`;
  return '';
}

function captureStructure(move,before,after,reply,passersOnly) {
  if (move.captured!=='p' || move.promotion || reply?.promotion || reply?.san.endsWith('#'))return '';
  const men=pieces(after),opponent=after.turn(),taken=capturedSquare(move);
  const follow=reply && new Chess(reply.after);
  const passed=men.filter(p=>p.color===move.color && p.type==='p'
    && frontPasser(after,p.square,move.color)
    && (!follow || follow.get(p.square)?.color===move.color && frontPasser(follow,p.square,move.color))
    && (p.square===move.to ? !isPassedPawn(before,move.from,move.color)
      : !isPassedPawn(before,p.square,move.color)))
    .sort((a,b)=>move.color==='w'?b.square[1]-a.square[1]:a.square[1]-b.square[1]);
  if (passed.length) {
    const p=passed[0].square;
    const remaining=move.color==='w'?8-Number(p[1]):Number(p[1])-1;
    const guard=move.to!==p && canSupport(after,move.to,p,move.color);
    const extra=guard?` ${move.to}의 ${PIECE_NAMES[move.piece]}${move.piece==='n'?'가':'이'} 이 폰을 지킵니다.`:
      remaining<=2?` 승격까지 ${remaining===1?'한':'두'} 칸 남았습니다.`:'';
    return `${p}에 통과 폰이 생깁니다.${extra}`;
  }
  const wasPassed=frontPasser(before,taken,opponent);
  if (wasPassed && (opponent==='w'?Number(taken[1])>=5:Number(taken[1])<=4)) {
    return `상대 통과 폰의 승격을 막았습니다.`;
  }
  if(passersOnly)return '';
  const pawnTarget=legalCaptures(before,opponent).find(m=>m.from===taken && m.captured!=='p'
    && m.to!==move.from && !legallyAttacked(after,m.to,opponent));
  if (pawnTarget)return `${pawnTarget.to}의 ${object(pawnTarget.captured)} 공격하던 폰을 제거합니다.`;
  if(!reply)return '';
  const isolated=men.find(p=>p.type==='p' && p.color===opponent && p.square!==reply.from
    && Math.abs(p.square.charCodeAt(0)-taken.charCodeAt(0))===1
    && !men.some(q=>q.type==='p' && q.color===opponent && Math.abs(q.square.charCodeAt(0)-p.square.charCodeAt(0))===1));
  if(isolated)return `상대의 ${isolated.square} 폰은 양옆 파일에 도와줄 폰이 없어 고립폰이 됩니다.`;
  return '';
}

function doubledPawns(move,after,reply) {
  if(move.piece!=='p' || !move.captured || move.promotion || move.from[0]===move.to[0])return '';
  const pair=pieces(after).filter(p=>p.type==='p' && p.color===move.color && p.square[0]===move.to[0]);
  if(pair.length!==2 || reply?.captured && pair.some(p=>p.square===capturedSquare(reply)))return '';
  return `${pair.map(p=>p.square).join('·')}에 더블폰(겹폰)이 생깁니다. 같은 파일의 두 폰은 서로를 지킬 수 없습니다.`;
}

function avoidsDoubledPawns(move,line,alternative) {
  const [candidate,response]=alternative.moves;
  if(!line.complete || line.invalid || !alternative.complete || alternative.invalid
    || !candidate || candidate.before!==move.before || candidate.piece==='p' || candidate.to!==move.to
    || !move.captured || move.piece!=='p' || candidate.captured!==move.captured
    || /[+#]/.test(move.san+candidate.san) || isReplyCapture(candidate,response))return null;
  const effect=doubledPawns(move,new Chess(move.after),line.moves[0]);
  if(!effect)return null;
  return {reply:`${move.san}로 ${object(move.captured)} 잡으면 ${effect}`,
    alternative:`대신 ${candidate.san}로 같은 ${object(move.captured)} 잡으면 ${move.from}의 폰을 그대로 두고 더블폰을 피할 수 있습니다.`};
}

function capturePurpose(move,before,after,targets,line,passersOnly=false) {
  if (line && (!line.complete || line.invalid))return '';
  const reply=line?.moves[0];
  // Do not describe a lasting structure or a new threat if the capturing
  // piece immediately disappears from the line under discussion.
  if (isReplyCapture(move,reply)) return '';
  const doubled=doubledPawns(move,after,reply);
  const structure=captureStructure(move,before,after,reply,passersOnly||!!doubled);
  if(passersOnly)return structure;
  if(!doubled && structure && !targets.some(p=>p.type!=='p'))return structure;
  if(doubled && structure)return `${doubled} 대신 ${structure}`;
  if(!reply)return doubled;
  if (move.piece==='p') {
    const pawns=pieces(after).filter(p=>p.type==='p'),file=move.from[0];
    const rook=pieces(after).find(p=>p.color===move.color && p.type==='r' && p.square[0]===file
      && after.attackers(move.from,move.color).includes(p.square));
    const opened=rook && !pawns.some(p=>p.square[0]===file && p.color===move.color);
    const effect=opened?`${rook.square} 룩 앞의 ${file}파일이 ${pawns.some(p=>p.square[0]===file)?'반쯤 열립니다(세미 오픈 파일)':'열립니다(오픈 파일)'}.`:'';
    const change=effect||pawnFileChange(move,after);
    if (doubled) return [doubled,change].filter(Boolean).join(' ');
    if (effect) return effect;
    if (change && !targets.some(p=>p.type!=='p')) return change;
  }
  if (legallyAttacked(after,move.to,after.turn()))return '';
  const target=targets.find(p=>p.type!=='p' && !before.attackers(p.square,move.color).includes(move.from));
  if (target) return `동시에 ${target.square}의 ${object(target.type)} 공격합니다.`;
  if (move.captured!=='p') return `상대는 ${move.to}에서 바로 되잡을 수 없습니다.`;
  return '';
}

function basicMoveComment(move,context={}) {
  const before=new Chess(move.before), after=insightPosition(move,true,context), enemy=move.color==='w'?'b':'w';
  if (after.isCheckmate()) return [concreteMoveText(move),matePattern(move)].filter(Boolean).join(' ');
  const draw=drawComment(after,Boolean(context.game?.moves[context.index]));
  if(draw)return draw;
  const evasion=checkEvasion(move,before,after);
  if(evasion) {
    if (!context.continuation?.complete || after.isGameOver())return evasion;
    if (before.moves().length===1)return evasion+' 이 국면에서 가능한 유일한 수입니다.';
    if (move.piece==='k' && !move.captured && !after.isCheck()) {
      const rights=before.getCastlingRights(move.color);
      if(rights.k || rights.q)return evasion+` 왕을 움직여 ${side(move.color)}은 캐슬링 권리를 잃습니다.`;
      const [check,escape]=context.continuation.moves;
      if (check?.san.endsWith('+') && escape?.piece==='k' && !escape.captured && !escape.san.endsWith('#')
        && !context.continuation.focus?.plan)
        return evasion+` 상대가 ${check.san}로 다시 체크하면 ${escape.to}로 물러날 수 있습니다.`;
      const active=kingActivity(move,before,after);
      if(active)return evasion+' '+active;
    }
    return evasion;
  }
  if (move.promotion) return concreteMoveText(move);
  if (move.flags.includes('k') || move.flags.includes('q')) return castlingPurpose(move,after,context.continuation);
  const fork=recordedForkCapture(move,context);
  if(fork && !move.san.endsWith('+'))return fork;
  const targets=attackedBy(after,move.to,move.color).filter(piece=>piece.type!=='k').sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  const tactics=tacticalPatterns(move);
  const motif=attackMotif(move,after,targets,tactics,context.continuation);
  if (move.san.endsWith('+')) {
    if(!motif)return moveText(move);
    return move.captured?`${motifAction(move,motif,'statement')} ${motif.text}`:motif.text;
  }
  if (move.captured && isRecapture(move,context)) {
    const text=`${capturedSquare(move)}의 ${object(move.captured)} 되잡습니다.`;
    const purpose=capturePurpose(move,before,after,targets,context.continuation,!!motif);
    return [text,motif?.text,purpose].filter(Boolean).join(' ');
  }
  const pawnPlan=pawnPurpose(move,before,after);
  const defense=defensivePurpose(move,tactics);
  if(defense)return defense.kind==='discovered-defense'&&defense.protectedType==='p'&&pawnPlan
    ?`${pawnPlan} ${defense.text}`:defense.text;
  const trade=neutralExchange(move,context.continuation,context);
  if(trade) {
    const file=rookFilePlan(move,after,targets);
    return file?.active?`${file.text} ${trade.text}`:trade.text;
  }
  if(motif)return (move.captured?moveText(move)+' ':'')+motif.text;
  if (move.captured) {
    const countercheck=recordedCountercheck(move,context);
    return [moveText(move),countercheck||capturePurpose(move,before,after,targets,context.continuation)].filter(Boolean).join(' ');
  }
  const promotionEscape=tactics?.promotionEscapes[0];
  if(promotionEscape)return `공격받던 ${object(move.piece)} ${move.to}로 피하면서 ${promotionEscape.promotionSquare} 승격칸도 계속 지킵니다.`;
  if(pawnPlan) {
    const passed=passerDetail(move,after,context.continuation?.moves[0])||positionalPawnPurpose(move);
    if(passed.startsWith('통과 폰'))return `${pawnPlan} ${passed}`;
    if(['d4','d5','e4','e5'].includes(move.to) && !pawnPlan.includes('공격')) {
      const central=attackedBy(after,move.to,move.color).find(p=>p.type==='p' && ['d4','d5','e4','e5'].includes(p.square));
      const empty=['d4','e4','d5','e5'].find(square=>!after.get(square)
        && after.attackers(square,move.color).includes(move.to) && canSupport(after,move.to,square,move.color));
      const idea=central?`${move.to}의 폰으로 ${central.square}의 상대 폰을 공격합니다.`
        :`중앙 ${move.to}에 폰을 세워 ${empty?empty+' 칸을 제어합니다.':'공간을 확보합니다.'}`;
      return `${idea} ${pawnPlan}`;
    }
    return pawnPlan;
  }
  const defended=pieces(after).filter(piece=>piece.color===move.color && piece.square!==move.to && piece.type!=='k'
    && legallyAttacked(before,piece.square,enemy) && legalGuard(after,piece.square,move.to,move.color)
    && !legalGuard(before,piece.square,move.from,move.color)).sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  if (defended.length) return `공격받던 ${defended[0].square}의 ${object(defended[0].type)} 지킵니다.`
    +guardExample(move,after,defended[0],context.continuation);
  const centers=['d4','e4','d5','e5'].filter(square=>after.attackers(square,move.color).includes(move.to) && canSupport(after,move.to,square,move.color));
  const development=['n','b'].includes(move.piece) && move.from[1]===(move.color==='w'?'1':'8') && Number(move.before.split(' ')[5])<=10;
  const freshTarget=targets.find(piece=>!before.attackers(piece.square,move.color).includes(move.from));
  const pin=absolutePin(after,move.to).find(p=>targets.some(t=>t.square===p.targetSquare));
  if (pin && !legallyAttacked(after,move.to,enemy)) {
    const retreat=legallyAttacked(before,move.from,enemy);
    const intro=retreat?`공격받던 ${object(move.piece)} ${move.to}로 피하면서 `:development?`${object(move.piece)} 전개하며 `:'';
    return `${intro}${pin.targetSquare}의 ${object(pin.targetType)} ${pin.kingSquare}의 왕 앞에 핀으로 묶습니다. 이 기물이 공격선에서 벗어나면 왕이 체크를 받습니다.`;
  }
  const queenLine=screenedQueen(move,after,targets);
  if (queenLine && !legallyAttacked(after,move.to,enemy)) {
    const intro=legallyAttacked(before,move.from,enemy)?`공격받던 ${object(move.piece)} ${move.to}로 피합니다.`
      :development?`${object(move.piece)} ${move.to}로 전개합니다.`:`${move.to}에서 퀸을 겨냥합니다.`;
    return intro+' '+queenLine;
  }
  if (development) {
    const supported=centers.filter(square=>after.get(square)?.color===move.color && after.get(square).type==='p');
    if (supported.length) {
      const empty=centers.filter(square=>!after.get(square));
      const aim=freshTarget?`${targetName(freshTarget)}${freshTarget.type==='n'?'를':'을'} 공격하고 `
        :empty.length?`${empty.join('·')} 칸을 제어하고 `:'';
      return `${aim}중앙 ${supported.join('·')}의 폰을 지키며 ${object(move.piece)} 전개합니다.`;
    }
    if (freshTarget) {
      const otherCenters=centers.filter(square=>square!==freshTarget.square);
      return `${targetName(freshTarget)}${freshTarget.type==='n'?'를':'을'} 공격${otherCenters.length?`하고 ${otherCenters.join('·')} 칸도 제어하며`:'하며'} ${object(move.piece)} 전개합니다.`;
    }
    if(centers.length)return `중앙의 ${centers.join('·')} 칸을 겨냥하며 ${object(move.piece)} 전개합니다.`;
    const activity=quietActivity(move,before,after);
    return activity?`${object(move.piece)} ${move.to}로 전개합니다. ${activity.text.replace(`${object(move.piece)} ${move.to}로 옮겨 `,'')}`:`${object(move.piece)} 전개합니다.`;
  }
  const escaping=legallyAttacked(before,move.from,enemy) && !legallyAttacked(after,move.to,enemy);
  const filePlan=rookFilePlan(move,after,targets);
  if(filePlan?.active && (!freshTarget || freshTarget.square[0]===move.to[0]))return filePlan.text;
  if (freshTarget) return `${escaping?`공격받던 ${object(move.piece)} ${move.to}로 피하면서 `:''}${targetName(freshTarget)}${freshTarget.type==='n'?'를':'을'} 공격합니다.`;
  if (move.piece==='k') {
    const active=kingActivity(move,before,after);
    if(active)return active;
  }
  const positionalPawn=passerDetail(move,after,context.continuation?.moves[0])||positionalPawnPurpose(move);
  if (escaping) return `공격받던 ${object(move.piece)} ${move.to}로 피합니다.${positionalPawn.startsWith('통과 폰')?` ${positionalPawn}`:''}`;
  if(positionalPawn)return positionalPawn;
  const connection=rookConnection(move,before,after);
  if(connection)return connection.text;
  if (move.piece==='p' && ['d','e'].includes(move.to[0]) && ['4','5'].includes(move.to[1])) return `중앙에 폰을 세워${centers.length?` ${centers.join('·')} 칸을 제어합니다.`:' 공간을 확보합니다.'}`;
  if(filePlan)return filePlan.text;
  if (centers.length) {
    const pawn=centers.find(square=>after.get(square)?.type==='p' && after.get(square).color===move.color);
    if (pawn) return `${object(move.piece)} ${move.to}에 두어 중앙 ${pawn}의 폰을 뒷받침합니다.`;
    return `${object(move.piece)} ${move.to}에 두어 중앙의 ${centers.join('·')} 칸을 제어합니다.`;
  }
  return quietActivity(move,before,after)?.text || `${object(move.piece)} ${move.from}에서 ${move.to}로 옮깁니다.`;
}

function kingActivity(move,before,after) {
  const color=move.color,enemy=after.turn(),men=pieces(after);
  if (men.some(p=>p.type==='q') && men.length>12)return '';
  const distance=(a,b)=>Math.max(Math.abs(a.charCodeAt(0)-b.charCodeAt(0)),Math.abs(a[1]-b[1]));
  const own=men.filter(p=>p.type==='p' && p.color===color),pawns=men.filter(p=>p.type==='p' && p.color===enemy);
  const attacked=legalCaptures(after,color).find(s=>s.from===move.to && distance(move.from,s.to)>1);
  if(attacked)return `${move.to}에서 왕이 직접 ${attacked.to}의 ${object(attacked.captured)} 공격합니다.`;
  const next=p=>p.square[0]+(Number(p.square[1])+(p.color==='w'?1:-1));
  const blocked=pawns.find(p=>next(p)===move.to);
  if(blocked)return `왕이 ${move.to} 칸을 차지해 ${blocked.square}의 상대 폰이 직진하지 못합니다.`;
  const guard=own.find(p=>distance(p.square,move.to)===1 && distance(p.square,move.from)>1 && legalGuard(after,p.square,move.to,color));
  if (guard)return `${move.to}에서 왕이 직접 ${guard.square}의 ${isPassedPawn(after,guard.square,color)?'통과 ':''}폰을 지킵니다.`;
  const opposing=men.find(p=>p.type==='k' && p.color===enemy);
  if (opposing && !men.some(p=>!['p','k'].includes(p.type)) && distance(move.to,opposing.square)===2
    && (move.to[0]===opposing.square[0] || move.to[1]===opposing.square[1])) {
    const middle=String.fromCharCode((move.to.charCodeAt(0)+opposing.square.charCodeAt(0))/2)+((Number(move.to[1])+Number(opposing.square[1]))/2);
    if(!after.get(middle))return `두 왕이 한 칸을 사이에 두고 마주 봅니다. 상대 왕은 ${middle} 칸으로 들어올 수 없습니다.`;
  }
  const runner=pawns.find(p=>distance(move.to,p.square)<distance(move.from,p.square) && isPassedPawn(after,p.square,enemy)
    && distance(next(p),move.to)===1 && distance(next(p),move.from)>1 && !after.get(next(p)));
  if(runner)return `상대 통과 폰에 다가가 ${runner.square} 폰이 전진할 ${next(runner)} 칸을 지킵니다.`;
  return '';
}

// Candidate cards and reviewed moves use the same factual, board-specific
// language. This describes a purpose, never a promise of a win or a new grade.
export function describeHumanMove(move,context={}) {
  return move ? basicMoveComment(move,context) : '';
}

// A positional recommendation needs a reason visible on the board. Do not turn
// a balanced recapture into the explanation for an engine's positional verdict.
function coachPlan(move,continuation=null) {
  const before=new Chess(move.before), after=new Chess(move.after), enemy=move.color==='w'?'b':'w';
  const targets=attackedBy(after,move.to,move.color).filter(piece=>piece.type!=='k').sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  const fresh=targets.filter(piece=>!before.attackers(piece.square,move.color).includes(move.from));
  const centers=['d4','e4','d5','e5'].filter(square=>after.attackers(square,move.color).includes(move.to) && canSupport(after,move.to,square,move.color));
  const developed=['n','b'].includes(move.piece) && move.from[1]===(move.color==='w'?'1':'8') && Number(move.before.split(' ')[5])<=10;
  const defended=pieces(after).filter(piece=>piece.color===move.color && piece.square!==move.to && piece.type!=='k'
    && legallyAttacked(before,piece.square,enemy) && legalGuard(after,piece.square,move.to,move.color)
    && !legalGuard(before,piece.square,move.from,move.color)).sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
  if (move.san.endsWith('#')) return {kind:'mate',move};
  if(before.isCheck()) {
    const king=pieces(before).find(piece=>piece.color===move.color && piece.type==='k');
    const checker=king&&before.attackers(king.square,enemy).includes(capturedSquare(move))&&move.captured;
    return {kind:'check-evasion',move,benefit:checker?`체크하는 ${targetName({square:capturedSquare(move),type:move.captured})}${move.captured==='n'?'를':'을'} 잡아 체크를 해소할`
      :move.piece==='k'?'체크를 피할':'왕 앞을 막아 체크를 해소할'};
  }
  const tactics=tacticalPatterns(move);
  const motif=attackMotif(move,after,targets,tactics,continuation);
  if (move.san.endsWith('+')) return {kind:'check',move,motif};
  const defense=defensivePurpose(move,tactics);
  if(defense)return {...defense,move};
  const trade=neutralExchange(move,continuation);
  if(trade)return {kind:'exchange',move,trade,benefit:`${PIECE_NAMES[move.piece]} 교환을 제안할`};
  // A capture's immediate target is its main effect. A secondary attack after
  // that capture is not the opportunity the player necessarily missed.
  if(move.captured)return {kind:'capture',move,motif};
  if(motif?.kind==='fork')return {...motif,move};
  if(motif)return {kind:motif.kind,move,motif};
  const filePlan=rookFilePlan(move,after,targets);
  if(filePlan?.active && (!fresh[0] || fresh[0].square[0]===move.to[0]))return {...filePlan,move};
  const pin=absolutePin(after,move.to).find(p=>targets.some(t=>t.square===p.targetSquare));
  if(pin && !legallyAttacked(after,move.to,enemy))return {kind:'pin',move,
    benefit:`${pin.targetSquare}의 ${object(pin.targetType)} ${pin.kingSquare}의 왕 앞에 핀으로 묶을`};
  const relative=screenedQueen(move,after,targets);
  if(relative && !legallyAttacked(after,move.to,enemy))return {kind:'pin',move,motif:{text:relative}};
  const pawnPlan=pawnPurposePlan(move,before,after);
  if(pawnPlan)return {...pawnPlan,move};
  if (defended.length) return {kind:'defend',move,targets:[defended[0]],benefit:`공격받던 ${targetName(defended[0])}${defended[0].type==='n'?'를':'을'} 지킬`};
  if (developed) return {kind:'develop',move,centers,targets:fresh,benefit:fresh.length
    ? `${targetName(fresh[0])}${fresh[0].type==='n'?'를':'을'} 공격하며 전개할`
    : centers.length ? `중앙의 ${centers.join('·')} 칸을 제어하며 전개할` : `${object(move.piece)} 전개할`};
  if (legallyAttacked(before,move.from,enemy) && !legallyAttacked(after,move.to,enemy)) return {kind:'escape',move,targets:fresh,
    benefit:`상대의 공격을 피${fresh.length?`하면서 ${targetName(fresh[0])}${fresh[0].type==='n'?'를':'을'} 공격할`:'할'}`};
  if (fresh.length) return {kind:'attack',move,targets:[fresh[0]],benefit:`${targetName(fresh[0])}${fresh[0].type==='n'?'를':'을'} 공격할`};
  const connection=rookConnection(move,before,after);
  if(connection)return {...connection,move};
  const detail=passerDetail(move,after,continuation?.moves[0]);
  if(detail)return {kind:'pawn-plan',move,motif:{text:detail}};
  const positionalPawn=positionalPawnPurpose(move);
  if(positionalPawn) {
    const benefit=positionalPawn.replace(/^통과 폰을 [a-h][1-8]로 전진시켜 /,'').replace(/남겨둡니다\.$/,'남겨둘').replace(/만듭니다\.$/,'만들');
    return {kind:'pawn-plan',move,benefit};
  }
  if(filePlan)return {...filePlan,move};
  if (centers.length) return {kind:'center',move,centers,benefit:`중앙의 ${centers.join('·')} 칸을 제어할`};
  const activity=quietActivity(move,before,after);
  return activity?{...activity,move}:{kind:'move',move};
}

function coachAlternative(line,optional=false) {
  const move=line.moves[0];
  if (!move) return null;
  const plan=coachPlan(move,{...line,moves:line.moves.slice(1)});
  // Captures, castling, promotions and checks retain every effect in moveText.
  const text=plan.kind==='exchange'?`대신 ${side(move.color)}은 ${plan.trade.text.replace(/제안합니다\.$/,'제안할 수 있었습니다.')}`
    :plan.kind==='activity'?`대신 ${side(move.color)} ${PIECE_NAMES[move.piece]}${move.piece==='n'?'가':'이'} ${move.from}에서 ${move.to}로 이동해 ${plan.benefit} 수 있었습니다.`
    :plan.kind==='check-evasion'?`대신 ${side(move.color)} ${object(move.piece)} ${move.from}에서 ${move.to}로 옮겨 ${plan.benefit} 수 있었습니다.${move.san.endsWith('+')?' 동시에 상대 왕도 체크합니다.':''}`
    :plan.motif && move.san.endsWith('+')
    ? optional?`다른 후보로는 ${motifAction(move,plan.motif,'possible')}`:`대신 ${motifAction(move,plan.motif,'alternative')}`
    :move.captured || move.promotion || /[+#]$/.test(move.san) || /[kq]/.test(move.flags) || !plan.benefit
    ? recommendedMove(line,optional)
    : `대신 ${side(move.color)} ${object(move.piece)} ${move.from}에서 ${move.to}로 옮겨 ${plan.benefit} 수 있었습니다.`;
  const payoff=alternativeCombinationFact(line)||alternativePayoffFact(line);
  return {...plan,text:[text,plan.motif?.text,plan.cost,payoff].filter(Boolean).join(' ')};
}

function alternativeExplanation(move,line,existing=null,optional=false) {
  if(line.comparison)return line.comparison;
  if(line.pv[0]===uciMove(move))return '이 깊이에서는 실전 수와 같은 수가 추천됩니다. '
    +basicMoveComment(move,{continuation:{...line,moves:line.moves.slice(1)}});
  if(line.focus.counterplay)return line.focus.counterplay.text;
  let text=existing||coachAlternative(line,optional)?.text||recommendedMove(line,optional);
  const mate=verifiedMate(line);
  // This is one complete legal example with a matching winner and distance.
  // It is not proof that every defensive move loses or that the played move
  // removed a mate. The two branches keep their own scores and board anchors.
  if(mate?.winner===move.color && line.moves.length>1 && !text.includes('체크메이트'))text+=` ${verifiedMateFact(line,move.color)}`;
  return text;
}

function coachOpportunity(move,alternative) {
  if (!alternative) return '';
  const actual=coachPlan(move), after=new Chess(move.after), better=alternative.move;
  if (alternative.kind==='develop' && actual.kind!=='develop' && !['n','b'].includes(move.piece)) {
    return `${move.captured?`${object(move.captured)} 잡기보다 `:''}${object(better.piece)} 먼저 전개할 기회를 놓쳤습니다.`;
  }
  if (alternative.kind==='defend') {
    const target=alternative.targets[0];
    const attacker=legalCaptures(after,after.turn()).find(m=>capturedSquare(m)===target.square && m.captured===target.type);
    if (attacker && !legalGuard(after,target.square,move.to,move.color)) {
      const result=new Chess(attacker.after);
      const retake=result.moves({verbose:true}).some(m=>isReplyCapture(attacker,m));
      return `${move.san} 뒤에는 ${attacker.from}의 ${PIECE_NAMES[attacker.piece]}${attacker.piece==='n'?'가':'이'} ${target.square}의 ${object(target.type)} 공격합니다.`+
        (retake?'':` ${attacker.san}로 잡으면 바로 되잡을 수 없습니다.`);
    }
  }
  if (['fork','attack'].includes(alternative.kind)) {
    const targets=alternative.targets.filter(target=>!(move.captured===target.type && capturedSquare(move)===target.square));
    const actualTargets=attackedBy(after,move.to,move.color);
    if (targets.some(target=>!actualTargets.some(actual=>actual.square===target.square))) return alternative.kind==='fork' && targets.length>=2
      ? `${PIECE_NAMES[better.piece]}${better.piece==='n'?'로':'으로'} 두 기물을 동시에 공격할 기회를 놓쳤습니다.`
      : `${targets.map(targetName).join('·')}${targets.at(-1).type==='n'?'를':'을'} 공격할 기회를 놓쳤습니다.`;
  }
  return '';
}

function missedFreeCapture(move,line,reply) {
  const capture=line?.moves[0];
  if(!line?.complete || line.invalid || line.moves.length<3 || !capture?.captured || capture.color!==move.color
    || capture.promotion || line.score?.type==='mate' && mateWinner(line.score)!==move.color
    || move.captured===capture.captured && capturedSquare(move)===capturedSquare(capture))return '';
  const after=new Chess(capture.after);
  if(after.moves({verbose:true}).some(reply=>reply.captured===(capture.promotion||capture.piece)
    && capturedSquare(reply)===capture.to))return '';
  const exchange=exchangeEnd(line,0),tail=exchangeEnd(line,line.moves.length-1);
  if(exchange.incomplete || exchange.end>MAX_INSIGHT_PLIES || tail.incomplete)return '';
  const sign=move.color==='w'?1:-1,initial=materialBalance(pieces(new Chess(move.before))).difference*sign;
  const gain=position=>materialBalance(pieces(position)).difference*sign-initial;
  if(gain(new Chess(line.moves[exchange.end-1].after))<VALUES[capture.captured]
    ||gain(line.final)<VALUES[capture.captured])return '';
  // A later capture can still take the same piece. Follow the target,
  // including a move away from the initial square before it is taken.
  const square=capturedSquare(capture);
  if (reply?.complete && !reply.invalid) {
    let target=square;
    for (const [i,step] of reply.moves.slice(0,6).entries()) {
      if (step.color!==move.color && step.from===target) {
        if (step.promotion)break;
        target=step.to;
      }
      if (step.color!==move.color || step.captured!==capture.captured || capturedSquare(step)!==target)continue;
      const first=reply.moves[0],sequence=reply.moves.slice(0,i+1).map(m=>m.san).join(' ');
      const cost=first.san.endsWith('+')?`먼저 ${first.san}로 체크를 받습니다.`
        :first.captured?`상대가 먼저 ${first.san}로 ${object(first.captured)} 잡습니다.`
        :first.piece==='p' && reply.moves[2]?.from===first.to && i>=3
          ?`그사이 상대 폰이 ${first.from}에서 ${reply.moves[2].to}까지 전진합니다.`:'';
      return {end:i+1,reason:`${capture.san}로 ${square}의 ${object(capture.captured)} 바로 잡을 수 있었습니다. ${move.san} 뒤에도 ${sequence} 순서로 같은 기물을 잡을 수 있습니다.${cost?' '+cost:''}`};
    }
  }
  return {reason:`${square}의 ${object(capture.captured)} 잡아도 바로 되잡히지 않았는데, 그 기회를 놓쳤습니다.`};
}

function alternativePromotionFact(move,line) {
  if(!move.promotion || !line?.complete || line.invalid)return '';
  let square=move.from;
  for(const [index,step] of line.moves.slice(0,NEAR_CONSEQUENCE_PLIES).entries()) {
    if(step.color!==move.color || step.piece!=='p' || step.from!==square)continue;
    if(step.promotion)return index>0 && step.promotion!==move.promotion
      ?`이 대안의 예상 수순에서는 ${move.from}의 폰을 ${PIECE_NAMES[step.promotion]}${step.promotion==='n'?'로':'으로'} 승격합니다.`:'';
    square=step.to;
  }
  return '';
}

function coachReply(line) {
  const move=line.moves[0];
  if (!move) return '';
  const plan=coachPlan(move,{...line,moves:line.moves.slice(1)});
  if(plan.motif)return `${motifAction(move,plan.motif,'possible')} ${plan.motif.text}`;
  if(['exchange','discovered-defense','block','unpin','activity','pawn-plan','develop','defend','escape','file','center','rook-connection','fork','pin'].includes(plan.kind)
    && plan.benefit && !move.captured && !move.promotion && !/[+#]$/.test(move.san))return plan.kind==='exchange'
    ?`상대는 ${plan.trade.text.replace(/제안합니다\.$/,'제안할 수 있습니다.')}`
    :`상대는 ${object(move.piece)} ${move.from}에서 ${move.to}로 옮겨 ${plan.benefit} 수 있습니다.`;
  if (!move.captured && !move.promotion && !/[+#]$/.test(move.san)) {
    const targets=attackedBy(new Chess(move.after),move.to,move.color).filter(piece=>!['p','k'].includes(piece.type)).sort((a,b)=>VALUES[b.type]-VALUES[a.type]);
    if (targets.length) return `상대는 ${object(move.piece)} ${move.from}에서 ${move.to}로 옮겨 ${targetName(targets[0])}${targets[0].type==='n'?'를':'을'} 공격할 수 있습니다.`;
    if(move.piece==='p' && line.complete && !line.invalid) {
      const target=legalCaptures(new Chess(move.after),move.color).find(s=>s.from===move.to && s.captured==='p');
      if(target) {
        const next=line.moves[1];
        const answer=next?.from===target.to && next.piece==='p' && !next.promotion
          ?(next.to===move.to && next.captured==='p'?` ${next.san}로 상대 폰을 잡는 응수가 있습니다.`
            :!next.captured?` ${next.san}로 밀어 공격을 피할 수 있습니다.`:''):'';
        if(answer)line.focus.length=Math.max(2,line.focus.length);
        return `상대는 ${move.san}로 ${target.to} 폰을 공격합니다.`+answer;
      }
    }
  }
  return firstMoveFact(line);
}

function exceptionalMoveComment(move,context={}) {
  return basicMoveComment(move,context);
}

// A victim captured in both examples is not evidence that the played move
// uniquely exposed it. Compare the original stationary piece on both boards,
// never a different same-type piece that later reaches that square.
function sharedCapture(move,reply,alternative) {
  const capture=reply.consequence?.capture;
  if(!capture || !reply.complete || reply.invalid || !alternative.complete || alternative.invalid
    || reply.consequence.distant || reply.nearLoss && reply.nearLoss.loss!==reply.consequence.loss)return '';
  const square=capturedSquare(capture),before=new Chess(move.before),after=new Chess(move.after);
  if(before.get(square)?.type!==capture.captured || before.get(square)?.color!==move.color
    || after.get(square)?.type!==capture.captured || after.get(square)?.color!==move.color || move.from===square)return '';
  const stationary=(moves,index)=>!moves.slice(0,index).some(step=>step.from===square || step.to===square || step.captured&&capturedSquare(step)===square);
  const actualIndex=reply.moves.indexOf(capture);
  if(!stationary(reply.moves,actualIndex) || reply.moves.slice(0,reply.consequence.end).filter(step=>step.captured && step.color!==move.color).length!==1)return '';
  const index=alternative.moves.findIndex((step,index)=>index<NEAR_CONSEQUENCE_PLIES && step.color!==move.color
    && step.captured===capture.captured && capturedSquare(step)===square && stationary(alternative.moves,index));
  if(index<0)return '';
  return `실전 수 뒤와 대안의 예상 수순 모두에서 ${square}의 ${side(move.color)} ${PIECE_NAMES[capture.captured]}${capture.captured==='n'?'가':'이'} 잡히는 예시입니다.`;
}

function compareContinuations(move,reply,alternative) {
  if([reply,alternative].some(line=>line.invalid || !line.complete || line.score?.type!=='cp' || !line.moves.length
    || line.focus.incomplete || line.drawClaim) || alternative.focus.counterplay || alternative.comparison)return null;
  const [first,next,follow]=reply.moves.slice(0,reply.focus.length);
  const [other,counter,finish]=alternative.moves.slice(0,alternative.focus.length);
  if(!first || !other || uciMove(other)===uciMove(move) || move.promotion || other.promotion)return null;
  const checked=step=>step?.san.endsWith('+');
  // When both moves check, naming the king's destination alone doesn't
  // explain the difference. Compare the next turn and let the lamp replay
  // the same continuation. Only use the lines already verified for this game.
  if(checked(move) && first.piece==='k' && !first.captured && !checked(first) && !checked(reply.moves[1])
    && checked(other) && !other.captured && !move.captured && reply.moves[1] && !reply.moves[1].captured
    && !reply.moves[1].promotion && alternative.moves[1] && !alternative.moves[1].captured
    && !checked(alternative.moves[1]) && checked(alternative.moves[2]) && !alternative.moves[2].captured
    && alternative.moves[2].from===other.to && !alternative.moves[2].promotion) {
    const [,,again,retreat]=alternative.moves;
    const returns=retreat?.piece==='k' && !retreat.captured && retreat.to===alternative.moves[1].from;
    const close=returns?` 이 수순에서 왕은 ${retreat.to}로 돌아갑니다.`:'';
    reply.focus.length=Math.max(reply.focus.length,2);
    alternative.focus.length=Math.max(alternative.focus.length,returns?4:3);
    return {reply:`${move.san}에 왕이 ${first.to}로 피하면 이 수순에서는 ${reply.moves[1].san}로 체크가 끊깁니다.`,
      alternative:`${other.san}부터 두면 ${alternative.moves[1].san} 뒤 ${again.san}로 다시 체크할 수 있습니다.`+close};
  }
  const differentKings=move.piece==='k' && other.piece==='k' && !other.captured && !move.captured
    && !checked(move) && !checked(other) && !/[kq]/.test(move.flags+other.flags);
  if(differentKings && counter && !checked(counter)) {
    const avoided=!new Chess(other.after).moves({verbose:true}).some(m=>uciMove(m)===uciMove(first) && checked(m));
    if(checked(first) && next && avoided) {
      const chase=checked(follow)
        ?`${move.to}로 가면 ${sanSequence([first,next,follow])}로 연속 체크를 받습니다.`
        :`${move.to}에 왕을 두면 상대가 ${first.san}로 체크할 수 있습니다.`;
      return {reply:chase,alternative:`${other.san}로 두면 같은 체크를 피할 수 있습니다. 이때 예상되는 응수는 ${counter.san}입니다.`};
    }
    if (!checked(first)) {
      const attacked=new Chess(other.after),chosen=new Chess(move.after);
      const target=legalCaptures(attacked,move.color).find(m=>m.from===other.to && m.captured!=='p'
        && !legalCaptures(chosen,move.color).some(t=>t.from===move.to && t.to===m.to));
      if (target && target.to!==first.from && first.to!==target.to) {
        return {reply:`${move.to}에서는 왕이 ${target.to}의 ${object(target.captured)} 공격하지 못합니다.`,
          alternative:`${other.san}로 두면 왕이 직접 ${object(target.captured)} 위협합니다. 상대의 예상 응수는 ${counter.san}입니다.`};
      }
      if (next && uciMove(first)===uciMove(counter) && first.piece==='r' && next.piece==='r'
        && !first.captured && !next.captured && !checked(next)) {
        const pawn=pieces(new Chess(first.after)).find(p=>p.type==='p' && p.color===move.color && p.square[0]===first.to[0]
          && isPassedPawn(new Chess(first.after),p.square,move.color)
          && Number(p.square[1])===(move.color==='w'?7:2)
          && first.to===(p.square[0]+(move.color==='w'?8:1)));
        if (pawn && attacked.attackers(pawn.square,move.color).includes(other.to)
          && !chosen.attackers(pawn.square,move.color).includes(move.to))
          return {reply:`${first.san}로 상대 룩이 ${pawn.square} 통과 폰의 승격 칸을 막습니다.`,
            alternative:`${other.san}로 왕을 붙이면 ${counter.san} 뒤에도 왕이 ${pawn.square}의 폰을 지켜 줍니다.`};
      }
    }
  }
  if (checked(first) && !first.captured && next && !checked(next) && !checked(other)) {
    const afterOther=new Chess(other.after);
    const repeated=counter && uciMove(first)===uciMove(counter);
    if (checked(follow) && repeated && checked(counter) && finish && !checked(finish)
      && !new Chess(finish.after).moves({verbose:true}).some(m=>uciMove(follow)===uciMove(m) && checked(m))) {
      return {reply:`${sanSequence([first,next,follow])}로 두 번 연속 체크를 받습니다.`,
        alternative:`${other.san} 뒤에도 첫 체크는 가능하지만 ${counter.san}에 ${finish.san}로 응하면 같은 두 번째 체크는 없습니다.`};
    }
    if(!afterOther.moves({verbose:true}).some(m=>uciMove(m)===uciMove(first) && checked(m))) {
      if(uciMove(other)===uciMove(next) && !next.captured && !next.promotion) {
        return {reply:`${first.san}로 체크를 받으면 ${next.san}로 대응할 수 있습니다.`,
          alternative:`처음부터 ${other.san}로 두면 상대가 ${first.to}에서 같은 체크를 할 수 없습니다.`};
      }
      if(checked(follow) && !follow.captured && !follow.promotion)
        return {reply:`${sanSequence([first,next,follow])}로 두 번 연속 체크를 받습니다.`,
          alternative:`${other.san}로 두면 ${first.to}에서 시작하는 상대의 연속 체크를 피할 수 있습니다.`};
    }
  }
  if (move.captured && move.to===other.to && other.captured===move.captured && !checked(other)
    && move.piece!==other.piece && !first.captured && ['q','r','b','n'].includes(first.piece)) {
    const alternativeBoard=new Chess(other.after);
    const same=alternativeBoard.moves({verbose:true}).find(m=>uciMove(m)===uciMove(first));
    if (same && new Chess(same.after).moves({verbose:true}).some(m=>m.from===other.to && m.to===first.to && m.captured===first.piece)
      && !new Chess(first.after).moves({verbose:true}).some(m=>m.to===first.to && m.captured===first.piece)) {
      return {reply:`${move.san}로 잡으면 상대가 ${first.san}로 들어와도 그 ${object(first.piece)} 바로 잡을 수 없습니다.`,
        alternative:`${other.san}로 같은 ${object(move.captured)} 잡으면 ${other.to}의 ${PIECE_NAMES[other.piece]}${other.piece==='n'?'가':'이'} ${first.to}까지 지킵니다.`};
    }
  }
  if(finish?.captured && !other.captured && !checked(other) && !checked(counter) && !finish.promotion
    && finish.from===other.to && !counter.captured && !first.captured && !checked(first)
    && legalCaptures(new Chess(other.after),move.color).some(m=>uciMove(m)===uciMove(finish))
    && legalCaptures(new Chess(move.after),move.color).some(m=>m.from===move.to && m.to===finish.to && m.captured===finish.captured)
    && move.piece!==other.piece) {
    return {reply:`${move.san}로 ${finish.to}의 ${object(finish.captured)} 공격해도 상대에게는 ${first.san} 응수가 있습니다.`,
      alternative:`${other.san}로 같은 목표를 노리면 ${counter.san} 뒤 ${finish.san}로 직접 잡는 수순이 있습니다.`};
  }
  if(move.captured && move.captured===other.captured && move.to!==other.to && !checked(first)
    && first.captured && !next?.captured && follow?.from===first.to && !follow.promotion
    && ['q','r'].includes(follow.captured) && !alternative.moves.slice(0,4).some(m=>m.captured===follow.captured && m.to===follow.to)
    && !new Chess(follow.after).moves({verbose:true}).some(m=>isReplyCapture(follow,m))) {
    return {reply:`${move.san} 뒤 ${first.san} ${next.san} ${follow.san}로 이어지면 상대가 ${follow.to}의 ${object(follow.captured)} 잡습니다.`,
      alternative:`${other.san}로 ${other.to}의 ${object(other.captured)} 잡는 편이 더 나았습니다.`};
  }
  return null;
}

function mistakeDetails(move,before,after,grade,reply,alternativeLine) {
  const alternative=coachAlternative(alternativeLine),opponent=reply.moves[0],consequence=reply.consequence;
  if(grade.evidence?.kind==='unchallenged-open-file' && opponent && alternativeLine.moves.length>=4) {
    const [enter,wait,take,back]=alternativeLine.moves;
    return {summary:grade.evidence.reason,
      responseFact:`상대는 ${opponent.san}로 응수해도 ${take.to}의 룩을 그대로 둘 수 있습니다.`,
      alternativeFact:`${enter.san}로 열린 ${enter.to[0]}파일(오픈 파일)에서 룩 교환을 제안합니다. ${wait.san} 뒤 ${take.san} ${back.san} 순으로 양쪽 룩이 하나씩 사라집니다.`};
  }
  let alternativeFact=alternativeExplanation(move,alternativeLine,alternative?.text);
  const promotionPlan=alternativePromotionFact(move,alternativeLine);
  if(promotionPlan)alternativeFact+=` ${promotionPlan}`;
  const shortMateMiss=missedMateTwo(move,grade,alternativeLine);
  if(opponent?.san.endsWith('#') && alternativeLine.moves.length) {
    let stillMated=false;
    try {stillMated=new Chess(alternativeLine.moves[0].after).move(reply.pv[0]).san.endsWith('#');} catch { /* A blocked mating move is no longer legal. */ }
    if(!stillMated)alternativeFact+=' 실전 수 뒤에 가능했던 즉시 체크메이트를 막습니다.';
  }
  let responseFact=coachReply(reply);
  const materialRisk=nearMaterialRisk(move,reply);
  const commonCapture=sharedCapture(move,reply,alternativeLine),trade=minorExchange(move,reply)?.text;
  const resolvedTrade=reply.focus.replyTrade,pawnPin=reply.focus.pawnPin;
  if(commonCapture)responseFact=commonCapture;
  else if(materialRisk)responseFact=materialRisk;
  else if(consequence && !consequence.distant)responseFact=lossCause(move,reply,consequence.capture);
  else if(trade)responseFact=trade;
  else if(resolvedTrade)responseFact=resolvedTrade.text;
  else if(pawnPin?.text)responseFact=pawnPin.text;
  else if(opponent?.captured && reply.focus.incomplete)responseFact=responseFact.replace(/있습니다\.$/,'있지만, 후속 응수가 부족해 교환의 최종 결과는 아직 확인되지 않았습니다.');
  const opportunity=coachOpportunity(move,alternative);
  const freeCapture=missedFreeCapture(move,alternativeLine,reply);
  if(grade.evidence?.kind==='missed-safe-capture' && alternativeLine.complete
    && grade.evidence.branches.alternative.pv[0]===alternativeLine.pv[0]) {
    const take=alternativeLine.moves[0];
    alternativeFact=`${side(take.color)}이 ${take.from}의 ${PIECE_NAMES[take.piece]}${take.piece==='n'?'로':'으로'} ${capturedSquare(take)}의 ${object(take.captured)} 먼저 잡을 수 있었습니다. 상대가 곧바로 ${object(take.piece)} 되잡을 수 없는 자리입니다.`;
  }
  // Winning evaluations can remain mates on both branches. An immediately
  // available legal finish is still the concrete opportunity this move missed.
  const immediateMateMiss=grade.key==='miss' && !move.san.endsWith('#')
    && (alternativeLine.moves[0]?.san.endsWith('#') || new Chess(move.before).moves().some(san=>san.endsWith('#')));
  const draw=!reply.moves.length?drawComment(reply.final,reply.drawClaim):'';
  const verified=verifiedMate(reply),mateExplanation=verifiedMateFact(reply,move.color);
  const timing=!verified && !draw && reply.score?.type!=='mate' && !alternativeLine.focus.counterplay
    ?retreatTiming(move,reply,alternativeLine):null;
  if(timing?.reply)responseFact=timing.reply;
  if(timing?.alternative)alternativeFact=timing.alternative;
  const comparison=!verified && !draw && !timing && !materialRisk && !commonCapture && !freeCapture
    && !promotionPlan && !reply.materialRecovery && !resolvedTrade && !pawnPin && !grade.evidence?.reason
    && (!consequence || consequence.distant)
    ? avoidsDoubledPawns(move,reply,alternativeLine)||compareContinuations(move,reply,alternativeLine):null;
  if(comparison) {
    responseFact=comparison.reply;
    alternativeFact=comparison.alternative;
  }
  const ownMate=reply.moves.slice(0,NEAR_CONSEQUENCE_PLIES).find(step=>step.color===move.color && new Chess(step.after).isCheckmate());
  if(draw)responseFact=draw;
  if(verified)responseFact=mateExplanation;
  else if(ownMate)responseFact=`이 예상 수순에서는 ${mateFact(ownMate)}`;
  let reason;
  if(immediateMateMiss)reason='한 수에 끝낼 수 있는 체크메이트 기회를 놓쳤습니다.';
  else if(shortMateMiss)reason='두 수로 끝낼 수 있는 체크메이트 기회를 놓쳤습니다.';
  else if(draw)reason=draw;
  else if(verified)reason=mateExplanation;
  else if(ownMate)reason=responseFact;
  else if(reply.score?.type==='mate' && mateWinner(reply.score)!==move.color)reason=`분석은 상대 메이트를 예상하지만, 전체 수순은 아직 확인되지 않았습니다.${responseFact?` ${responseFact}`:''}`;
  else if(before.score.type==='mate' && mateWinner(before.score)===move.color && mateWinner(reply.score)!==move.color)reason='이 수 뒤에도 메이트가 이어지는지는 이번 수순에서 확인되지 않았습니다.';
  else if(commonCapture)reason=commonCapture;
  else if(reply.materialRecovery)reason=materialRecoveryFact(reply);
  else if(timing)reason=timing.reason;
  else if(comparison)reason=comparison.reply;
  else if(materialRisk)reason=materialRisk;
  else if(consequence && !consequence.distant)reason=responseFact;
  else if(resolvedTrade?.lossOfCastling) {
    const recapture=reply.moves[1];
    const support=move.piece==='p' && !move.captured && recapture?.from===move.to && reply.moves[0]?.captured==='p'
      ?`${sanNumber(move)}로 ${reply.moves[0].to} 폰을 지킵니다. `:'';
    reason=support+resolvedTrade.text;
  }
  else if(pawnPin)reason=[pawnPin.purpose,pawnPin.text].filter(Boolean).join(' ');
  else if(freeCapture) {
    reason=freeCapture.reason;
    if(freeCapture.end) {
      reply.focus.length=Math.max(reply.focus.length,freeCapture.end);
    }
  }
  else if(promotionPlan)reason='';
  else if(opportunity && alternative.kind==='attack' && responseFact && !opponent?.san.endsWith('+')
    && !opponent?.captured && !reply.focus.incomplete && reply.complete && alternativeLine.complete
    && reply.moves.length>1 && alternativeLine.moves.length>1)reason=responseFact;
  else if(opportunity)reason=opportunity+(opponent?.san.endsWith('+')&&responseFact?` ${responseFact}`:'');
  else if(trade)reason=trade;
  else if(consequence?.distant)reason=reply.complete && !reply.invalid && responseFact && opponent
    && (opponent.captured || opponent.san.endsWith('+'))?responseFact:basicMoveComment(move);
  else if(consequence)reason=distantRisk(consequence);
  else reason=responseFact;
  const survivingMate=shortMateMiss && verified?.winner===move.color?`실전 수 뒤에도 ${mateExplanation}`:'';
  const effect=grade.evidence?.kind==='advantage-to-balance'
    ?'유리했던 국면이 대등해졌습니다.'
    :grade.evidence?.kind==='positional-setback'
      ?'대등했던 국면에서 상대가 우세해졌습니다.':'';
  return {responseFact,alternativeFact,riskFact:verified&&verified.winner!==move.color?mateExplanation:materialRisk,
    summary:[move.promotion?concreteMoveText(move):'',effect,reason,freeCapture.end && reason===freeCapture.reason?'':alternativeFact,survivingMate,endingOutcome(move,grade)].filter(Boolean).join(' ')||'구체적인 응수와 대안을 확인하려면 앞뒤 국면을 다시 분석해 주세요.'};
}

// Short, board-grounded explanations; no opening-book or proprietary review labels.
export function describeMove(move,before,after,context = {}) {
  if (!move) return {grade:null,text:'기보에서 수를 선택하면 그 수의 의미를 설명합니다.'};
  const grade=classifyMove(before,after,move,insightGradeContext(context));
  if (!grade)return {grade,text:basicMoveComment(move,context)};
  return {grade,text:explainMove(move,before,after,context)?.summary||exceptionalMoveComment(move,context)};
}
