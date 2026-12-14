import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { isPassedPawn } from './endgame-evidence.js';
import { backRankMate, between } from './tactical-patterns.js';

const WINDOW = 8;
const uci = move => move.from + move.to + (move.promotion || '');
const opponent = color => color === 'w' ? 'b' : 'w';
const pieces = position => position.board().flat().filter(Boolean);
const queenSquare = (position, color) => pieces(position).find(piece => piece.color === color && piece.type === 'q')?.square;
const file = square => square.charCodeAt(0);
const pieceNames = {p:'폰',n:'나이트',b:'비숍',r:'룩',q:'퀸',k:'킹'};
const targetText = piece => `${piece.square} ${pieceNames[piece.type]}`;
const subjectOfAttack = piece => targetText(piece)+(piece.type==='n'?'를':'을');

// Explain a demonstrated finish with the actual checking piece and
// flight squares. A king that vacates its square no longer blocks a ray.
export function matingNet(move) {
  if (!move?.san?.endsWith('#'))return '';
  const board=new Chess(move.after);
  if(!board.isCheckmate())return '';
  const backRank=backRankMate(board);
  if(backRank)return `${backRank.exits.join('·')} 칸을 자기 기물이 막아 왕이 맨 뒷줄을 벗어나지 못하는 백랭크 메이트입니다.`;
  const victim=pieces(board).find(p=>p.type==='k' && p.color===board.turn());
  const attackers=board.attackers(victim.square,move.color);
  const name=s=>pieceNames[board.get(s).type];
  const subject=s=>`${s}의 ${name(s)}${board.get(s).type==='n'?'가':'이'}`;
  if(attackers.length===2)return `${attackers.map(s=>s+' '+name(s)).join('·')}의 더블 체크라 한쪽 공격만 막아서는 벗어날 수 없습니다.`;
  if(attackers.length!==1)return '';
  const [checker]=attackers;
  const distance=s=>Math.max(Math.abs(file(s)-file(victim.square)),Math.abs(s[1]-victim.square[1]));
  const support=distance(checker)===1 && board.attackers(checker,move.color)[0];
  if(support)return `${subject(support)} ${checker} 칸을 지켜 왕으로 ${name(checker)}${board.get(checker).type==='n'?'를':'을'} 잡을 수 없습니다.`;
  const blocked=[],byHelper=new Map();
  board.remove(victim.square);
  for(const f of 'abcdefgh')for(const r of '12345678') {
    const sq=f+r;
    if (distance(sq)!==1)continue;
    if(board.get(sq)?.color===victim.color) {blocked.push(sq);continue;}
    const guards=board.attackers(sq,move.color);
    if(guards.includes(checker))continue;
    for(const guard of guards) {
      if(!byHelper.has(guard))byHelper.set(guard,[]);
      byHelper.get(guard).push(sq);
    }
  }
  const [main,second]=[...byHelper].sort((a,b)=>b[1].length-a[1].length);
  if(!main)return blocked.length?`왕의 퇴로인 ${blocked.join('·')} 칸을 자기 기물이 막고 있습니다.`:'';
  const [guard,squares]=main;
  const extra=second?.[1].filter(s=>!squares.includes(s));
  if(extra?.length)return `${subject(guard)} ${squares.join('·')} 칸을, ${subject(second[0])} ${extra.join('·')} 칸을 지켜 왕의 퇴로를 막습니다.`;
  return `${subject(guard)} ${squares.join('·')} 칸을 지켜 왕이 그쪽으로 피할 수 없습니다.`;
}

// For close candidates the important distinction is often *when* a piece
// moves. Compare the board and legal rights, not just the SAN or material.
const sameLayout=(a,b)=>!!a && !!b && a.after.split(' ').slice(0,4).join(' ')===b.after.split(' ').slice(0,4).join(' ');
const planSequence=(moves,n)=>moves.slice(0,n).map(step=>step.san).join(' ');
const choice=(kind,key,reason,afterMoveEnd,alternativeEnd,independent=false)=>
  ({kind,key,reason,afterMoveEnd,alternativeEnd,independent});

// A pseudo-legal pawn recapture can be illegal if it exposes the king.
// Removing just that pawn must uncover a new attack on the king.
function absolutePawnPin(move) {
  if (move?.piece!=='b' || move.captured!=='p' || move.san.endsWith('+'))return null;
  const board=new Chess(move.after),color=board.turn();
  if (board.isCheck())return null;
  const king=board.findPiece({type:'k',color})[0];
  for (const sq of board.attackers(move.to,color)) {
    if (board.get(sq).type!=='p' || board.moves({square:sq,verbose:true}).some(m=>m.to===move.to))continue;
    const copy=new Chess(move.after);
    copy.remove(sq);
    if (copy.isAttacked(king,move.color))return sq;
  }
  return null;
}

// A large lead is not a reason to ignore the cost of a delayed check or
// liquidation. Look for a concrete event missing from both continuations.
export function slowerConversion(played,best,child){
  const [move,reply,next,later]=played,[top,answer,follow,counter,finish]=best;
  if(!finish || !next || !child[2])return null;
  const same=(a,b)=>a && b && uci(a)===uci(b);
  const check=m=>m?.san.endsWith('+');
  const common=n=>played.length>=n && played.slice(0,n).every((m,i)=>same(m,child[i]));
  const san=(seq,n)=>seq.slice(0,n).map(m=>m.san).join(' ');
  const compare=(kind,reason,afterMoveEnd,alternativeEnd)=>({kind,reason,afterMoveEnd,alternativeEnd});
  const missed=target=>[played,child].every(arr=>arr.slice(0,6).every(m=>m.to!==target.to || m.captured!==target.captured));
  const board=new Chess(move.before),side=move.color,enemy=opponent(side);
  if(check(top) && !top.captured && answer.piece==='k' && !answer.captured && common(3)){
    // Skewer. The king was between the checking piece and a loose rook.
    if(check(move) && ['b','r','q'].includes(top.piece) && follow.from===top.to
      && follow.captured==='r' && between(top.to,follow.to,answer.from) && missed(follow)
      && later?.from===follow.to && later.piece==='r' && same(later,child[3])){
      return compare('skewer-before-rook-check',
        `${top.san}로 체크하면서 왕 뒤에 있는 ${follow.to} 룩을 노리는 스큐어가 가능했습니다. ${answer.san}로 왕이 피하면 ${follow.san}로 룩을 잡을 수 있었습니다. ${move.san}도 유리하지만 ${san(played.slice(1),3)} 순으로 룩이 빠져나갑니다.`,3,3);
    }
    // The first check draws the king onto a square attacked by the knight
    // that can then take the rook. Include the price paid after the fork.
    if(follow.piece==='n' && move.piece==='n' && move.from===follow.from && check(follow)
      && counter.piece==='k' && finish.from===follow.to && finish.captured==='r' && missed(finish)
      && check(reply) && reply.piece==='r' && reply.from===finish.to && best[5]?.captured==='r'
      && best[5].to===top.to && top.piece==='r'
      && new Chess(follow.after).attackers(finish.to,side).includes(follow.to)){
      return compare('lead-with-check-for-knight-fork',
        `${move.san} 뒤에는 ${reply.san}로 룩이 체크하며 빠집니다. ${top.san} ${answer.san} 뒤 ${follow.san}로 왕과 ${finish.to} 룩을 동시에 노릴 수 있었습니다. ${san(best.slice(3),3)} 순으로 양쪽 룩을 없애는 방법입니다.`,2,6);
    }
  }
  if(check(move) && move.piece==='q' && !move.captured && reply.piece==='k' && reply.captured==='n'
    && common(3) && top.piece==='r' && next.from===top.from && next.to===top.to && check(next)
    && finish.from===reply.to && check(finish) && best[6]?.piece==='n' && best[6].from===finish.to
    && best[6].captured==='b' && check(follow)){
    return compare('check-exposes-knight',
      `${move.san}로 체크하면 상대 왕이 ${reply.san}로 나이트를 잡습니다. ${top.san}로 룩을 먼저 두면 ${san(best.slice(1),4)} 뒤 ${best[5].san} ${best[6].san} 순으로 그 나이트가 비숍을 잡을 수 있습니다.`,2,7);
  }
  if(board.isCheck() && move.piece==='k' && top.piece==='k' && !move.captured && !top.captured
    && same(reply,answer) && follow.piece==='q' && check(follow) && counter.captured==='q' && counter.piece==='q'
    && counter.to===follow.to && finish.piece==='k' && finish.captured==='q' && finish.to===counter.to
    && new Chess(top.after).attackers(counter.to,side).includes(top.to)
    && !new Chess(move.after).attackers(counter.to,side).includes(move.to) && next.piece==='q' && !next.captured
    && !played.slice(0,6).some(m=>m.captured==='q')){
    return compare('king-placement-for-queen-trade',
      `${top.san}로 체크를 피하면 왕이 ${counter.to} 칸을 지킵니다. ${answer.san}에는 ${san(best.slice(2),3)} 순으로 퀸을 교환할 수 있습니다. ${move.san} 뒤에는 왕이 멀어 같은 자리에서 되잡을 수 없습니다.`,2,5);
  }
  if(move.piece==='q' && move.captured==='r' && check(move) && reply.captured==='q'
    && reply.to===move.to && common(2) && top.piece==='q' && !top.captured && !answer.captured
    && counter.to===follow.to && counter.captured===follow.piece
    && finish.from===top.to && check(finish) && best[6]?.from===finish.to && best[6].captured==='b'
    && !best.slice(0,7).some(m=>m.captured==='q')){
    return compare('keep-queen-for-second-target',
      `${move.san} ${reply.san} 뒤에도 유리하지만 룩 한 개를 잡고 퀸을 내줍니다. ${top.san}로 퀸을 남기면 ${san(best.slice(1),6)} 순으로 ${best[6].to} 비숍까지 잡는 길이 있습니다.`,2,7);
  }
  if(move.piece==='n' && !move.captured && !check(move) && reply.piece==='q' && reply.captured==='p'
    && common(2) && top.piece==='q' && top.captured==='p' && check(top) && same(best[3],reply)
    && follow.piece==='n' && follow.from===move.from && same(played[4],top)){
    return compare('take-with-check-before-development',
      `${move.san}로 나이트를 전개하면 ${reply.san}로 폰을 먼저 내줍니다. ${top.san}로 체크하면서 폰을 잡으면 ${answer.san} 뒤 ${follow.san}로 전개할 수 있습니다. 예시에서는 양쪽이 같은 폰을 잡지만 체크 순서가 다릅니다.`,5,4);
  }
  if(move.piece==='r' && !move.captured && !check(move) && top.piece==='r' && check(top)
    && answer.piece==='k' && move.from!==top.from && follow.piece==='r'
    && (check(follow) || check(finish)) && !reply.captured && !check(reply)){
    const pawn=pieces(board).find(p=>p.type==='p' && p.color===enemy && p.square[0]===move.to[0]
      && (side==='w'?+p.square[1]===3:+p.square[1]===6) && isPassedPawn(board,p.square,enemy)
      && (side==='w'?move.to[1]>p.square[1]:move.to[1]<p.square[1])
      && new Chess(move.after).attackers(p.square,side).includes(move.to));
    if(pawn && !board.attackers(pawn.square,side).includes(move.from)
      && !next.captured && !child[1].captured && !child[1].promotion){
      const end=check(follow)?3:5;
      return compare('check-before-guarding-passer',
        `${move.san}로 ${pawn.square} 통과폰을 뒤에서 겨냥하지만 상대에게 ${reply.san}로 대응할 여유를 줍니다. 다른 룩으로 ${top.san}부터 체크했다면 ${san(best.slice(1),end-1)} 순으로 다시 체크할 수 있었습니다.`,2,end);
    }
  }
  return null;
}

// The expected result changes very little near a won or lost game. Before
// treating a slower move as a concession, check the actual tactical resource
// against both the root search and the independent search after the move.
export function practicalChoice(played,best,child,scores) {
  const [move,reply,next]=played,[option,answer,follow]=best;
  if(!next || !follow || !child[2])return null;
  const {root,actual,independent}=scores;
  const ahead=Math.min(root,actual,independent)>=350;
  const behind=Math.max(root,actual,independent)<=-300;
  const close=Math.min(root,actual,independent)>=-100 && Math.max(root,actual,independent)<=100;
  const side=move.color,enemy=opponent(side);
  const before=new Chess(move.before),board=new Chess(move.after);
  const men=pieces(board),king=men.find(p=>p.type==='k'&&p.color===enemy).square;
  const same=(a,b)=>a && b && uci(a)===uci(b);
  const common=(n)=>played.slice(0,n).every((m,i)=>same(m,child[i]));
  const line=arr=>arr.map(m=>m.san).join(' ');
  const normal=step=>!step.captured && !step.promotion && !/[+#]$/.test(step.san);
  const compare=(kind,reason,afterMoveEnd=2,alternativeEnd=3)=>({kind,reason,afterMoveEnd,alternativeEnd});
  const rank=(square,color=side)=>color==='w'?+square[1]:9-square[1];
  const ours=p=>p.color===side;
  const enemyPawn=p=>p.color===enemy && p.type==='p';
  const attacks=(p,sq=move.to)=>board.attackers(p.square,side).includes(sq);
  const position=m=>m.after.split(' ').slice(0,4).join(' ');
  const advance=p=>p?.type==='p' && rank(p.square,p.color)>=6 && isPassedPawn(board,p.square,p.color);

  // Reordering the moves can preserve exactly the same endpoint, including
  // the side to move and special move rights. Require a common concrete plan.
  if(ahead && move.piece==='r' && normal(move) && normal(option) && option.piece==='k'
    && same(move,follow) && same(option,next) && same(child[2],option)){
    const turn=played[4];
    const take=child[5],retake=child[6];
    if(turn?.piece==='p' && same(turn,best[4]) && same(turn,child[4]) && isPassedPawn(new Chess(turn.after),turn.to,side)
      && take?.to===turn.to && take.captured==='p' && retake?.from===move.to && retake.captured===take.piece
      && retake.to===turn.to && new Chess(move.after).attackers(turn.to,side).includes(move.to)){
      return compare('rook-supports-pawn-push',
        `${move.san}로 통과폰이 나아갈 ${turn.to} 칸을 룩으로 지킵니다. ${line(played.slice(1,5))} 순으로 폰을 밀 수 있습니다. ${option.san}로 왕을 먼저 옮겨도 ${line(best.slice(1,5))} 순으로 같은 전진을 준비합니다.`,4,5);
    }
    if(turn?.piece==='p' && same(turn,best[4]) && position(turn)===position(best[4])
      && isPassedPawn(new Chess(turn.after),turn.to,side)){
      return compare('reorder-to-same-passer',
        `${move.san} 뒤에는 ${reply.san} ${next.san} 순으로 왕을 끌어옵니다. ${line(best.slice(0,3))} 순으로 시작해도 ${turn.san}로 통과폰을 미는 시점에는 두 예시가 같은 국면에 이릅니다.`,4,5);
    }
  }
  if(ahead && move.piece==='q' && normal(move) && !board.isCheck()){
    const knight=men.find(p=>p.color===enemy && p.type==='n' && attacks(p)
      && between(move.to,king,p.square));
    if(knight && !board.moves({square:knight.square}).length && !before.isAttacked(king,side)){
      const test=new Chess(move.after);
      test.remove(knight.square);
      if(test.attackers(king,side).includes(move.to)
        && ![played,child].some(p=>p[1].captured || p[1].promotion)){
        return compare('queen-pins-knight-to-king',
          `${move.san}로 ${knight.square} 나이트를 ${king} 왕 앞에 핀으로 묶습니다. 나이트가 비키면 퀸이 왕을 직접 공격하므로 움직일 수 없습니다. ${option.san}로 시작하는 대안은 ${answer.san} ${follow.san} 순으로 이어집니다.`);
      }
    }
  }
  if(ahead && move.piece==='p' && rank(move.to)===7 && advance(men.find(p=>p.square===move.to))
    && reply.piece==='r' && common(2) && option.piece==='r' && answer.captured==='p' && answer.to===move.from){
    const another=men.find(p=>ours(p) && p.square!==move.to && rank(p.square)===7 && advance(p));
    const promote=arr=>arr.findIndex((m,i)=>i>1 && i<=6 && m.promotion==='q' && m.from===another?.square);
    const at=promote(played);
    if(another && at>=2 && promote(child)>=2 && played[at+1]?.captured==='q'
      && played[at+2]?.to===played[at].to && played[at+2].captured===played[at+1].piece){
      return compare('two-passers-ready',
        `${move.san} 뒤에는 두 통과폰(${move.to}, ${another.square}) 모두 승격까지 한 칸만 남습니다. ${reply.san} 뒤 ${line(played.slice(2,at+3))}처럼 새 퀸을 내줘도 되잡을 수 있습니다. ${option.san}로 두면 ${answer.san}로 ${move.from} 폰이 잡힙니다.`,at+2,2);
    }
  }
  // Removal of a passed pawn can be worth an exchange of pawns even if the
  // opponent has a forcing check before taking ours.
  if(close && move.piece==='k' && move.captured==='p' && rank(move.to,enemy)>=6
    && isPassedPawn(before,move.to,enemy) && common(2) && reply.piece==='r' && reply.san.endsWith('+')
    && next.piece==='k' && played[3]?.captured==='p' && played[3].from===reply.to
    && child[3]?.captured==='p' && child[3].to===played[3].to
    && option.piece==='p' && option.from===played[3].to) {
    return compare('remove-passer-before-check',
      `${move.san}로 ${move.to}의 통과폰을 먼저 없앱니다. ${line(played.slice(1,4))} 뒤에는 ${option.from} 폰을 내주지만 그 통과폰의 승격을 막습니다. ${option.san}로 폰을 먼저 전진시키는 방법도 있습니다.`,3,1);
  }
  if(behind && move.piece==='p' && !move.captured && normal(move)) {
    const chased=men.find(p=>p.color===enemy && p.type==='q' && attacks(p));
    if(chased && !before.attackers(chased.square,side).includes(move.from)
      && option.piece==='n' && new Chess(option.after).attackers(chased.square,side).includes(option.to)
      && common(4) && reply.san.startsWith('O-O') && reply.san.endsWith('+')
      && played[3]?.from===chased.square && played[3].san.endsWith('+')) {
      return compare('pawn-chase-met-by-castling',
        `${move.san}로 ${chased.square} 퀸을 공격합니다. 상대는 ${reply.san}로 먼저 체크하고 ${next.san}에 ${played[3].san}로 퀸을 피하면서 또 체크할 수 있습니다. ${option.san}도 퀸을 공격하는 전개 수입니다.`,3,2);
    }
    const target=men.find(p=>p.color===enemy && ['n','b'].includes(p.type) && attacks(p));
    if(target && option.captured && ['n','b'].includes(option.captured) && answer.to===option.to
      && answer.captured===option.piece && reply.piece===option.captured && reply.captured===reply.piece
      && next.captured===reply.piece && next.to===reply.to && played[3]?.from===target.square
      && played[3].captured==='p' && child.some((m,i)=>i<4 && same(m,played[3]))) {
      return compare('pawn-attack-before-minor-exchange',
        `${move.san}로 ${subjectOfAttack(target)} 쫓습니다. ${reply.san} ${next.san}로 교환한 뒤에는 상대가 ${played[3].san}로 폰을 잡으며 피할 수 있습니다. ${option.san} ${answer.san} 순으로 먼저 교환할 수도 있었습니다.`,3,2);
    }
    if('de'.includes(move.to[0]) && rank(move.to)===4 && Math.abs(+move.to[1]-move.from[1])===2
      && men.some(p=>enemyPawn(p) && attacks(p)) && reply.to===move.to && reply.captured==='p'
      && next.to===reply.to && next.piece==='p' && next.captured==='p' && child[1].flags?.includes('e')){
      return compare('central-break-with-en-passant',
        `${move.san}로 중앙 폰에 맞섭니다. 상대가 전진한 폰을 잡으면 ${reply.san} ${next.san}로 중앙에 폰을 남깁니다. 다만 상대는 앙파상으로도 이 폰을 잡을 수 있습니다. ${option.san}로 먼저 기물을 움직일 수도 있습니다.`);
    }
  }
  if(behind && move.san==='O-O-O' && option.piece==='r' && common(4)
    && next.piece==='k' && played[3]?.san==='O-O-O' && answer.san==='O-O-O'
    && played[4]?.piece==='r' && played[4].to===option.to) {
    return compare('castle-then-activate-rook',
      `${move.san}로 왕을 퀸 쪽에 피하고 룩을 ${side==='w'?'d1':'d8'}에 놓습니다. ${line(played.slice(1,5))} 순으로 두면 ${option.san} 대안처럼 룩이 ${option.to}에 자리 잡습니다.`,4,2);
  }
  return null;
}

// Separate a newly available tactic from the routine execution of a plan.
// The two candidate lines begin at the same position. The child is a
// separate search after the move and includes the move at index zero.
export function criticalResource(line,alternative,childLine,prior,scores) {
  const [move,reply,next,answer,finish]=line;
  const [option,counter,follow,defense]=alternative;
  const {key,leading,played,other,child,earlier,anticipated}=scores;
  if (!next || !counter || !childLine[1] || move.promotion || move.before!==option.before)return null;
  const previous=prior.line[0],side=move.color,enemy=reply.color;
  const same=(a,b)=>a && b && uci(a)===uci(b) && a.piece===b.piece && a.captured===b.captured;
  const check=m=>m?.san.endsWith('+');
  const agrees=(n,steps=childLine)=>line.length>=n && line.slice(0,n).every((m,i)=>same(m,steps[i]));
  const hits=(m,sq)=>new Chess(m.after).attackers(sq,m.color).includes(m.to);
  const seq=(a,from,to)=>a.slice(from,to+1).map(m=>m.san).join(' ');
  const capture=m=>subjectOfAttack({square:m.to,type:m.captured});
  const outcome=(kind,text,end,alt)=>choice(kind,'great',text,end,alt);
  const best=(kind,text,end,alt)=>choice(kind,'best',text,end,alt);
  const before=new Chess(move.before),board=new Chess(move.after);
  const stable=Math.min(played,child,anticipated);
  const opportunity=!prior.preferred && stable-earlier>=100;
  const predicted=prior.forecast && agrees(2,prior.line.slice(1));

  if (key==='great') {
    // A check may win a tempo to remove a passed pawn, or let the player
    // support promotion. Do not call either unique if another route wins.
    if (move.piece==='r' && check(move) && !move.captured && predicted && other>=200 && stable>other
      && !reply.captured && reply.piece==='k' && !check(option) && !check(next)) {
      const promotion=alternative.findIndex(s=>s.color===side && s.promotion);
      if (next.from===move.to && next.captured==='p' && same(next,childLine[2]) && !childLine[1].captured
        && isPassedPawn(before,next.to,enemy) && promotion>0 && promotion<8
        && option.from===move.from && !alternative[promotion+1]?.captured) {
        return best('check-to-stop-passer',
          `${move.san}로 왕을 밀어내고 ${reply.san} 뒤 ${next.san}로 ${next.to} 통과폰을 잡습니다. ${option.san}로 시작하면 ${seq(alternative,1,promotion)}처럼 폰을 승격하는 길도 있습니다.`,2,promotion+1);
      }
      const cashIn=steps=>steps.findIndex((m,i)=>m.color===side && m.promotion && steps[i+1]?.captured===m.promotion
        && steps[i+1].piece==='r' && steps[i+1].to===m.to && steps[i+2]?.captured==='r' && steps[i+2].to===m.to);
      const i=cashIn(line),j=cashIn(childLine);
      if (i>0 && i<=6 && j>0 && line[i].from===childLine[j].from && line[i].to===childLine[j].to
        && line[i+2].from===next.to && next.piece==='r' && hits(next,line[i].to) && counter.san.endsWith('+'))
        return best('check-and-support-promotion',
          `${move.san}로 먼저 체크해 ${reply.san} 뒤 ${next.san}로 승격 칸을 지킵니다. ${seq(line,3,i+2)}처럼 새 기물을 내줘도 룩을 얻습니다. ${option.san}도 유리하지만 ${counter.san}로 체크를 받습니다.`,i+2,2);
    }
    if (move.piece==='p' && move.captured==='p' && !check(move) && predicted && previous.to===move.to
      && !reply.captured && next.from===move.to && next.captured==='p' && answer?.to===next.to
      && answer.captured==='p' && counter.from===move.to && other>=100 && stable>other
      && childLine.some((s,i)=>same(s,next) && same(childLine[i+1],answer))) {
      return best('successive-pawn-captures',
        `${move.san}로 방금 전진한 폰을 잡습니다. ${seq(line,1,3)} 순으로 교환하면 상대 폰 둘과 우리 폰 하나가 사라집니다. ${option.san}에도 우세는 있지만 상대는 ${counter.san}로 폰을 더 밀 수 있습니다.`,3,2);
    }
    const pin=absolutePawnPin(move);
    if (pin && predicted && agrees(2) && !check(move) && reply.piece==='k' && !reply.captured
      && counter.captured==='p' && !option.captured && earlier>0 && stable>other)
      return best('collect-pawn-under-pin',
        `${move.san}로 폰을 잡아도 ${pin} 폰은 왕을 체크에 노출하므로 곧바로 되잡지 못합니다. 예상 응수는 ${reply.san}입니다. ${option.san}로 미루면 상대가 ${counter.san}로 먼저 폰을 잡습니다.`,1,2);
    // A tactical gap can be large simply because the runner-up leaves an
    // attacked piece on its square. Check whether the retreat is elementary.
    if (prior.preferred && prior.forecast && !check(move) && !move.captured && !before.isCheck()
      && ['n','b','r'].includes(move.piece) && hits(previous,move.from)
      && counter.from===previous.to && counter.to===move.from && counter.captured===move.piece
      && (!follow?.captured || follow.captured==='p' || follow.to===counter.to)
      && !board.isAttacked(move.to,enemy) && !check(reply)) {
      const safe=before.moves({square:move.from,verbose:true}).filter(m=>!new Chess(m.after).isAttacked(m.to,enemy));
      if (safe.length===1 && same(safe[0],move))return best('simple-safe-retreat',
        `${previous.san}로 공격받은 ${capture(counter)} ${move.to}로 피합니다. 이 기물이 갈 수 있는 칸 중 상대가 공격하지 않는 곳은 여기뿐입니다. ${option.san}로 두면 ${counter.san}로 잡힙니다.`,1,2);
    }
    // If both continuations retain an advantage, distinguish a useful
    // tempo from a tactical move that actually wins a piece.
    if (!move.captured && !check(move) && !before.isCheck() && agrees(2) && !reply.captured && !check(reply)
      && stable>other && other>0 && prior.forecast && !next.captured && !check(next)
      && ['b','q','n','r'].includes(reply.piece) && hits(move,reply.from) && !hits(move,reply.to)
      && !option.captured && !counter.captured && !check(counter) && !check(option)
      && !line.slice(1,5).some(m=>m.captured || check(m)) && !alternative.slice(1,4).some(m=>m.captured || check(m))) {
      const target=subjectOfAttack({square:reply.from,type:reply.piece});
      return best('chase-without-material-gain',
        `${move.san}로 ${target} 공격합니다. ${reply.san}로 물러나는 사이 ${next.san}로 ${next.piece==='p'?'폰을 밀 수 있습니다':pieceNames[next.piece]+(next.piece==='n'?'를':'을')+' 움직일 수 있습니다'}. ${option.san}에도 ${counter.san} 뒤 좋은 평가를 받지만 엔진은 실전 수순을 더 높게 봅니다.`,2,2);
    }
    if (prior.preferred && prior.forecast && move.piece==='p' && !move.captured && !check(move)
      && isPassedPawn(board,move.to,side) && Math.abs(Number(move.to[1])-(side==='w'?8:1))===1
      && other>=100 && stable>=200 && next.captured==='p' && next.piece==='r'
      && same(next,childLine[2]) && option.piece==='r' && option.from===next.from && !option.captured) {
      const promotion=move.to[0]+(side==='w'?'8':'1'),blocker=board.get(promotion);
      if (blocker?.type==='r' && blocker.color===enemy && reply.from!==promotion && !reply.captured)
        return best('rook-tied-to-promotion',
          `${move.san}로 통과폰이 승격까지 한 칸 남았습니다. 상대 룩이 ${promotion}에서 막는 사이 ${reply.san}에 ${next.san}로 폰을 잡습니다. ${option.san}로 룩을 먼저 옮겨도 우세는 유지됩니다.`,2,2);
    }
    // Both lines leave a serious disadvantage. Describe what damage is
    // limited, without presenting a recovery to equality.
    if (played<=-100 && child<=-100 && anticipated<=-100 && other<played && prior.forecast && !check(move)
      && !move.captured && !option.captured && move.to===option.to && move.piece===option.piece
      && before.isAttacked(move.from,enemy) && !board.isAttacked(move.to,enemy) && check(counter)
      && option.from!==move.from && move.piece==='r' && check(reply))
      return best('choosing-the-attacked-rook',
        `${move.san}로 공격받던 ${move.from} 룩을 피합니다. ${option.san}로 다른 룩을 옮기면 ${counter.san}가 더 까다롭습니다. 실전 수순에서도 ${reply.san}로 체크를 받아 여전히 불리합니다.`,2,2);
    if (played<=-100 && child<=-100 && other<played && predicted && move.piece==='b' && !move.captured
      && !check(move) && !before.isCheck() && !option.captured && board.isAttacked(move.to,enemy)) {
      const trade=line.findIndex((m,i)=>i<=3 && m.color===enemy && m.piece==='b' && m.captured==='b' && m.to===move.to);
      const taken=line[trade],back=line[trade+1];
      if (trade>0 && hits(move,taken.from) && back?.captured==='b' && back.to===taken.to
        && childLine.some((s,i)=>same(s,taken) && same(childLine[i+1],back)))
        return best('trade-to-limit-pressure',
          `${move.san}로 ${taken.from} 비숍에 맞섭니다. ${seq(line,1,trade+1)} 순으로 비숍을 교환해도 여전히 불리하지만 ${option.san} ${counter.san}보다 수비하기 좋습니다.`,trade+1,2);
    }
    if (move.captured && check(move) && agrees(3) && predicted && !reply.captured && next.from===move.to
      && next.captured==='r' && hits(move,next.to) && earlier>=200 && stable>=200
      && !option.captured && !check(option) && board.attackers(board.findPiece({color:enemy,type:'k'})[0],side).includes(move.to)) {
      return best('convert-existing-advantage-by-fork',
        `${move.san}로 ${capture(move)} 잡으며 왕과 ${next.to} 룩을 동시에 공격하는 포크를 겁니다. ${reply.san}로 체크를 피하면 ${next.san}로 룩까지 잡습니다. ${option.san}로는 이 기회를 바로 살리지 못합니다.`,2,2);
    }
    if (before.isCheck() && !option.captured && option.piece!=='k' && previous.to===move.to && move.captured && check(move) && !previous.captured
      && !board.isAttacked(move.to,enemy) && before.attackers(board.findPiece({color:side,type:'k'})[0],enemy).includes(previous.to)
      && stable>300 && reply.piece==='k' && !reply.captured && predicted && agrees(2)
      && check(counter) && counter.captured && counter.to===option.to) {
      return best('take-undefended-checker',
        `${move.san}로 체크를 건 ${capture(move)} 잡으면서 오히려 체크합니다. ${reply.san}로 상대 왕이 물러나고, ${option.san}로 막는 수순에서는 ${counter.san}로 다시 체크를 받습니다.`,1,2);
    }
    if (move.captured===move.piece && move.piece==='n' && !check(move) && !before.isCheck()
      && reply.captured==='n' && reply.to===move.to && !check(reply) && agrees(3) && predicted
      && same(move,follow) && same(reply,defense) && counter.piece==='p' && next.piece==='p' && !next.captured
      && answer?.piece==='q' && hits(next,answer.from) && !check(counter))
      return best('exchange-before-pawn-tempo',
        `${move.san} ${reply.san}로 나이트를 교환한 뒤 ${next.san}로 ${answer.from} 퀸을 공격합니다. ${option.san} ${counter.san} 뒤에 같은 교환을 하면 상대가 먼저 폰을 움직일 여유가 생깁니다.`,3,4);
    return null;
  }

  // Check for a new resource even if another move holds the same score.
  if (leading && earlier<=-300 && played===0 && other===0 && child===0 && anticipated===0
    && move.piece==='r' && !move.captured && !check(move) && prior.prior.pv[1]===uci(option)
    && same(reply,counter) && check(reply) && same(next,follow) && next.piece==='k'
    && check(answer) && finish?.piece==='k' && finish.to===next.from && agrees(5)
    && reply.piece==='q' && reply.from===previous.to && reply.to!==answer.to && check(defense)) {
    const squares=board.findPiece({color:side,type:'p'}).filter(s=>s[1]===(side==='w'?'7':'2'));
    const promotes=squares.find(s=>hits(move,s[0]+(side==='w'?'8':'1')));
    const king=board.findPiece({color:enemy,type:'k'})[0];
    const controlled=Math.abs(file(king)-file(move.to))===1 && hits(move,move.to[0]+king[1]);
    if (controlled || promotes) {
      const idea=controlled?`상대 왕 옆의 ${move.to[0]}파일을 장악합니다`:`${promotes} 폰의 승격 칸을 지킵니다`;
      return outcome('escape-checks-with-equal-score',
        `${move.san}로 ${idea}. ${seq(line,1,4)} 순으로 연속 체크를 피해 왕이 ${finish.to}로 돌아옵니다. ${option.san} ${seq(alternative,1,3)}도 엔진은 대등하게 봅니다.`,4,4);
    }
  }
  // Connected passers can promote one after the other even if a rook
  // catches the first one. Describe this as an example, never as forced.
  if (leading && predicted && move.piece==='p' && !move.captured && !check(move) && played>other && other>0
    && child>0 && isPassedPawn(board,move.to,side) && next.piece==='p' && !next.captured
    && Math.abs(file(move.to)-file(next.to))===1 && isPassedPawn(new Chess(next.after),next.to,side)
    && reply.piece==='p' && check(option) && childLine.some(s=>s.from===move.to && s.piece==='p')) {
    const i=line.findIndex(m=>m.color===side && m.promotion);
    const advances=(start,to)=>{
      for (const s of line.slice(3,i)) {
        if (s.from===start && s.piece==='p' && s.color===side && !s.captured)start=s.to;
        else if (s.to===start)return false;
      }
      return start===to;
    };
    const crown=line[i],caught=line[i+1],recrown=line[i+2];
    if (i>0 && file(crown.from)===file(move.to) && check(crown) && caught?.captured===crown.promotion
      && caught.to===crown.to && recrown?.promotion && recrown.to===crown.to && recrown.captured===caught.piece
      && file(recrown.from)===file(next.to) && advances(move.to,crown.from) && advances(next.to,recrown.from))
      return outcome('linked-promotion-race',
        `${move.san} ${reply.san} ${next.san} 순으로 두 통과폰을 나란히 전진시킵니다. 이 예상 수순의 핵심은 ${crown.san}입니다. ${caught.san}로 새 기물이 잡혀도 옆 폰이 ${recrown.san}로 되잡으며 다시 승격합니다. ${option.san}로 먼저 체크하는 방법도 있습니다.`,i+2,2);
  }
  if (leading && prior.forecast && move.piece==='p' && !move.captured && played>other && child>other
    && !check(move) && next.piece==='b' && same(next,childLine[2]) && between(next.from,next.to,move.from)
    && reply.to===move.to && reply.captured==='p' && option.piece==='p' && same(move,follow)) {
    const pin=absolutePawnPin(next);
    const protects=pieces(board).find(p=>p.type==='p' && p.color===side && hits(move,p.square) && before.isAttacked(p.square,enemy));
    if (pin && protects && !check(option) && other>0)
      return outcome('clear-bishop-line-to-pinned-pawn',
        `${move.san}로 ${protects.square} 폰을 지키면서 ${next.from} 비숍의 대각선을 엽니다. ${reply.san}에는 ${next.san}로 폰을 잡습니다. ${pin} 폰이 왕 앞에서 핀에 걸려 되잡지 못합니다. ${option.san} ${counter.san} 뒤에야 전진하면 이 기회가 늦어집니다.`,2,3);
  }
  // New threats in the position after the opponent's decision.
  if (predicted && agrees(3) && opportunity && check(move) && move.piece==='q'
    && reply.piece==='r' && !reply.captured && !move.captured && option.piece==='q' && check(option)
    && counter.piece==='k' && (leading?same(next,follow):other-played<=50) && next.piece==='r' && !next.captured) {
    const king=board.findPiece({type:'k',color:enemy})[0],queen=queenSquare(board,enemy);
    if (queen && move.to[0]!==queen[0] && move.to[1]!==queen[1] && between(move.to,queen,king) && between(move.to,king,reply.to)
      && board.attackers(king,side).includes(move.to) && previous.piece==='k' && previous.to===king)
      return outcome('check-with-queen-behind-king',
        `${move.san}로 체크하면서 왕 뒤의 ${queen} 퀸도 겨냥하는 스큐어를 겁니다. 상대가 ${reply.san}로 체크를 막으면 ${next.san}로 룩을 전개합니다. ${option.san}에는 ${counter.san}로 왕을 피할 수 있습니다.`,2,2);
  }
  if ((leading || other-played<=50) && stable>=200 && opportunity && check(move) && !move.captured && board.moves().length===1
    && reply.piece==='k' && agrees(4) && predicted && same(next,option) && same(answer,counter)
    && next.piece==='q' && next.captured==='q' && answer.captured==='q' && next.to===answer.to)
    return outcome('forced-check-before-queen-trade',
      `${option.san}로 바로 퀸을 바꾸기 전에 ${move.san}로 체크합니다. 상대는 ${reply.san}만 가능하므로 ${next.san} ${answer.san}로 똑같이 퀸을 교환하면서도 ${move.to}에 ${pieceNames[move.piece]}${move.piece==='n'?'를':'을'} 둘 수 있습니다.`,3,2);
  if (leading && opportunity && stable>=200 && predicted && check(move) && move.captured && move.piece==='q'
    && reply.piece==='q' && reply.captured==='q' && check(reply) && next.captured==='q'
    && reply.to===move.to && next.to===reply.to && agrees(3) && option.captured && !check(option)
    && option.to===previous.to && !previous.captured && other>0 && played>other)
    return outcome('trade-queens-with-intermediate-check',
      `${option.san}로 ${capture(option)} 잡는 대신 ${move.san}로 ${capture(move)} 잡으면서 체크합니다. ${reply.san}에 ${next.san}로 되잡으면 양쪽 퀸이 사라지고 먼저 잡은 기물만큼 이득을 봅니다.`,2,2);
  if (leading && predicted && earlier<0 && stable>0 && opportunity && agrees(5)
    && option.from===move.from && option.to===previous.to && option.captured===move.piece
    && counter.to===option.to && counter.from===move.to && counter.captured===move.piece && counter.piece==='p'
    && move.captured==='p' && reply.captured==='p' && next.captured==='n' && next.to===reply.to
    && answer?.to===reply.to && answer.captured==='p' && check(answer) && finish && !check(finish) && finish.piece!=='k' && !finish.captured)
    return outcome('take-the-recapturing-pawn',
      `${option.san}로 맞바꾸면 ${counter.san}로 되잡을 폰을 ${move.san}로 먼저 없앱니다. ${seq(line,1,3)} 뒤에는 ${finish.san}로 체크를 막습니다. 이 교환에서는 폰 하나를 더 내주고 나이트를 얻습니다.`,4,2);
  if (leading && prior.forecast && opportunity && stable>0 && move.piece==='n' && move.captured==='p'
    && next.from===move.to && next.captured==='r' && answer?.captured==='n' && answer.to===next.to
    && same(move,follow) && defense?.to===move.to && defense.captured==='n' && reply.captured==='p'
    && agrees(3,prior.line.slice(1)) && hits(move,next.to)) {
    const rooks=pieces(board).filter(m=>m.type==='r' && m.color===enemy && hits(move,m.square));
    if (rooks.length===2)
      return outcome('fork-before-defender-arrives',
        `${move.san}로 ${rooks.map(r=>r.square).join('·')} 룩을 동시에 공격하는 포크를 겁니다. ${seq(line,1,3)} 순으로 나이트와 룩을 바꿀 수 있습니다. ${option.san} ${counter.san} 뒤에 같은 수를 두면 ${defense.san}로 나이트가 잡힙니다.`,3,4);
  }
  if (!leading && stable>=200 && earlier<100 && opportunity && agrees(5) && !check(move) && !move.captured
    && line.slice(1,5).every(m=>m.captured==='r' && m.to===move.to)) {
    const left=pieces(new Chess(finish.after)).filter(m=>!['p','k'].includes(m.type));
    if(left.length===1 && left[0].color===side && ['b','n'].includes(left[0].type))
      return outcome('liquidate-to-extra-piece',
        `${move.san}로 룩 교환을 유도합니다. ${seq(line,1,4)} 순으로 룩 네 개를 모두 바꾸면 상대는 왕과 폰만 남고, 우리에게는 ${left[0].square} ${pieceNames[left[0].type]}${left[0].type==='n'?'가':'이'} 더 있습니다. ${option.san}도 유리하지만 바로 교환하지는 않습니다.`,4,2);
  }
  if (!leading && stable>=300 && earlier<0 && agrees(3) && !check(move) && !move.captured
    && option.piece==='n' && option.captured==='r' && counter.to===move.from && counter.captured==='r'
    && reply.from===option.to && next.from===option.from && next.captured==='r' && next.to!==option.to
    && move.piece==='r' && hits(previous,move.from) && !board.isAttacked(move.to,enemy) && !reply.captured)
    return outcome('save-rook-before-taking-fork',
      `${option.san}로 룩을 잡으면 ${counter.san}로 우리 룩도 잡힙니다. 먼저 ${move.san}로 룩을 피합니다. 포크에 걸린 룩 하나가 ${reply.san}로 달아나도 ${next.san}로 다른 룩을 잡을 수 있습니다.`,2,2);
  if (!leading && stable>=200 && predicted && opportunity && check(move) && !check(option)
    && Math.abs(played-other)<=20 && same(next,option) && same(follow,move) && same(defense,reply) && same(answer,counter)
    && line.length>=9 && agrees(9) && line[8].captured==='r' && line[8].from===finish.to
    && line.slice(4,9).every((m,i)=>same(m,alternative[i+4]))
    && answer.after.split(' ').slice(0,4).join(' ')===defense.after.split(' ').slice(0,4).join(' '))
    return outcome('checking-transposition-wins-rook',
      `${move.san}로 먼저 체크한 뒤 ${seq(line,1,3)} 순으로 두면 ${seq(alternative,0,3)} 순서와 같은 국면입니다. 어느 쪽이든 ${seq(line,4,8)} 순으로 룩을 잡는 전술이 이어집니다.`,8,9);
  return null;
}

// Separate the cost of a move from losses that were already unavoidable
// in the compared lines. The child includes the original move at index 0.
export function defensiveConsequences(line,other,independent,{key,leading,top,played,child}) {
  const [move,reply,next,answer,follow,finish]=line;
  const [option,counter,alt,defend,retake]=other;
  const [,response,again,then,continuation,consequence]=independent;
  if (!answer || !alt || !then || move.promotion || option.promotion || move.before!==option.before)return null;
  const same=(a,b)=>a && b && uci(a)===uci(b) && a.piece===b.piece && a.captured===b.captured;
  const hits=(m,square)=>new Chess(m.after).attackers(square,m.color).includes(m.to);
  const check=m=>m?.san.endsWith('+');
  const target=m=>subjectOfAttack({square:m.to,type:m.captured});
  const agrees=n=>line.length>=n && line.slice(0,n).every((m,i)=>same(m,independent[i]));
  const enemy=reply.color;
  const sequence=(steps,start,end)=>steps.slice(start,end+1).map(m=>m.san).join(' ');

  // A first-ranked move can still lose material. Show what the alternative
  // costs, and do not invent a mistake when the other line is worse.
  if (leading && agrees(4) && move.piece==='b' && move.captured==='n'
    && reply.piece==='q' && reply.captured==='p' && answer.from===reply.to && answer.captured==='r'
    && option.piece==='n' && !option.captured && between(reply.from,reply.to,option.to)
    && counter.from===move.to && counter.captured==='b' && alt.captured==='n' && alt.to===counter.to
    && !new Chess(option.after).attackers(reply.to,enemy).includes(reply.from)) {
    return choice('rook-or-minor-trade',key,
      `${move.san}로 나이트를 잡아도 ${reply.san}로 퀸이 들어와 ${next.san} 뒤에 ${answer.san}로 룩을 잡습니다. ${option.san}로 퀸의 길을 막으면 ${counter.san} ${alt.san} 순으로 비숍과 나이트를 교환하게 됩니다. 엔진은 룩을 내주는 쪽을 더 높게 평가합니다.`,3,3);
  }
  if (leading && move.piece==='q' && !move.captured && agrees(11) && next.piece==='r'
    && next.captured==='n' && answer.piece==='b' && answer.to===next.to && answer.captured==='r'
    && follow.piece==='b' && follow.captured==='b' && line[10].piece==='r'
    && line[10].to===answer.to && line[10].captured==='b' && line[8].piece==='r' && line[8].from!==next.from
    && line[8].to===line[10].from && hits(line[8],answer.to)) {
    return choice('second-rook-recovers-bishop',key,
      `${move.san}에 ${reply.san}로 응수하면 ${next.san}로 나이트를 잡습니다. ${answer.san}로 룩을 잃어도 ${follow.san}로 비숍을 잡고, 예상 수순에서는 남은 룩까지 ${sequence(line,8,10)} 순으로 움직여 ${answer.to} 비숍도 잡습니다.`,10,3);
  }
  // Check whether the checks actually change the promotion race.
  if (move.piece==='r' && !move.captured && check(move) && reply.piece==='k'
    && option.from===move.from && counter.promotion && response.piece==='k') {
    const promoted=independent.findIndex(s=>s.color===enemy && s.from===counter.from && s.promotion===counter.promotion);
    const checks=independent.slice(0,promoted).filter(s=>s.color===move.color && check(s));
    if (promoted>0 && checks.length>=3 && check(next) && check(follow)
      && next.piece==='r' && follow.piece==='r' && checks.every((s,i)=>same(s,independent[2*i]))
      && independent.slice(0,promoted).every(s=>!s.captured && (s.color===enemy?s.piece==='k':s.piece==='r'))) {
      return choice('checking-rook-delays-promotion',key,
        `${option.san}에는 곧바로 ${counter.san}로 승격할 수 있습니다. ${move.san}로 체크하면 ${sequence(independent,1,4)}처럼 왕을 계속 움직이게 합니다. 이 수순에서는 ${checks.length}번 체크한 뒤에야 ${independent[promoted].san}로 승격합니다.`,promoted,2,true);
    }
    if (promoted===3 && answer.from===counter.from && answer.promotion===counter.promotion
      && then.promotion && next.piece==='r' && !check(next) && !check(again)) {
      return choice('check-does-not-stop-promotion',key,
        `${move.san}로 체크해도 ${reply.san} 뒤 ${next.san}에는 ${answer.san}로 승격합니다. ${option.san}에는 곧장 ${counter.san}로 승격하므로, 체크로 한 차례 늦출 수는 있습니다.`,3,2);
    }
  }
  if (leading)return null;

  if (top< -300 && move.piece==='r' && !move.captured && !check(move) && option.from===move.from && check(option)
    && response.piece==='p' && same(reply,response) && again.from===move.to && again.captured==='p'
    && then.from===response.to && then.promotion && then.piece==='p' && line.some(s=>s.from===response.to && s.promotion)
    && child<=played && top-played>=200 && counter.piece==='k' && !alt.captured) {
    const fork=pieces(new Chess(move.after)).filter(p=>p.color===enemy && p.type==='p' && hits(move,p.square));
    if (fork.length===2 && fork.some(p=>p.square===again.to)) {
      return choice('pawn-fork-loses-promotion-race','mistake',
        `${move.san}로 ${fork.map(p=>p.square).join('·')} 폰을 동시에 노립니다. 하지만 ${response.san} 뒤에 ${again.san}로 폰을 잡으면 ${then.san}로 승격합니다. 먼저 ${option.san}로 체크했다면 ${counter.san} 뒤에 ${alt.san}로 룩을 돌릴 시간이 있었습니다.`,3,3,true);
    }
  }
  if (move.piece==='k' && !move.captured && option.piece==='r' && reply.piece==='r'
    && check(reply) && reply.captured==='p' && same(reply,counter) && answer.piece==='r' && answer.from===reply.to
    && answer.captured==='p' && same(answer,defend) && next.piece==='k' && alt.piece==='k'
    && response.piece==='r' && check(response) && then.piece==='r' && continuation?.promotion && consequence?.captured===continuation.promotion
    && consequence.to===continuation.to && continuation.from===answer.to) {
    return choice('promotion-falls-to-second-rook',key,
      `${move.san} 뒤 ${sequence(independent,1,3)} 순으로 두면 ${continuation.san}로 승격해도 ${consequence.san}로 새 기물이 잡힙니다. ${option.san}로 시작하는 대안에서도 ${sequence(other,1,3)} 순으로 두 폰을 잃습니다.`,5,4,true);
  }
  if (move.piece==='b' && !move.captured && option.piece==='q' && option.to===move.to && !option.captured
    && new Chess(move.before).isCheck() && reply.piece==='q' && reply.from===counter.from && counter.piece==='q'
    && hits(move,reply.from) && hits(option,reply.from) && retake?.from===option.to && retake.captured==='p'
    && agrees(4) && next.piece==='q' && answer.piece==='b' && hits(answer,next.to) && follow?.from===next.to) {
    return choice('choice-of-interposition',key,
      `${move.san}로 체크를 막으면서 퀸을 공격합니다. ${reply.san}에 ${next.san}로 나가면 ${answer.san}로 오히려 우리 퀸이 공격받습니다. ${option.san}로 막으면 ${sequence(other,1,4)}처럼 ${target(retake)} 잡을 기회도 있습니다.`,4,5);
  }
  if (move.piece==='r' && move.captured==='r' && option.piece==='n' && option.to===move.to
    && reply.piece==='r' && same(reply,response) && hits(reply,move.to) && next.piece==='q'
    && answer.captured==='q' && answer.to===next.to && answer.from===reply.to && follow?.captured==='r'
    && follow.to===answer.to && finish?.captured==='r' && finish.to===move.to && check(finish)
    && counter.captured==='q' && alt.captured==='b' && alt.to===counter.to && defend?.to===move.to && defend.captured==='n'
    && retake?.from===move.from && retake.to===move.to && retake.captured==='b' && consequence?.to===move.to && consequence.captured==='r'
    && line[6]?.piece==='n' && line[6].to===finish.to && line[6].captured==='b') {
    return choice('which-piece-recaptures-rook',key,
      `${move.san} 뒤 ${reply.san}로 맞은편 룩이 공격합니다. ${sequence(line,2,6)} 순으로 퀸과 룩을 내주고 나이트가 남습니다. ${sequence(other,0,4)} 순으로 교환하면 퀸과 나이트를 내주고 룩이 남습니다.`,6,5);
  }
  if (move.piece==='k' && !move.captured && key==='blunder' && option.piece==='r' && reply.piece==='k'
    && same(reply,response) && same(finish,consequence) && finish.piece==='k' && finish.captured==='p'
    && finish.from===reply.to && !line.slice(0,5).some(m=>m.captured) && !independent.slice(0,5).some(m=>m.captured)
    && new Chess(move.before).attackers(finish.to,move.color).includes(move.from) && !hits(move,finish.to)
    && retake?.from===move.from && retake.to===move.to && check(defend)) {
    const board=new Chess(move.before),pawn=move.to[0]+(Number(move.to[1])+(enemy==='w'?-1:1));
    if (board.get(pawn)?.type==='p' && board.get(pawn).color===enemy && isPassedPawn(board,pawn,enemy)) {
      return choice('premature-passer-blockade',key,
        `${move.san}로 ${pawn} 통과폰을 막지만 왕이 ${finish.to} 폰에서 멀어집니다. ${reply.san}로 상대 왕이 들어오면 ${sequence(line,2,5)} 순으로 폰을 잃습니다. ${sequence(other,0,4)}처럼 룩을 먼저 움직인 뒤 같은 칸을 막을 수도 있었습니다.`,5,5);
    }
  }

  // In a balanced rook ending the checking side can still lose an
  // exchange when the checks end. Verify the pin and the recapture.
  if (!leading && key==='inaccuracy' && Math.abs(top)<=25 && played< -50 && child<= -140
    && move.piece==='k' && option.piece==='k' && new Chess(move.before).isCheck()
    && reply.piece==='r' && !reply.captured && !check(reply) && agrees(7)
    && [2,4,6].every(i=>check(line[i]) && !line[i].captured && line[i+1]?.piece==='k')
    && counter.piece==='r' && check(counter) && alt.piece==='k') {
    const [, , , , , , , ,take,attack,king,win]=independent;
    if (take?.piece==='r' && take.captured==='n' && same(take,line[8]) && same(attack,line[9])
      && attack?.from===reply.to && check(attack) && !attack.captured && king?.piece==='k'
      && king.from===move.to && win?.from===attack.to && win.to===take.to && win.captured==='r'
      && new Chess(take.after).isAttacked(take.to,enemy)
      && !other.slice(0,12).some(s=>s.color===enemy && s.captured==='r')) {
      return choice('checks-end-in-rook-loss','blunder',
        `${move.san}에 ${response.san}로 룩이 들어옵니다. 연속 체크 뒤 ${take.san}로 나이트를 잡아도 ${attack.san} ${king.san} ${win.san} 순으로 룩을 내줍니다. ${option.san}로 피했다면 ${counter.san}에 ${alt.san}로 왕을 빼고 룩을 지킬 수 있었습니다.`,11,Math.min(6,other.length),true);
    }
  }

  if (!leading && ['excellent','good'].includes(key) && top<0 && top> -200 && child<=0) {
    // A centre pawn may be both a defender and the only pawn that can
    // recapture. Show the intervening developing attack, not just doubled pawns.
    if (move.piece==='p' && move.captured==='p' && ['d4','e4','d5','e5'].includes(move.from)
      && option.piece==='p' && !option.captured && response.piece==='n' && !response.captured
      && response.from[1]===(enemy==='w'?'1':'8') && again.piece==='b' && !again.captured
      && same(response,counter) && hits(response,again.from) && hits(option,again.from)
      && defend?.from===counter.to && defend.to===again.from && defend.captured==='b'
      && retake?.from===move.from && retake.captured==='n' && retake.to===again.from
      && consequence?.captured==='p' && consequence.to===move.to && !continuation.captured
      && new Chess(move.before).attackers(again.from,move.color).includes(move.from)
      && !new Chess(move.after).attackers(again.from,move.color).length) {
      return choice('pawn-departure-exposes-bishop','mistake',
        `${move.san}로 ${move.from} 폰이 떠나 ${again.from} 비숍의 수비가 사라집니다. 상대는 ${response.san}로 나이트를 전개하며 비숍을 공격하고, ${sequence(independent,2,4)} 뒤에 ${consequence.san}로 폰을 되찾습니다. ${option.san}로 비숍을 지키면 ${sequence(other,1,4)}처럼 되잡을 수 있었습니다.`,5,5,true);
    }
    if (move.piece==='b' && !move.captured && same(move,alt) && !check(move) && check(alt)
      && option.piece==='q' && option.captured && check(option) && counter.piece==='k'
      && counter.captured==='n' && hits(move,counter.to) && defend?.piece==='p'
      && retake?.from===move.to && retake.to===defend.to && retake.captured==='p' && check(retake)
      && other[6]?.from===option.to && other[6].captured==='p' && check(other[6])
      && response.piece==='p' && !response.captured && hits(response,option.to)) {
      return choice('capture-check-before-development','mistake',
        `${move.san}로 ${counter.to} 나이트를 지키지만 ${response.san}로 상대가 ${target(option)} 지킬 시간을 줍니다. 먼저 ${option.san}로 잡았다면 ${counter.san} 뒤 ${alt.san}로 같은 칸에 비숍을 전개하며 체크하고, ${sequence(other,3,6)} 순으로 폰 두 개를 더 잡을 수 있었습니다.`,1,7,true);
    }
    // A pawn can take an active bishop at once. If it waits, either the
    // queen or bishop takes that pawn with check in two independent lines.
    if (move.piece==='b' && !move.captured && option.piece==='p' && option.captured==='b'
      && counter.piece==='n' && counter.captured==='p' && counter.to===option.to
      && next.captured==='n' && next.from===move.to && same(next,again) && check(answer) && check(then)
      && then.from===option.to && then.piece==='b' && then.to===option.from && then.captured==='p'
      && answer.captured==='p' && answer.to===option.from && finish?.to===next.to && finish.captured==='b'
      && consequence?.to===next.to && consequence.captured==='b' && alt.captured==='r'
      && same(alt,independent[6]) && same(alt,line[6]) && played<top && child<top) {
      return choice('checking-capture-instead-of-bishop-trade','mistake',
        `${move.san}로 나이트를 노려도 ${response.san} ${again.san} 뒤 ${then.san}로 비숍이 ${option.from} 폰을 잡으며 체크합니다. ${option.san}로 그 비숍을 먼저 없애도 ${counter.san}에 ${alt.san}로 룩을 잡을 수 있었습니다.`,6,4,true);
    }
  }

  if (!leading && top<= -300 && child<top && played<top && ['excellent','good'].includes(key)) {
    // Even if a different check is preferred independently, the same
    // capture and the same newly exposed rook may be present in both lines.
    if (move.piece==='r' && !move.captured && check(reply) && check(response)
      && reply.piece==='q' && response.from===reply.from && next.piece==='k' && again.piece==='k'
      && answer.from===reply.to && then.from===response.to && answer.captured==='b' && then.to===answer.to
      && then.captured===answer.captured && follow?.from===move.to && follow.captured==='b'
      && finish?.from===answer.to && finish.to===follow.to && finish.captured==='r'
      && counter.piece==='q' && check(counter) && defend?.to===answer.to && defend.captured==='b'
      && retake?.from===move.from && !retake.captured && hits(move,follow.to) && hits(then,follow.to)
      && independent.slice(4,13).some(m=>m.color===enemy && m.captured==='r')
      && !other.slice(0,9).some(m=>m.color===enemy && m.captured==='r')) {
      return choice('rook-attack-allows-recapture','mistake',
        `${move.san}로 ${follow.to} 비숍을 노리지만 ${sequence(line,1,3)} 뒤에는 퀸이 그 비숍을 지킵니다. ${follow.san}로 잡으면 ${finish.san}로 룩을 잃습니다. ${option.san}로 두면 ${sequence(other,1,3)} 뒤에 ${retake.san}로 룩을 활용할 수 있었습니다.`,5,5);
    }
    if (move.piece==='n' && move.captured==='p' && check(move) && option.from===move.from
      && !option.captured && counter.piece==='n' && counter.captured==='r' && alt.piece==='q'
      && alt.captured==='n' && alt.to===counter.to && reply.piece==='k' && response.piece==='k') {
      const fork=line.findIndex((m,i)=>i>=3 && i<=13 && m.from===counter.from && check(m)
        && m.piece==='n' && m.captured && hits(m,alt.from) && line[i+1]?.piece==='k'
        && line[i+2]?.from===m.to && line[i+2].to===alt.from && line[i+2].captured==='q');
      if (fork>0 && independent.some(m=>m.color===enemy && m.to===alt.from && m.captured==='q')
        && !other.slice(0,fork+2).some((m,i)=>m.color===enemy && m.captured==='q' && other[i+1]?.captured!=='q')) {
        return choice('pawn-check-leaves-knight-fork','mistake',
          `${move.san}로 체크하며 폰을 잡지만 ${reply.san} 뒤에도 상대 나이트가 남습니다. 예상 수순에서 ${line[fork].san}로 왕과 퀸을 동시에 공격하는 포크에 걸려 ${sequence(line,fork+1,fork+2)}로 퀸을 잃습니다. ${option.san}로 두면 ${counter.san}에 ${alt.san}로 그 나이트를 없앨 수 있었습니다.`,fork+2,3);
      }
    }
    if (move.piece==='b' && !move.captured && reply.san.startsWith('O-O') && agrees(5)
      && next.piece==='q' && answer.piece==='q' && follow?.from===next.to && follow.captured==='q'
      && finish?.captured==='q' && finish.to===follow.to && consequence?.piece==='b' && check(consequence)
      && independent[6]?.from===follow.to && independent[7]?.from===consequence.to
      && independent[7].captured==='q' && check(independent[7]) && option.piece==='n'
      && counter.piece==='r' && !counter.captured && hits(counter,alt.from) && alt.piece==='q') {
      return choice('castle-frees-checking-bishop','mistake',
        `${move.san} 뒤 상대가 ${reply.san}로 캐슬링합니다. ${sequence(independent,2,4)} 뒤에는 곧장 퀸을 되잡지 않고 ${consequence.san}로 먼저 체크해 ${sequence(independent,6,7)}로 다시 체크하며 퀸을 잡습니다. ${option.san}로 나이트를 전개하면 ${counter.san}에 ${alt.san}로 퀸을 피할 수 있었습니다.`,7,3,true);
    }
  }
  return null;
}

// Compare the order of trades, including what the opponent can do before
// the recapture. All lines use legal Move objects replayed from one root.
export function captureTiming(played,other,child,{leading,recapture,gap,score,replyScore}) {
  const [move,reply,next,answer,finish]=played,[option,counter,follow,defense,continueWith]=other;
  if (!next || !follow || !child[2] || move.promotion || move.san.endsWith('+')
    || !move.captured || option.promotion || move.before!==option.before)return null;
  const same=(a,b)=>a && b && uci(a)===uci(b) && a.captured===b.captured && a.piece===b.piece;
  const takesBack=(a,b)=>a && b && b.to===a.to && b.captured===(a.promotion||a.piece);
  const check=step=>step?.san.endsWith('+');
  const target=m=>subjectOfAttack({square:m.to,type:m.captured});
  const echo=same(reply,child[1]),echoTwo=echo && same(next,child[2]);
  const plan=(kind,text,end,altEnd)=>choice(kind,leading?'excellent':'best',text,end,altEnd);
  const signed=[score,replyScore];
  const winning=signed.every(x=>x>300),losing=signed.every(x=>x< -300);
  if (!leading) {
    if (!recapture || !(winning || losing) || gap>30 || !takesBack(move,reply))return null;
    // Both rooks can recapture. Trace the first rook's square after a
    // further exchange, even when the opponent prefers to wait instead.
    if (move.piece==='r' && option.piece==='r' && option.to===move.to && option.captured==='r'
      && move.captured==='r' && takesBack(reply,next) && next.from===option.from && next.piece==='r'
      && same(counter,child[1]) && child[2].from===move.to && !check(counter)) {
      return plan('supported-rook-recapture',
        `${move.san}로 룩을 되잡습니다. ${reply.san}로 다시 잡혀도 ${option.from} 룩이 ${next.san}로 되잡을 수 있습니다. ${option.san}처럼 다른 룩으로 먼저 잡을 수도 있습니다.`,2,1);
    }
    if (!echo || !losing || move.piece==='p' || move.piece==='k')return null;
    if (move.captured==='r' && ['b','n'].includes(move.piece) && !option.captured
      && !check(option) && counter.from===move.to && !counter.captured) {
      return plan('recapture-before-rook-escapes',
        `${move.san}로 ${target(move)} 잡습니다. ${reply.san}로 되잡혀도 ${pieceNames[move.piece]} 하나로 룩을 잡는 교환입니다. ${option.san}로 미루면 룩이 ${counter.san}로 빠져나갑니다.`,1,2);
    }
    const minor=p=>['n','b'].includes(p);
    if (move.piece==='n' && move.captured==='n' && minor(option.captured) && option.from===move.from
      && takesBack(option,counter) && counter.piece==='p' && reply.piece==='r') {
      return plan('choice-of-minor-exchanges',
        `${move.san}로 ${target(move)} 되잡습니다. ${reply.san}까지 두면 서로 나이트 하나씩을 잃습니다. ${option.san}로 ${target(option)} 잡아도 상대가 ${counter.san}로 되잡습니다.`,1,2);
    }
    return null;
  }
  if (gap>50)return null;
  if (move.piece==='k' && move.captured!=='p' && recapture && losing && check(reply) && echo
    && check(option) && option.piece==='q' && counter.piece==='k' && follow.piece==='q' && follow.to===move.to
    && follow.captured===move.captured && defense && !check(defense) && answer?.captured==='p' && child[3]?.to===answer.to
    && continueWith?.piece==='p' && continueWith.from===answer.to) {
    return plan('recover-with-queen-after-check',
      `${move.san}로 되잡으면 ${reply.san}로 체크를 받습니다. ${next.san} 뒤에는 ${answer.san}로 ${target(answer)} 잃습니다. ${planSequence(other,3)} 순으로 퀸으로 되잡으면 ${defense.san}에 그 폰을 ${continueWith.san}로 밀 수 있습니다.`,3,5);
  }
  if (move.piece==='r' && move.captured==='r' && losing && takesBack(move,reply) && check(reply) && echo
    && option.piece==='p' && !option.captured && counter.from===move.to && counter.to===move.from
    && counter.captured==='r' && check(counter) && takesBack(counter,follow) && follow.from===option.to
    && isPassedPawn(new Chess(follow.after),follow.to,move.color)) {
    return plan('recapture-creates-passer',
      `${move.san}에 ${reply.san}로 룩을 맞바꾸며 체크를 받습니다. ${option.san}로 폰을 먼저 밀면 ${counter.san}에 ${follow.san}로 되잡으며 ${follow.to}에 통과폰을 만들 수 있습니다.`,1,3);
  }
  if (move.captured==='p' && option.captured==='p' && move.to===option.to && move.piece==='q'
    && option.piece!=='q' && !check(option) && !reply.captured && !counter.captured && echoTwo && gap<10
    && finish?.captured==='p' && continueWith?.captured==='p' && finish.to===continueWith.to
    && finish.from===move.to && continueWith.from===option.to) {
    return plan('two-routes-to-pawn-pair',
      `${move.san}로 폰을 잡고 ${planSequence(played.slice(1),4)} 순으로 ${finish.to} 폰도 노립니다. ${option.san}로 시작해도 ${planSequence(other.slice(1),4)} 순으로 같은 두 폰을 잡을 수 있습니다.`,4,5);
  }
  if (check(option) && !option.captured && move.captured==='p' && follow.to===move.to
    && follow.captured===move.captured && follow.from===option.to && check(child[1])
    && move.piece==='q' && option.piece==='q' && follow.piece==='q' && child[1].piece==='q' && defense && !check(defense)
    && counter.piece==='q' && counter.from===child[1].from && gap<=10) {
    return choice('check-first-before-pawn','excellent',
      `${move.san}로 폰을 잡으면 상대 퀸이 ${child[1].san}로 체크할 수 있습니다. 먼저 ${option.san}로 체크해 상대 퀸이 ${counter.san}로 막을 때도 ${follow.san}로 폰을 잡을 수 있습니다.`,1,3,true);
  }
  // Compare the tempo of a pawn grab with a checking move that allows a
  // different piece to be taken. Do not infer the eventual material balance.
  if (move.piece==='q' && move.captured==='p' && check(reply) && echoTwo && next.piece==='k'
    && reply.piece==='q' && score<0 && replyScore<0 && option.from===move.from && check(option)
    && counter.piece==='k' && !option.captured && ['n','b'].includes(follow.captured)
    && follow.piece!=='q' && answer?.from===reply.to && check(answer)
    && takesBack(answer,finish) && takesBack(finish,played[5])) {
    return plan('check-before-minor-capture',
      `${move.san}로 폰을 잡으면 ${reply.san} ${next.san} ${answer.san}처럼 상대 퀸이 연달아 체크할 수 있습니다. 먼저 ${option.san}로 체크하면 ${counter.san} 뒤에 ${follow.san}로 ${target(follow)} 잡을 수 있습니다.`,3,3);
  }
  if (move.piece==='b' && move.captured==='n' && takesBack(move,reply) && reply.piece==='q'
    && echoTwo && next.san.startsWith('O-O') && option.from===move.from && !option.captured
    && same(next,follow) && continueWith?.piece==='n' && continueWith.captured==='b'
    && takesBack(continueWith,other[5]) && !counter.captured && !defense.captured && reply.from[1]===(reply.color==='w'?'1':'8')
    && gap<=10 && new Chess(move.before).isAttacked(move.from,reply.color)
    && !new Chess(option.after).isAttacked(option.to,reply.color)) {
    return plan('exchange-or-save-attacked-bishop',
      `${move.san}로 공격받던 비숍을 나이트와 교환합니다. ${reply.san}에 캐슬링할 수 있지만 상대 퀸도 전개됩니다. ${option.san}로 비숍을 살리면 ${planSequence(other.slice(1),5)}처럼 캐슬링한 뒤 나이트로 상대 비숍을 잡을 수 있습니다.`,2,6);
  }
  if (move.piece==='k' && move.captured==='p' && losing && echoTwo && reply.piece==='r' && reply.captured==='p'
    && next.piece==='k' && option.piece==='k' && !option.captured && same(reply,counter)
    && follow.piece==='k' && follow.to===move.to && follow.captured==='p' && !check(counter)
    && new Chess(move.before).get(reply.to[0]+(Number(reply.to[1])+(move.color==='w'?1:-1)))?.color===reply.color) {
    return plan('king-capture-and-blocked-pawn',
      `${move.san}로 ${target(move)} 잡아도 ${reply.san}에 앞이 막힌 ${reply.to} 폰을 잃습니다. 왕을 ${option.san}로 먼저 옮겨도 ${counter.san} 뒤에 ${follow.san}로 같은 폰을 잡을 수 있습니다.`,1,3);
  }
  if (!same(move,follow))return null;
  if (option.captured && takesBack(option,counter) && counter.piece==='p' && !check(option)
    && ['b','n'].includes(option.piece) && ['b','n'].includes(option.captured) && !reply.captured && !check(reply)) {
    if (same(next,option) && same(answer,counter) && same(next,child[2]) && same(counter,child[3])
      && finish?.captured==='p' && finish.to===counter.to && check(finish) && recapture && winning) {
      return plan('exchange-before-winning-recapture',
        `${move.san}로 ${target(move)} 되잡고 ${planSequence(played.slice(1),4)} 순으로 폰까지 잡으며 체크합니다. ${option.san}로 먼저 교환해도 ${counter.san}에 ${move.san}로 되잡을 수 있습니다.`,4,3);
    }
    if (move.piece==='p' && move.captured==='p' && same(reply,defense) && same(next,continueWith)
      && next.san.startsWith('O-O') && echoTwo && option.piece==='n' && option.captured==='b') {
      return plan('exchange-before-castling',
        `${move.san}로 폰을 잡고 ${reply.san} 뒤에 캐슬링합니다. ${option.san} ${counter.san}로 나이트와 비숍을 먼저 교환해도 ${planSequence(other.slice(2),3)} 순으로 캐슬링할 수 있습니다.`,2,5);
    }
  }
  if (move.piece!=='p' || !takesBack(move,reply) || !answer)return null;
  if (same(next,option) && check(option) && counter.piece==='k' && same(reply,defense) && echo && losing && !option.captured) {
    return plan('zwischenzug-before-pawn-trade',
      `${move.san} ${reply.san}로 교환한 뒤에도 ${next.san}로 체크할 수 있습니다. 체크를 먼저 넣으면 ${counter.san} 뒤에도 ${follow.san} ${defense.san}로 같은 교환이 가능합니다.`,2,4);
  }
  if (move.captured==='n' && option.piece==='n' && !option.captured && !check(option) && same(reply,defense)
    && next.piece==='n' && next.from===option.from && same(next,child[2]) && same(reply,child[3])
    && same(counter,child[1]) && new Chess(option.after).attackers(counter.from,move.color).includes(option.to)) {
    return plan('threat-before-knight-capture',
      `${move.san}로 나이트를 잡습니다. ${reply.san} 뒤에 ${next.san}로 전개해도 좋지만, ${option.san}로 먼저 ${subjectOfAttack({square:counter.from,type:counter.piece})} 공격해도 ${counter.san} 뒤에 나이트를 잡을 수 있습니다.`,2,3);
  }
  if (move.captured==='p' && reply.piece==='p' && same(next,option) && option.piece==='q' && !option.captured
    && echoTwo && counter.piece==='k' && !defense?.captured && continueWith?.piece==='p'
    && continueWith.from===move.to && continueWith.captured==='p' && replyScore<score-gap) {
    return plan('keep-capturing-pawn-for-second-target',
      `${move.san} ${reply.san}로 폰을 교환하고 ${next.san}로 퀸을 옮깁니다. 먼저 ${option.san}로 두면 ${planSequence(other.slice(1),4)}처럼 같은 폰으로 두 번 잡는 수순도 있습니다.`,2,5);
  }
  return null;
}

// Compare a forcing move with playing its intended follow-up immediately.
// Require a second line after the move to reproduce the relevant threat or
// key position. The child's score by itself is not evidence for a tactic.
export function initiativeTiming(line,other,child,{leading,gap,score,replyScore}) {
  const [move,reply,next,answer,finish,sixth,seventh]=line,[option,counter,follow,defense]=other;
  const [,response,again]=child;
  if (leading || !next || !follow || !again || move.promotion || option.promotion
    || ![move,reply,next,answer,finish].every(m=>!m?.san.endsWith('#')))return null;
  const same=(a,b)=>a && b && uci(a)===uci(b) && a.captured===b.captured;
  const capture=(a,b)=>a && b && b.captured===(a.promotion||a.piece) && b.to===a.to;
  const check=m=>m?.san.endsWith('+');
  const guards=(m,square)=>new Chess(m.after).attackers(square,m.color).includes(m.to);
  const paired=same(reply,response),repeated=paired && same(next,again);
  const payoff=(kind,text,end,alt)=>choice(kind,'best',text,end,alt);
  const target=m=>subjectOfAttack({square:m.to,type:m.captured});
  const guardPassed=m=>isPassedPawn(new Chess(m.after),m.to,m.color);
  const reliable=[score,replyScore].every(n=>n>=300);
  const worse=[score,replyScore].every(n=>n<=-300);
  if (!reliable && !worse) {
    if (gap>3 || Math.max(Math.abs(score),Math.abs(replyScore))>15 || move.captured || move.piece!=='n'
      || move.from[1]!== (move.color==='w'?'1':'8') || option.piece!=='p' || !capture(move,reply)
      || reply.piece!=='b' || !capture(reply,next) || next.piece!=='p' || !same(response,counter))return null;
    const center=['d4','e4','d5','e5'].filter(s=>guards(move,s));
    if (center.length>=2 && answer && same(answer,counter) && same(finish,option)) {
      return payoff('central-development-before-support',
        `${move.san}로 나이트를 전개해 중앙의 ${center.join('·')} 두 칸에 힘을 보탭니다. ${reply.san}에 ${next.san}로 되잡아도 ${answer.san} 뒤에 ${finish.san}로 폰을 밀 수 있습니다.`,4,2);
    }
    return null;
  }
  if (worse && gap<=60 && !move.captured && move.piece==='n' && repeated
    && next.piece==='p' && next.to!==move.to && answer && capture(move,answer) && capture(answer,finish)
    && finish.piece==='p' && same(answer,child[3]) && same(finish,child[4])
    && same(move,follow) && counter.captured==='p' && counter.piece==='r'
    && counter.to===finish.from && guards(move,counter.from)) {
    return payoff('knight-before-pawn-is-taken',
      `${move.san}로 ${counter.from} 룩을 공격합니다. ${planSequence(line.slice(1),4)} 순으로 두면 ${finish.from} 폰이 되잡습니다. ${option.san}로 먼저 두면 ${counter.san}로 그 폰이 잡힌 뒤에야 나이트가 ${move.to}로 갑니다.`,4,3);
  }
  if (!reliable)return null;
  if (gap<=30 && !move.captured && !check(move) && reply.piece==='r' && response.piece==='r'
    && !reply.captured && !response.captured && reply.from===response.from && guards(move,reply.from)) {
    if (move.piece==='p' && move.to[1]===(move.color==='w'?'7':'2') && next.captured && same(next,option) && same(next,again)) {
      return payoff('push-with-tempo-on-rook',
        `${move.san}로 승격을 한 칸 앞두고 ${reply.from} 룩을 공격합니다. 룩이 ${reply.san}로 피하면 그때 ${next.san}로 ${target(next)} 잡습니다. 바로 잡으면 상대에게 ${counter.san}로 응수할 기회를 줍니다.`,2,2);
    }
    if (repeated && next.piece==='p' && !next.captured && move.piece==='b' && next.to===move.from && guards(next,move.to) && guards(move,next.to)) {
      return payoff('clear-and-protect-pawn-advance',
        `${move.san}로 ${reply.from} 룩을 공격하며 폰 앞을 비웁니다. ${reply.san}에 ${next.san}로 밀면 ${next.to} 폰과 ${move.to}의 ${pieceNames[move.piece]}이 서로를 지킵니다.`,2,Math.min(3,other.length));
    }
  }
  if (gap<=30 && move.piece==='q' && check(move) && repeated && reply.piece==='k'
    && next.san.startsWith('O-O') && option.piece==='q' && check(option) && counter.piece==='q'
    && capture(counter,follow) && capture(follow,defense) && new Chess(move.before).isAttacked(move.from,reply.color)) {
    return payoff('queen-check-before-castling',
      `${move.san}로 공격받던 퀸을 피하며 체크합니다. ${reply.san}에 ${next.san}로 캐슬링할 수 있습니다. ${planSequence(other,4)} 순으로 두면 퀸을 교환합니다.`,2,4);
  }
  if (gap<=30 && move.piece==='b' && !move.captured && repeated && same(answer,child[3]) && same(finish,child[4])
    && new Chess(move.before).isCheck() && option.piece==='k' && next.piece==='q' && answer?.piece==='q'
    && capture(next,answer) && capture(answer,finish) && !check(move)) {
    return payoff('block-and-offer-queen-trade',
      `${move.san}로 비숍을 사이에 두어 체크를 막습니다. ${option.san}처럼 왕을 옮기지 않고도 ${reply.san}에 ${next.san}로 퀸 교환을 제안할 수 있습니다. ${answer.san}에는 ${finish.san}로 되잡습니다.`,4,1);
  }
  if (gap<=30 && check(move) && !move.captured && reply.piece==='k' && paired && same(again,option)
    && next.piece==='p' && next.to===move.from && !next.captured && !check(option) && guardPassed(next)) {
    return payoff('check-vacates-passer-path',
      `${move.san}로 체크하면서 통과폰 앞을 비웁니다. ${reply.san} 뒤에는 ${next.san}로 전진할 수 있고, ${option.san}로 두는 방법도 남습니다.`,2,1);
  }
  if (gap<=110 && move.piece==='r' && !move.captured && !check(move) && repeated
    && reply.captured && reply.piece==='n' && new Chess(move.before).isAttacked(reply.to,reply.color) && next.from===move.to && !next.captured && answer?.from===reply.to
    && finish?.from===next.to && finish.captured && !finish.promotion
    && same(answer,child[3]) && same(finish,child[4]) && option.from===reply.to
    && guards(next,reply.to) && guards(next,finish.to) && new Chess(next.after).get(finish.to)?.type===finish.captured) {
    return payoff('rook-fork-recovers-exchange',
      `${move.san} 뒤에 ${reply.san}로 ${target(reply)} 잃어도 ${next.san}로 ${reply.to} ${pieceNames[reply.piece]}와 ${target(finish)} 동시에 노립니다. ${answer.san}로 피하면 ${finish.san}로 ${target(finish)} 잡습니다. ${option.san}로 공격받은 기물을 피하는 길도 있습니다.`,4,1);
  }
  if (gap<=100 && move.piece==='n' && !move.captured && repeated && reply.piece==='r' && !reply.captured && !next.captured
    && next.from===move.to && check(next) && !check(move) && guards(next,reply.from) && new Chess(move.after).attackers(next.to,move.color).includes(move.to)
    && new Chess(move.before).isAttacked(move.from,reply.color) && !new Chess(move.after).isAttacked(move.to,reply.color)) {
    // Test the threat with the rook still in place. In the played line
    // the rook's departure might instead have uncovered the check.
    const fen=move.after.split(' ');
    fen[1]=move.color;fen[3]='-';
    const board=new Chess(fen.join(' '));
    const fork=board.moves({verbose:true,square:move.to}).find(m=>m.to===next.to && check(m));
    if (fork && !fork.captured && guards(fork,reply.from)
      && pieces(board).some(p=>p.type==='k' && p.color===reply.color && guards(fork,p.square))) {
      return payoff('knight-retreat-prepares-fork',
        `${move.san}로 나이트를 피하며 ${next.to}에서 왕과 ${reply.from} 룩을 동시에 노리는 포크를 준비합니다. 상대가 ${reply.san}로 룩을 빼면 ${next.san}로 체크할 수 있습니다.`,2,3);
    }
  }
  if (move.piece==='r' && check(move) && !move.captured && gap<=20 && reply.piece==='k' && response.piece==='k'
    && next.from===move.to && next.captured==='p' && same(next,again) && option.from===move.from
    && option.to===next.to && option.captured==='p' && counter.promotion && capture(counter,follow)
    && defense?.piece==='k' && defense.captured==='p' && defense.from===reply.from
    && !guards(reply,defense.to) && !guards(next,defense.to)) {
    const board=new Chess(reply.after);
    if (board.attackers(defense.to,move.color).includes(move.to)) {
      return payoff('rook-check-before-pawn-grab',
        `${move.san}로 체크해 ${reply.san}로 왕을 ${defense.to} 폰에서 떼어 놓은 뒤 ${next.san}로 ${target(next)} 잡을 수 있습니다. 바로 ${option.san}로 잡으면 ${planSequence(other.slice(1),3)} 순으로 ${defense.to} 폰을 잃습니다.`,2,4);
    }
  }
  if (gap<=60 && move.piece==='p' && !move.captured && guardPassed(move) && option.captured==='p'
    && counter.piece==='k' && counter.to===move.from && counter.captured==='p' && answer?.piece==='k'
    && capture(move,answer) && next.piece==='r' && next.to===follow.to && follow.piece==='r'
    && same(next,again) && same(answer,child[3]) && same(finish,child[4]) && finish.captured==='p'
    && sixth?.promotion && capture(sixth,seventh) && seventh.from===next.to) {
    return payoff('stop-promotion-after-passer-diversion',
      `${move.san}로 통과폰을 밀고 ${reply.san}에 ${next.san}로 룩을 옮깁니다. 왕이 ${answer.san}로 잡으면 ${finish.san}로 ${target(finish)} 없애고 ${sixth.san}에도 ${seventh.san}로 승격한 기물을 잡습니다.`,6,3);
  }
  if (gap<=80 && move.piece==='r' && move.captured==='p' && option.piece==='p' && !option.captured
    && repeated && next.piece==='r' && other[4] && same(other[4],move)
    && !guardPassed(option)) {
    const board=new Chess(move.after);
    if (isPassedPawn(board,option.from,move.color) && !isPassedPawn(new Chess(move.before),option.from,move.color)) {
      return payoff('remove-blocker-before-push',
        `${move.san}로 상대 폰을 없애 ${option.from} 폰을 통과폰으로 만듭니다. ${option.san}로 먼저 밀어도 ${planSequence(other.slice(1),4)}처럼 뒤늦게 같은 폰을 잡는 수순이 있습니다.`,2,5);
    }
  }
  return null;
}

// A shared position in two principal variations does not make every response
// forced. Explain what happens *before* the lines join and preserve both paths.
export function convergingMoveOrders(line,other,independent,{key,leading,gap,score,replyScore}) {
  const [move,reply,next,answer]=line,[option,counter,follow]=other;
  if (!next || !follow || !independent[2] || move.before!==option.before || uci(move)===uci(option))return null;
  const end=line.findIndex((step,i)=>i>=2 && i<6 && sameLayout(step,other[i]))+1;
  const same=(a,b)=>!!a && !!b && uci(a)===uci(b);
  const check=m=>m.san.endsWith('+');
  // Even when the boards do not transpose, a check can simply displace
  // the same exposed queen. Verify its capture and the recapture in all
  // three lines before preferring the immediate exchange as the simpler plan.
  if (!end && leading && check(move) && move.piece==='b' && !move.captured && !check(option)
    && option.piece==='b' && option.captured==='q' && !reply.captured
    && gap<=15 && replyScore>300 && replyScore<score-gap && reply.piece==='q' && reply.from===option.to
    && answer && next.captured==='q' && next.to===reply.to && next.from===move.to
    && answer.to===next.to && answer.captured===next.piece && counter.to===option.to && counter.captured===option.piece
    && same(independent[2],option) && independent[3]?.to===option.to && independent[3].captured===option.piece) {
    return choice('check-displaces-hanging-queen','excellent',
      `${move.san}에 퀸으로 체크를 막아도 ${reply.san} ${next.san} ${answer.san} 순으로 비숍과 퀸을 바꿉니다. 바로 ${option.san}로 퀸을 잡아도 ${counter.san} 뒤에 같은 기물 이득을 얻습니다.`,3,2);
  }
  if (!end || new Chess(line[end-1].after).isGameOver() || new Chess(other[end-1].after).isGameOver())return null;
  const again=same(reply,independent[1]);
  const repeats=again && line.slice(2,end).every((step,i)=>same(step,independent[i+2]));
  const plan=(kind,reason,grade=key)=>choice(kind,grade,reason,end-1,end);
  const pair=`${planSequence(line,end)} 순으로 두면 ${planSequence(other,end)} 수순과 같은 배치가 됩니다.`;
  const clear=Math.abs(score)>300 && Math.sign(score)===Math.sign(replyScore) && Math.abs(replyScore)>300;
  if (end===3 && move.promotion && option.promotion && move.to===option.to && move.from===option.from
    && reply.to===move.to && reply.captured===move.promotion && same(reply,counter) && next.captured && next.to===reply.to
    && same(next,follow) && repeats) {
    const text=`${move.san} 뒤 ${reply.san}로 승격한 기물이 잡혀도 ${next.san}로 ${subjectOfAttack({square:reply.to,type:reply.piece})} 되잡습니다. ${option.san}로 승격해도 이 교환 뒤에는 같은 배치가 됩니다.`;
    return plan('promotion-into-recapture',text,
      score>300 && replyScore>300 && replyScore<score-gap && (gap>0 || !leading) && check(move) && check(option)?'excellent':key);
  }
  if (end===3 && move.piece==='k' && option.piece==='k' && next.piece==='k' && follow.piece==='k'
    && same(reply,counter) && check(reply) && !move.captured && !option.captured && again && new Chess(move.before).isCheck()) {
    const finish=next.captured?`${next.san}로 ${subjectOfAttack({square:next.to,type:next.captured})} 잡으며 체크를 피할 수 있습니다.`
      :`두 경우 모두 ${next.san}로 왕을 피할 수 있습니다.`;
    const reason=`${move.san} 외에 ${option.san}로도 체크를 피할 수 있습니다. 상대가 ${reply.san}로 다시 체크하면 ${finish}`;
    return plan('king-routes-under-check',reason,
      clear && leading && !gap && (next.captured || reply.captured && repeats)?'excellent':key);
  }
  if (end===3 && move.piece==='p' && !move.captured && !move.promotion && !check(move) && option.piece==='k'
    && !option.captured && same(reply,counter) && same(next,option) && same(follow,move)
    && isPassedPawn(new Chess(move.after),move.to,move.color) && same(independent[2],option)) {
    const text=`${move.san}로 통과폰을 전진시킵니다. 상대가 ${reply.san}로 두면 ${next.san}로 왕을 옮길 수 있습니다. 왕을 먼저 옮기고 같은 응수에 폰을 밀어도 배치는 같습니다.`;
    return plan('passer-and-king-order',text,leading && clear && gap>0 && gap<=10?'excellent':key);
  }
  if (end===4 && check(move) && !move.captured && option.captured==='q' && counter.to===option.to
    && counter.captured===option.piece && same(next,option)
    && same(answer,counter) && same(follow,move) && same(other[3],reply) && repeats) {
    return plan('check-before-taking-queen',
      `${move.san}에 ${reply.san}로 체크를 막으면 ${next.san}로 퀸을 잡습니다. 먼저 퀸을 잡고 상대가 ${counter.san}로 되잡은 뒤에 체크해도 ${other[3].san} 뒤의 배치는 같습니다.`,
      leading && clear && score>0 && !check(option) && !reply.captured?'excellent':key);
  }
  const inOther=other.slice(2,end).find(step=>same(step,move));
  if (check(move) && !check(option) && inOther && !check(inOther) && reply.piece==='k'
    && !reply.captured && same(next,option) && again && same(independent[2],next)) {
    const onlyKing=new Chess(move.after).moves({verbose:true}).every(s=>s.piece==='k');
    const front=move.to[0]+(Number(move.to[1])+(move.color==='w'?1:-1));
    const backsPush=move.piece==='p' && !move.promotion && !next.captured && ['n','b','r','q'].includes(next.piece)
      && !new Chess(next.after).get(front) && new Chess(next.after).attackers(front,move.color).includes(next.to)
      && !new Chess(next.before).attackers(front,move.color).includes(next.from);
    const payoff=next.captured?`${next.san}로 ${subjectOfAttack({square:next.to,type:next.captured})} 잡습니다.`
      :backsPush?`${next.san}로 폰이 다음에 나아갈 ${front} 칸을 지킵니다.`
      :`${next.san}로 ${subjectOfAttack({square:next.from,type:next.piece})} 옮길 수 있습니다.`;
    const text=onlyKing?`${move.san}로 체크하면 상대는 왕을 옮겨야 합니다.`:
      move.captured?`${move.san}로 ${subjectOfAttack({square:move.to,type:move.captured})} 잡으며 체크합니다.`:`${move.san}로 먼저 체크합니다.`;
    const capture=next.captured==='q' && move.captured && answer?.captured===next.piece && answer.to===next.to
      && same(independent[3],answer) && !check(option);
    return plan('check-gains-move-order',`${text} ${reply.san}로 피하면 ${payoff} ${pair}`,
      !leading && gap<=15 && score>300 && replyScore>300
        && (onlyKing && repeats && backsPush || capture && replyScore>=score-15)?'best':key);
  }
  if (end===6 && option.san.startsWith('O-O') && move.piece==='p' && !move.captured && next.piece==='p'
    && next.from===move.to && !next.captured && same(line[4],option) && same(line[5],counter)
    && line.slice(0,4).every((step,i)=>same(step,other[i+2])) && same(independent[2],option) && again) {
    const targets=[[move,reply],[next,answer]];
    if (targets.every(([push,escape])=>new Chess(push.after).attackers(escape.from,move.color).includes(push.to)
      && ['n','b','r','q'].includes(escape.piece))) {
      return plan('chase-before-castling',
        `${move.san}로 ${subjectOfAttack({square:reply.from,type:reply.piece})} 쫓고 ${next.san}로 ${subjectOfAttack({square:answer.from,type:answer.piece})} 공격합니다. ${pair}`,
        leading && gap<=15 && replyScore<score && !same(next,independent[2])?'excellent':key);
    }
  }
  if (end===5 && move.piece==='r' && !move.captured && option.piece==='p' && !option.captured && same(reply,counter)
    && next.piece==='r' && next.from!==move.to && next.captured==='r' && answer.captured==='r'
    && answer.to===next.to && same(next,follow) && same(answer,other[3])
    && same(line[4],option) && same(other[4],move) && again) {
    return plan('rook-transfer-and-exchange',
      `${move.san}로 룩을 옮긴 뒤 ${next.san} ${answer.san}로 다른 룩을 교환하는 수순입니다. ${pair}`,
      leading && gap<=10 && replyScore<score-gap && !same(next,independent[2])?'excellent':key);
  }
  return null;
}

// Distinguish a forcing tempo from a move that simply looks active.
// Both alternatives start with the same legal position. A separate search
// must support the consequence, or it is only an illustration.
export function openingInitiative(line,other,replies,key,loss,replyLoss) {
  const [move,reply,next,answer,step]=line;
  const [option,counter,follow,defense,take]=other;
  const [response,second,third]=replies;
  const same=(a,b)=>a && b && uci(a)===uci(b) && a.piece===b.piece && a.captured===b.captured;
  const check=m=>m?.san.endsWith('+');
  const home=m=>m.from[1]===(m.color==='w'?'1':'8');
  const castle=m=>m?.san.startsWith('O-O');
  const hits=(m,sq)=>new Chess(m.after).attackers(sq,m.color).includes(m.to);
  const recapture=(a,b)=>a.captured && b?.to===a.to && b.captured===a.piece;
  const agrees=same(reply,response),confirms=agrees && same(next,second);
  const before=new Chess(move.before);
  const queens=queenSquare(before,move.color) && queenSquare(before,reply.color);
  if(!answer || !defense || !third || (!queens && !before.isCheck())
    || [line,other,replies].some(seq=>seq.slice(0,6).some(m=>m.promotion || m.san.endsWith('#'))))return null;
  const gain=(kind,text,end,alt,child=false)=>choice(kind,'excellent',text,end,alt,child);
  if(key==='good' && agrees && replyLoss<=35) {
    if (before.isCheck() && move.piece==='p' && !move.captured && !reply.captured
      && ['b','r','q'].includes(reply.piece) && hits(move,reply.from) && !hits(move,reply.to)
      && before.attackers(pieces(before).find(p=>p.color===move.color && p.type==='k').square,reply.color).includes(reply.from)
      && !option.captured && option.piece==='n' && home(option) && same(option,second) && !counter.captured && counter.from!==reply.from)
      return gain('interpose-with-tempo',
        `${move.san}로 체크를 막으면서 ${reply.from}의 ${pieceNames[reply.piece]}을 공격합니다. ${reply.san}로 피하면 ${second.san}로 나이트까지 꺼낼 수 있습니다. ${option.san}로 먼저 막으면 ${counter.san} 뒤에도 상대 ${pieceNames[reply.piece]}이 그 자리에 남습니다.`,2,2,true);
    if(!queens)return null;
    if(confirms && home(move) && move.piece==='n' && !move.captured && !check(move)
      && reply.piece==='q' && check(reply) && !reply.captured && next.from===move.to && !next.captured
      && same(answer,third) && same(step,follow) && step.captured==='p' && recapture(step,line[5])
      && option.piece==='q' && !option.captured && same(counter,answer)) {
      const afterBlock=new Chess(next.after);
      const target=afterBlock.moves({verbose:true,square:reply.to}).find(m=>m.captured==='b' && hits(next,m.to)
        && new Chess(m.after).moves({verbose:true,square:next.to}).some(t=>t.to===m.to && t.captured==='q'));
      if(target)return gain('block-and-protect',
        `${move.san}로 전개한 나이트가 ${reply.san}에 ${next.san}로 체크를 막으며 퀸이 노리는 ${target.to}의 비숍도 지킵니다. ${answer.san} 뒤에는 ${option.san} ${counter.san} 수순과 마찬가지로 ${step.san}로 폰을 잡을 수 있습니다.`,4,3);
    }
    if(move.piece==='p' && move.captured==='p' && ['d4','d5','e4','e5'].includes(move.to)
      && !option.captured && recapture(move,reply) && reply.piece==='n' && option.piece==='b' && home(option)
      && counter.from===move.to && counter.to===move.from && recapture(counter,follow)
      && next.piece==='b' && home(next) && !next.captured
      && attackedBy(new Chess(next.after),next.to,reply.color).some(p=>p.type==='n' && p.square!==reply.to) && !answer.captured
      && step?.piece==='n' && step.to===reply.to && step.captured==='n' && recapture(step,line[5]))
      return gain('exchange-opens-development',
        `${reply.san}로 폰을 되잡아도 ${next.san}로 비숍을 전개해 다른 나이트도 공격합니다. ${planSequence(line.slice(3),3)}로 교환할 수 있습니다. ${option.san}부터 두면 ${counter.san}에 ${follow.san}로 되잡는 수순입니다.`,5,3);
    if(confirms && !move.captured && move.piece==='b' && !home(move) && reply.piece==='n'
      && hits(move,reply.from) && next.from===move.to && next.captured==='b' && recapture(next,answer)
      && same(answer,third) && same(reply,counter) && !option.captured && !follow.captured
      && !new Chess(counter.after).moves({verbose:true}).some(m=>m.to===next.to && m.piece==='b' && m.captured)
      && between(move.to,next.to,reply.from) && !check(reply))
      return gain('exchange-through-vacated-square',
        `${move.san}로 ${reply.from}의 나이트를 공격합니다. ${reply.san}로 비키면 그 뒤의 비숍을 ${next.san}로 잡아 ${answer.san}로 교환할 수 있습니다. ${option.san} ${counter.san} 뒤에는 이 대각선을 곧바로 이용할 수 없습니다.`,3,2);
    if(confirms && move.piece==='p' && !move.captured && reply.piece==='q' && reply.captured==='p'
      && next.piece==='p' && !next.captured && answer.piece==='b' && !answer.captured
      && hits(next,answer.from) && same(answer,third) && same(step,option) && !step.captured && step.piece==='n'
      && hits(option,reply.to) && new Chess(move.after).attackers(move.from,move.color).some(s=>before.get(s)?.type==='b' && s[1]===(move.color==='w'?'1':'8')))
      return gain('bishop-chase-before-knight',
        `${move.san}로 비숍 길을 엽니다. ${reply.san}로 폰을 내주더라도 ${next.san}로 비숍을 쫓고 ${answer.san} 뒤 ${step.san}로 나이트를 옮길 수 있습니다. ${option.san}부터 두면 ${reply.to}의 폰을 지킵니다.`,4,2);
  }
  if(!queens || replyLoss<=0)return null;
  if (key==='good' && loss>=20 && replyLoss>=20) {
    const cost=(kind,text,end,alt)=>choice(kind,'inaccuracy',text,end,alt);
    if(confirms && move.piece==='b' && !move.captured && home(move) && option.piece==='p' && reply.captured==='b'
      && recapture(reply,next) && next.piece==='n' && ['a','h'].includes(next.to[0]) && next.to===move.to
      && !option.captured && follow.piece==='p' && !follow.captured && !check(reply) && follow.from!==option.to && !counter.captured)
      return cost('exchange-sidelines-knight',
        `${reply.san}에 ${next.san}로 되잡으면 나이트가 가장자리에 놓입니다. 대신 ${option.san} ${counter.san} ${follow.san} 수순에서는 비숍을 교환하지 않고 폰 두 개를 전진시킵니다.`,2,3);
    if(confirms && move.piece==='n' && !move.captured && hits(move,reply.from) && reply.piece==='q' && !reply.captured
      && next.from===move.to && !next.captured && !hits(next,reply.to)
      && option.piece==='p' && !option.captured && same(step,option) && follow.from===move.from && follow.captured)
      return cost('chase-defers-center',
        `${move.san}로 퀸을 공격하지만 ${reply.san}에 ${next.san}로 나이트를 한 번 더 움직입니다. ${answer.san} 뒤에야 ${step.san}로 폰을 밉니다. 바로 ${option.san}로 두면 ${counter.san}에 ${follow.san}로 잡을 수도 있습니다.`,4,3);
    if(confirms && !move.captured && move.piece==='p' && option.piece==='p'
      && move.from!==option.from && same(counter,reply) && same(answer,defense) && same(step,option)
      && follow.from===move.from && follow.to!==move.to && !follow.captured
      && Math.abs(Number(follow.to[1])-Number(follow.from[1]))===2 && counter.piece==='n' && !next.captured) {
      const center=attackedBy(new Chess(follow.after),follow.to,reply.color).find(p=>p.type==='p' && ['d4','d5','e4','e5'].includes(p.square));
      if(center)return cost('deferred-central-challenge',
        `${move.san} 뒤 ${planSequence(line.slice(1),4)}로 두면 중앙의 ${center.square} 폰은 그대로 남습니다. ${option.san} ${counter.san} 뒤에는 ${follow.san}로 폰을 두 칸 밀어 그 폰을 공격할 수 있습니다.`,4,3);
    }
    if(confirms && !move.captured && move.piece==='b' && home(move) && !option.captured && option.piece==='n' && home(option)
      && next.from===option.from && castle(follow) && castle(answer) && castle(step)
      && !check(move) && !castle(counter) && same(step,follow) && option.from[0]==='g' && step.to[0]==='g')
      return cost('delays-kingside-castle',
        `비숍을 꺼내면 ${reply.san} ${next.san} 뒤 상대가 ${answer.san}로 먼저 캐슬링합니다. ${option.san}로 나이트를 전개하면 ${counter.san} 뒤 ${follow.san}로 한발 앞서 왕을 피신시킬 수 있습니다.`,4,3);
  }
  if(key!=='excellent')return null;
  const objectName=type=>pieceNames[type]+(type==='n'?'를':'을');
  const tradeOff=(kind,text,end,alt,child=false)=>choice(kind,'good',text,end,alt,child);
  if (!move.captured && move.piece==='b' && home(move)) {
    if(confirms && reply.captured==='n' && next.piece==='p' && recapture(reply,next)
      && same(reply,counter) && follow.piece==='q' && recapture(counter,follow)
      && between(follow.from,follow.to,move.to) && pieces(new Chess(next.after)).some(p=>
        p.type==='p' && p.color===move.color && p.square[0]===next.to[0] && p.square!==next.to))
      return tradeOff('bishop-obstructs-recapture',
        `비숍이 퀸의 길을 막습니다. ${reply.san} ${next.san}로 교환하면 ${next.to[0]}파일에 폰이 겹칩니다. 이렇게 생긴 더블폰은 서로 지킬 수 없습니다. ${option.san} 뒤에는 ${counter.san}에 ${follow.san}로 되잡아 폰 구조를 지킬 수 있습니다.`,2,3);
    if(confirms && check(move) && reply.piece==='b' && !reply.captured && next.from===move.to
      && next.captured==='b' && next.to===reply.to && recapture(next,answer)
      && option.piece==='n' && home(option) && same(move,follow) && !check(follow)
      && counter.piece==='n' && !counter.captured && hits(follow,counter.to) && !option.captured)
      return tradeOff('premature-bishop-check',
        `체크를 해도 ${planSequence(line.slice(1),3)}로 비숍이 교환됩니다. ${option.san}로 나이트부터 꺼내면 ${counter.san}에 ${follow.san}로 비숍을 전개하며 ${counter.to}의 나이트를 공격합니다.`,3,3);
    if(agrees && reply.piece==='b' && !reply.captured && !check(move)
      && next.captured==='b' && next.to===reply.to && recapture(next,answer)
      && option.piece==='p' && same(step,option) && !step.captured && step.from[0].match(/[de]/)
      && !new Chess(move.after).attackers(reply.from,move.color).includes(move.to))
      return tradeOff('exchange-before-center',
        `비숍을 전개해도 ${planSequence(line.slice(1),3)}로 교환하면 ${step.san}로 중앙 폰을 미는 시점이 늦어집니다. ${option.san}부터 두면 ${counter.san}에 ${follow.san}로 이어 갈 수 있습니다.`,4,3);
    if(agrees && move.from===option.from && follow.from===option.to && follow.captured==='n'
      && reply.piece==='q' && !reply.captured && answer.from===follow.to && answer.captured==='p'
      && recapture(next,answer) && next.piece==='p' && castle(counter))
      return tradeOff('unopposed-center-recapture',
        `${reply.san} 뒤 ${next.san}로 폰을 잡으면 ${follow.to}의 나이트가 ${answer.san}로 되잡습니다. ${option.san}로 비숍을 전개하면 ${counter.san} 뒤 ${follow.san}로 그 나이트를 잡을 수 있습니다.`,3,3);
    if(agrees && reply.piece==='q' && !reply.captured && option.piece==='b' && option.from!==move.from
      && line[5]?.from===reply.to && check(line[5]) && next.piece==='n' && step.from===next.to
      && hits(step,reply.to) && !next.captured && !step.captured && !answer.captured && !line[5].captured) {
      const loose=attackedBy(new Chess(reply.after),reply.to,move.color).find(p=>p.type==='p'
        && before.attackers(p.square,move.color).includes(move.from)
        && !new Chess(move.after).attackers(p.square,move.color).length);
      if(loose)return tradeOff('bishop-leaves-pawn',
        `비숍이 비켜 ${loose.square}의 폰을 지키지 못합니다. ${reply.san}로 이 폰을 노린 퀸은 ${planSequence(line.slice(2),3)}로 쫓아도 ${line[5].san}로 피하며 체크합니다. ${option.san}로 다른 비숍을 꺼내면 폰을 계속 지킵니다.`,5,2);
    }
  }
  if(before.isCheck() && move.piece==='n' && !move.captured && option.piece==='b' && !option.captured
    && counter.captured==='b' && counter.to===option.to && recapture(counter,follow) && check(counter)
    && response.piece==='n' && !response.captured && third.from===response.to && third.captured==='p'
    && second.captured==='p' && before.get(third.to)?.type==='p'
    && new Chess(move.after).attackers(third.to,move.color).includes(move.to)) {
    const king=pieces(before).find(p=>p.color===move.color && p.type==='k');
    if(between(counter.from,king.square,move.to) && before.get(counter.from)?.type==='b'
      && new Chess(second.after).attackers(third.to,move.color).includes(move.to)
      && !new Chess(third.after).moves({verbose:true}).some(m=>m.from===move.to && m.to===third.to))
      return tradeOff('pinned-interposition',
        `체크를 막은 나이트는 ${counter.from}의 비숍에 묶입니다. ${planSequence(replies,3)}로 폰을 교환해도 이 나이트로는 되잡지 못합니다. ${planSequence(other,3)}로 비숍을 교환하면 핀이 남지 않습니다.`,3,3,true);
  }
  if(move.piece==='n' && move.captured==='n' && check(move) && confirms && recapture(move,reply)
    && move.from===option.from && option.captured==='b' && recapture(option,counter)
    && reply.piece==='q' && reply.from===counter.from && same(next,follow) && same(answer,defense)
    && next.captured && recapture(next,answer))
    return tradeOff('exchange-target-choice',
      `${move.san}로 체크하면 ${reply.san}로 나이트가 교환됩니다. ${option.san} ${counter.san} 수순에서는 상대 비숍과 나이트를 교환합니다. 어느 쪽이든 ${next.san} ${answer.san}로 이어질 수 있습니다.`,3,4);
  if(!move.captured && move.piece==='n' && move.from===option.from && !option.captured
    && !check(move) && follow.from===option.to && check(follow) && recapture(follow,defense)
    && before.attackers(move.from,reply.color).some(s=>before.get(s)?.type==='p')
    && response.piece==='p' && !response.captured && second.piece==='b' && !second.captured && hits(response,second.from))
    return tradeOff('retreat-yields-pawn-tempo',
      `공격받은 나이트를 피하면 상대는 ${response.san}로 비숍도 공격합니다. ${second.san}로 비숍을 피할 수 있지만 ${option.san}로 나이트를 옮겼다면 ${counter.san}에 ${follow.san}로 체크하며 잡을 수 있었습니다.`,2,3,true);
  if(!move.captured && move.piece==='p' && !option.captured && option.piece==='p') {
    if(confirms && same(move,follow) && same(reply,defense) && same(next,take)
      && !counter.captured && !reply.captured && !next.captured && hits(option,counter.from) && !hits(option,counter.to)
      && ['b','n'].includes(counter.piece) && next.piece==='b' && home(next) && between(next.from,next.to,move.from))
      return tradeOff('development-before-chase',
        `${move.san}로 비숍 길을 열면 ${reply.san} 뒤 ${next.san}로 전개할 수 있습니다. 먼저 ${option.san}로 ${counter.from}의 ${objectName(counter.piece)} 쫓으면 ${planSequence(other.slice(1),4)}로 같은 전개를 하면서 상대 기물을 물러나게 합니다.`,2,5);
    if(same(step,option) && same(move,follow) && hits(move,reply.from) && reply.piece==='n' && !reply.captured
      && same(reply,defense) && same(next,take) && next.captured==='n' && recapture(next,answer)
      && response.piece==='q' && same(response,counter) && same(second,option) && third.captured==='p' && third.to===option.to
      && !counter.captured && recapture(take,other[5]) && other[5].from===counter.to && other[5].to===reply.to)
      return tradeOff('intermediate-queen-defense',
        `나이트를 공격해도 상대가 ${response.san}로 맞서면 ${second.san}에 ${third.san}로 폰을 내줍니다. ${option.san}부터 두면 ${counter.san} 뒤에 ${follow.san}로 나이트를 쫓아 ${planSequence(other.slice(3),3)}로 교환할 수 있습니다.`,3,6,true);
  }
  if (move.piece==='q' && !move.captured && castle(option) && same(step,option) && same(response,counter)
    && same(second,follow) && same(third,defense) && reply.piece==='n' && next.captured==='b' && recapture(next,answer)
    && ![counter,follow,defense].some(m=>m.captured))
    return tradeOff('queen-before-castling',
      `${move.san} 뒤에는 ${planSequence(line.slice(1),3)}로 비숍을 교환하고 ${step.san}로 캐슬링합니다. 먼저 ${option.san}로 왕을 피신시켜도 ${counter.san}에는 ${follow.san}로 대응할 수 있습니다.`,4,3);
  return null;
}

// A reply with tempo can matter even when the score is saturated. Check
// the concrete threat in the played line and the resource in the other.
export function forcingTempo(line,other,replies,key,top,played,independent) {
  const [move,reply,step,answer,next,fifth,sixth]=line;
  const [option,counter,follow,defense,take,six]=other;
  const [confirmed,reaction]=replies;
  const same=(a,b)=>a && b && uci(a)===uci(b);
  const check=m=>m?.san.endsWith('+');
  if (!next || !defense || !same(reply,confirmed) || [move,reply,step,answer,next,option,counter,follow,defense].some(m=>m.promotion))return null;
  const penalty=(kind,text,end,otherEnd)=>choice(kind,'mistake',text,end,otherEnd);
  const board=new Chess(move.before);
  if(key==='mistake' || key==='inaccuracy') {
    if (move.piece==='p' && !move.captured && reply.captured==='n' && reply.piece==='p'
      && option.piece==='p' && option.from!==move.from && !option.captured && same(reply,counter)
      && step.captured==='p' && step.to===reply.to && same(step,reaction) && same(step,follow)
      && answer.piece==='n' && !answer.captured && defense.from===answer.from && check(defense) && defense.captured==='p'
      && check(six) && six.from===defense.to && six.to===step.to && six.captured===step.piece
      && new Chess(move.after).attackers(answer.from,move.color).includes(move.to)
      && board.attackers(reply.to,reply.color).includes(reply.from)
      && !new Chess(answer.after).attackers(answer.to,move.color).includes(move.to)) {
      return choice('counterattack-before-knight-loss','good',
        `상대 나이트를 공격합니다. ${reply.san} ${step.san} 뒤 나이트가 ${answer.san}로 물러나면 체크를 피합니다. ${option.san} 수순에서는 같은 교환 뒤 ${defense.san} ${take.san} ${six.san}로 두 번 체크를 받습니다.`,3,6);
    }
    return null;
  }
  if (move.piece==='p' && !move.captured && option.piece==='p' && option.from===move.from
    && Math.abs(Number(move.from[1])-Number(move.to[1]))===2 && !option.captured
    && reply.piece==='q' && !reply.captured && answer.from===reply.to && answer.captured==='p'
    && fifth?.from===answer.to && fifth.captured==='p' && ![step,next].some(m=>m.captured)
    && reaction.piece==='p' && reaction.from===answer.to && !reaction.captured
    && !new Chess(fifth.after).moves({verbose:true}).some(m=>m.captured==='q' && m.to===fifth.to)) {
    return penalty('pawn-push-allows-queen-raid',
      `${reply.san}로 퀸이 ${answer.to}의 폰을 노립니다. ${planSequence(line.slice(2),4)} 수순에서는 폰을 두 개 잃습니다. ${option.san}로 한 칸만 미는 대안이 있습니다.`,5,3);
  }
  if(move.piece==='n' && !move.captured && reply.piece==='b' && check(reply) && !reply.captured
    && step.piece==='b' && !step.captured && answer.from===reply.to && answer.to===step.to && check(answer)
    && answer.captured==='b' && next.to===answer.to && next.captured==='b' && option.from===step.from
    && option.captured==='b' && option.to===reply.from && counter.captured==='b' && counter.to===option.to
    && [step,answer,next].every((m,i)=>same(m,replies[i+1])))
    return penalty('trade-before-bishop-checks',
      `상대 비숍이 ${reply.san}로 체크합니다. ${step.san}로 막아도 ${answer.san} ${next.san}로 다시 체크를 받고 교환합니다. ${option.san}로 먼저 그 비숍을 잡으면 ${counter.san}로 되잡혀도 두 체크를 피합니다.`,4,2);
  if (top<0 && move.piece==='n' && !move.captured && option.from===move.from && !option.captured
    && !reply.captured && reply.piece==='b' && ['a','h'].includes(move.to[0])
    && board.attackers(move.from,reply.color).some(s=>board.get(s).type==='p')
    && new Chess(move.after).attackers(reply.from,move.color).includes(move.to)
    && !new Chess(reply.after).attackers(reply.to,move.color).includes(move.to)
    && follow.piece==='p' && !follow.captured && other[4]?.piece==='n' && other[4].from!==option.to
    && !other[4].captured && !['a','h'].includes(other[4].to[0])
    && line.slice(1,6).every(m=>m.from!==move.to && m.to!==move.to)) {
    return penalty('knight-stranded-after-chase',
      `${move.san}로 비숍을 공격해도 ${reply.san}로 피하면 나이트가 가장자리에 남습니다. ${option.san}로 물러나면 ${planSequence(other.slice(1),4)} 수순에서 반대편 나이트를 ${take.to}로 전개할 수 있습니다.`,1,5);
  }
  if (top<0 && move.piece==='b' && move.captured==='n' && reply.piece==='q' && reply.to===move.to
    && reply.captured==='b' && step.piece==='p' && step.captured==='p' && same(step,reaction)
    && option.piece==='n' && !option.captured && option.from[1]===(move.color==='w'?'1':'8')
    && counter.from===step.to && counter.to===step.from && counter.captured==='p'
    && follow.piece==='b' && follow.captured==='p' && follow.to===counter.to && follow.from!==move.from
    && follow.from[1]===option.from[1] && ![option,counter,follow].some(check)) {
    return penalty('exchange-develops-enemy-queen',
      `${move.san}에는 ${reply.san}로 상대 퀸이 나오고 ${step.san}로 폰을 잡는 동안 기물 전개가 늦어집니다. ${option.san}로 나이트부터 꺼내면 ${counter.san}에 ${follow.san}로 비숍까지 전개하며 되잡습니다.`,2,3);
  }
  if(move.piece==='p' && move.captured && check(reply) && reply.to===move.to && reply.captured==='p'
    && step.piece==='k' && same(step,reaction) && check(option) && counter.piece==='k'
    && same(move,follow) && same(reply,defense) && same(step,take)
    && check(next) && same(next,option) && fifth?.piece==='k' && counter.to!==fifth.to
    && !new Chess(option.after).moves({verbose:true}).some(m=>m.piece==='k' && m.to===fifth.to)
    && !new Chess(move.before).isCheck() && !answer.captured && !option.captured)
    return choice('intermediate-check-before-exchange','inaccuracy',
      `바로 잡으면 ${reply.san}로 체크를 받습니다. ${step.san} ${answer.san} 뒤 ${next.san}에는 왕이 ${fifth.to}로 피합니다. 먼저 ${option.san}로 체크하면 그 칸으로 갈 수 없어 ${counter.san}에 ${follow.san}로 잡는 길이 있습니다.`,5,5);
  if (Math.max(top,played,independent)<-300 && move.piece==='r' && !move.captured && option.from===move.from
    && reply.piece==='r' && reply.captured && same(reply,counter) && step.to===reply.to && step.captured==='r'
    && step.piece==='n' && answer.captured==='q' && next.captured===answer.piece && next.to===answer.to
    && check(fifth) && fifth.to===step.to && fifth.captured==='n' && sixth?.piece==='k' && sixth.to===step.to
    && reaction.from===move.to && reaction.to===reply.to && reaction.captured==='r'
    && follow.piece==='q' && follow.captured==='r' && follow.to===counter.to && defense.captured==='q'
    && check(defense) && take?.piece==='n' && take.to===defense.to && take.captured===defense.piece)
    return penalty('king-drawn-into-exchange',
      `${reply.san}에 ${step.san}로 되잡으면 ${answer.san}로 퀸이 잡히고 ${planSequence(line.slice(4),3)} 뒤 왕까지 ${sixth.to}로 나옵니다. ${option.san} 수순에서도 퀸을 내주지만 ${defense.san}에는 ${take.san}로 나이트가 되잡습니다.`,6,5);
  return null;
}

function competingOrder(line,other,child,{leading,top,runner,reply,prior}) {
  const [move,response,next,answer]=line,[option,counter,follow,defense]=other,[,independent,continuation]=child;
  if(move.captured || option.captured || !answer || !defense || !top || !runner
    || move.promotion || option.promotion || [response,independent,counter].some(m=>m.san.endsWith('#')))return null;
  const close=top-runner<=5,changed=uci(independent)!==uci(response),forecast=prior[0]===uci(move);
  const plan=(type,text,end=2,otherEnd=3,useChild=false)=>choice(type,'excellent',text,end,otherEnd,useChild);
  const timing=uci(move)===uci(follow);
  if (leading && move.san.startsWith('O-O') && option.piece==='r' && reply<top && !forecast && top-runner<=25
    && option.to===(move.to[0]==='c'?'d':'f')+move.to[1] && move.to[1]===option.from[1]
    && option.from[0]===(move.to[0]==='c'?'a':'h') && ![counter,follow,defense].some(m=>m.color===move.color && m.piece==='k')
    && [response,next,answer].every((step,i)=>uci(step)===uci(other[i+1]) && uci(step)===uci(child[i+1]))) {
    return plan('same-rook-different-king',
      `캐슬링하면 룩이 ${option.to}에 나오면서 왕도 ${move.to}로 갑니다. ${option.san}로 룩만 옮겨도 ${planSequence(other.slice(1),3)} 수순이 가능하고 왕은 ${move.from}에 남습니다.`,3,4);
  }
  if (!close)return null;
  // A tied development order may allow a new reply, or leave the same
  // pieces in place after two moves. Don't call this a missed tactic.
  if(timing && !response.captured && !counter.captured && !follow.captured
    && !move.san.startsWith('O-O') && !option.san.startsWith('O-O') && !move.san.endsWith('+')) {
    if (!next.captured && sameLayout(next,follow) && uci(next)===uci(option) && uci(response)===uci(counter)
      && (!leading || changed && !forecast)) {
      // When both neighbouring searches also agree on this specific
      // order, keep its equal first place even if MultiPV listed it second.
      const stable=forecast && !changed && prior[1]===uci(response) && prior[2]===uci(next)
        && uci(continuation)===uci(next);
      return choice('development-transposition',stable?'best':'excellent',
        `두 수의 순서를 바꿔도 됩니다. ${planSequence(line,3)} 또는 ${planSequence(other,3)} 뒤에는 기물 배치와 둘 차례가 같습니다.`,2,3);
    }
    if (!next.captured && changed && !forecast && sameLayout(continuation,follow) && uci(continuation)===uci(option)
      && uci(independent)===uci(counter))
      return plan('development-transposition',
        `${independent.san}에 ${continuation.san}로 이어 가면 ${planSequence(other,3)}와 같은 국면이 됩니다. 두 수의 순서만 바뀝니다.`,2,3,true);
    if (changed && !forecast && move.piece==='r' && next.from===move.to && next.captured==='p'
      && uci(response)===uci(defense) && !next.promotion && new Chess(move.after).attackers(next.to,move.color).includes(move.to))
      return plan('rook-deployment-timing',
        `${move.san}로 ${next.to}의 폰을 겨냥합니다. ${response.san}에는 ${next.san}로 잡고, ${option.san}부터 두면 ${counter.san} 뒤에야 ${follow.san}로 룩을 옮깁니다.`);
    if ((changed && (!forecast || reply<runner && top!==runner) || !leading && reply<runner)
      && !next.captured && !independent.captured && !continuation.captured && (!forecast || uci(independent)!==uci(counter))
      && [move,option].some(step=>['n','b','q','r'].includes(step.piece))) {
      const check=option.san.endsWith('+')?'로 먼저 체크하면':'부터 두면';
      return plan('prepared-move-order',
        `${move.san} 뒤에는 ${independent.san}에 ${continuation.san}로 이어 갈 수 있습니다. ${option.san}${check} ${counter.san} 뒤에 ${follow.san}로 같은 기물을 옮길 수 있습니다.`,2,3,true);
    }
  }
  if (!leading && move.san.startsWith('O-O') && timing && option.piece==='p'
    && uci(continuation)===uci(option) && uci(independent)!==uci(counter))
    return plan('castle-and-push',
      `왕을 먼저 ${move.to}로 옮기면 ${independent.san}에 ${continuation.san}로 폰을 밀 수 있습니다. 순서를 바꿔 ${option.san}부터 두면 ${counter.san} 뒤에 캐슬링하는 길도 있습니다.`,2,3,true);
  if(!leading && reply<runner && move.piece==='p' && next.from===move.to && next.piece==='p'
    && !next.captured && !next.promotion && option.piece==='k' && timing && isPassedPawn(new Chess(move.after),move.to,move.color)
    && (uci(continuation)===uci(option) || uci(response)===uci(independent))
    && (uci(continuation)===uci(option) || uci(continuation)===uci(next))) {
    const idea=uci(continuation)===uci(option)?'왕을 움직입니다':'통과 폰을 한 칸 더 밉니다';
    return plan('king-or-passer',
      `통과 폰을 먼저 밀면 ${independent.san}에 ${continuation.san}로 ${idea}. ${option.san}로 왕부터 움직여도 ${counter.san} 뒤에 ${follow.san}로 폰을 밀 수 있습니다.`,2,3,true);
  }
  if(move.from===option.from && !move.san.endsWith('+') && !option.san.endsWith('+') && !response.promotion
    && uci(response)===uci(counter) && uci(next)===uci(follow) && !next.captured && !next.promotion) {
    if (move.piece==='k' && response.captured==='p' && response.piece==='q' && next.piece==='q'
      && !leading && !changed)
      return plan('queen-and-king-shelter',
        `왕을 ${move.to}나 ${option.to}로 옮겨도 상대 퀸은 ${response.san}로 폰을 잡습니다. 두 경우 모두 ${next.san}로 퀸을 옮겨 대응합니다.`);
  }
  if (!leading && move.piece==='r' && option.from===move.from && !changed
    && uci(continuation)!==uci(next) && continuation.from===move.to && follow.from===option.to
    && continuation.to===follow.to && uci(response)===uci(counter) && !continuation.captured && !follow.captured
    && sameLayout(continuation,follow) && reply<runner)
    return plan('same-rook-destination',
      `룩을 ${move.to}로 보내든 ${option.to}로 보내든 ${response.san} 뒤에 ${continuation.san}로 옮기면 같은 배치가 됩니다.`,2,3,true);
  if (!changed)return null;
  if (move.piece==='r' && option.from===move.from && !option.san.endsWith('+') && !move.san.endsWith('+')
    && top===runner && uci(response)===uci(counter) && uci(next)===uci(follow) && next.san.endsWith('+')
    && independent.piece==='k' && next.piece==='p' && !next.captured && !next.promotion
    && continuation.from===move.to && continuation.captured==='p')
    return plan('rook-or-checking-pawn',
      `왕이 ${independent.to}로 가면 ${continuation.san}로 룩이 폰을 잡습니다. ${planSequence(other,3)}처럼 폰을 밀어 체크하는 수순도 있습니다.`,2,3,true);
  if (move.piece==='r' && move.san.endsWith('+') && !option.san.endsWith('+') && option.from===move.from
    && counter.promotion && answer.promotion && counter.to===answer.to && response.piece==='k' && next.from===move.to)
    return plan('checks-delay-promotion',
      `${option.san}에는 바로 ${counter.san}로 승격할 수 있습니다. 먼저 체크하면 ${response.san}에 ${next.san}로 룩을 옮길 시간이 생기지만 ${answer.san}까지 막지는 못합니다.`,3,2);
  if (move.piece==='k' && option.piece==='q' && option.san.endsWith('+') && counter.captured
    && continuation.piece==='q' && continuation.san.endsWith('+') && follow.san.endsWith('+') && !forecast)
    return plan('king-before-queen-check',
      `왕을 ${move.to}로 옮기면 ${independent.san} 뒤 ${continuation.san}로 체크합니다. ${option.san}부터 두면 상대가 ${counter.san}로 잡은 뒤에 ${follow.san}로 다시 체크할 수 있습니다.`,2,3,true);
  if (move.piece==='k' && option.piece==='k' && move.from===option.from
    && (forecast && reply<runner || !forecast && reply>top && uci(independent)===uci(counter))
    && !move.san.startsWith('O-O') && !option.san.startsWith('O-O') && !continuation.captured && !continuation.promotion) {
    const action=counter.san.endsWith('+')?'체크를 피해 ':'';
    return plan('competing-king-routes',
      `왕이 ${move.to}로 가면 ${independent.san}에 ${continuation.san}로 대응할 수 있습니다. ${option.san} 수순에서는 ${counter.san} 뒤 ${action}${follow.san}로 이어집니다.`,2,3,true);
  }
  if (forecast && reply<runner && top>runner) {
    if (move.piece==='n' && move.san.endsWith('+') && option.piece==='n' && !option.san.endsWith('+')
      && independent.piece==='k' && uci(counter)===uci(independent) && continuation.from===move.to && !continuation.captured)
      return plan('knight-check-or-regroup',
        `체크로 왕을 ${independent.to}로 유도한 뒤 ${continuation.san}로 나이트를 돌립니다. ${option.san}로 시작하면 같은 ${counter.san}에 ${follow.san}도 가능합니다.`,2,3,true);
    if (move.piece==='q' && option.piece==='q' && response.captured && response.san.endsWith('+')
      && uci(response)===uci(counter) && next.to===response.to && follow.to===response.to
      && next.captured===response.piece && follow.captured===response.piece && next.piece!==follow.piece)
      return plan('different-recapturer',
        `상대가 ${response.san}로 잡으며 체크하면 ${next.san}로 되잡습니다. ${option.san}로 퀸을 옮겨 두면 같은 체크에 ${follow.san}로 되잡을 수 있습니다.`);
    if (move.piece==='p' && option.piece!=='p' && independent.from===response.from
      && new Chess(move.after).attackers(response.from,move.color).includes(move.to)
      && counter.captured===option.piece && counter.to===option.to && follow.captured===counter.piece && follow.to===option.to)
      return plan('attack-or-interpose',
        `${move.san}로 ${subjectOfAttack({square:response.from,type:response.piece})} 공격하면 ${independent.san}로 피할 수 있습니다. ${planSequence(other,3)} 수순에서는 ${option.piece===counter.piece?pieceNames[option.piece]+'끼리':pieceNames[option.piece]+(option.piece==='n'?'와 ':'과 ')+subjectOfAttack({square:counter.from,type:counter.piece})} 교환합니다.`,1,3,true);
  }
  return null;
}

// Earlier and later searches can corroborate a second candidate's actual
// tactical purpose. A high score in a restricted search is insufficient.
function corroboratedPlan(line,other,child,{top,played,reply,prior,ranked,previousMove}) {
  const [move,response,next,answer,take]=line,[option,counter,follow,defense,fifth]=other;
  const [,independent,continuation]=child;
  const same=(a,b)=>a && b && uci(a)===uci(b);
  const foretold=prior[0]===uci(move),agrees=same(response,independent),replySeen=prior[1]===uci(response);
  const rival=top-played,close=rival<=25 && top-reply<=25;
  const plan=(type,text,end,otherEnd,independent=false)=>choice(type,'best',text,end,otherEnd,independent);
  if (!answer || !defense || move.promotion || option.promotion)return null;
  // An exchange interleaved with quiet moves can lead to exactly the
  // same board. Check the intervening moves and the independent reply.
  if (ranked && rival<=5 && top-reply<=25 && !move.captured && !response.captured
    && next.captured && answer.captured===next.piece && option.to===counter.to
    && response.san===defense.san && same(move,follow) && same(next,option) && same(counter,answer)
    && sameLayout(answer,defense) && agrees && same(next,continuation) && same(answer,child[3])
    && new Chess(move.after).attackers(next.from,move.color).includes(move.to)) {
    return plan('guard-before-exchange',
      `${move.san}로 ${subjectOfAttack({square:next.from,type:next.piece})} 지킵니다. ${planSequence(line.slice(1),3)}로 교환하면 ${planSequence(other,4)}처럼 먼저 교환한 수순과 같은 배치가 됩니다.`,3,4);
  }
  if(!foretold)return null;
  const check=step=>step?.san.endsWith('+');
  if(ranked && move.captured && !check(move) && reply>=top && agrees && replySeen
    && check(option) && check(follow) && counter.piece==='k' && defense.to===counter.from && defense.piece==='k'
    && ![option,counter,follow,defense].some(m=>m.captured) && sameLayout(move,fifth)
    && fifth.piece===move.piece && fifth.captured===move.captured && fifth.to===move.to
    && !new Chess(move.after).moves({verbose:true}).some(m=>m.to===move.to && m.captured))
    return plan('direct-capture-after-checks',
      `${move.san}로 ${subjectOfAttack({square:move.to,type:move.captured})} 바로 잡아도 상대가 되잡지 못합니다. ${planSequence(other,5)}처럼 체크를 두 번 넣어도 왕이 원래 자리로 돌아와 같은 배치가 됩니다.`,2,5);
  if(move.captured==='p' && !move.flags.includes('e') && check(move) && ranked && close && agrees && replySeen && response.piece==='k'
    && !response.captured && !new Chess(move.after).moves({verbose:true}).some(m=>m.to===move.to && m.captured)) {
    if (check(next) && next.from===move.to && !next.captured && fifth?.to===move.to && fifth.captured==='p'
      && !other.slice(0,4).some(s=>s.from===move.to || s.to===move.to))
      return plan('collect-with-tempo',
        `${move.san}로 폰을 잡으면서 체크합니다. 왕이 ${response.to}로 가면 ${next.san}로 다시 체크할 수 있습니다. ${option.san} 수순에서는 ${fifth.san}까지 기다려야 같은 폰을 잡습니다.`,2,5);
    if (next.piece==='p' && !next.captured && !next.promotion && same(next,continuation)
      && isPassedPawn(new Chess(next.after),next.to,next.color) && same(next,fifth))
      return plan('check-buys-passer-tempo',
        `폰을 잡으면서 체크합니다. 왕이 ${response.to}로 피하면 곧바로 ${next.san}로 통과 폰을 밀 수 있습니다. ${option.san} 수순에서는 ${defense.san} 뒤에야 ${fifth.san}로 전진합니다.`,2,5);
  }
  if (move.captured && previousMove?.captured && previousMove.to===move.to && move.captured===previousMove.piece
    && !ranked && played>=top && top-reply<=30 && agrees && replySeen && response.to===move.to && response.captured===move.piece
    && move.captured==='r' && ['b','n'].includes(move.piece) && response.piece==='r' && !option.captured
    && counter.from===move.to && !counter.captured) {
    return plan('recapture-before-rook-escapes',
      `${move.san}로 룩을 되잡습니다. ${response.san}로 ${pieceNames[move.piece]}${move.piece==='n'?'를':'을'} 내줘도 룩과 교환한 셈입니다. ${option.san}부터 두면 상대 룩이 ${counter.to}로 빠져나갑니다.`,1,2);
  }
  if(!ranked && move.piece==='n' && move.captured==='p' && !check(move) && agrees
    && same(move,follow) && same(response,defense) && same(continuation,fifth)
    && continuation.from===move.to && !continuation.captured && !response.captured
    && answer.to===move.to && answer.captured==='n' && answer.from===response.to
    && Math.max(played,reply,top)<-400 && Math.abs(rival)<=30) {
    const board=new Chess(move.after);
    const targets=pieces(board).filter(p=>p.color===response.color && ['r','b','q'].includes(p.type)
      && board.attackers(p.square,move.color).includes(move.to));
    if(targets.length>=2 && targets.some(p=>p.square===response.from)
      && new Chess(response.after).attackers(move.to,response.color).includes(response.to))
      return plan('capture-fork-with-retreat',
        `폰을 잡은 나이트가 ${targets.slice(0,2).map(targetText).join('·')}을 동시에 공격하는 포크를 겁니다. ${response.san}로 반격하면 ${continuation.san}로 나이트를 빼는 길이 있습니다. ${option.san} 수순에서도 ${follow.san}로 폰을 잡습니다.`,2,5,true);
  }
  if(ranked && !move.captured && !check(move) && close && move.from===option.from && !option.captured) {
    if(move.piece==='n' && move.from[1]===(move.color==='w'?'1':'8') && agrees && replySeen && !response.captured) {
      const board=new Chess(move.after),otherBoard=new Chess(option.after);
      const controls=['d4','d5','e4','e5'].filter(s=>board.attackers(s,move.color).includes(move.to)
         && !otherBoard.attackers(s,move.color).includes(option.to));
      if(controls.length>=2)
        return plan('central-knight-route',
          `${option.san}로 전개할 경우와 달리 ${move.to}의 나이트는 중앙 ${controls.join('·')} 칸을 동시에 지킵니다. ${response.san} 뒤에는 ${next.san}로 이어 갈 수 있습니다.`,2,2);
      if(next.piece==='r' && next.to[1]===move.from[1] && same(next,continuation) && !next.captured
        && between(next.from,next.to,move.from) && take?.piece==='r' && take.captured && take.to[0]===next.to[0])
        return plan('knight-clears-rook',
          `나이트가 ${move.from}에서 비켜 룩이 나올 길을 엽니다. ${response.san} 뒤 ${next.san}로 룩을 옮기면 ${answer.san}에 ${take.san}로 ${take.from===next.to?'':'다른 룩이 '}${subjectOfAttack({square:take.to,type:take.captured})} 잡습니다.`,4,3);
    }
    if(move.piece==='b' && reply>=top && next.piece==='p' && !next.captured && !next.promotion
      && same(next,follow) && same(next,continuation) && answer.captured==='p' && answer.to===next.to
      && new Chess(move.before).attackers(move.from,response.color).length
      && !new Chess(move.after).attackers(move.to,response.color).length)
      return plan('preserve-bishop-break',
        `공격받던 비숍을 ${move.to}로 피하면서 ${next.san}로 폰을 밀 준비를 합니다. ${option.san}로 피해도 ${counter.san} 뒤 같은 폰을 밀 수 있습니다.`,2,3);
  }
  if(ranked && close && replySeen && prior[2]===uci(next) && move.piece==='r' && !move.captured
    && same(fifth,move) && same(option,continuation) && !option.captured && option.piece==='p') {
    const board=new Chess(move.after);
    const king=pieces(board).find(p=>p.type==='k' && p.color===response.color);
    const pawn=pieces(board).find(p=>p.type==='p' && p.color===response.color
      && between(move.to,king.square,p.square) && move.to[0]===king.square[0]
      && board.attackers(p.square,move.color).includes(move.to));
    if(pawn) {
      board.remove(pawn.square);
      const otherBoard=new Chess(fifth.after);
      if(board.attackers(king.square,move.color).includes(move.to)
        && otherBoard.get(king.square)?.type==='k' && otherBoard.get(pawn.square)?.type==='p'
        && otherBoard.get(pawn.square)?.color===response.color && otherBoard.remove(pawn.square)
        && otherBoard.attackers(king.square,move.color).includes(move.to))
        return plan('rook-pins-before-push',
          `룩이 ${pawn.square}의 폰을 왕 앞에 핀으로 묶습니다. ${independent.san} 뒤에도 ${continuation.san}로 폰을 밀 수 있습니다. ${option.san}부터 두면 ${defense.san} 다음에 ${fifth.san}로 같은 핀을 걸 수 있습니다.`,2,5,true);
    }
  }
  if (ranked && close && replySeen && agrees && same(next,continuation) && prior[2]===uci(next)
    && move.piece==='b' && !move.captured && next.from===move.to && !next.captured && response.piece==='q'
    && answer.piece==='p' && same(answer,child[3]) && !answer.captured && !answer.promotion
    && new Chess(next.after).attackers(next.to,move.color).length) {
    const board=new Chess(next.after);
    const pawn=pieces(board).find(p=>p.color===response.color && p.type==='p'
      && board.attackers(p.square,move.color).includes(next.to) && !new Chess(move.after).attackers(p.square,move.color).includes(move.to));
    if(pawn)return plan('bishop-regrouping',`${move.san} 뒤 ${response.san}에 ${next.san}로 비숍을 돌리면 ${pawn.square}의 폰을 새로 공격합니다.`,2,3);
  }
  if (ranked && close && replySeen && check(move) && check(next) && move.piece==='n' && next.piece==='p'
    && response.piece==='k' && answer.captured==='n' && answer.to===move.to && check(take) && same(move,follow)
    && reply>=top && same(option,continuation) && !agrees)
    return plan('checking-detour',
      `${response.san}에 ${next.san}로 또 체크합니다. ${answer.san}로 나이트를 잡으면 ${take.san}로 체크가 이어집니다. ${option.san}부터 두면 ${counter.san} 뒤에 ${follow.san}로 체크합니다.`,4,3);
  return null;
}

export function compareCandidatePlans(line,other,child,context) {
  return context.key==='best' ? competingOrder(line,other,child,context) : corroboratedPlan(line,other,child,context);
}

function newQueenAttack(step, queen) {
  return queen && new Chess(step.after).attackers(queen, step.color).includes(step.to)
    && !new Chess(step.before).attackers(queen, step.color).includes(step.from);
}

// An acceptance that immediately loses the queen to the very piece that made
// the threat is a tempo tactic when the offered piece was already hanging.
export function refutedOffer(move, proof, bestReply) {
  if (!proof || !bestReply || proof.branch.capture===bestReply
    || proof.offer.square === move.to || proof.offer.existingLoss < proof.offer.cost) return null;
  const position = new Chess(move.after);
  const [capture, reply] = proof.branch.pv.slice(0, 2).map(step => position.move(step));
  if (!reply || reply.from !== move.to || reply.captured !== 'q' || capture.to === reply.to
    || !newQueenAttack(move, reply.to)) return null;
  return { offered: proof.offer.square, capture: uci(capture), queen: reply.to };
}

// A quiet endgame move can address the same threat as the first choice,
// even if it costs a tempo. Compare the target and what each side actually
// does next. A similar score alone cannot establish a shared defense.
export function sharedEndgameResource(played,best,child) {
  const [move,reply,next]=played,[option,counter,follow]=best;
  if (!next || !follow || !child[1] || move.captured || option.captured
    || [move,option].some(s=>s.promotion || /[+#]$/.test(s.san)))return null;
  const board=new Chess(move.before),after=new Chess(move.after),instead=new Chess(option.after);
  const color=move.color,enemy=reply.color,material=pieces(board);
  const same=uci(reply)===uci(counter),confirmed=uci(reply)===uci(child[0]);
  const sequence=confirmed && uci(next)===uci(child[1]);
  const fact=(kind,grade,reason,end,alternativeEnd)=>({kind,grade,reason,afterMoveEnd:end,alternativeEnd});
  if (material.some(piece=>piece.type==='q'))return null;
  if (same && reply.piece==='r' && reply.captured==='p' && !reply.promotion
    && move.piece==='k') {
    const second=played[3],also=best[3];
    const pair=second?.piece==='r' && second.from===reply.to && second.captured==='p'
      && also && uci(also)===uci(second);
    if ((!confirmed || option.piece!==move.piece) && !pair)return null;
    const evasion=board.isCheck()?'체크를 피합니다.':'킹을 옮깁니다.';
    return fact('shared-pawn-loss',null,
      `${move.san}로 ${evasion} ${option.san}로 두어도 상대는 ${reply.san}로 ${reply.to} 폰을 잡을 수 있습니다.${pair?` 두 수순 모두 이어서 ${second.san}로 ${second.to} 폰까지 잡힙니다.`:''}`,
      pair?3:1,pair?4:2);
  }
  // Move an attacked knight with tempo. In the second engine line it
  // checks and reaches a square covering the promotion square in time.
  if (move.piece==='n' && option.piece==='p' && confirmed && reply.piece==='r' && !reply.captured
    && board.attackers(move.from,enemy).includes(reply.from) && instead.attackers(move.from,color).includes(option.to)
    && after.attackers(reply.from,color).includes(move.to) && child[1].from===move.to && child[1].san.endsWith('+')
    && child[3]?.piece==='n' && child[3].from===child[1].to && !child[3].captured
    && !child.slice(0,4).some(step=>step.promotion || step.captured)) {
    const arrived=new Chess(child[3].after),rank=color==='w'?'2':'7';
    const passer=pieces(arrived).find(p=>p.type==='p' && p.color===enemy && p.square[1]===rank
      && arrived.attackers(p.square[0]+(color==='w'?'1':'8'),color).includes(child[3].to));
    if (passer)return {...fact('tempo-to-cover-promotion','good',
      `${move.san}로 공격받던 나이트를 피하며 ${reply.from} 룩을 노립니다. ${reply.san} 뒤 ${child.slice(1,4).map(s=>s.san).join(' ')} 수순에서는 나이트가 ${passer.square} 폰의 승격 칸까지 지킵니다. ${option.san}로 나이트를 지키는 방법도 있습니다.`,4,1),useChild:true};
  }
  if (material.some(p=>!['k','r','p'].includes(p.type)))return null;
  if (same && move.piece==='r' && option.piece==='r' && reply.captured==='p'
    && next.from===move.to && !next.captured && !next.san.endsWith('+')) {
    const [take,retake,last]=played.slice(4,7);
    if (take?.piece==='r' && take.captured==='p' && take.to[1]===(color==='w'?'2':'7')
      && retake?.piece==='r' && retake.to===take.to && retake.captured==='r'
      && last?.piece==='r' && last.to===take.to && last.captured==='r'
      && [take.from,last.from].includes(next.to) && !played[3].captured) {
      return fact('trade-to-remove-passer','excellent',
        `두 후보 모두 ${reply.san}로 폰을 내줍니다. ${move.san}의 장점은 ${next.san} 뒤 ${played.slice(3,7).map(s=>s.san).join(' ')} 순으로 룩을 교환하면서 승격 직전인 ${take.to} 폰을 없앨 수 있다는 점입니다.`,6,2);
    }
  }
  if (!same || !sequence || [reply,next,follow].some(s=>s.captured || s.promotion || /[+#]$/.test(s.san)))return null;
  if (move.piece==='r' && option.piece==='r' && option.from===move.from && next.from===move.to
    && next.to===option.to && reply.piece==='k' && follow.from===option.to) {
    const target=attackedBy(after,move.to,enemy).find(p=>p.type==='p'
      && !after.attackers(p.square,enemy).length && new Chess(reply.after).attackers(p.square,enemy).includes(reply.to));
    if (target)return fact('rook-attack-before-transfer','good',
      `${move.san}로 ${target.square} 폰을 노리지만 ${reply.san}로 지키면 ${next.san}로 다시 움직입니다. 바로 ${option.san}로 두면 같은 응수에 ${follow.san}까지 갈 수 있습니다.`,2,3);
  }
  if (move.piece==='k' && option.piece==='k' && reply.piece==='r' && next.piece==='r'
    && !board.isCheck() && option.to===next.to && next.from[0]===next.to[0]) {
    const target=material.find(p=>p.color===color && p.type==='p' && board.attackers(p.square,enemy).includes(reply.from)
      && !board.attackers(p.square,color).length && after.attackers(p.square,color).includes(move.to)
      && instead.attackers(p.square,color).includes(option.to));
    if (target)return fact('king-guards-same-pawn','good',
      `${move.san}로 ${target.square} 폰을 지킵니다. ${reply.san} ${next.san} 순으로 룩을 옮길 수 있지만, 처음부터 킹을 ${option.to}에 두면 같은 폰을 지키면서 ${counter.san}에 바로 ${follow.san}로 대응할 수 있습니다.`,2,3);
  }
  return null;
}

export function savesPieceWithTempo(played,other,offer) {
  const [,queen,save]=played, [,lost]=other;
  if (queen?.piece!=='q' || queen.from!==offer.queen || save?.from!==offer.offered
    || !lost?.captured || lost.to!==offer.offered) return null;
  const position=new Chess(save.before);
  const piece=position.get(save.from);
  if (piece?.type!==lost.captured || piece.color!==played[0].color) return null;
  return {saved:save.san,afterMoveEnd:2,alternativeEnd:Math.min(4,other.length)};
}

// The passed pawn appears only after an equal exchange on different files.
// Require a rook endgame, an outside pawn and a preserved blocker in the
// comparable best line. A passed pawn by itself is not evidence of a mistake.
export function outsidePasser(move, played, best) {
  if (move.piece !== 'r' || move.captured) return null;
  const [reply, take, retake] = played.slice(1);
  if (reply?.piece !== 'r' || reply.captured || take?.piece !== 'r' || take.captured !== 'p'
    || retake?.piece !== 'r' || retake.captured !== 'p' || retake.from !== reply.to || take.color !== move.color
    || Math.abs(take.to.charCodeAt(0)-retake.to.charCodeAt(0)) < 2) return null;
  const initial = new Chess(move.before), afterExchange = new Chess(retake.after);
  const initialPieces = pieces(initial), enemy = opponent(move.color);
  if (initialPieces.some(piece => !['k','r','p'].includes(piece.type))
    || initialPieces.filter(piece => piece.type === 'r').length !== 2
    || !initial.attackers(retake.to, move.color).includes(move.from)) return null;
  const finalPieces = pieces(afterExchange);
  const file = retake.to.charCodeAt(0);
  const passer = finalPieces.find(piece => piece.type === 'p' && piece.color === enemy
    && piece.square.charCodeAt(0) === file && isPassedPawn(afterExchange,piece.square,enemy)
    && !isPassedPawn(initial,piece.square,enemy));
  const ownPawns = finalPieces.filter(piece => piece.type === 'p' && piece.color === move.color);
  if (!passer || !ownPawns.length || ownPawns.some(piece => Math.abs(piece.square.charCodeAt(0)-file)<3
    || isPassedPawn(afterExchange,piece.square,move.color))) return null;
  const bestEnd = Math.min(best.length, WINDOW);
  if (bestEnd < 4) return null;
  const keep = new Chess(best[bestEnd-1].after).get(retake.to);
  if (keep?.type !== 'p' || keep.color !== move.color) return null;
  const ownAdvance = played.slice(4,WINDOW).findIndex(step => step.color===enemy && step.piece==='p' && step.from===passer.square);
  return { passer:passer.square, blocker:retake.to, pawnTaken:take.to,
    afterMoveEnd:ownAdvance<0?3:ownAdvance+4, alternativeEnd:bestEnd };
}

// A threat that is actually carried out, followed by a queen exchange. Trace
// the captures rather than inferring a fork from an attacked-square map alone.
function queenTrade(moves, threatIndex) {
  const threat = moves[threatIndex];
  if (!threat || threat.captured || threat.san.endsWith('+')) return null;
  const enemy = opponent(threat.color), board = new Chess(threat.after);
  const queen = queenSquare(board, enemy);
  if (!newQueenAttack(threat,queen)) return null;
  const following = moves.slice(threatIndex+1,WINDOW);
  const take = following.findIndex(step => step.color===threat.color && step.from===threat.to
    && step.to===queen && step.captured==='q');
  if (take!==1) return null;
  const returnCapture = following.findIndex((step,index) => index>take && step.color===enemy && step.captured==='q');
  if (returnCapture<0) return null;
  let end = threatIndex+returnCapture+2;
  while (end<Math.min(WINDOW,moves.length) && (moves[end].captured || moves[end].san.endsWith('+'))) end++;
  return { queen, threat:threat.san, end };
}

export function missedTrade(move, played, best) {
  const better = best[0];
  if (!better) return null;
  if (move.captured==='p' && better.captured===move.captured && move.to===better.to && move.piece!==better.piece) {
    const trade = queenTrade(played,1);
    const bestEnd = Math.min(4,best.length);
    if (!trade || bestEnd<3 || !queenSquare(new Chess(best[bestEnd-1].after),move.color)
      || queenTrade(best,1)) return null;
    return {...trade, mode:'capture-choice', target:move.to, afterMoveEnd:trade.end-1, alternativeEnd:bestEnd};
  }
  if (move.piece==='r' && !move.captured && new Chess(move.before).isAttacked(move.from,opponent(move.color))) {
    const trade = queenTrade(best,0);
    if (!trade || played.length<4 || queenTrade(played,0)) return null;
    return {...trade, mode:'counterattack', target:move.from, afterMoveEnd:3, alternativeEnd:trade.end};
  }
  return null;
}

export function tempoBlock(block) {
  if (block?.piece!=='p' || block.captured) return null;
  const board = new Chess(block.before), king = pieces(board).find(piece=>piece.color===block.color && piece.type==='k');
  if (!king || !board.isCheck()) return null;
  const queen=board.attackers(king.square,opponent(block.color)).find(square=>board.get(square)?.type==='q');
  return newQueenAttack(block,queen)?{block:block.to,queen}:null;
}

// A pawn blocks the check with tempo and its side gives a countercheck after
// the queen has retreated. The searched line is needed for the second fact.
export function checkCounterplay(line) {
  const [block, retreat] = line, tempo=tempoBlock(block);
  if (!tempo || retreat?.from!==tempo.queen) return null;
  const counter=line.slice(2,6).findIndex(step=>step.color===block.color && step.san.endsWith('+'));
  if (counter<0) return null;
  const shieldIndex=line.slice(counter+3,WINDOW).findIndex((step,index,tail)=>step.color===block.color
    && pawnShieldBreak(step,tail.slice(index)));
  const shield=shieldIndex<0?null:line[counter+3+shieldIndex];
  return {...tempo,counter:line[counter+2].san,shield:shield?.san,
    end:shield?counter+shieldIndex+6:counter+3};
}

export function capturesSecondQueen(move, played, best) {
  const [capture,recapture]=played.slice(1),take=best[0];
  if (move.captured!=='p' || !move.san.endsWith('+') || !capture?.captured
    || take?.captured!=='q' || recapture?.to!==take.to || recapture.captured!=='q') return null;
  const enemy=opponent(move.color), board=new Chess(move.before);
  if (pieces(board).filter(piece=>piece.color===enemy && piece.type==='q').length!==2) return null;
  // The pawn that answered the check vacated a possible shelter for the king.
  const king=pieces(board).find(piece=>piece.color===enemy && piece.type==='k');
  if (!king || capture.piece!=='p' || capture.to!==move.to
    || Math.abs(king.square.charCodeAt(0)-capture.from.charCodeAt(0))>1
    || Math.abs(Number(king.square[1])-Number(capture.from[1]))>1) return null;
  const check=best.slice(1,5).findIndex(step=>step.color===move.color && step.san.endsWith('+'));
  if(check<0)return null;
  const escape=played.slice(3,WINDOW+1).findIndex(step=>step.color===enemy && step.piece==='k' && step.to===capture.from);
  const nextCheck=best.slice(check+2,WINDOW).findIndex(step=>step.color===move.color && step.san.endsWith('+'));
  return {queen:take.to,shelter:capture.from,firstCheck:best[check+1].san,verifiedShelter:escape>=0,
    alternativeEnd:nextCheck<0?check+2:check+3+nextCheck,afterMoveEnd:escape<0?2:escape+3};
}

export function preservesQueenChecks(played,other) {
  const [check,king] = played;
  const [trade,retake] = other;
  if (check?.piece!=='q' || !check.san.endsWith('+') || king?.piece!=='k'
    || trade?.piece!=='q' || trade.captured!=='q' || retake?.captured!=='q' || retake.to!==trade.to) return null;
  const board=new Chess(check.before);
  const set=pieces(board).filter(piece=>!['k','p','q'].includes(piece.type));
  if (!set.length || set.some(piece=>!['b','n'].includes(piece.type) || piece.color===check.color)) return null;
  return {check:check.san,trade:trade.san,afterMoveEnd:Math.min(4,played.length-1),alternativeEnd:2};
}

export function openingPawnExchange(played,best) {
  const [check,evade]=played, [first,recapture,advance]=best;
  if (!check?.san.endsWith('+') || evade?.piece!=='k' || first?.piece!=='p' || first.captured!=='p'
    || recapture?.piece!=='p' || recapture.captured!=='p' || recapture.to!==first.to
    || advance?.piece!=='p' || advance.captured || first.from[0]===advance.from[0]
    || Math.abs(advance.to.charCodeAt(0)-recapture.to.charCodeAt(0))!==1) return null;
  return {advance:advance.san,king:evade.to,afterMoveEnd:1,alternativeEnd:Math.min(5,best.length)};
}

function attackedBy(board, square, color) {
  return pieces(board).filter(piece=>piece.color===color && board.attackers(piece.square,opponent(color)).includes(square));
}

// The two continuations start at different roots. A plan is useful only
// if the independent reply actually shows it or the board already proves it.
export function sustainedPlan(played,best,child,improved) {
  const [move,expected,continuation]=played,[reply,next,answer,follow]=child,[option,counter]=best;
  if (!continuation || !next || !best[2] || [move,expected,reply,next,option,counter].some(m=>m.promotion || m.san.endsWith('#')))return null;
  const plan=(kind,reason,end=2,alternativeEnd=3)=>({kind,reason,afterMoveEnd:end,alternativeEnd});
  const color=move.color,enemy=reply.color,check=m=>m.san.endsWith('+');
  const before=new Chess(move.before),after=new Chess(move.after);
  const same=uci(expected)===uci(reply),repeat=same && uci(continuation)===uci(next);
  const targetMoves=attackedBy(after,move.to,enemy);
  if (move.piece==='r' && !move.captured && repeat && reply.to===move.to && reply.captured==='r'
    && next.to===reply.to && next.captured==='r' && next.piece==='k') {
    const remaining=pieces(new Chess(next.after)).filter(p=>p.type!=='k');
    if(remaining.length===1 && remaining[0].type==='n')
      return plan('simplify-to-knight',`${reply.san}에 ${next.san}로 되잡아 룩을 교환합니다. 양쪽 왕 외에 나이트 하나만 남아 체크메이트가 불가능하므로 무승부입니다.`);
  }
  if (!answer)return null;
  if (check(move) && !move.captured && same && reply.piece==='k' && !reply.captured) {
    if (repeat && next.captured==='p' && !check(option) && answer.to!==next.to
      && !new Chess(next.after).moves({verbose:true}).some(m=>m.to===next.to && m.captured)) {
      return plan('check-before-pickup',`${move.san}로 왕을 ${reply.to}까지 몰아낸 뒤 ${next.san}로 ${next.to}의 폰을 잡습니다. 상대는 이 자리에서 바로 되잡을 수 없습니다.`);
    }
    if (move.piece==='q' && option.piece==='q' && check(option) && check(next) && next.from===move.to && check(best[2]) && answer.piece==='k')
      return plan('two-checking-routes',`${move.san}에 왕이 ${reply.to}로 피하면 ${next.san}로 다시 체크합니다. ${option.san} ${counter.san} ${best[2].san}도 퀸으로 연속 체크를 거는 방법입니다.`);
  }
  if (!move.captured && same && reply.to===move.to && reply.captured===move.piece
    && next.to===reply.to && next.captured===move.piece && continuation.to===reply.to && continuation.captured===move.piece) {
    if(move.piece==='b' && next.piece!==continuation.piece && next.piece!=='k' && continuation.piece!=='k')
      return plan('bishop-exchange-options',`${move.to}에서 상대 비숍에 맞섭니다. ${reply.san}에 ${next.san}로 되잡을 수 있어 비숍을 하나씩 교환합니다.`);
  }
  if (!check(move) && !move.captured && move.piece==='n' && repeat && next.piece==='r' && next.captured==='p'
    && next.to[1]===(color==='w'?'2':'7') && before.isAttacked(move.from,enemy)
    && !after.isAttacked(move.to,enemy) && isPassedPawn(before,next.to,enemy))
    return plan('save-knight-stop-passer',`공격받던 나이트를 ${move.to}로 피합니다. ${reply.san} 뒤에는 ${next.san}로 승격을 한 칸 앞둔 통과 폰을 없앱니다.`);
  if (move.piece==='p' && before.isCheck() && !move.captured && !check(move) && !reply.captured && reply.piece==='b'
    && reply.from===expected.from && targetMoves.some(p=>p.square===reply.from)
    && before.attackers(pieces(before).find(p=>p.type==='k' && p.color===color).square,enemy).includes(reply.from)
    && next.piece==='b' && uci(next)===uci(continuation) && !next.captured)
    return plan('interpose-then-develop',`${move.san}로 체크를 막으면서 ${reply.from} 비숍을 공격합니다. 비숍이 ${reply.to}로 물러나면 ${next.san}로 내 비숍도 전개할 수 있습니다.`);
  if (!move.captured && move.piece==='r' && repeat && !reply.captured && !next.captured && follow?.from===move.to
    && follow.captured==='p' && played[4] && uci(follow)===uci(played[4]) && targetMoves.some(t=>t.square===follow.to)
    && !after.isAttacked(move.to,enemy) && new Chess(next.after).attackers(follow.to,color).includes(next.to))
    return plan('reinforced-rook-target',`${move.to}의 룩으로 ${follow.to} 폰을 겨냥합니다. ${reply.san} ${next.san}로 공격을 보탠 뒤 ${answer.san}에 ${follow.san}로 폰을 잡습니다.`,4);
  if (!improved)return null;
  if (check(move) && !move.captured && same && reply.piece==='k' && !reply.captured && !check(option)) {
    if (repeat && check(next) && next.captured==='p' && answer.piece==='k')
      return plan('forcing-pawn-pickup',`${move.san}에 왕이 ${reply.to}로 피하면 ${next.san}로 폰을 잡으며 또 체크합니다. 이 수순에서는 왕이 ${answer.to}까지 밀립니다.`,3);
    if(move.piece==='r' && next.piece==='r' && !next.captured && next.from!==move.to
      && pieces(before).every(p=>p.type!=='q') && check(counter))
      return plan('rook-check-first',`${option.san}에는 상대가 ${counter.san}로 먼저 체크할 수 있습니다. ${move.san}로 먼저 체크하면 ${reply.san} 뒤 ${next.san}로 다른 룩을 옮길 시간이 생깁니다.`);
  }
  if (check(move) || check(reply) || (after.isAttacked(move.to,enemy) &&
    !(move.piece==='n' && after.attackers(move.to,color).length && after.attackers(move.to,enemy).every(s=>after.get(s).type==='q'))))return null;
  if (move.piece==='r' && next.from===move.to && next.captured==='p' && !reply.captured
    && targetMoves.some(t=>t.square===next.to && t.type==='p')) {
    if(move.captured==='p' && move.to[0]===next.to[0])
      return plan('rook-harvests-doubled-pawns',`${move.san}로 앞쪽 폰을 잡으면서 같은 파일의 ${next.to} 폰도 공격합니다. ${reply.san} 뒤 ${next.san}로 더블폰(겹폰)을 모두 잡습니다.`);
    if (!move.captured && isPassedPawn(after,next.to,enemy))
      return plan('rook-stops-runner',`${move.san}로 ${next.to}의 통과 폰을 겨냥합니다. ${reply.san} 뒤 ${next.san}로 잡아 승격을 막습니다.`);
  }
  if (move.captured)return null;
  if (move.piece==='q' && repeat && reply.captured==='b' && reply.piece==='n'
    && next.from===move.to && next.to===reply.to && next.captured===reply.piece && option.from===reply.to
    && !before.attackers(reply.to,color).includes(move.from))
    return plan('queen-covers-trade',`${reply.to}의 비숍을 피하지 않고 퀸으로 지킵니다. ${reply.san}에는 ${next.san}로 되잡아 비숍과 나이트를 교환합니다.`);
  if (reply.captured)return null;
  if (move.piece==='n') {
    const retreat=targetMoves.find(t=>t.square===reply.from && t.type!=='p');
    const pawn=targetMoves.find(t=>t.type==='p');
    if(retreat && pawn) {
      const board=new Chess(reply.after);
      const intro=`나이트가 ${retreat.square}의 ${pieceNames[retreat.type]}${retreat.type==='n'?'와':'과'} ${pawn.square}의 폰을 동시에 공격합니다.`;
      const guard=board.attackers(reply.to,enemy).find(s=>board.get(s).type==='p');
      if(guard && board.attackers(reply.to,color).includes(move.to))
        return plan('knight-two-targets',`${intro} 다만 ${reply.san}로 물러나면 ${guard} 폰이 ${subjectOfAttack({square:reply.to,type:reply.piece})} 지켜 줍니다.`,1);
      if(!board.attackers(reply.to,color).includes(move.to))
        return plan('knight-two-targets',`${intro} ${reply.san}로 피하면 ${next.san}로 이어 갈 수 있습니다.`);
    }
    if(counter.captured==='p' && !before.attackers(counter.to,color).includes(move.from) && after.attackers(counter.to,color).includes(move.to))
      return plan('knight-defends-pawn',`${option.san}에는 ${counter.san}로 ${counter.to}의 폰이 잡힙니다. 나이트를 ${move.to}에 두면 그 폰을 지킬 수 있습니다.`);
    if (same && move.from[1]===(color==='w'?'1':'8') && option.piece==='p') {
      const squares=['d4','d5','e4','e5'].filter(s=>after.attackers(s,color).includes(move.to));
      if(squares.length===2)return plan('develop-and-control-center',`나이트를 전개해 중앙의 ${squares.join('·')} 칸을 동시에 제어합니다. ${reply.san} 뒤에는 ${next.san}로 이어 갈 수 있습니다.`);
    }
  }
  if (move.piece==='r') {
    if (next.from===move.to && check(next) && answer.piece==='k' && !next.captured && played.slice(2,6).some(m=>uci(m)===uci(next)))
      return plan('prepare-rook-check',`룩을 ${move.to}에 두어 다음 체크를 준비합니다. ${reply.san}에 ${next.san}로 체크하면 이 수순에서 상대 왕은 ${answer.to}로 피합니다.`,3);
    const runners=targetMoves.filter(t=>t.type==='p' && isPassedPawn(after,t.square,enemy));
    if (runners.length>=2 && runners.some(t=>t.square===reply.from))
      return plan('rook-two-runners',`룩이 ${runners.map(t=>t.square).join('·')}의 통과 폰을 동시에 겨냥합니다. ${reply.san}에 ${next.san}로 이어 갈 수 있습니다.`);
    const runner=runners[0];
    if (runner && runner.square[0]===move.to[0] && (Number(runner.square[1])-Number(move.to[1]))*(enemy==='w'?1:-1)>0)
      return plan('rook-behind-runner',`${runner.square}의 통과 폰 뒤에 룩을 놓습니다. 폰이 곧장 전진해도 같은 파일에서 계속 공격할 수 있습니다.`,1);
    if (runner && reply.from===runner.square && next.from===move.to && follow?.from===next.to && check(follow))
      return plan('chase-then-check',`${runner.square}의 통과 폰을 공격합니다. 폰이 ${reply.to}로 전진하면 ${next.san} ${answer.san} ${follow.san}로 룩이 체크를 걸며 반격합니다.`,4);
  }
  if(move.piece==='p' && next.from===move.to && !next.captured && isPassedPawn(after,move.to,color)
    && next.to[1]===(color==='w'?'6':'3') && !new Chess(next.after).isAttacked(next.to,enemy))
    return plan('escape-and-run',`${move.to}까지 전진한 통과 폰을 ${reply.san} 뒤 ${next.san}로 한 번 더 밀 수 있습니다. 이제 승격까지 두 칸 남습니다.`);
  if (move.piece==='q' && before.isAttacked(move.from,enemy) && !next.captured && uci(next)===uci(continuation)) {
    const pawn=targetMoves.find(t=>t.type==='p');
    if(pawn)return plan('queen-retreat-with-threat',`공격받던 퀸을 피하면서 ${pawn.square}의 폰을 노립니다. ${reply.san} 뒤에는 ${next.san}로 이어 갈 수 있습니다.`);
  }
  if (move.piece==='k' && next.piece==='p' && !next.captured && after.attackers(next.to,color).includes(move.to)
    && move.from===next.to && same)
    return plan('king-supports-advance',`왕을 ${move.to}로 비켜 ${next.from} 폰이 전진할 길을 엽니다. ${reply.san} 뒤 ${next.san}로 밀어도 왕이 곁에서 지켜 줍니다.`);
  return null;
}

// Two captures of the same piece need not have the same practical cost.
// Compare the follow-up exchanges including any intermediate move before
// the recapture. Every fact returned here points into one of the two PVs.
export function exchangePlan(played,best,replies,key,{leading,trailing,close}) {
  const [move,answer,next,fourth,fifth]=played,[option,defense,follow]=best,[reply,again]=replies;
  if(!move.captured || move.promotion || move.flags.includes('e') || !next || !follow || !again
    || option.promotion || option.flags.includes('e'))return null;
  const same=(a,b)=>!!a && !!b && uci(a)===uci(b) && a.captured===b.captured && a.piece===b.piece;
  const common=(x,y,n)=>x.length>=n && y.length>=n && x.slice(0,n).every((s,i)=>same(s,y[i]));
  const fact=(kind,key,reason,afterMoveEnd,alternativeEnd,independent=false)=>
    ({kind,key,reason,afterMoveEnd,alternativeEnd,independent});
  const target=subjectOfAttack({square:move.to,type:move.captured});
  const sameTake=move.to===option.to && move.captured===option.captured;
  const both=common(played.slice(1),replies,2);
  if(key==='excellent' && close && both && !answer.captured && sameTake && option.piece==='p' && move.piece==='p') {
    if(common(best.slice(1),replies,4) && common(played.slice(1),replies,4)
      && next.captured && fourth.captured && fifth.captured && fourth.to===next.to && fifth.to===next.to) {
      return fact('equivalent-pawn-recaptures','best',
        `${move.san}, ${option.san} 모두 ${target} 잡습니다. 두 수순 모두 ${answer.san} 뒤에 ${next.san} ${fourth.san} ${fifth.san}로 이어져 ${fifth.to}에서 마지막으로 되잡습니다.`,4,5);
    }
    if(same(defense,answer) && next.piece==='p' && !next.captured && next.from===option.from
      && ['d4','e4','d5','e5'].includes(next.to) && next.flags.includes('b')
      && new Chess(move.after).board().flat().some(p=>p?.type==='p' && p.color===move.color && p.square!==move.to && p.square[0]===move.to[0])) {
      return fact('recapture-keeps-centre-pawn','best',
        `${move.san}로 잡으면 ${move.to[0]}파일에 폰이 겹치지만 ${option.from} 폰은 그대로 남습니다. ${answer.san}에 ${next.san}로 중앙을 차지할 수 있다는 장점이 있습니다.`,2,2);
    }
  }
  if(key==='excellent' && close && both && move.piece!=='p' && ['n','b'].includes(move.piece)
    && ['n','b'].includes(move.captured) && answer.piece==='p' && answer.captured===move.piece
    && answer.to===move.to && same(next,option) && !option.captured && !option.promotion
    && common(played.slice(1),replies,4)) {
    const file=answer.to[0];
    if(new Chess(answer.after).board().flat().some(p=>p?.type==='p' && p.color===answer.color && p.square!==answer.to && p.square[0]===file)) {
      return fact('exchange-before-same-plan','best',
        `${move.san}로 ${target} 먼저 잡습니다. 상대가 ${answer.san}로 되잡으면 ${file}파일에 상대 폰이 겹치고, 그때도 ${option.san}로 원래 계획을 이어 갈 수 있습니다.`,2,1);
    }
  }
  if(!['mistake','inaccuracy','good','miss'].includes(key) || (!leading && !trailing))return null;
  if(sameTake && move.san.endsWith('+') && option.san.endsWith('+') && move.piece==='q' && leading
    && option.piece!=='q' && !answer.captured && both && next.captured===answer.piece && next.to===answer.to
    && new Chess(answer.after).attackers(move.to,answer.color).includes(answer.to)
    && follow.from===move.from && ['n','b','r'].includes(follow.captured)) {
    return fact('check-with-other-capturer','inaccuracy',
      `두 수 모두 ${target} 잡으며 체크하지만, ${move.san}에는 ${answer.san}로 퀸을 공격합니다. ${option.san}로 잡으면 ${defense.san} 뒤에 퀸으로 ${subjectOfAttack({square:follow.to,type:follow.captured})} 잡을 수 있습니다.`,2,3);
  }
  if(sameTake && !move.san.endsWith('+') && !option.san.endsWith('+')) {
    if(leading && move.captured==='p' && !answer.captured && !next.captured && fourth?.captured===move.piece && fourth.to===move.to
      && fifth?.captured===fourth.piece && fifth.to===move.to && fourth.piece!=='p'
      && ['n','b'].includes(move.piece) && ['n','b'].includes(fourth.piece) && common(played.slice(1),replies,4)) {
      return fact('exchange-on-capture-square','good',
        `${move.san}, ${option.san} 모두 ${target} 잡습니다. ${answer.san} ${next.san} 뒤 ${fourth.san}에는 ${fifth.san}로 되잡아 폰 하나를 얻은 채 교환을 마칩니다.`,4,1);
    }
    if(common(replies,best.slice(1),4) && reply.captured && again.captured && reply.to===again.to
      && answer.captured && fifth?.to===answer.to && fifth.captured===answer.piece && fifth.from===move.to && move.piece==='p' && leading) {
      return fact('alternative-recapture-sequence','good',
        `${move.san}로 ${target} 잡으면 상대가 ${answer.san}로 반격할 수 있습니다. ${next.san} ${fourth.san} 뒤에는 ${move.to}의 폰이 ${fifth.san}로 되잡습니다. ${option.san}도 같은 기물을 잡는 방법입니다.`,4,1);
    }
    if(trailing && reply.captured===option.piece && reply.to===option.from && answer.captured
      && best[3] && same(best[3],answer) && answer.san.endsWith('+') && !next.captured) {
      return fact('choice-of-recapturing-piece','good',
        `${move.san}로 ${target} 잡으면 상대가 ${reply.san}로 ${subjectOfAttack({square:option.from,type:option.piece})} 잡을 수 있습니다. ${option.san}로 잡았다면 공격받던 ${pieceNames[option.piece]}도 피할 수 있습니다.`,1,1,true);
    }
  }
  if(key==='miss')return null;
  if(leading && key!=='good' && move.piece==='p' && move.captured==='p' && answer.piece==='p'
    && answer.to===move.to && answer.captured==='p' && same(answer,reply) && same(again,option)
    && !option.captured && replies[2]?.captured && replies[3]?.captured===replies[2].piece && replies[3].to===replies[2].to
    && replies[2].piece!==replies[2].captured && ['n','b'].includes(replies[2].piece) && ['b','n'].includes(replies[2].captured)) {
    return fact('even-pawns-before-challenge','good',
      `${move.san} ${reply.san}로 폰을 하나씩 교환합니다. 그 뒤 ${again.san}에는 ${replies[2].san} ${replies[3].san}로 비숍과 나이트를 교환합니다. 먼저 ${option.san}로 두는 수순에서는 상대가 ${defense.san}로 응수합니다.`,4,2,true);
  }
  if(leading && key!=='good' && move.captured==='q' && move.piece==='q' && answer.captured==='q'
    && answer.to===move.to && next.captured && fifth?.captured==='r' && common(played.slice(1),replies,5)
    && played[5].to===fifth.to && played[5].captured===fifth.piece
    && ['n','b'].includes(fifth.piece) && option.piece==='q' && follow.san.endsWith('+')) {
    return fact('queen-trade-wins-exchange','good',
      `${option.san} ${defense.san} ${follow.san}로 왕을 공격할 수도 있었습니다. 실전처럼 ${move.san} ${answer.san}로 퀸을 교환해도 ${next.san} ${fourth.san} 뒤 ${fifth.san} ${played[5].san}로 ${pieceNames[fifth.piece]}${fifth.piece==='n'?'와':'과'} 룩을 바꿔 이득을 봅니다.`,5,3);
  }
  return null;
}

// A snapshot can end between the sacrifice and the recapture. When both
// searches show the same transaction, compare what remains on the board.
// A promotion followed by an immediate capture is different from a new
// queen which survives. All lengths below include the settling move.
export function settledExchange(played,best,independent,{deepDeficit}) {
  const [move,take,answer,next,follow]=played;
  const [option]=best;
  if(!follow || !best[2] || !independent[4] || uci(take)!==uci(independent[1]))return null;
  const own=move.color,enemy=take.color;
  const shared=n=>played.length>=n && independent.length>=n
    && played.slice(0,n).every((step,i)=>uci(step)===uci(independent[i]));
  const line=(kind,key,reason,afterMoveEnd,alternativeEnd)=>({kind,key,reason,afterMoveEnd,alternativeEnd});
  const minor=p=>p==='n'||p==='b';
  const trade=(first,reply)=>reply?.captured && first.to===reply.to
    && reply.captured===(first.promotion||first.piece);
  const before=new Chess(move.before),after=new Chess(move.after);
  const passed=(step)=>step?.piece==='p' && !step.promotion
    && isPassedPawn(new Chess(step.after),step.to,step.color);
  const promotionTrade=(steps)=>steps.findIndex((s,i)=>i<10 && s.promotion && s.color===enemy && trade(s,steps[i+1]));
  const prom=promotionTrade(played),confirmed=promotionTrade(independent);
  if(prom>0 && confirmed>0 && independent[confirmed].to===played[prom].to) {
    const finish=played[prom],stop=played[prom+1];
    const sameLoss=independent[confirmed].captured===finish.captured;
    if(sameLoss && finish.captured==='r' && move.piece==='r' && !move.captured
      && finish.to===move.to && stop.piece==='r' && passed(take) && take.to===finish.from) {
      const victim=best.findIndex((s,i)=>i<6 && s.color===enemy && s.captured==='p'
        && after.get(s.to)?.type==='p' && after.get(s.to).color===own
        && after.attackers(s.to,own).includes(move.to) && !before.attackers(s.to,own).includes(move.from));
      if(victim>0)return line('rook-backs-pawn-before-promotion','good',
        `${move.san}는 ${option.san} 뒤 ${best[victim].san}에 잡힐 수 있는 ${best[victim].to} 폰을 지킵니다. 다만 ${take.san}로 전진한 통과 폰이 ${finish.san}로 룩을 잡으면 ${stop.san}로 승격한 기물을 잡아도 룩과 폰을 바꾼 셈입니다.`,
        prom+1,victim+1);
    }
    if(!finish.captured && !independent[confirmed].captured && move.captured==='p'
      && stop.piece==='r' && trade(stop,played[prom+2]) && trade(independent[confirmed+1],independent[confirmed+2])
      && deepDeficit) {
      const push=played.slice(2,prom).find(s=>s.color===own && s.piece==='p' && !s.captured && !s.promotion
        && attackedBy(new Chess(s.after),s.to,enemy).some(p=>p.type==='p')
        && independent.slice(2,confirmed).some(t=>uci(t)===uci(s)));
      const remove=best.findIndex((s,i)=>i<6 && s.color===own && s.captured==='p'
        && file(s.to)===file(finish.from) && isPassedPawn(new Chess(s.before),s.to,enemy));
      if(push && remove>0)return line('counterplay-before-promotion','excellent',
        `${move.san}로 폰을 잡고 ${push.san}로 ${attackedBy(new Chess(push.after),push.to,enemy).find(p=>p.type==='p').square} 폰을 공격합니다. 상대의 ${finish.san}에 ${stop.san} ${played[prom+2].san}로 룩을 내줍니다. ${option.san}로 시작하면 ${best[remove].san}로 승격 전에 폰을 없앨 수 있습니다.`,
        prom+2,remove+1);
    }
    if(move.piece==='p' && !move.captured && passed(move) && take.captured==='p' && take.san.endsWith('+')
      && next.captured==='p' && next.to===move.to && uci(next)===uci(independent[3])
      && stop.piece==='r' && prom>3 && shared(2)) {
      const remove=best.findIndex((s,i)=>i<6 && s.color===own && s.captured==='p'
        && s.to===finish.from && !s.promotion);
      if(remove>0)return line('double-pawn-loss-with-recovery','inaccuracy',
        `${move.san} 뒤 ${take.san}에 왕이 피하면 ${next.san}로 전진한 폰까지 잃습니다. 다만 ${finish.san}에는 ${stop.san}로 되잡습니다. ${option.san}로 시작하면 ${best[remove].san}로 상대 폰을 먼저 없앨 수 있습니다.`,
        prom+1,remove+1);
    }
  }

  // The two searches need not put a check or a recapture on the same
  // ply. Check for compensation on the contested square in both.
  if(minor(move.piece) && !move.captured && minor(take.piece) && trade(move,take)
    && trade(take,follow) && shared(5) && !answer.captured && next.captured==='p'
    && !played.slice(0,5).some(s=>s.promotion)) {
    const same=best.findIndex((s,i)=>i<6 && s.color===enemy && s.to===next.to && s.captured==='p');
    if(same>0 && best.slice(0,same).every(s=>!s.captured && !s.promotion))
      return line('delayed-minor-recapture','good',
        `${take.san}에 바로 되잡지 않아도 ${answer.san} ${next.san} 뒤 ${follow.san}로 상대 ${pieceNames[take.piece]}${take.piece==='n'?'를':'을'} 잡습니다. 이때 잃은 ${next.to} 폰은 ${option.san}로 시작해도 ${best[same].san}에 잡힙니다.`,
        4,same+1);
  }
  if(minor(move.piece) && !move.captured && move.san.endsWith('+') && take.piece==='r'
    && trade(move,take) && trade(take,answer) && shared(6) && passed(next)
    && played[5].from===next.to && played[5].promotion && !played[5].captured
    && best[1].to===move.from && best[1].captured===move.piece) {
    return line('check-trades-minor-for-rook','good',
      `${option.san} 뒤에는 ${best[1].san}로 ${pieceNames[move.piece]}${move.piece==='n'?'를':'을'} 잃습니다. ${move.san}로 체크하면 ${take.san} ${answer.san}로 룩과 바꿀 수 있습니다. 다만 ${next.san}에 이어 ${played[5].san}로 승격하는 폰은 막지 못합니다.`,5,2);
  }
  if(deepDeficit && move.piece==='r' && !move.captured && answer.from===move.to
    && answer.captured==='p' && isPassedPawn(new Chess(answer.before),answer.to,enemy)
    && trade(answer,next) && shared(4) && option.piece==='r' && option.from===move.from) {
    const loss=best.findIndex((s,i)=>i<6 && s.captured==='r' && s.to===option.to && s.color===enemy);
    if(loss>0 && trade(best[loss],best[loss+1]))return line('rook-removes-advanced-passer','excellent',
      `${move.san} 뒤 ${answer.san}로 ${answer.to}의 통과 폰을 없앱니다. ${next.san}에 룩을 잃지만 ${option.san}로 옮겨도 ${best[loss].san} ${best[loss+1].san}로 룩을 내주는 수순입니다.`,
      3,loss+2);
  }
  if(move.piece==='k' && !move.captured && shared(7) && best[2].captured==='n'
    && played[6].piece==='k' && played[6].to!==best[2].to && !played[6].captured) {
    const target=best[2].to,board=new Chess(played[6].after);
    const escapes=board.moves({square:target,verbose:true});
    const recover=played[8];
    if(board.get(target)?.type==='n' && board.get(target).color===enemy && take.san.endsWith('+')
      && next.piece==='r' && minor(next.captured) && trade(next,follow) && minor(played[5].captured)
      && best[1].captured==='p' && !option.captured && !take.captured && !answer.captured
      && board.attackers(target,own).includes(played[6].to) && escapes.length
      && escapes.every(s=>new Chess(s.after).moves({verbose:true}).some(t=>t.to===s.to && t.captured==='n'))
      && played[7]?.from===target && !played[7].captured && recover && trade(played[7],recover)
      && !played.slice(7,9).some(s=>s.promotion)) {
      return line('cornered-knight-after-trade','best',
        `${option.san} 뒤 ${best[2].san}로 잡는 ${target} 나이트를 이 수순에서는 ${played[6].san}로 몰아붙입니다. 나이트가 어느 칸으로 가도 잡힙니다. 예를 들어 ${played[7].san}에는 ${recover.san}입니다.`,
        8,3);
    }
  }
  if(deepDeficit && move.piece==='p' && !move.captured && take.captured==='p' && trade(move,take)
    && take.piece==='r' && shared(6) && !answer.captured && !next.captured && trade(take,follow)
    && trade(follow,played[5]) && follow.piece==='r' && played[5].piece==='q'
    && after.attackers(played[5].from,own).includes(move.to) && best[4]?.captured) {
    return line('pawn-tempo-before-rook-trade','excellent',
      `${move.san}로 ${played[5].from} 퀸을 공격합니다. ${take.san} ${answer.san} ${next.san} ${follow.san} ${played[5].san}까지 두면 룩은 서로 교환하고 폰 하나를 내줍니다. ${option.san}로 시작하면 ${best[4].san}로 ${pieceNames[best[4].captured]}${best[4].captured==='n'?'를':'을'} 잡는 수순이 있습니다.`,
      5,5);
  }
  return null;
}

// Quiet moves can preserve a concrete threat. Require the response search
// to show how the plan survives, even if it chooses a different defence.
export function continuingThreat(played,best,replies,runner,{winning,secure,onlyPawns}) {
  const [move,answer,next,fourth,fifth]=played,[option,defense,follow]=best,[reply,again,third,last]=replies;
  const fact=(kind,key,reason,afterMoveEnd,alternativeEnd,independent=false)=>
    ({kind,key,reason,afterMoveEnd,alternativeEnd,independent});
  const same=(a,b)=>a && b && uci(a)===uci(b) && a.captured===b.captured;
  const check=m=>m?.san.endsWith('+');
  const pawn=m=>m?.piece==='p' && !m.captured && !m.promotion;
  const king=m=>m?.piece==='k' && !m.captured;
  const backs=(step,sq)=>new Chess(step.after).attackers(sq,move.color).includes(step.to);
  if(!fifth || !last || !follow || move.captured || move.promotion || check(move))return null;
  if(onlyPawns) {
    if(winning && king(move) && pawn(option) && same(fifth,option) && same(again,option)
      && king(answer) && king(reply) && check(again) && backs(move,option.to)) {
      return fact('king-backs-pawn-push','good',
        `${move.san}로 왕을 붙여 ${option.to} 칸을 지킵니다. ${option.san}로 바로 전진할 수도 있었고, ${reply.san}로 왕이 다가오면 ${again.san}로 체크하며 전진할 수 있습니다.`,2,1,true);
    }
    if(winning && pawn(move) && king(option) && king(next) && same(next,again) && same(next,runner[0])
      && pawn(fourth) && pawn(reply) && same(reply,best[5]) && same(fourth,replies[4])
      && fourth.to[0]!==reply.to[0]) {
      return fact('delayed-king-activity','good',
        `${option.san}로 왕부터 전진시키면 ${defense.san} 뒤 ${follow.san}로 이어 갑니다. ${move.san} 뒤에는 ${reply.san} ${again.san} ${third.san} ${last.san} ${replies[4].san}처럼 상대가 두 폰을 밀 수 있습니다.`,5,3,true);
    }
    if(!winning && !secure && pawn(move) && king(option) && king(follow) && king(again)
      && same(reply,defense) && king(reply) && fourth.to===third.to && king(fourth) && king(third)
      && !backs(move,third.to) && backs(follow,third.to)) {
      return fact('king-yields-entry','good',
        `${move.san} 뒤 ${reply.san} ${again.san} ${third.san}로 상대 왕이 ${third.to}까지 들어옵니다. 먼저 ${option.san}로 왕을 움직였다면 ${defense.san}에 ${follow.san}로 그 칸을 지킬 수 있었습니다.`,3,3,true);
    }
    if(winning && secure && pawn(move) && move.to===move.from[0]+(move.color==='w'?'4':'5')
      && new Chess(move.after).get(move.to[0]+(move.color==='w'?'5':'4'))?.type==='p' && new Chess(move.after).get(move.to[0]+(move.color==='w'?'5':'4')).color===answer.color
      && king(option) && king(answer) && king(fifth) && fifth.to===option.to && same(fifth,last) && same(next,again)
      && pawn(played[6]) && check(played[6]) && isPassedPawn(new Chess(played[6].before),played[6].from,move.color)) {
      return fact('fix-wing-before-passer','excellent',
        `${move.san}로 상대 ${move.to[0]}파일 폰의 전진을 막습니다. ${answer.san} ${next.san} ${fourth.san} 뒤에는 ${option.san}로 왕을 붙여 ${played[6].san}로 통과 폰을 밀며 체크하는 수순입니다.`,6,1);
    }
    return null;
  }
  if(!winning || !secure)return null;
  if(pawn(move) && option.captured && same(fifth,option) && fourth.captured==='p' && fourth.to===move.to
    && reply.captured==='p' && reply.to===move.to && again.to===move.to && again.piece==='n'
    && again.captured && check(last) && last.from===again.to && last.piece==='n'
    && replies[4]?.captured==='n' && replies[4].to===last.to && replies[5]?.captured==='q'
    && replies[5].piece==='r' && replies[5].from[0]===move.from[0] && replies[5].to[0]===move.from[0]
    && new Chess(last.after).attackers(replies[5].to,move.color).includes(last.to)) {
    return fact('pawn-break-opens-knight-fork','best',
      `${move.san}로 ${move.to[0]}파일을 열 기회를 만듭니다. ${reply.san} ${again.san} 뒤 ${third.san}로 두면 ${last.san}로 왕과 퀸을 동시에 공격하는 포크를 겁니다. ${replies[4].san}로 나이트를 잡으면 ${replies[5].san}로 룩이 퀸을 잡습니다.`,6,1,true);
  }
  if(king(move) && king(option) && same(answer,reply) && same(reply,defense) && reply.piece==='r'
    && again.piece==='r' && !again.captured && !reply.captured && !check(reply)) {
    const sq=reply.to[0]+(move.color==='w'?'7':'2'),board=new Chess(move.after),p=board.get(sq);
    if(p?.type==='p' && p.color===move.color && reply.to===sq[0]+(move.color==='w'?'8':'1')
      && isPassedPawn(board,sq,move.color) && backs(option,sq) && !backs(move,sq)
      && backs(again,sq) && again.to[0]===sq[0]) {
      return fact('rook-supports-passer','excellent',
        `${option.san}로 왕이 ${sq} 폰을 직접 지킬 수도 있습니다. ${move.san}에 ${reply.san}로 승격 칸을 막으면 ${again.san}로 통과 폰 뒤에 룩을 붙여 지킬 수 있습니다.`,2,2,true);
    }
  }
  if(king(move) && king(option) && next.promotion==='q' && same(next,again) && same(next,follow)
    && fourth.captured==='q' && fourth.to===next.to && fifth.piece==='k' && fifth.to===fourth.to
    && fourth.piece==='r' && fifth.captured==='r' && backs(move,next.to)) {
    return fact('king-secures-promotion','excellent',
      `${move.san}로 왕이 승격 칸을 지킵니다. ${answer.san} ${next.san} 뒤 ${fourth.san}로 새 퀸을 잡아도 ${fifth.san}로 상대 룩을 잡을 수 있습니다.`,4,3);
  }
  if(move.piece==='r' && option.piece==='r' && check(option) && option.from===move.from
    && runner[1]?.captured==='p' && pawn(follow) && follow.from===runner[1].to && check(follow)
    && backs(move,follow.from) && new Chess(move.before).attackers(follow.from,reply.color).includes(runner[1].from)
    && isPassedPawn(new Chess(move.before),follow.from,move.color) && check(reply) && king(again)
    && backs(again,move.to) && third.to===answer.to && third.piece===answer.piece && !third.captured) {
    return fact('rook-support-before-check','excellent',
      `${move.san}로 ${follow.from}의 통과 폰을 지킵니다. ${reply.san}에 ${again.san}로 피하면 왕이 룩을 지킵니다. 더 적극적으로는 ${option.san} ${defense.san} ${follow.san}로 연속 체크하며 폰을 밀 수 있습니다.`,2,3,true);
  }
  if(pawn(move) && move.to===option.to && option.piece==='n' && reply.piece==='q' && !reply.captured
    && backs(move,reply.from) && same(reply,answer) && same(next,again) && same(fourth,third)
    && same(fifth,last) && check(last) && pawn(last) && isPassedPawn(new Chess(last.after),last.to,move.color)) {
    return fact('pawn-chases-queen','excellent',
      `${option.san}로 나이트를 전개하는 대신 ${move.san}로 ${reply.from}의 퀸을 공격합니다. ${reply.san} ${again.san} ${third.san} 뒤 ${last.san}로 통과 폰을 전진시키며 체크합니다.`,4,1);
  }
  if(move.piece==='b' && option.from===move.from && !option.captured && same(answer,reply)
    && same(next,again) && next.from===move.to && !next.captured && third.captured==='b'
    && third.piece==='b' && third.to===again.to && last.to===again.to && last.captured==='b'
    && new Chess(move.before).isAttacked(move.from,answer.color)) {
    return fact('retreat-with-even-exchange','excellent',
      `${option.san}로 피할 수도 있지만 ${move.san}도 비숍을 살립니다. ${reply.san}에 ${again.san}로 물러나면 ${third.san} ${last.san}로 비숍을 하나씩 교환할 수 있습니다.`,4,1,true);
  }
  if(pawn(move) && !reply.captured && !check(reply) && king(defense) && check(option) && option.captured==='p'
    && same(option,again) && same(defense,third) && same(follow,last) && last.captured==='p'
    && last.from===again.to && new Chess(move.before).isAttacked(move.from,reply.color)
    && !new Chess(move.after).isAttacked(move.to,reply.color)) {
    return fact('save-pawn-before-sweep','excellent',
      `${move.san}로 공격받던 폰을 피합니다. 상대가 ${reply.san}로 응수한 수순에서는 ${again.san} ${third.san} ${last.san}로 폰 두 개를 잡습니다.`,4,3,true);
  }
  return null;
}

// A check can change the move order without losing the original idea.
// Compare the played-only line and a separate search from the reply board.
// The end markers are in half-moves from each branch's own starting point.
export function checkWithFollowup(played,best,replies,runner,clear) {
  const [move,answer,next]=played,[option,defense,follow]=best,[reply,again]=replies;
  const check=m=>m.san.endsWith('+');
  if(!check(move) || !again || !next || !follow || [reply,answer].some(check))return null;
  const fact=(kind,reason,afterMoveEnd,alternativeEnd)=>({kind,reason,afterMoveEnd,alternativeEnd,key:'excellent'});
  const same=(a,b)=>uci(a)===uci(b) && a.piece===b.piece && a.captured===b.captured;
  const kingMoves=answer.piece==='k' && reply.piece==='k' && !reply.captured && !answer.captured;
  const backToPlan=same(next,option) || move.from===option.from && next.from===move.to
    && next.to===option.to && next.piece===option.piece && next.captured===option.captured;

  if(backToPlan && same(next,again) && kingMoves && !move.captured && !move.promotion) {
    if(option.captured && option.from!==move.from && !option.promotion && !option.flags.includes('e')) {
      const target=subjectOfAttack({square:option.to,type:option.captured});
      return fact('check-before-same-capture',
        `${option.san}로 바로 잡을 수도 있지만, 먼저 ${move.san}로 체크합니다. ${answer.san}로 왕이 피한 뒤에도 ${next.san}로 ${target} 잡을 수 있습니다.`,2,1);
    }
    if (!option.captured && move.piece==='r' && option.from===move.from && !check(option)) {
      return fact('rook-check-before-regrouping',
        `${option.san}로 곧장 갈 수도 있지만 먼저 ${move.san}로 체크합니다. 왕이 ${answer.to}로 피하면 ${next.san}로 룩을 원래 목표인 ${next.to}에 놓습니다.`,2,1);
    }
  }
  if(!clear)return null;
  if(move.promotion==='q' && [answer,reply].every(s=>s.to===move.to && s.captured==='q')
    && same(answer,reply) && same(next,again) && next.to===move.to && check(next) && next.captured===answer.piece
    && check(option) && defense.captured===option.piece && defense.to===option.to
    && follow.promotion==='q' && follow.from===move.from && follow.to===defense.to && check(follow)) {
    return fact('promotion-draws-defender',
      `${move.san}에 ${answer.san}로 퀸을 잡으면 ${next.san}로 ${subjectOfAttack({square:answer.to,type:answer.piece})} 되잡으며 체크합니다. ${option.san} ${defense.san} ${follow.san} 순서로 두면 승격한 퀸이 판에 남습니다.`,2,3);
  }
  if(move.piece==='p' && !move.captured && !move.promotion && kingMoves
    && isPassedPawn(new Chess(move.after),move.to,move.color) && move.to[1]===(move.color==='w'?'7':'2')
    && check(option) && same(move,follow) && check(next) && check(again)) {
    return fact('check-with-advanced-passer',
      `${move.san}로 체크하면서 통과 폰을 승격 한 칸 앞까지 밀었습니다. 왕이 ${answer.to}로 피하면 ${next.san}로 다시 체크합니다. ${option.san}로 시작해도 ${defense.san} 뒤에 같은 폰을 전진시키는 수순입니다.`,2,3);
  }
  if(move.piece==='b' && !move.captured && move.from[1]===(move.color==='w'?'1':'8')
    && !answer.captured && answer.piece!=='k' && !reply.captured && reply.piece!=='k'
    && next.from===move.to && !next.captured && !check(next)
    && new Chess(answer.after).attackers(move.to,answer.color).includes(answer.to)
    && new Chess(reply.after).attackers(move.to,reply.color).includes(reply.to)) {
    return fact('developing-check-with-retreat',
      `${move.san}로 비숍을 전개하며 체크합니다. ${answer.san}로 막으면 ${answer.to}에서 비숍을 공격하므로 ${next.san}로 물러납니다.`,2,2);
  }
  if(move.captured && !move.flags.includes('e') && answer.to===move.to && answer.captured===move.piece
    && reply.to===move.to && reply.captured===move.piece && check(option)
    && same(option,next) && same(option,again) && !option.captured && !defense.captured) {
    return fact('capture-before-second-check',
      `${move.san}로 ${subjectOfAttack({square:move.to,type:move.captured})} 잡으며 체크합니다. ${answer.san}로 되잡혀도 ${next.san}로 다시 체크할 수 있습니다. 처음부터 ${option.san}로 두면 ${move.to}에서 교환하지 않고 바로 체크합니다.`,2,2);
  }
  if(move.piece==='p' && !move.captured && answer.captured==='p' && answer.piece==='p' && answer.to===move.to
    && same(answer,reply) && same(next,again) && runner && same(next,runner[0]) && !check(next)
    && next.from[1]===(move.color==='w'?'1':'8') && ['b','n'].includes(next.piece)) {
    return fact('check-deflects-pawn',
      `${move.san}로 체크해 ${answer.from}의 폰을 유인합니다. ${answer.san}로 잡으면 폰 하나를 내주는 대신 ${next.san}로 ${next.piece==='b'?'비숍을':'나이트를'} 전개합니다.`,2,1);
  }
  if(move.piece==='n' && move.captured && kingMoves && same(answer,reply) && again.from===move.to && again.captured
    && check(again) && played.slice(2,7).some(step=>same(again,step))) {
    const board=new Chess(move.after);
    const target=board.get(again.to);
    if(target?.color===answer.color && target.type===again.captured && ['b','n','r','q'].includes(target.type)
      && board.attackers(again.to,move.color).includes(move.to)) {
      return {...fact('checking-knight-fork',
        `${move.san}로 체크하면서 ${subjectOfAttack({square:again.to,type:target.type})} 동시에 노립니다. ${reply.san}로 왕이 피하면 ${again.san}로 잡으며 다시 체크합니다.`,2,2),independent:true};
    }
  }
  return null;
}

// Compare the very same reply against two different king squares.
export function checkTempo(played,alternative,child,tied) {
  const [move,check,escape,again]=played,[other,quiet,free]=alternative;
  const isCheck=m=>m?.san.endsWith('+');
  if(!again || !free || !child[2] || move.captured || other.captured || other.piece!=='k'
    || move.san.startsWith('O-') || other.san.startsWith('O-') || !isCheck(check) || isCheck(quiet)
    || uci(check)!==uci(quiet) || [move,other,check,escape,quiet,free].some(m=>m.promotion || m.san.endsWith('#')))return null;
  if (tied && escape.piece==='k' && !escape.captured && escape.to===other.to && free.piece!=='k')
    return {kind:'avoidable-check',key:'excellent',afterMoveEnd:2,alternativeEnd:3,
      reason:`${check.san}에 왕을 다시 움직여 ${escape.to}로 피하는 수순입니다. 처음부터 ${other.san}로 가면 ${quiet.san}에도 체크를 받지 않아 ${free.san}로 이어 갈 수 있습니다.`};
  if (isCheck(again) && isCheck(child[0]) && !isCheck(other)) {
    if (isCheck(free) && isCheck(child[2]) && escape.piece==='k' && uci(child[0])===uci(check) && uci(child[2])===uci(again))
      return {kind:'lost-countercheck',key:'inaccuracy',afterMoveEnd:3,alternativeEnd:3,
        reason:`${check.san} ${escape.san} ${again.san}로 상대에게 연속 체크를 허용합니다. ${other.san}로 피했다면 ${quiet.san}에도 체크를 받지 않아 오히려 ${free.san}로 반격할 수 있었습니다.`};
    if (check.captured==='p' && escape.piece==='r' && escape.to===check.to && escape.captured==='r'
      && again.to===escape.to && again.captured==='r' && !free.captured && free.piece==='r')
      return {kind:'checked-rook-exchange',key:'inaccuracy',afterMoveEnd:3,alternativeEnd:3,
        reason:`${check.san}로 폰을 잡히면서 체크까지 받습니다. ${escape.san} ${again.san}로 교환하면 또 체크입니다. ${other.san} 뒤라면 ${quiet.san}에 ${free.san}로 룩을 옮겨 교환을 피할 수 있습니다.`};
  }
  return null;
}

// Compare what becomes possible on the board, even when both scores
// have saturated in a lost position. Use a second search to verify the
// critical capture or the threat that justifies the slower development.
export function concreteConcession(played,other,child,leading) {
  const [move,reply,next,answer,follow,last]=played,[option,counter,plan,defense]=other;
  const [response,second,third,fourth]=child;
  if (!answer || !plan || !third || move.promotion || option.promotion)return null;
  const check=m=>m?.san.endsWith('+');
  const fact=(kind,reason,end,alt,key='mistake',useChild=false)=>({kind,key,reason,afterMoveEnd:end,alternativeEnd:alt,useChild});
  const same=uci(reply)===uci(response);
  const chain=(moves,n)=>moves.slice(0,n).map(m=>m.san).join(' ');
  const enemy=reply.color,color=move.color;
  if(leading) {
    // Long castling develops the rook with check. The quiet king move
    // in the other variation takes away this extra tempo.
    if(!move.captured && option.piece==='k' && check(response) && /[kq]/.test(response.flags)
      && uci(second)===uci(option) && [reply,answer].some(m=>uci(m)===uci(response))
      && uci(defense??move)===uci(response) && !check(defense) && plan.captured)
      return fact('castling-with-tempo',`상대가 ${response.san}로 캐슬링하면서 체크하면 이 수순에서는 ${second.san}로 왕을 피합니다. ${option.san}로 먼저 비켜 두면 ${counter.san} ${plan.san} 뒤 ${defense.san}에도 체크를 받지 않습니다.`,2,4,'inaccuracy',true);
    if (!move.captured && reply.piece==='b' && response.piece==='b' && next.san==='O-O' && second.san===next.san
      && answer.piece==='b' && answer.captured==='n' && follow && fourth && uci(follow)===uci(fourth)
      && third.captured==='n' && third.to===answer.to && follow?.to===answer.to && follow.captured==='b'
      && last?.to===answer.to && last.captured==='p' && last.piece==='q' && child[4]?.to===last.to && child[4].captured==='p'
      && option.piece==='p' && counter.piece==='q' && counter.captured==='p' && plan.san===next.san
      && new Chess(option.after).attackers(counter.from,color).includes(option.to))
      return fact('chase-before-castling',`상대 비숍이 ${reply.to}로 나오면 ${next.san} 뒤 ${answer.san} ${follow.san} ${last.san}로 나이트와 비숍을 교환하며 폰도 잃습니다. ${option.san}로 퀸부터 공격하면 ${counter.san}에 폰을 내줘도 ${plan.san}로 나이트를 지킨 채 캐슬링할 수 있습니다.`,5,3,'good');
    if(move.piece==='n' && !move.captured && !reply.captured && check(reply) && next.piece==='k'
      && response.piece==='b' && !response.captured && uci(second)===uci(option) && third.captured==='n'
      && third.to===move.to && third.from===response.to && check(third) && fourth?.to===move.to && fourth.captured==='b'
      && fourth.piece==='p' && new Chess(fourth.after).get(fourth.to[0]+fourth.from[1])?.type==='p')
      return fact('delayed-defense',`${response.san} 뒤 ${second.san}로 두면 ${third.san} ${fourth.san}로 나이트와 비숍이 교환되면서 더블폰(겹폰)이 생깁니다. ${option.san}부터 두면 이 나이트를 아직 내주지 않습니다.`,4,3,'excellent',true);
    if (move.piece==='k' && !move.captured && check(reply) && check(answer) && same && uci(answer)===uci(third)
      && next.piece==='k' && option.piece==='k' && !check(counter) && plan.promotion==='q'
      && !played.slice(0,4).some(m=>m.captured) && new Chess(move.before).isCheck())
      return fact('checks-delay-promotion',`${chain(played.slice(1),3)}로 연속 체크를 받아 승격이 늦어집니다. ${option.san} ${counter.san}로 진행했다면 바로 ${plan.san}로 퀸을 만들 수 있습니다.`,3,3,'excellent');
    return null;
  }
  if (move.piece==='n' && !move.captured && same && reply.promotion==='q' && !reply.captured && !counter.promotion
    && next.from===move.to && second.from===move.to && option.from===move.from && plan.piece==='k') {
    const loss=moves=>moves.findIndex((m,i)=>i>=2 && i<8 && !(i%2) && m.captured==='n'
      && !moves.slice(2,i).some(s=>s.captured || s.from===moves[1].to) && m.to===moves[1].to);
    const i=loss(played.slice(1)),j=loss(child);
    if(i>0 && j>0 && !other.slice(0,i+2).some(s=>s.captured==='n') && defense?.promotion)
      return fact('promotion-catches-knight',`상대가 ${response.san}로 승격한 뒤 ${chain(child.slice(1),j)}로 나이트까지 잡습니다. ${option.san} ${counter.san} ${plan.san}로 두면 이 수순에서는 나이트를 남긴 채 ${defense.san}를 맞습니다.`,j+1,4,'mistake',true);
  }
  if (move.piece==='n' && move.captured==='p' && option.from===move.from && !option.captured && plan.from===option.to
    && plan.captured==='p' && reply.piece==='p' && next.piece==='b' && answer.from===reply.to && !answer.captured
    && response.piece==='k' && third.from===reply.from && uci(third)===uci(reply)
    && isPassedPawn(new Chess(move.before),plan.to,enemy) && isPassedPawn(new Chess(answer.after),answer.to,enemy)
    && !child.slice(0,5).some(m=>m.to===plan.to || m.from===plan.to))
    return fact('wrong-pawn-in-race',`${move.to}의 폰을 잡는 동안 ${reply.san} ${next.san} ${answer.san}로 상대 통과 폰이 전진합니다. ${option.san} ${counter.san} ${plan.san}로 다른 통과 폰인 ${plan.to} 폰부터 없앨 기회가 있었습니다.`,3,3);
  if(move.piece==='n' && !move.captured && option.piece==='p' && !option.captured && counter.piece==='p'
    && plan.from===option.to && plan.captured==='p' && defense?.captured==='p' && defense.to===plan.to
    && same && reply.piece==='p' && !reply.captured && uci(second)===uci(option)
    && third.from===plan.to && third.piece==='p' && !third.captured && fourth?.from===move.to
    && new Chess(third.after).attackers(move.to,enemy).includes(third.to))
    return fact('late-pawn-break',`${response.san} 뒤 ${second.san}로 폰을 공격하면 상대는 ${third.san}로 나이트를 몰아냅니다. ${option.san}부터 두면 ${counter.san} ${plan.san} ${defense.san}로 나이트를 쫓기지 않고 폰을 교환할 수 있습니다.`,4,4,'mistake',true);
  if(!same)return null;
  if(move.captured==='p' && reply.captured==='p' && reply.to!==move.to && option.piece==='p' && !option.captured
    && new Chess(option.after).attackers(reply.to,color).includes(option.to)
    && !new Chess(move.after).isAttacked(reply.to,color) && !new Chess(move.after).isCheck()
    && new Chess(option.after).attackers(counter.from,color).includes(option.to)
    && !counter.captured && !new Chess(reply.after).isAttacked(reply.to,color) && uci(second)===uci(next))
    return fact('defend-with-tempo',`${move.to}의 폰을 잡았지만 ${reply.san}로 ${reply.to} 폰을 내줍니다. ${option.san}로 그 폰을 지키면서 ${subjectOfAttack({square:counter.from,type:counter.piece})} 공격할 수도 있었습니다. 이때 예상 응수는 ${counter.san}입니다.`,2,2);
  if (move.piece==='p' && !move.captured && reply.captured==='p' && reply.to===move.to
    && next.captured==='p' && next.to===reply.to && next.piece==='b' && uci(second)===uci(next)
    && third.to===next.to && third.captured==='b' && fourth && !fourth.captured
    && option.piece==='n' && option.captured==='p' && counter.captured==='n' && plan.captured==='p' && check(plan))
    return fact('pawn-trade-costs-bishop',`${response.san} ${second.san} 뒤 ${third.san}로 비숍이 잡힙니다. 이 수순에서는 ${fourth.san}로 반격합니다. ${option.san} ${counter.san} ${plan.san}로 나이트를 내주면 폰 두 개를 잡으면서 체크할 수 있습니다.`,4,3,'mistake',true);
  if (move.piece==='b' && !move.captured && option.piece==='r' && !option.captured && reply.piece==='n' && !reply.captured
    && next.captured==='p' && uci(next)===uci(plan) && uci(counter)===uci(reply) && uci(second)===uci(next)
    && third.captured==='p' && third.to===next.to && uci(third)===uci(defense??move) && uci(fourth??move)===uci(option)
    && new Chess(option.after).attackers(option.to,color).some(s=>new Chess(option.after).get(s).type==='r')
    && new Chess(move.after).attackers(reply.from,color).includes(move.to))
    return fact('missed-rook-battery',`${move.san}로 나이트를 공격해도 ${chain(child,3)} 뒤에야 ${fourth.san}로 두 룩을 연결합니다. ${option.san}부터 두면 같은 ${counter.san} ${plan.san} ${defense.san} 뒤에 룩이 이미 연결돼 있어 한 수를 아낍니다.`,4,4,'mistake',true);
  return null;
}

// Sometimes the engine can play the same move after improving another
// piece first. Compare the consequences of that tempo, not only PV order.
export function alternateTiming(played,other) {
  const [move,reply,next,answer]=played,[option,counter,follow,replyToFollow,fifth]=other;
  if (!answer || !follow
    || [move,reply,next,answer,option,counter,follow].some(m=>m.promotion || m.san.endsWith('#')))return null;
  const fact=(kind,key,reason,end=3,alternativeEnd=3)=>({kind,key,reason,afterMoveEnd:end,alternativeEnd});
  const check=m=>m.san.endsWith('+');
  if(move.piece==='p' && !move.captured && next.from===move.to && !next.captured
    && next.to[1]===(move.color==='w'?'7':'2') && isPassedPawn(new Chess(next.after),next.to,next.color)) {
    if(answer.captured && check(answer) && option.from===answer.to && option.piece===answer.captured
      && ['n','b','r','q'].includes(answer.captured) && !option.captured && !counter.captured && !reply.captured
      && !new Chess(answer.after).moves({verbose:true}).some(m=>m.to===answer.to && m.captured===answer.piece)
      && new Chess(move.before).attackers(answer.to,answer.color).length) {
      return fact('passer-allows-checking-capture','mistake',
        `${reply.san} ${next.san}로 승격까지 한 칸을 남겨도 ${answer.san}로 ${subjectOfAttack({square:answer.to,type:answer.captured})} 잃고 체크를 받습니다. ${option.san}로 먼저 피하면 ${counter.san} 뒤 ${follow.san}로 이어갈 수 있습니다.`);
    }
    if(answer.piece==='r' && answer.to===move.to && uci(follow)===uci(move)
      && option.piece==='p' && !option.captured && !reply.captured
      && new Chess(option.after).attackers(counter.from,move.color).includes(option.to)) {
      return fact('rook-behind-passer','excellent',
        `${reply.san} ${next.san} 뒤에는 ${answer.san}로 룩이 통과 폰 바로 뒤에 붙습니다. ${option.san}로 ${subjectOfAttack({square:counter.from,type:counter.piece})} 공격해 ${counter.san}로 물러나게 한 뒤에도 ${follow.san}로 전진할 수 있습니다.`);
    }
  }
  if(uci(move)===uci(follow) && move.captured==='p' && !reply.captured && replyToFollow && fifth?.captured==='p'
    && check(option) && !option.captured && !counter.captured && !replyToFollow.captured && fifth.from===follow.to
    && !fifth.promotion && !check(move) && !next.captured && !answer.captured && !check(replyToFollow)) {
    return fact('check-before-taking-pawn','good',
      `${move.san}로 폰을 바로 잡으면 상대에게 ${reply.san}로 대응할 시간이 생깁니다. 먼저 ${option.san}로 체크하면 ${counter.san} ${follow.san} ${replyToFollow.san} ${fifth.san} 수순에서 폰을 두 개 잡습니다.`,3,5);
  }
  if (uci(move)===uci(follow) && move.captured==='p' && reply.captured===option.piece && reply.to===option.from
    && ['b','n','r'].includes(option.piece) && next.captured && next.from===move.to && !option.captured && !counter.captured) {
    return fact('trade-or-save-before-capture','excellent',
      `${reply.san}로 ${pieceNames[option.piece]}${option.piece==='n'?'를':'을'} 내줘도 ${next.san}로 ${subjectOfAttack({square:next.to,type:next.captured})} 잡습니다. ${option.san}로 먼저 피한 뒤 ${counter.san}에 ${follow.san}로 같은 폰을 잡는 방법도 있습니다.`);
  }
  if (move.piece==='k' && option.piece==='k' && !move.captured && !option.captured
    && check(reply) && check(counter) && uci(reply)===uci(counter) && reply.captured==='q'
    && next.captured===reply.piece && next.to===reply.to && uci(next)===uci(follow)) {
    return fact('king-cannot-save-queen','excellent',
      `왕을 ${move.to}로 옮기면 ${reply.san}로 퀸이 잡히지만 ${next.san}로 되잡습니다. ${option.san}로 피해도 ${counter.san} ${follow.san}로 같은 교환이 이어집니다.`);
  }
  if(rookPawnEnding(new Chess(move.before)) && move.piece==='k' && option.piece==='r'
    && !move.captured && !option.captured && !check(option) && uci(reply)===uci(counter) && !reply.captured
    && follow.piece==='k' && follow.captured==='p' && !next.captured
    && isPassedPawn(new Chess(move.before),follow.to,reply.color)
    && !new Chess(reply.after).moves({verbose:true}).some(m=>m.piece==='k' && m.to===follow.to)) {
    return fact('king-leaves-passer','excellent',
      `${move.san} ${reply.san} 뒤에는 왕으로 ${follow.to}의 통과 폰을 바로 잡을 수 없습니다. 룩부터 ${option.san}로 움직이면 같은 ${counter.san}에 ${follow.san}로 폰을 없앨 수 있습니다.`);
  }
  return null;
}

// A second search has found a setback. Explain it only when the branches
// identify the resource, and bind playback to the line used in the comparison.
export function candidateCounterplay(played,best,child,{gap,close}) {
  const [move,original]=played,[other,counter,later]=best;
  const [reply,next,take,escape]=child;
  if (!take || !later || !played[3] || [move,reply,next,take,other,counter,later].some(m=>m.promotion || m.san.endsWith('#')))return null;
  const agrees=n=>child.slice(0,n).every((m,i)=>played[i+1] && uci(m)===uci(played[i+1]));
  const checks=m=>m.san.endsWith('+');
  const recaptures=(a,b)=>a.captured && b.captured===a.piece && b.to===a.to;
  const fact=(kind,key,end,reason,alternativeEnd=3)=>({kind,key,reason,afterMoveEnd:end,alternativeEnd});
  const checksOnBoth=checks(original) && checks(reply) && !checks(counter);
  const [,,,,finish]=child;
  if (gap>=30 && agrees(3) && move.piece==='n' && other.piece==='n' && move.from===other.from
    && !checks(move) && !move.captured && checks(reply) && reply.piece==='q' && next.piece==='p'
    && take.captured==='p' && take.to===next.to
    && !other.captured && counter.captured==='n' && counter.to===other.to
    && ['n','b'].includes(counter.piece) && recaptures(counter,later)) {
    return fact('minor-trade-avoids-queen-check','mistake',3,
      `${move.san} 뒤에는 ${reply.san}로 체크를 받습니다. ${next.san}로 막으면 ${take.san}로 그 폰이 잡힙니다. ${other.san} ${counter.san} ${later.san} 뒤에는 나이트와 ${pieceNames[counter.piece]}${counter.piece==='n'?'를':'을'} 교환합니다.`);
  }
  if (gap>=30 && agrees(3) && move.piece==='q' && checks(move) && reply.piece==='p' && next.from===move.to
    && !next.captured && !reply.captured && take.captured && take.piece===take.captured
    && new Chess(reply.after).attackers(move.to,reply.color).includes(reply.to)
    && uci(later)===uci(move) && other.piece==='p' && counter.piece==='q'
    && best[4] && uci(best[3])===uci(reply) && uci(best[4])===uci(next)
    && best[5] && !best[5].captured && best[6]?.from===next.to && best[6].captured) {
    return fact('delay-queen-check','mistake',3,
      `상대가 ${reply.san}로 체크를 막고 퀸을 쫓습니다. ${next.san} 뒤에는 ${take.san}로 ${subjectOfAttack({square:take.to,type:take.captured})} 잡습니다. ${other.san} ${counter.san} 뒤에 체크하는 수순에서는 ${next.san} ${best[5].san} ${best[6].san}로 퀸이 반격합니다.`,7);
  }
  if (gap>=100 && checksOnBoth && original.to===reply.to && original.piece!==reply.piece
    && !reply.captured && !original.captured && move.piece==='n' && other.piece==='n'
    && move.from!==other.from && next.piece==='k' && played[2].piece==='k' && !move.captured
    && [original,reply].every(checker=>{
      const board=new Chess(other.after);
      const check=board.moves({verbose:true}).find(m=>uci(m)===uci(checker) && checks(m));
      return check && new Chess(checker.after).moves().length===1
        && new Chess(check.after).moves({verbose:true}).some(m=>m.from===other.to && m.to===checker.to && m.captured===checker.piece);
    })) {
    return fact('knight-covers-checking-square','mistake',2,
      `${move.san} 뒤 ${reply.san}로 체크를 받으면 ${next.san}만 가능합니다. ${other.san}로 다른 나이트를 움직이면 ${reply.to}에서 체크하는 ${pieceNames[reply.piece]}${reply.piece==='n'?'를':'을'} 나이트로 잡을 수 있습니다.`);
  }
  if (gap>=100 && agrees(1) && move.piece==='n' && other.from===move.from && checks(other) && !checks(move)
    && reply.captured==='p' && reply.piece==='b' && take.from===reply.to && take.captured==='r'
    && played[2].from===take.to && /[kq]/.test(later.flags) && counter.piece==='k') {
    return fact('knight-check-buys-castling','mistake',3,
      `${reply.san}로 폰을 잡은 비숍이 ${take.to}의 룩도 노립니다. ${next.san} 뒤에는 ${take.san}로 룩까지 잡습니다. 먼저 ${other.san}로 체크하면 ${counter.san} 뒤 ${later.san}로 캐슬링할 시간이 생깁니다.`);
  }
  if (gap>=100) {
    const hole=reply.piece==='q' && reply.captured==='r' && between(reply.from,reply.to,move.from)
      && !new Chess(other.after).moves({verbose:true}).some(m=>uci(m)===uci(reply));
    if (hole && other.from!==move.from && !move.captured && !checks(move) && !recaptures(reply,next)
      && !new Chess(reply.after).moves({verbose:true}).some(m=>m.captured==='q' && m.to===reply.to)) {
      return fact('opens-path-to-rook','mistake',2,
        `${move.san}로 ${move.from} 칸을 비우자 ${reply.from}의 퀸이 ${reply.san}로 룩을 잡을 수 있습니다. 퀸을 바로 되잡을 수도 없습니다. ${other.san}로 두면 ${move.from}의 ${pieceNames[move.piece]}${move.piece==='n'?'가':'이'} 여전히 길을 막습니다.`);
    }
    if(checksOnBoth && agrees(1) && reply.piece==='n' && next.piece==='k' && take.piece==='q'
      && take.captured==='r' && between(take.from,take.to,reply.from)
      && uci(played[3])===uci(take) && other.piece==='k' && !other.captured
      && !new Chess(other.after).moves({verbose:true}).some(m=>uci(m)===uci(reply) && checks(m))) {
      return fact('knight-check-uncovers-rook','mistake',3,
        `${reply.san}로 나이트가 체크하면서 ${take.from}의 퀸 앞을 비웁니다. 왕이 ${next.to}로 피하면 ${take.san}로 룩이 잡힙니다. 먼저 ${other.san}로 왕을 옮기면 같은 나이트 수가 체크가 되지 않습니다.`);
    }
    if (checksOnBoth && agrees(3) && checks(take) && escape?.piece==='k' && finish?.captured==='n'
      && reply.piece==='n' && next.piece==='k' && move.piece==='n' && move.captured==='p'
      && finish.piece==='q' && uci(later)===uci(move) && played[5] && uci(played[5])===uci(finish)) {
      return fact('two-checks-before-knight-capture','mistake',5,
        `${reply.san} ${next.san} ${take.san}로 연달아 체크를 받습니다. 왕이 ${escape.to}로 피하면 ${finish.san}로 ${finish.to}의 나이트가 잡힙니다. ${other.san} ${counter.san} 뒤에도 ${later.san}로 폰을 잡을 수 있었습니다.`);
    }
    if (checksOnBoth && agrees(3) && checks(take) && reply.captured==='r' && next.piece==='q'
      && recaptures(reply,next) && take.piece==='q' && escape?.piece==='k' && move.piece==='q'
      && finish && checks(finish) && finish.from===take.to && finish.captured && other.piece==='q') {
      return fact('queen-recapture-allows-checks','mistake',5,
        `${reply.san}에 ${next.san}로 되잡으면 ${take.san} ${escape.san} ${finish.san}로 체크가 이어지고 ${finish.to}의 ${pieceNames[finish.captured]}도 잡힙니다. ${other.san} 뒤에는 상대가 ${counter.san}로 이어가는 수순이 있습니다.`);
    }
    if (checks(move) && agrees(1) && move.piece==='b' && reply.piece==='p' && !reply.captured
      && take.from===reply.to && take.to===move.to && take.captured==='b' && played[2].from===move.to
      && other.piece==='k' && !checks(counter) && !checks(other)) {
      return fact('bishop-check-backfires','mistake',3,
        `상대는 ${reply.san}로 체크를 막고 비숍을 공격합니다. ${next.san}로 비숍을 남겨 두면 ${take.san}로 잡힙니다. ${other.san}로 왕부터 옮기면 비숍이 ${move.from}에 남습니다.`);
    }
    if (move.piece==='p' && !move.captured && reply.piece==='r' && reply.captured && take.from===reply.to
      && take.captured==='p' && take.to===move.to && other.piece==='p' && uci(counter)===uci(reply)
      && recaptures(counter,later) && !recaptures(reply,next) && !original.captured
      && new Chess(move.after).attackers(original.from,move.color).includes(move.to) && original.piece==='q') {
      return fact('rook-counterattack-before-queen-retreat','mistake',3,
        `퀸을 공격해도 상대는 ${reply.san}로 ${subjectOfAttack({square:reply.to,type:reply.captured})} 먼저 잡습니다. ${next.san} 뒤에는 같은 룩이 ${take.san}로 퀸을 공격하던 폰까지 잡습니다. ${other.san} ${counter.san} 뒤에는 ${later.san}로 룩을 되잡는 수순이 있습니다.`);
    }
    if (checksOnBoth && !move.captured && !checks(move) && next.piece==='k' && played[2].piece==='k'
      && other.piece==='k' && agrees(2) && other.to===next.to && !reply.captured) {
      return fact('king-loses-tempo','inaccuracy',3,
        `${reply.san}로 체크를 받으면 ${next.san}로 왕이 ${other.to}까지 이동합니다. 처음부터 ${other.san}로 두면 ${counter.san} 뒤 바로 ${later.san}로 이어갈 수 있습니다.`);
    }
    if (checksOnBoth && move.piece==='k' && other.piece==='k' && original.captured && uci(original)===uci(counter)
      && !move.captured && !other.captured && checks(take) && next.piece==='k' && escape?.piece==='k') {
      return fact('king-walk-into-checks','mistake',4,
        `${move.to}에서는 ${reply.san} ${next.san} ${take.san}로 연속 체크를 받습니다. ${other.san}로 피하면 ${counter.san}로 ${subjectOfAttack({square:counter.to,type:counter.captured})} 내줘도 체크가 아니어서 ${later.san}로 이어갈 수 있습니다.`);
    }
    if (checksOnBoth && agrees(2) && next.piece==='k' && other.piece==='k' && move.piece!=='k'
      && !reply.captured && checks(take) && !take.captured && !move.captured && escape?.piece==='k'
      && !checks(other)) {
      return fact('king-exposed-to-checks','inaccuracy',4,
        `${reply.san} ${next.san} ${take.san}로 체크가 이어지며 왕이 ${escape.to}까지 밀릴 수 있습니다. ${other.san} ${counter.san} ${later.san} 수순에서는 두 번의 체크를 피합니다.`);
    }
  }
  if (!close)return null;
  if (move.piece==='p' && !move.captured && agrees(1)) {
    if (reply.flags.includes('e') && other.piece!=='p' && !counter.flags.includes('e')) {
      return fact('allows-en-passant','inaccuracy',2,
        `${move.san}로 두 칸 전진하면 ${reply.san} 앙파상으로 ${move.to}의 폰이 잡힙니다. ${other.san}로 먼저 ${pieceNames[other.piece]}${other.piece==='n'?'를':'을'} 움직이면 이 기회는 생기지 않습니다.`);
    }
    if (reply.piece==='n' && checks(reply) && checks(take) && take.from===reply.to && next.piece==='k'
      && escape?.piece==='k' && !checks(counter) && agrees(3) && !reply.captured && !take.captured
      && new Chess(move.after).attackers(reply.from,move.color).includes(move.to)) {
      return fact('knight-escapes-with-checks','inaccuracy',4,
        `${move.san}로 ${reply.from}의 나이트를 쫓지만 ${reply.san} ${next.san} ${take.san}로 오히려 두 번 체크를 받습니다. ${other.san} ${counter.san} 뒤에는 체크를 받지 않고 ${later.san}로 이어갈 수 있습니다.`);
    }
  }
  if (move.piece==='b' && checks(move) && !move.captured && reply.piece==='p' && !reply.captured
    && agrees(1) && next.from===move.to && !next.captured && played[2].from===move.to
    && new Chess(reply.after).attackers(move.to,reply.color).includes(reply.to)
    && /[kq]/.test(later.flags) && !checks(next)) {
    return fact('development-check-loses-tempo','good',2,
      `상대는 ${reply.san} 한 수로 체크를 막고 ${move.to}의 비숍을 공격합니다. ${next.san}로 비숍을 다시 움직이면 한 수가 더 듭니다. ${other.san} ${counter.san} 뒤에는 바로 ${later.san}로 캐슬링할 수 있습니다.`);
  }
  if (move.captured==='p' && move.piece!=='p' && agrees(3) && recaptures(move,reply) && recaptures(reply,next)
    && take.captured==='p' && next.piece==='q' && take.piece==='q' && reply.piece===move.piece
    && !other.captured && !counter.captured && !later.captured && !checks(take)) {
    return fact('pawn-gain-returned','good',3,
      `${move.san}로 폰을 잡지만 ${reply.san} ${next.san}로 ${pieceNames[move.piece]}${move.piece==='n'?'를':'을'} 교환한 뒤 상대 퀸도 ${take.san}로 폰을 잡습니다. 결국 양쪽이 폰 하나씩을 내줍니다.`);
  }
  if (!checks(move) && !move.captured && agrees(2) && recaptures(reply,next) && next.from===move.to
    && ['n','b'].includes(reply.captured) && other.from===reply.to && other.piece===reply.captured && !other.captured) {
    return fact('permits-minor-exchange','good',2,
      `${move.san} 뒤 ${reply.san}에 ${next.san}로 되잡을 수 있지만 ${reply.to}의 ${pieceNames[other.piece]}${other.piece==='n'?'는':'은'} 사라집니다. ${other.san}로 먼저 비켜 두면 이 교환을 피합니다.`);
  }
  if (agrees(3) && !move.captured && !checks(move) && checks(reply) && reply.piece==='r' && next.piece==='q'
    && next.captured==='r' && next.to===reply.to && recaptures(next,take) && !best.slice(1,4).some(m=>m.captured==='q')) {
    return fact('rook-check-for-queen','good',3,
      `${reply.san}로 체크를 받습니다. ${next.san}로 룩을 잡으면 ${take.san}로 퀸이 잡힙니다. ${other.san} ${counter.san} ${later.san} 수순에서는 퀸을 남깁니다.`);
  }
  if (agrees(3) && move.piece==='n' && reply.piece==='n' && !reply.captured && !move.captured && !checks(move)
    && other.piece==='b' && other.to===reply.from && other.captured==='n' && next.from===other.from
    && next.captured==='b' && recaptures(next,take) && recaptures(other,counter)) {
    return fact('choosing-which-minor-to-trade','good',3,
      `${other.san}로 ${reply.from}의 나이트를 바로 잡을 수 있었습니다. ${move.san} 뒤에는 나이트가 ${reply.to}로 빠져나가고 ${next.san} ${take.san}로 비숍끼리 교환됩니다.`);
  }
  if (move.captured==='p' && move.piece==='r' && uci(later)===uci(move) && ['n','b'].includes(other.piece)
    && !other.captured && !counter.captured && next.from===other.from && uci(next)===uci(other)
    && reply.piece==='p' && reply.to===take.from && take.captured==='p' && !checks(move)) {
    return fact('development-before-pawn-grab','inaccuracy',3,
      `${other.san}로 먼저 전개해도 ${counter.san} 뒤에 ${later.san}로 같은 폰을 잡습니다. 먼저 잡으면 ${reply.san} ${next.san} ${take.san}로 상대가 ${take.to}의 폰을 가져갑니다.`);
  }
  return null;
}

function rookPawnEnding(board) {
  const men=pieces(board);
  return ['w','b'].every(color=>men.filter(piece=>piece.type==='r' && piece.color===color).length===1)
    && men.every(piece=>['k','r','p'].includes(piece.type));
}

function activeRook(move,before,after,alternative) {
  if (move.piece!=='r' || !rookPawnEnding(before)) return null;
  const ownPawns=pieces(after).filter(piece=>piece.type==='p' && piece.color===move.color);
  const pressure=attackedBy(after,move.to,opponent(move.color)).find(target=>target.type==='p' &&
    !before.attackers(target.square,move.color).includes(move.from));
  if (!pressure) return null;
  const outside=ownPawns.find(pawn=>ownPawns.some(other=>Math.abs(file(other.square)-file(pawn.square))>=3)
    && ownPawns.every(other=>other===pawn || Math.abs(file(other.square)-file(pawn.square))>=3)
    && after.attackers(pawn.square,move.color).includes(move.to));
  if (!outside) return null;
  const [otherMove,threat,defense]=alternative;
  const other=new Chess(otherMove.after);
  if (other.get(pressure.square)?.color!==pressure.color || (other.attackers(pressure.square,move.color).length
    && other.attackers(outside.square,move.color).length)) return null;
  const forcedBack=threat?.piece==='r' && defense?.piece==='r'
    && new Chess(threat.after).attackers(outside.square,threat.color).includes(threat.to)
    && new Chess(defense.after).attackers(outside.square,move.color).includes(defense.to)
    && !new Chess(defense.after).attackers(pressure.square,move.color).includes(defense.to);
  if (forcedBack) return {kind:'active-rook-saves-tempo',alternativeEnd:3,
    reason:`${move.to}의 룩은 ${outside.square} 폰을 지키면서 ${pressure.square} 폰도 공격합니다. 대안 수순에서는 ${threat.san} 뒤 ${defense.san}로 다시 폰을 지키는 데 한 수를 씁니다.`};
  return {kind:'active-rook',
    reason:`${move.to}의 룩이 ${outside.square} 폰을 지키면서 상대 ${pressure.square} 폰을 공격합니다.`};
}

function defendsAdvancedPawn(move,before,after,played,alternative) {
  const [,capture]=alternative;
  if (move.piece!=='r' || move.captured || capture?.captured!=='p' || !rookPawnEnding(before)) return null;
  const square=capture.to,rank=Number(square[1]);
  if ((move.color==='w'?rank<6:rank>3) || !isPassedPawn(before,square,move.color)
    || !after.attackers(square,move.color).includes(move.to)
    || before.attackers(square,move.color).includes(move.from)) return null;
  const wait=played.slice(1,4);
  if (wait.length<2 || wait[0].captured==='p' && wait[0].to===square
    || !new Chess(wait[1].after).get(square)) return null;
  return {kind:'holds-advanced-pawn',end:2,
    reason:`${move.san}로 ${square} 통과폰을 룩으로 지켜 상대가 바로 잡지 못하게 합니다. 대안 수순에서는 상대가 ${capture.san}로 먼저 이 폰을 잡습니다.`};
}

export function defendsPasserAgainstRook(move,played,alternative) {
  const [,blockade]=played, [,pressure]=alternative;
  if (move.piece!=='r' || move.captured || blockade?.piece!=='r' || blockade.captured
    || pressure?.piece!=='r' || pressure.captured) return null;
  const before=new Chess(move.before),after=new Chess(move.after),other=new Chess(pressure.after);
  if (!rookPawnEnding(before)) return null;
  const direction=move.color==='w'?1:-1;
  const square=blockade.to[0]+(Number(blockade.to[1])-direction);
  if (!isPassedPawn(before,square,move.color) || (move.color==='w'?Number(square[1])<6:Number(square[1])>3)
    || !after.attackers(square,move.color).includes(move.to) || before.attackers(square,move.color).includes(move.from)
    || !other.attackers(square,pressure.color).includes(pressure.to)
    || other.attackers(square,move.color).includes(alternative[0].to)) return null;
  return {kind:'rook-defends-advanced-pawn',end:1,alternativeEnd:2,
    reason:`${move.san}로 ${square} 통과폰을 받칩니다. 상대는 ${blockade.san}로 폰의 전진을 막습니다. 대안 수순에서는 ${pressure.san}로 그 폰을 옆에서 공격할 수 있습니다.`};
}

function blocksPasserForKing(move,played,alternative) {
  if (move.piece!=='r' || move.captured) return null;
  const before=new Chess(move.before),enemy=opponent(move.color),direction=enemy==='w'?1:-1;
  const square=move.to[0]+(Number(move.to[1])-direction);
  if (!rookPawnEnding(before) || !isPassedPawn(before,square,enemy)
    || alternative[0].piece==='r' && alternative[0].to===move.to) return null;
  const index=played.findIndex((step,i)=>i>=2 && i<8 && step.piece==='k' && step.color===move.color
    && step.captured==='p' && step.to===square);
  if (index<2 || !played.slice(1,index).every(step=>step.from!==move.to && step.to!==move.to && step.from!==square)) return null;
  const end=Math.min(index,alternative.length-1);
  if (end<2 || new Chess(alternative[end].after).get(square)?.color!==enemy) return null;
  return {kind:'rook-blocks-pawn-for-king',end:index,alternativeEnd:end+1,
    reason:`${move.san}로 ${square} 통과폰의 전진을 막습니다. 룩이 길을 막는 동안 왕이 접근해 ${played[index].san}로 폰을 잡습니다. 대안 수순에서는 같은 시점에도 그 폰이 남습니다.`};
}

function createsOutsidePasser(played,alternative) {
  const [rook,take,retake]=played;
  if (rook.piece!=='r' || rook.captured || take?.piece!=='r' || take.captured!=='p'
    || retake?.from!==rook.to || retake.captured!=='p' || rook.to[1]!==retake.to[1]
    || Math.abs(file(take.to)-file(retake.to))<2) return null;
  const before=new Chess(rook.before),after=new Chess(retake.after);
  if (!rookPawnEnding(before)) return null;
  const passer=pieces(after).find(piece=>piece.type==='p' && piece.color===rook.color
    && piece.square[0]===retake.to[0] && !isPassedPawn(before,piece.square,rook.color)
    && isPassedPawn(after,piece.square,rook.color));
  if (!passer || pieces(after).some(piece=>piece.type==='p' && piece.color!==rook.color
    && Math.abs(file(piece.square)-file(passer.square))<3)) return null;
  const alternativeEnd=Math.min(WINDOW,alternative.length);
  if (alternativeEnd<3) return null;
  const blocker=new Chess(alternative[alternativeEnd-1].after).get(retake.to);
  if (blocker?.type!=='p' || blocker.color===rook.color) return null;
  const advance=played.slice(3,WINDOW).findIndex(step=>step.from===passer.square && step.color===rook.color && step.piece==='p');
  return {kind:'creates-outside-passer',end:advance<0?2:advance+3,alternativeEnd,
    reason:`${take.san}로 폰을 내줘도 ${retake.san}로 맞교환하면 ${passer.square} 폰이 통과폰이 됩니다. 상대 룩은 이 폰의 전진을 막아야 합니다.`};
}

function checkingCapture(move,played) {
  const [take,recapture,follow]=played;
  if (!take?.san.endsWith('+') || !['b','n'].includes(take.captured) || recapture?.piece!=='p'
    || recapture.to!==move.to || !follow) return null;
  const after=new Chess(follow.after);
  if (!after.attackers(recapture.to,move.color).includes(follow.to))return null;
  return {kind:'capture-with-check',end:2,
    reason:`체크하면서 ${move.to}에서 기물을 잡습니다. 상대가 폰으로 되잡으면 ${follow.san}로 그 폰을 압박할 수 있습니다.`};
}

function pawnCapturesAfterAttack(move,before,after,played,alternative) {
  const [,reply,capture,recapture]=played;
  if (move.piece!=='p' || move.captured || !reply || capture?.from!==move.to || capture.piece!=='p'
    || !['n','b','r','q'].includes(capture.captured) || recapture?.to!==capture.to || recapture.captured!=='p'
    || !after.attackers(capture.to,move.color).includes(move.to)
    || before.attackers(capture.to,move.color).includes(move.from)) return null;
  const other=new Chess(alternative[0].after);
  const otherTarget=other.get(capture.to);
  if (otherTarget?.type!==capture.captured || otherTarget.color===move.color
    || other.attackers(capture.to,move.color).includes(alternative[0].to)) return null;
  return {kind:'pawn-attack-before-exchange',end:3,alternativeEnd:Math.min(4,alternative.length),
    reason:`${move.san}로 ${targetText({square:capture.to,type:capture.captured})}에 공격을 가합니다. 상대가 ${reply.san}로 다른 곳에 응수하면 ${capture.san}로 기물을 잡을 수 있습니다. ${recapture.san}로 되잡아도 폰과 기물을 교환하는 이득이 남습니다.`};
}

function kingEnablesPawnCapture(move,played,alternative) {
  if (move.piece!=='k' || alternative[0].piece!=='k' || move.captured) return null;
  const [,push,check]=played;
  const [,otherPush]=alternative;
  if (push?.piece!=='p' || push.captured || !otherPush || uci(push)!==uci(otherPush)
    || !isPassedPawn(new Chess(push.before),push.from,push.color) || (push.color==='b'?Number(push.to[1])>3:Number(push.to[1])<6)
    || check?.piece!=='q' || !check.san.endsWith('+')) return null;
  const index=played.findIndex((step,i)=>i>2 && i<8 && step.color===move.color && step.piece==='q'
    && step.captured==='p' && step.to===push.to
    && !played.slice(2,i).some(intermediate=>intermediate.from===push.to || intermediate.to===push.to));
  if (index<3 || alternative.length<=index
    || alternative.slice(2,index+1).some(step=>step.from===push.to || step.to===push.to)) return null;
  const surviving=new Chess(alternative[index].after).get(push.to);
  if (surviving?.type!=='p' || surviving.color!==push.color) return null;
  return {kind:'checks-and-stops-passed-pawn',end:index,alternativeEnd:index+1,
    reason:`${move.san} 뒤 상대가 ${push.san}로 통과폰을 밀면 ${check.san}로 체크하고 ${played[index].san}로 폰을 잡을 수 있습니다. ${alternative[0].san} 수순에서는 같은 시점에도 그 폰이 남습니다.`};
}

function exchangesBeforeRookMove(move,played,alternative) {
  const [,retake,rook]=played;
  const [,development]=alternative;
  if (!['n','b'].includes(move.piece) || !['n','b'].includes(move.captured) || retake?.to!==move.to
    || retake.captured!==move.piece || rook?.piece!=='r' || uci(rook)!==uci(alternative[0])
    || development?.from!==move.to || development.piece!==move.captured || development.captured) return null;
  const loss=alternative.slice(2,6).find(step=>step.color!==move.color && step.captured==='p'
    && new Chess(development.after).attackers(step.to,step.color).includes(development.to));
  if (!loss) return null;
  const end=Math.min(played.length-1,alternative.indexOf(loss));
  if (played.slice(0,end+1).some(step=>step.from===loss.to || step.to===loss.to)) return null;
  const snapshot=played[end];
  const saved=new Chess(snapshot.after).get(loss.to);
  if (saved?.type!=='p' || saved.color!==move.color) return null;
  return {kind:'trades-then-activates-rook',end:2,alternativeEnd:alternative.indexOf(loss)+1,
    reason:`${move.san}로 상대 ${pieceNames[move.captured]}부터 교환하고 ${rook.san}로 룩을 활성화합니다. 먼저 룩을 움직이면 상대가 ${development.san}로 ${loss.to} 폰을 노리고 ${loss.san}로 잡습니다.`};
}

function bishopClearsRookDefense(move,played,alternative) {
  const home=move.color==='w'?'1':'8';
  const [,opponentMove,rook]=played;
  if (move.piece!=='b' || move.captured || move.from[1]!==home || rook?.piece!=='r'
    || rook.captured || rook.from[1]!==home || rook.to[1]!==home || !between(rook.from,rook.to,move.from)
    || alternative.length<3 || !alternative[1].san.endsWith('+')) return null;
  const board=new Chess(rook.after),other=new Chess(alternative[2].after),initial=new Chess(move.before);
  const saved=pieces(board).find(piece=>piece.color===move.color && ['n','b','r','q'].includes(piece.type)
    && board.attackers(piece.square,move.color).includes(rook.to)
    && board.isAttacked(piece.square,opponent(move.color)) && initial.get(piece.square)?.type===piece.type
    && initial.isAttacked(piece.square,opponent(move.color)) && other.get(rook.to)?.type!=='r'
    && other.get(piece.square)?.type===piece.type);
  if (!saved) return null;
  return {kind:'clears-rook-to-defend',end:2,alternativeEnd:3,
    reason:`${move.san}로 ${move.from}을 비워 ${opponentMove.san} 뒤 ${rook.san}로 ${targetText(saved)}${saved.type==='n'?'를':'을'} 지킬 수 있습니다. 대안 수순에서는 ${alternative[1].san} 체크에 먼저 대응해야 합니다.`};
}

function queenFreesRookAndDefends(move,before,after,played,alternative) {
  const [other]=alternative;
  const [,capture,recapture]=played;
  if (move.piece!=='q' || move.captured || move.san.endsWith('+') || move.to[0]===move.from[0]
    || other.piece!=='q' || other.from!==move.from || other.to[0]!==move.from[0]
    || capture?.piece!=='r' || !['n','b'].includes(capture.captured)
    || recapture?.piece!=='q' || recapture.from!==move.to || recapture.to!==capture.to
    || recapture.captured!=='r' || before.attackers(capture.to,move.color).includes(move.from)) return null;
  const rook=pieces(before).find(piece=>piece.type==='r' && piece.color===move.color
    && piece.square[0]===other.to[0] && between(piece.square,other.to,move.from)
    && after.attackers(other.to,move.color).includes(piece.square));
  if (!rook || pieces(after).some(piece=>piece.type==='p' && piece.square[0]===rook.square[0])) return null;
  return {kind:'queen-frees-rook-and-defends',end:2,
    reason:`${move.san}로 ${rook.square[0]}파일에 있는 룩의 길을 열면서 ${targetText({square:capture.to,type:capture.captured})}${capture.captured==='n'?'를':'을'} 지킵니다. 상대가 ${capture.san}로 잡으면 ${recapture.san}로 되잡을 수 있습니다. ${other.san} 뒤에는 퀸이 룩의 길에 남습니다.`};
}

function bishopPawnEntry(move,before,after,played,alternative) {
  const [,reply,capture]=played;
  if (move.piece!=='b' || move.captured || capture?.from!==move.to || capture.captured!=='p'
    || capture.piece!=='b' || !after.attackers(capture.to,move.color).includes(move.to)
    || before.attackers(capture.to,move.color).includes(move.from)) return null;
  const enemy=opponent(move.color),king=pieces(after).find(piece=>piece.type==='k' && piece.color===enemy);
  if (Math.abs(file(king.square)-file(capture.to))>2 || Math.abs(Number(king.square[1])-Number(capture.to[1]))>2
    || reply.piece==='k' || alternative[0].piece==='b') return null;
  const entry=played.slice(3,WINDOW).find(step=>{
    if (step.color!==move.color || step.piece!=='n') return false;
    return attackedBy(new Chess(step.after),step.to,enemy).some(piece=>piece.type==='p' && Math.abs(file(piece.square)-file(king.square))<=1);
  });
  if (!entry) return null;
  return {kind:'bishop-opens-king-flank',end:played.indexOf(entry),
    reason:`${move.san}로 비숍을 전개해 왕 주변의 ${capture.to} 폰을 노립니다. ${capture.san}로 폰을 잡은 뒤 ${entry.san}로 나이트도 왕 쪽 공격에 가담할 수 있습니다.`};
}

function pawnShieldBreak(move,played) {
  const [,reply,check]=played;
  if (move.piece!=='p' || move.captured || reply?.piece!=='p' || reply.to!==move.to
    || reply.captured!=='p' || !check?.san.endsWith('+'))return null;
  const after=new Chess(check.after),king=pieces(after).find(piece=>piece.color===reply.color&&piece.type==='k');
  if(!king || !between(check.to,king.square,reply.from) || !after.attackers(king.square,move.color).includes(check.to))return null;
  return {kind:'opens-checking-line',end:2,
    reason:`${move.san}로 상대 폰을 끌어냅니다. ${reply.san} 뒤에 ${reply.from}이 비면서 ${check.san}로 체크할 길이 열립니다.`};
}

function interposition(move,before,after,played,alternative) {
  if (!before.isCheck() || move.piece==='k' || move.captured) return null;
  const king=pieces(before).find(piece=>piece.type==='k' && piece.color===move.color);
  const checker=before.attackers(king.square,opponent(move.color)).find(square=>between(square,king.square,move.to));
  if (!checker) return null;
  const counterattack=after.attackers(checker,move.color).includes(move.to);
  const [other,reply]=alternative;
  const otherCounterattacks=new Chess(other.after).attackers(checker,move.color).includes(other.to);
  const saved=other.piece==='k' && reply?.to===move.from && reply.captured===move.piece
    && !played[1].captured && played[1].piece!==reply.piece
    && before.attackers(move.from,opponent(move.color)).includes(reply.from);
  if (!saved && (!counterattack || otherCounterattacks)) return null;
  const alternativeEffect=saved?` ${other.san}로 왕이 피하는 수순에서는 ${reply.san}로 ${move.from}의 기물이 잡힙니다.`:'';
  return {kind:'interposes-on-check',end:1,
    reason:`${move.to}에 기물을 놓아 ${checker}에서 들어오는 체크를 막습니다.`
      +(counterattack?` 체크한 ${checker}의 ${pieceNames[before.get(checker).type]}도 공격합니다.`:'')+alternativeEffect};
}

// Compare the *same* continuation on both boards. Replaying UCI coordinates
// lets the board recompute check, pins and captures after a different move.
function tryLine(fen,sequence) {
  const board=new Chess(fen);
  try {
    return sequence.map(step=>board.move(typeof step==='string'?step:uci(step)));
  } catch { return null; }
}

// Two common ways to win a piece with check. Only describe the concrete
// continuation, not a forced loss against every possible defence.
export function checkingTactic(played,alternative) {
  const [move,check,reply,capture,answer,retake]=played;
  if(!check?.san.endsWith('+') || !capture || move.captured || move.promotion)return null;
  if(capture.captured===move.piece && capture.to===move.to && ['r','q'].includes(move.piece)
    && ['b','r','q'].includes(capture.piece) && between(capture.from,capture.to,check.from)
    && reply.from!==move.to && new Chess(check.after).attackers(move.to,check.color).includes(capture.from)
    && !new Chess(move.after).attackers(move.to,check.color).includes(capture.from)
    && alternative[0].to!==move.to) {
    return {kind:'check-opens-attack',end:3,
      reason:`${check.san}로 체크하면서 ${check.from} 칸이 비어 ${capture.from}의 ${pieceNames[capture.piece]}이 ${move.to}의 ${pieceNames[move.piece]}을 겨냥합니다. ${reply.san}로 체크를 벗어나면 ${capture.san}로 ${pieceNames[move.piece]}을 잃습니다.`};
  }
  if(capture.piece==='p' && !capture.captured && capture.san.endsWith('+') && reply.piece==='k'
    && answer?.from===move.to && answer.piece===move.piece && answer.to===capture.to && answer.captured==='p'
    && retake?.captured===move.piece && retake.to===capture.to && ['b','n','r','q'].includes(move.piece)
    && new Chess(capture.after).attackers(move.to,capture.color).includes(capture.to)
    && new Chess(capture.after).attackers(reply.to,capture.color).includes(capture.to)
    && alternative[0].to!==move.to) {
    return {kind:'pawn-check-fork',end:5,
      reason:`${check.san}에 왕이 ${reply.to}로 피하면 ${capture.san}로 상대 폰이 왕과 ${move.to}의 ${pieceNames[move.piece]}${move.piece==='n'?'를':'을'} 동시에 공격하는 포크를 겁니다. ${answer.san}로 폰을 잡아도 ${retake.san}로 되잡힙니다.`};
  }
  return null;
}

function defendingKing(move,before,after,played,other) {
  if (move.piece!=='k' || move.captured) return null;
  const [option,jump,reply,check,take,retake]=other;
  if (option.piece==='k' && jump?.piece==='n' && check?.piece==='n' && check.from===jump.to
    && check.san.endsWith('+') && take?.captured==='n' && take.to===check.to
    && ['r','q'].includes(take.piece) && retake?.captured===take.piece && retake.to===take.to) {
    const steps=tryLine(move.after,[jump,reply,check]);
    if (steps && !new Chess(steps[2].after).isCheck()) {
      return {kind:'sidesteps-knight-check',end:1,alternativeEnd:6,
        reason:`${option.san} 뒤에는 ${jump.san}부터 ${check.san}까지 나이트가 체크로 들어옵니다. ${take.san} ${retake.san}로 이어지면 나이트와 ${pieceNames[take.piece]}을 교환하게 됩니다. 왕을 ${move.to}로 피하면 같은 자리에서 나이트가 체크할 수 없습니다.`};
    }
  }
  if (before.isCheck() || option.piece!=='p' || option.captured || Math.abs(file(option.from)-file(move.from))>1
    || played[2]?.piece!=='r' || !played[2].captured || played[3]?.captured!=='r') return null;
  // Test the immediate threat with the opponent to move, clearing en passant.
  const fields=move.before.split(' ');
  fields[1]=opponent(move.color);
  fields[3]='-';
  const threat=new Chess(fields.join(' ')).moves({verbose:true}).find(m=>m.piece==='q' && m.san.endsWith('#'));
  if (!threat) return null;
  const checkAfter=tryLine(move.after,[threat])?.[0];
  const kingEscape=checkAfter && new Chess(checkAfter.after).moves({verbose:true}).find(m=>m.piece==='k');
  if (!kingEscape || new Chess(option.after).moves().some(san=>san.endsWith('#'))) return null;
  const [,,capture,recover]=played;
  return {kind:'escapes-mate-threat',end:3,alternativeEnd:Math.min(5,other.length),
    reason:`${move.san}로 ${threat.san} 위협을 피합니다. 이제 퀸이 ${threat.to}로 와도 ${kingEscape.san}로 피할 수 있습니다. 예상 수순에서는 ${capture.san}로 ${subjectOfAttack({square:capture.to,type:capture.captured})} 잡고 ${recover.san}로 룩을 내줍니다.`};
}

function preservesRookAttack(move,played,other) {
  const [alternative]=other;
  if (move.piece!=='r' || alternative.piece!=='r' || move.to!==alternative.to || move.from===alternative.from
    || move.captured || played.length<5 || !other[1] || uci(played[1])!==uci(other[1])) return null;
  const spare=alternative.from;
  for (let i=2;i<Math.min(played.length,7);i+=2) {
    const step=played[i];
    if (step.piece==='r' || !step.captured) continue;
    const after=new Chess(step.after);
    if (after.get(spare)?.type!=='r' || after.get(spare).color!==move.color) continue;
    const target=attackedBy(after,spare,opponent(move.color)).find(piece=>['n','b','r','q'].includes(piece.type)
      && between(spare,piece.square,step.from) && !new Chess(step.before).attackers(piece.square,move.color).includes(spare));
    if (!target) continue;
    const otherSteps=tryLine(alternative.after,played.slice(1,i+1));
    if (!otherSteps || new Chess(otherSteps.at(-1).after).attackers(target.square,move.color).length) continue;
    return {kind:'preserves-rook-attack',end:i,alternativeEnd:Math.min(other.length,4),
      reason:`${move.from}의 룩을 움직여 ${spare}의 룩을 남깁니다. ${step.san}로 ${step.from} 칸이 비면 이 룩이 ${subjectOfAttack(target)} 공격합니다. ${alternative.san}로는 같은 공격이 생기지 않습니다.`};
  }
  return null;
}

// Compare the order of two actions. Only credit a tempo if the opposing
// pawn would actually have advanced, or the next capture attacks the queen.
function racingTempi(move,played,other) {
  const [,reply,follow]=played;
  if (!follow || move.captured || other[2]?.to!==move.to || other[2].piece!==move.piece) return null;
  if (move.piece==='p' && Math.abs(Number(move.from[1])-Number(move.to[1]))===2
    && reply.piece==='p' && follow.piece==='p' && !reply.captured && !follow.captured
    && follow.to[0]===reply.to[0] && other[3]?.from===reply.to && other[3].to===follow.to
    && other[2].from===move.from && !other[3].captured && uci(other[1])===uci(reply)) {
    const position=new Chess(follow.after);
    const king=pieces(position).find(p=>p.type==='k' && p.color===move.color);
    const next=move.to[0]+(Number(move.to[1])+(move.color==='w'?1:-1));
    const advance=tryLine(reply.after,[move.to+next])?.[0];
    const target=advance && attackedBy(new Chess(advance.after),next,reply.color).find(p=>['n','b'].includes(p.type));
    if (target && Math.abs(file(king.square)-file(reply.to))<=1) {
      return {kind:'break-before-blockade',end:2,alternativeEnd:4,
        reason:`${move.san} 뒤 상대가 ${reply.san}로 밀면 ${advance.san}로 ${subjectOfAttack(target)} 공격하거나 ${follow.san}로 길을 막을 수 있습니다. ${other[0].san}부터 두면 상대가 ${follow.to} 칸을 먼저 차지합니다.`};
    }
  }
  if (move.piece!=='q' || other[0].piece!=='q' || follow.piece!=='n' || follow.captured!=='p'
    || other[2].from!==other[0].to || reply.piece!=='p' || other[1].piece!=='q' || played[3]?.from!==other[1].from) return null;
  const ready=new Chess(move.after);
  if (!ready.attackers(follow.to,move.color).includes(move.to)
    || !ready.attackers(follow.from,move.color).includes(move.to)
    || !new Chess(follow.after).attackers(played[3].from,move.color).includes(follow.to)
    || !new Chess(other[1].after).attackers(follow.from,reply.color).includes(other[1].to)) return null;
  return {kind:'supports-knight-with-tempo',end:3,alternativeEnd:3,
    reason:`${move.san}로 ${follow.from} 나이트를 지키며 ${follow.to} 폰을 겨냥합니다. ${reply.san} 뒤 ${follow.san}로 폰을 잡으며 퀸을 공격합니다. ${other[0].san}부터 두면 ${other[1].san}로 나이트가 먼저 공격받습니다.`};
}

function advancesBesideRook(move,played,other) {
  const [,reply]=played;
  if (move.piece!=='p' || move.captured || reply.piece!=='p' || reply.captured || other[0].piece!=='r'
    || (move.color==='w'?Number(move.to[1]):9-Number(move.to[1]))!==6) return null;
  const after=new Chess(move.after),rook=other[0].from;
  if (!after.attackers(reply.from,move.color).includes(move.to) || !after.attackers(reply.from,move.color).includes(rook)
    || !new Chess(move.before).attackers(reply.from,move.color).includes(rook)) return null;
  const capture=new Chess(reply.after).moves({verbose:true}).find(step=>step.from===rook
    && step.captured==='p' && step.san.endsWith('+') && between(rook,step.to,reply.from));
  if (!capture) return null;
  return {kind:'pawn-clears-rook-check',end:1,alternativeEnd:Math.min(4,other.length),
    reason:`룩을 옮기지 않고 ${move.san}로 ${reply.from} 폰에 공격을 더합니다. ${reply.san}로 폰이 피하면 ${rook}의 룩이 ${capture.san}로 체크할 길도 열립니다.`};
}

function bishopThreat(move,before,after,played,other) {
  if (move.piece!=='b' || move.captured || move.san.endsWith('+') || other[0].piece==='b'
    || !before.attackers(move.from,opponent(move.color)).length) return null;
  const [,,follow]=played;
  const king=pieces(after).find(p=>p.color!==move.color && p.type==='k');
  if (!king || !after.attackers(move.to,move.color).length) return null;
  const relocated=played[1].piece==='k' && played[1].from===king.square;
  if (!relocated && !(follow?.from===move.to && follow.san.endsWith('+'))) return null;
  const fields=move.after.split(' ');
  fields[1]=move.color;
  fields[3]='-';
  const check=new Chess(fields.join(' ')).moves({verbose:true}).find(step=>
    step.from===move.to && !step.captured && step.san.endsWith('+') && (relocated || step.to===follow.to)
      && !new Chess(step.after).isAttacked(step.to,opponent(move.color)));
  if (!check || !other.slice(2,5).some(step=>uci(step)===uci(move))) return null;
  const effect=relocated?`예상 수순에서는 상대 왕이 ${played[1].to}로 먼저 피합니다.`
    :`${played[1].san} 뒤에는 실제로 ${follow.san}가 이어집니다.`;
  return {kind:'bishop-check-tempo',end:relocated?1:2,alternativeEnd:other.findIndex(step=>uci(step)===uci(move))+1,
    reason:`${move.from}에서 공격받던 비숍을 ${move.to}로 옮겨 ${check.san} 체크를 준비합니다. ${effect} ${other[0].san} 수순에서는 한 차례 늦게 비숍을 옮깁니다.`};
}

export function queenBlockWithKing(move,played,other) {
  const [alternative,capture,retake]=other;
  if (move.piece!=='q' || move.captured || alternative?.piece!=='q' || alternative.captured
    || move.from!==alternative.from || capture?.captured!=='q' || capture.piece!=='q'
    || capture.to!==alternative.to || !capture.san.endsWith('+') || retake?.piece!=='p'
    || retake.captured!=='q' || retake.to!==alternative.to || played[1]?.from!==capture.from
    || played[1].captured || played[1].san.endsWith('+')) return null;
  const before=new Chess(move.before),after=new Chess(move.after);
  const king=pieces(before).find(p=>p.color===move.color && p.type==='k');
  if (!before.isCheck() || !before.attackers(king.square,opponent(move.color)).includes(capture.from)
    || !after.attackers(capture.from,move.color).includes(move.to)
    || tryLine(alternative.after,[capture,king.square+capture.to])) return null;
  const traded=tryLine(move.after,[capture.from+move.to,king.square+move.to]);
  if (!traded || traded[1].captured!=='q') return null;
  return {kind:'queen-block-king-recapture',end:1,alternativeEnd:3,
    reason:`${move.san}로 체크를 막고 ${capture.from}의 퀸을 공격합니다. ${traded[0].san}에는 왕으로 되잡을 수 있습니다. ${alternative.san} ${capture.san} 뒤에는 왕이 닿지 않아 폰으로 되잡습니다(${retake.san}).`};
}

// The same pawn break both gains time on the queen and clears a diagonal
// to the rook's checking square. Verify the two replies on their own boards.
function pawnChasesQueen(move,played,best) {
  const [push]=best;
  const [,,,attack,retreat]=played;
  if (move.piece!=='q' || push.piece!=='p' || push.captured || attack?.piece!=='p' || attack.captured
    || retreat?.from!==move.to || !new Chess(attack.after).attackers(move.to,attack.color).includes(attack.to)) return null;
  const alternate=tryLine(push.after,played.slice(1,4));
  if (!alternate) return null;
  const take=tryLine(alternate.at(-1).after,[push.to+attack.to])?.[0];
  if (take?.captured!=='p') return null;
  const checks=new Chess(move.after).moves({verbose:true}).filter(step=>step.piece==='r' && step.san.endsWith('+'));
  for (const check of checks) {
    if (!between(move.from,check.to,push.from)) continue;
    const counter=tryLine(push.after,[check,move.from+check.to])?.[1];
    if (counter?.captured!=='r') continue;
    return {kind:'allows-pawn-tempo',afterMoveEnd:4,alternativeEnd:Math.min(4,best.length),
      reason:`${attack.san}로 퀸을 공격받아 ${retreat.san}로 다시 움직입니다. 먼저 ${push.san}를 두면 폰이 ${attack.to} 칸을 지키고 퀸의 대각선이 열려, ${check.san}에도 ${counter.san}로 룩을 잡을 수 있습니다.`};
  }
  return null;
}

function letsKingEscape(move,played,best) {
  const [cover]=best,[,king,,next]=played;
  if (move.piece!=='p' || cover.piece!=='q' || cover.captured || king?.piece!=='k' || king.captured
    || next?.from!==king.to || !new Chess(cover.after).attackers(king.to,cover.color).includes(cover.to)
    || new Chess(move.before).isAttacked(king.to,move.color)) return null;
  const check=best.slice(2,5).find(step=>step.color===move.color && step.piece==='r' && step.san.endsWith('+'));
  if (!check || new Chess(move.after).attackers(king.to,move.color).length
    || new Chess(check.before).get(king.from)?.type!=='k' || played.slice(1,4).some(s=>s.color===move.color && s.san.endsWith('+'))) return null;
  return {kind:'leaves-king-escape',afterMoveEnd:3,alternativeEnd:best.indexOf(check)+1,
    reason:`폰을 미는 사이 상대 왕이 ${king.to} 칸을 거쳐 ${next.to}까지 빠져나갑니다. ${cover.san}로 ${king.to} 칸을 막으면 이 퇴로가 사라지고, 예상 수순에서 ${check.san}로 룩이 체크합니다.`};
}

function castlingIntoRook(move,played,best) {
  const [,rook,king]=played,[trade,capture]=best;
  if (!move.san.startsWith('O-O') || rook?.piece!=='r' || rook.captured || !rook.san.endsWith('+')
    || king?.from!==move.to || trade.piece!=='q' || trade.captured!=='q' || capture?.captured!=='q'
    || rook.to[0]!==move.to[0] || !new Chess(rook.after).attackers(move.to,rook.color).includes(rook.to)) return null;
  return {kind:'castles-onto-open-file',afterMoveEnd:2,alternativeEnd:2,
    reason:`캐슬링한 왕이 열린 ${move.to[0]}파일에서 ${rook.san} 체크를 받아 ${king.to}로 다시 피합니다. ${trade.san} ${capture.san}로 먼저 퀸을 교환하면 왕을 그 파일에 놓지 않아도 됩니다.`};
}

function pawnRecaptureFile(move,played,best) {
  const [push]=best;
  if (move.piece!=='r' || move.captured || push.piece!=='p' || push.captured
    || !['a','h'].includes(push.to[0]) || played.length<5) return null;
  const retake=played.slice(3,8).find(step=>step.color===move.color && step.piece==='p'
    && ['n','b'].includes(step.captured) && step.from[0]!==push.to[0]
    && Math.abs(file(push.to)-file(step.to))===1);
  if (!retake) return null;
  const end=played.indexOf(retake),take=played[end-1];
  if (!take.captured || take.to!==retake.to) return null;
  const exchange=tryLine(push.after,[...played.slice(1,end),push.to+retake.to]);
  if (!exchange || exchange.at(-1).captured!==retake.captured) return null;
  const pawns=step=>pieces(new Chess(step.after)).filter(p=>p.type==='p' && p.square[0]===push.to[0]);
  if (pawns(exchange.at(-1)).some(p=>p.color===move.color) || !pawns(retake).some(p=>p.square===push.from)) return null;
  return {kind:'misses-pawn-recapture-file',afterMoveEnd:end,alternativeEnd:Math.min(4,best.length),
    reason:`${take.san}에 ${retake.san}로 되잡으면 ${push.from} 폰이 그대로 남습니다. ${push.san}를 먼저 두면 같은 교환에 ${exchange.at(-1).san}로 되잡아 ${push.to[0]}파일에서 자기 폰을 치우고 룩이 들어갈 길을 마련할 수 있습니다.`};
}

function missesKnightAndQueenAttack(move,played,best) {
  const [jump,retreat]=best;
  if (move.piece!=='q' || jump.piece!=='n' || jump.captured || retreat?.piece!=='b'
    || !new Chess(jump.after).attackers(retreat.from,move.color).includes(jump.to)) return null;
  const castle=played.slice(1,8).find(step=>step.color!==move.color && step.san.startsWith('O-O'));
  const queen=best.slice(2,5).find(step=>step.from===move.from && step.piece==='q');
  const knight=best.slice(2,5).find(step=>step.piece==='n' && step.color===move.color && step.from!==jump.to);
  if (!castle || !queen || !knight) return null;
  const threat=new Chess(best[4].after);
  const target=attackedBy(threat,queen.to,retreat.color).find(p=>p.type==='p'
    && threat.attackers(p.square,move.color).includes(knight.to)
    && Math.abs(file(p.square)-file(castle.to))<=1 && Math.abs(Number(p.square[1])-Number(castle.to[1]))===1);
  if (!target || played.slice(1,played.indexOf(castle)).some(step=>step.color===move.color && step.san.endsWith('+'))) return null;
  return {kind:'misses-attack-before-castling',afterMoveEnd:played.indexOf(castle),alternativeEnd:5,
    reason:`${move.san} 뒤 상대는 ${played[1].san}에 이어 캐슬링할 시간을 얻습니다. ${jump.san}로 ${retreat.from} 비숍을 쫓고 나면 ${queen.to}의 퀸과 ${knight.to}의 나이트로 ${target.square} 폰을 함께 노릴 수 있습니다.`};
}

export function lostInitiative(move,played,best) {
  if (!played[1] || !best[1] || move.captured || move.promotion || move.san.endsWith('+')) return null;
  return pawnChasesQueen(move,played,best) || letsKingEscape(move,played,best)
    || castlingIntoRook(move,played,best) || pawnRecaptureFile(move,played,best)
    || missesKnightAndQueenAttack(move,played,best) || delayedCheckingExchange(move,played,best)
    || letsRookBlockPasser(move,played,best);
}

function letsRookBlockPasser(move,played,best) {
  const [,capture,recapture,block]=played;
  const [trade,take]=best;
  if (move.piece!=='q' || capture.piece!=='b' || capture.captured!=='b'
    || trade.from!==capture.to || trade.to!==capture.from || trade.captured!=='b'
    || recapture?.captured!=='b' || recapture.from!==move.to || recapture.to!==capture.to
    || block?.piece!=='r' || block.captured || take.piece!=='q' || take.captured!=='b'
    || take.to!==trade.to || best.length<4) return null;
  const direction=move.color==='w'?1:-1;
  const pawn=block.to[0]+(Number(block.to[1])-direction);
  const initial=new Chess(move.before),alternate=new Chess(best[3].after);
  if (initial.get(pawn)?.type!=='p' || initial.get(pawn).color!==move.color
    || !isPassedPawn(initial,pawn,move.color) || !new Chess(block.after).isAttacked(block.to,block.color)
    || !alternate.moves({verbose:true}).some(m=>m.from===pawn && m.to===block.to && m.piece==='p')) return null;
  return {kind:'rook-blockades-passer',afterMoveEnd:3,alternativeEnd:4,
    reason:`${capture.san} ${recapture.san} 뒤 ${block.san}로 상대 룩이 ${pawn} 통과폰 바로 앞을 막습니다. 먼저 ${trade.san}로 비숍을 교환하는 수순에서는 ${block.to} 칸을 비워 두고 폰을 밀 수 있습니다.`};
}

function delayedCheckingExchange(move,played,best) {
  const [,pawnTaken,late,queen]=played;
  const [check,recapture,then,otherTake,attack]=best;
  if (move.piece!=='n' || check.piece!=='n' || !check.captured || !check.san.endsWith('+')
    || pawnTaken.captured!=='p' || !late || uci(late)!==uci(check) || queen?.piece!=='q'
    || queen.captured!=='n' || queen.to!==late.to || recapture.piece==='q' || recapture.captured!=='n'
    || !attack || uci(then)!==uci(move) || uci(otherTake)!==uci(pawnTaken) || attack.from!==move.to) return null;
  const target=queen.from;
  if (!new Chess(attack.after).attackers(target,move.color).includes(attack.to)) return null;
  const counter=tryLine(queen.after,[attack,queen.to+attack.to])?.[1];
  if (counter?.captured!=='n') return null;
  return {kind:'delayed-checking-exchange',afterMoveEnd:3,alternativeEnd:5,
    reason:`${check.san}부터 두면 ${recapture.san} 뒤 ${move.san}와 ${attack.san}로 ${target} 퀸을 공격할 수 있습니다. 순서를 바꾸면 ${queen.san}로 퀸이 자리를 옮겨, 같은 ${attack.san}에 ${counter.san}로 나이트를 잡습니다.`};
}

export function opposingPawnRace(move,played,best) {
  if (move.piece!=='n' || move.captured || best[0]?.piece!=='r' || best[0].captured
    || (move.color==='w'?move.to[1]!=='1':move.to[1]!=='8') || best.length<7) return null;
  const king=pieces(new Chess(move.before)).find(p=>p.type==='k' && p.color===move.color);
  const advance=played.slice(1,8).find(step=>step.color!==move.color && step.piece==='p'
    && !step.captured && Math.abs(file(step.to)-file(king.square))===1
    && played.slice(1,played.indexOf(step)).some(earlier=>earlier.to===step.from && earlier.piece==='p')
    && attackedBy(new Chess(step.after),step.to,move.color).some(p=>p.type==='p'
      && p.square[0]===king.square[0] && Math.abs(Number(p.square[1])-Number(king.square[1]))<=2));
  const [rook,,,,push,take,retake]=best;
  if (!advance || push.piece!=='p' || push.to[0]!==rook.to[0] || Math.abs(file(rook.to)-file(king.square))<4
    || take.captured!=='p' || take.to!==push.to || retake.piece!=='p' || retake.captured!=='p' || retake.to!==push.to
    || !new Chess(retake.after).attackers(push.to,move.color).includes(rook.to)) return null;
  return {kind:'loses-wing-race',afterMoveEnd:played.indexOf(advance),alternativeEnd:7,
    reason:`나이트를 뒤로 돌리는 동안 상대가 ${advance.san}까지 밀어 왕 앞의 폰을 공격합니다. ${rook.san}로 반대편에 룩을 놓으면 ${push.san} ${take.san} ${retake.san} 뒤 ${push.to} 폰을 룩으로 받칠 수 있습니다.`};
}

function checkingRook(move,played,alternative,before,after) {
  if (move.piece!=='r' || !move.san.endsWith('+') || move.captured) return null;
  const [,reply,follow]=played;
  if (!alternative[0].san.endsWith('+') && rookPawnEnding(before)) {
    const targets=attackedBy(after,move.to,opponent(move.color)).filter(piece=>piece.type==='p');
    const other=new Chess(alternative[0].after);
    const capture=other.moves({verbose:true}).find(step=>step.piece==='r' && step.captured==='p'
      && targets.some(target=>target.square[0]===step.to[0]));
    if (capture && !after.moves({verbose:true}).some(step=>uci(step)===uci(capture))) {
      const target=targets.find(piece=>piece.square[0]===capture.to[0]);
      return {kind:'checks-with-pawn-threat',end:1,
        reason:`${move.san}로 체크하면서 ${target.square} 폰을 노립니다. 체크 없이 룩을 옮기면 상대에게 ${capture.san}로 ${capture.to} 폰을 잡는 선택이 생깁니다.`};
    }
  }
  if (move.to[1] !== (move.color==='w'?'8':'1') || move.from[1]===move.to[1]
    || !['k','r'].includes(reply.piece) || follow?.from!==move.to) return null;
  const threat=attackedBy(new Chess(follow.after),follow.to,opponent(move.color)).find(piece=>piece.type==='p');
  if (!threat) return null;
  return {kind:'rook-invasion-check',end:2,
    reason:`룩으로 ${move.to}에서 체크해 상대의 응수를 강제합니다. 이어 ${follow.san}로 ${threat.square} 폰을 공격할 수 있습니다.`};
}

function reinforcesQueen(move,before,after,played,alternative) {
  if (!['b','r','q'].includes(move.piece) || move.captured) return null;
  const [,threat,response]=played;
  const [,rival]=alternative;
  if (!rival || response?.captured!=='q' || response.to!==threat.to || threat.captured) return null;
  const square=response.from,defended=before.get(square);
  if (!defended || defended.color!==move.color || defended.type!=='q'
    || !after.attackers(square,move.color).includes(move.to)
    || before.attackers(square,move.color).includes(move.from)
    || !newQueenAttack(threat,square) || !newQueenAttack(rival,square)
    || new Chess(alternative[0].after).attackers(square,move.color).includes(alternative[0].to)) return null;
  return {kind:'reinforces-queen',end:Math.min(3,played.length-1),
    reason:`${move.san}로 ${square}의 퀸을 받칩니다. 상대가 ${threat.san}로 퀸을 공격하면 ${response.san}로 교환할 수 있습니다.`};
}

function rookBattery(move,before,after,alternative) {
  if (move.piece!=='r' || move.captured || move.from[0]===move.to[0]) return null;
  const rank=Number(move.to[1]), direction=move.color==='w'?1:-1;
  const front=pieces(after).find(piece=>piece.type==='r' && piece.color===move.color && piece.square[0]===move.to[0]
    && (Number(piece.square[1])-rank)*direction>0 && after.attackers(piece.square,move.color).includes(move.to));
  if (!front || before.attackers(front.square,move.color).includes(move.from)
    || pieces(new Chess(alternative[0].after)).filter(piece=>piece.type==='r' && piece.color===move.color
      && piece.square[0]===move.to[0]).length>=2) return null;
  const target=attackedBy(after,front.square,opponent(move.color)).find(piece=>piece.square[0]===move.to[0]);
  const openCenter=['d','e'].includes(move.to[0]) && !pieces(after).some(piece=>piece.type==='p' && piece.square[0]===move.to[0]);
  if (!target && !openCenter) return null;
  return {kind:'doubles-rooks',end:1,front:front.square,
    reason:`${move.to}의 룩이 앞에 있는 ${front.square} 룩을 받쳐 ${move.to[0]}파일에 룩 두 개를 겹칩니다.`
      +(target?` 앞의 룩으로 ${targetText(target)}에 압박을 유지합니다.`:' 앞의 룩이 이 파일에서 계속 활동할 수 있습니다.')};
}

function enemyMinorTargets(move) {
  const fen=move.after.split(' ');
  fen[1]=move.color;fen[3]='-';
  const board=new Chess(fen.join(' '));
  return board.moves({verbose:true,square:move.to}).filter(m=>['b','n'].includes(m.captured))
    .map(m=>({square:m.to,type:m.captured}));
}

// Both searches of the chosen move must reach the same tactical point.
// The comparison starts one ply earlier, on the board before the move.
export function forcingChoice(played,other,child) {
  const [move,reply,next,answer,follow]=played, [option,counter,then,late]=other;
  if (!reply || !counter || !child.length || uci(reply)!==uci(child[0]))return null;
  const confirmed=n=>child.length>=n && played.length>n &&
    played.slice(1,n+1).every((m,i)=>uci(m)===uci(child[i]));
  const check=m=>m?.san.endsWith('+');
  const before=new Chess(move.before);
  if (before.isCheck()) {
    const king=pieces(before).find(p=>p.color===move.color && p.type==='k');
    const checking=before.attackers(king.square,reply.color);
    if (move.piece==='p' && !move.captured && !move.promotion && checking.includes(reply.from)
      && !reply.captured && ['b','r','q'].includes(reply.piece) && option.piece!=='k'
      && !option.captured && counter.from!==reply.from && next
      && new Chess(move.after).attackers(reply.from,move.color).includes(move.to)) {
      return {kind:'blocks-and-chases-checker',afterMoveEnd:2,alternativeEnd:2,
        reason:`${move.to}의 폰으로 체크를 막으면서 ${reply.from}의 ${pieceNames[reply.piece]}을 공격합니다. 상대가 ${reply.san}로 물러나면 ${next.san}로 이어갈 수 있습니다. ${option.san}로 막으면 상대는 바로 ${counter.san}로 응수할 수 있습니다.`};
    }
    if (!move.captured && move.piece!=='k' && option.piece==='k' && counter.piece==='q'
      && checking.includes(counter.from) && counter.captured==='q' && then?.captured==='q' && then.to===counter.to
      && between(counter.from,counter.to,king.square) && between(counter.from,king.square,move.to)
      && reply.captured!=='q') {
      return {kind:'blocks-queen-skewer',afterMoveEnd:1,alternativeEnd:3,
        reason:`왕이 ${option.to}로 피하면 뒤에 있는 ${counter.to}의 퀸이 공격받아 ${counter.san} ${then.san}로 퀸 교환이 이어집니다. ${move.san}로 공격선을 끊으면 왕과 퀸을 함께 지킵니다.`};
    }
    if (move.piece==='k' && option.piece==='q' && uci(reply)===uci(counter) && confirmed(4)
      && next?.piece==='q' && follow?.piece==='q' && check(next) && check(follow)
      && other[4]?.captured==='q' && other[5]?.captured==='q' && other[4].to===other[5].to) {
      return {kind:'escapes-with-counterchecks',afterMoveEnd:4,alternativeEnd:6,
        reason:`왕이 ${move.to}로 피하면 ${reply.san}에 ${next.san}로 역체크하고 ${answer.san} 뒤에도 ${follow.san}로 체크를 이어갑니다. 퀸으로 막는 ${option.san} 수순에서는 ${other[4].san} ${other[5].san}로 퀸을 교환합니다.`};
    }
    return null;
  }
  if (!next || !then)return null;
  if (move.piece==='b' && move.captured==='b' && reply.captured==='b' && reply.to===move.to
    && reply.piece==='p' && counter.from===move.to && counter.to===move.from && counter.captured==='b'
    && then.to===move.from && then.captured==='b' && then.piece!=='p' && option.piece!=='p' && !option.captured) {
    const pair=pieces(new Chess(reply.after)).find(p=>p.type==='p' && p.color===reply.color
      && p.square[0]===reply.to[0] && p.square!==reply.to);
    if (pair) return {kind:'chooses-doubled-pawn-exchange',afterMoveEnd:1,alternativeEnd:3,
      reason:`먼저 비숍을 교환하면 ${reply.san} 뒤 상대는 ${reply.to}와 ${pair.square}에 더블폰(겹폰)이 생깁니다. ${option.san} ${counter.san} ${then.san}로 교환하면 상대의 폰 구조는 그대로입니다.`};
  }
  if (move.piece==='r' && !move.captured && reply.piece==='q' && !reply.captured
    && next.captured==='p' && uci(option)===uci(next) && counter.from===reply.from
    && counter.captured==='p' && confirmed(2) && new Chess(move.after).attackers(reply.from,move.color).includes(move.to)
    && new Chess(next.after).get(counter.to)?.type==='p') {
    return {kind:'queen-chase-before-pawn-capture',afterMoveEnd:2,alternativeEnd:2,
      reason:`${option.san}로 폰을 먼저 잡으면 상대도 ${counter.san}로 ${counter.to}의 폰을 잡습니다. ${move.san}로 ${reply.from}의 퀸을 먼저 공격하면 ${reply.san} 뒤 ${next.san}로 폰을 잡을 때 ${counter.to}의 폰도 남습니다.`};
  }
  const home=move.color==='w'?'1':'8';
  if (move.piece==='n' && !move.captured && option.piece==='n' && option.from!==move.from
    && move.from[1]===home && option.from[1]===home && move.to[1]!==home && option.to[1]!==home
    && uci(counter)===uci(reply) && next.from===move.to && next.captured==='p' && !reply.captured
    && child.slice(1,4).some(m=>uci(m)===uci(next)) && !other.slice(1,5).some(m=>m.to===next.to && m.captured)
    && new Chess(move.after).attackers(next.to,move.color).includes(move.to)) {
    return {kind:'develops-against-pawn',afterMoveEnd:2,alternativeEnd:3,
      reason:`${move.from}의 나이트를 먼저 전개해 ${next.to}의 폰을 겨냥합니다. ${reply.san} 뒤 ${next.san}로 잡을 수 있습니다. 다른 나이트를 전개하는 ${option.san} 수순에서는 ${counter.san} 뒤 ${then.san}로 이어집니다.`};
  }
  if (move.piece==='q' && !move.captured && next.captured==='p' && uci(next)===uci(option) && confirmed(2)) {
    const [one,two]=enemyMinorTargets(move);
    if (!two)return null;
    return {kind:'queen-double-attack-before-capture',afterMoveEnd:2,alternativeEnd:2,
      reason:`${move.to}의 퀸으로 ${targetText(one)}${one.type==='n'?'와':'과'} ${subjectOfAttack(two)} 동시에 겨냥하는 포크입니다. ${reply.san} 뒤에도 ${next.san}로 폰을 잡을 수 있습니다. ${option.san}부터 두면 상대는 ${counter.san}로 응수할 수 있습니다.`};
  }
  if (!check(move))return null;
  if (move.piece==='n' && reply.piece==='k' && next.from===move.to && next.captured==='q'
    && option.piece==='q' && option.captured==='q' && option.to===next.to && counter.captured==='q'
    && counter.to===option.to && answer?.captured==='n' && answer.to===next.to && child[2]?.to===next.to
    && child[2].captured==='n' && confirmed(2)) {
    return {kind:'fork-instead-of-queen-trade',afterMoveEnd:3,alternativeEnd:2,
      reason:`${option.san} ${counter.san}로 퀸을 맞바꾸는 대신 나이트로 왕과 ${next.to}의 퀸을 동시에 공격하는 포크를 겁니다. ${reply.san} 뒤 ${next.san}로 퀸을 잡고 ${answer.san}로 나이트를 내줘도 내 퀸은 남습니다.`};
  }
  if (move.piece==='p' && reply.captured==='p' && reply.to===move.to && next.captured
    && check(next) && uci(next)===uci(option) && answer && uci(answer)===uci(counter)
    && then && uci(then)===uci(move) && !check(then) && check(follow) && confirmed(4)
    && ['b','r','q'].includes(follow.piece) && between(follow.to,answer.to,move.from) && answer.piece==='k') {
    return {kind:'clears-check-before-capture',afterMoveEnd:4,alternativeEnd:3,
      reason:`${move.san}로 먼저 체크해 ${move.from} 칸을 비웁니다. ${reply.san} ${next.san} ${answer.san} 뒤에는 그 길로 ${follow.san} 체크가 이어집니다. ${option.san}부터 두면 ${counter.san} 뒤 ${then.san}는 체크가 아닙니다.`};
  }
  if (move.captured && move.captured===option.captured && move.to===option.to
    && move.from!==option.from && !check(option) && reply.to===move.to && reply.captured===move.piece
    && uci(reply)===uci(counter) && then?.from===move.from && !then.captured
    && before.attackers(move.from,reply.color).some(s=>before.get(s).type==='p')
    && new Chess(counter.after).isAttacked(move.from,reply.color) && !new Chess(then.after).isAttacked(then.to,reply.color)) {
    return {kind:'trades-threatened-piece-with-check',afterMoveEnd:2,alternativeEnd:3,
      reason:`공격받던 ${move.from}의 ${pieceNames[move.piece]}${move.piece==='n'?'로':'으로'} ${subjectOfAttack({square:move.to,type:move.captured})} 잡으며 체크합니다. ${reply.san} 뒤에는 ${next.san}로 이어갈 수 있습니다. ${option.san}로 잡으면 ${counter.san} 뒤 ${then.san}로 ${pieceNames[move.piece]}${move.piece==='n'?'를':'을'} 피하는 데 한 수를 씁니다.`};
  }
  if (move.piece==='r' && confirmed(2) && next.from===move.to && option.piece==='p' && !option.captured
    && counter.captured==='p' && counter.to===option.to && then && uci(then)===uci(move)
    && late && uci(late)===uci(reply) && other[4] && uci(other[4])===uci(next)) {
    const target=attackedBy(new Chess(next.after),next.to,reply.color).find(p=>['n','b','r','q'].includes(p.type));
    if (target)return {kind:'rook-check-before-pawn-push',afterMoveEnd:2,alternativeEnd:5,
      reason:`${move.san}로 체크하고 ${reply.san} 뒤 ${next.san}로 ${subjectOfAttack(target)} 공격합니다. ${option.san} ${counter.san}를 먼저 두면 같은 룩 기동을 하면서 폰 하나를 내줍니다.`};
  }
  return null;
}

// Compare the actual reply with the defensive resource in the other line.
// A candidate score alone cannot distinguish a forcing fork from a
// recoverable loss of time. Keep the replay through the capture or escape.
export function tacticalTurningPoint(played,best,child,{key,top,low,high,runner,winningCapture}) {
  const [move,reply,second,third,fourth,fifth]=played;
  const [option,counter,idea]=best;
  if(!third || !idea || !child[3])return null;
  const own=move.color,enemy=reply.color;
  const board=new Chess(move.before),after=new Chess(move.after);
  const points=pieces(board);
  const check=s=>!!s?.san.endsWith('+');
  const same=(a,b)=>a && b && uci(a)===uci(b);
  const shared=n=>played.length>=n && child.length>=n && played.slice(1,n).every((s,i)=>same(s,child[i+1]));
  const guards=(step,square)=>new Chess(step.after).attackers(square,step.color).includes(step.to);
  const attacks=(s,victim)=>attackedBy(new Chess(s.after),s.to,victim);
  const piece=s=>pieceNames[s];
  const object=s=>piece(s)+(s==='n'?'를':'을');
  const fact=(kind,grade,reason,afterMoveEnd,alternativeEnd)=>({kind,key:grade,reason,afterMoveEnd,alternativeEnd});
  const passed=step=>step?.piece==='p' && !step.promotion && isPassedPawn(new Chess(step.after),step.to,step.color);
  const equalStart=Math.abs(top)<=120;
  const lost=high<=-150;
  const opening=points.length>=26;
  const noCapture=(line,count)=>line.slice(0,count).every(s=>!s.captured && !s.promotion);

  if(key==='mistake' && equalStart && lost && opening && !move.captured && shared(2)) {
    // A defended pawn may be hanging after the only defender leaves.
    if(reply.captured && !reply.promotion && !new Chess(reply.after).isAttacked(reply.to,own)
      && !after.isAttacked(reply.to,own) && !option.captured && !best.slice(1,4).some(s=>s.to===reply.to && s.captured)) {
      const lostGuard=board.attackers(reply.to,own).includes(move.from);
      const protect=guards(option,reply.to);
      if((lostGuard || protect) && (reply.captured!=='p' || reply.piece!=='p') && !check(move)
        && (protect || new Chess(option.after).attackers(reply.to,own).includes(move.from)))
        return fact('opening-drops-guard','blunder',
          (lostGuard?`${move.san}로 ${piece(move.piece)}${move.piece==='n'?'가':'이'} 떠나면서 ${reply.to} 수비가 사라집니다.`:
            `${move.san}로는 공격받던 ${reply.to} ${object(reply.captured)} 지키지 못합니다.`)
          +` ${reply.san}에 되잡을 수 없습니다. ${option.san}라면 ${protect?reply.to+'의 '+object(reply.captured)+' 지킬 수 있습니다.':move.from+'에서 '+reply.to+' 칸을 계속 지킵니다.'}`,1,2);
    }
    if(reply.piece==='q' && check(reply) && second.piece==='k' && third.captured==='p'
      && third.from===reply.to && guards(reply,third.to) && shared(4) && guards(option,reply.to)
      && !after.isAttacked(reply.to,own) && (own==='w'?/[KQ]/:/[kq]/).test(move.before.split(' ')[2])) {
      return fact('queen-check-costs-castling','blunder',
        `${reply.san}로 퀸이 왕과 ${third.to} 폰을 동시에 노립니다. ${second.san}로 왕을 움직이면 캐슬링 권리를 잃고 ${third.san}로 폰도 잃습니다. ${option.san}라면 ${reply.to} 칸을 지켜 이 체크를 막습니다.`,3,2);
    }
    if((move.isKingsideCastle() || move.isQueensideCastle()) && shared(4)) {
      if(reply.piece==='n' && third.from===reply.to && third.captured==='p' && fifth?.from===third.to
        && fifth.captured==='r' && shared(6) && attacks(third,own).some(p=>p.type==='q' && p.square===fourth.from)) {
        return fact('castle-into-knight-fork','blunder',
          `캐슬링으로 옮긴 룩이 포크에 걸립니다. ${reply.san} ${second.san} 뒤 ${third.san}로 퀸과 ${fifth.to} 룩을 동시에 공격합니다. ${fourth.san}로 퀸을 피하면 ${fifth.san}로 룩을 잡습니다. ${option.san}라면 룩이 그 칸에 놓이지 않습니다.`,5,3);
      }
      if(reply.piece==='p' && third.from===reply.to && third.captured==='n' && same(reply,counter)
        && idea.from===third.to && idea.piece==='n' && guards(reply,third.to) && !move.promotion) {
        return fact('castle-before-knight-retreat','blunder',
          `${move.san} 뒤 ${reply.san}로 나이트가 공격받습니다. ${second.san}로 반격하면 ${third.san}로 나이트를 잃습니다. ${option.san} 뒤 같은 ${reply.san}에는 ${idea.san}로 나이트를 빼는 수순이 있습니다.`,3,3);
      }
    }
    if(check(move) && move.piece==='b' && reply.piece==='p' && guards(reply,move.to)
      && second.from===move.to && third.captured==='p' && shared(4) && same(third,best[3])
      && counter.captured==='p' && counter.to===option.to && idea.piece==='b' && idea.from===move.from
      && idea.to===option.to && idea.captured==='p') {
      return fact('block-check-winning-tempo','blunder',
        `${move.san}에는 ${reply.san}로 체크를 막으며 비숍을 공격합니다. ${second.san}로 한 번 더 움직인 사이 ${third.san}가 나옵니다. ${option.san} ${counter.san} ${idea.san}라면 같은 폰을 내줘도 중앙 폰을 교환하며 비숍을 전개합니다.`,3,4);
    }
  }

// A missed free capture and a new tactical loss can coexist. Name the
  // missed opportunity only when the line shows how the target escapes
  // or how the unplayed capture would itself have stopped the threat.
  if(key==='blunder' && !move.captured && top>=250 && option.captured && !check(option)
    && (winningCapture || !new Chess(option.after).isAttacked(option.to,enemy))) {
    if(option.captured==='r' && reply.to===option.from && reply.captured===option.piece && shared(2)
      && !move.promotion && !new Chess(option.after).isCheck())
      return fact('missed-rook-before-losing-attacker','miss',
        `${option.san}로 ${option.to} 룩을 잡을 기회였습니다. ${move.san} 뒤에는 ${reply.san}로 오히려 ${option.from}의 ${object(option.piece)} 잃습니다.`,1,2);
    if(option.captured==='p' && low>0 && shared(3) && reply.piece==='p' && guards(reply,move.to)
      && check(second) && same(second,idea) && fourth?.from===move.to && !fourth.captured)
      return fact('missed-pawn-before-chase','miss',
        `${option.san}로 ${option.to} 폰을 잡아도 ${counter.san} 뒤 ${idea.san} 체크가 가능합니다. ${move.san}부터 두면 ${reply.san}로 ${object(move.piece)} 공격해 ${second.san} ${third.san} 뒤 ${fourth.san}로 물러납니다.`,4,3);
    if(check(move) && move.from===option.from && ['n','b'].includes(option.captured) && Math.abs(low)<=60 && high<=60
      && third.from===option.to && check(third) && child.slice(1,6).some(s=>s.from===option.to) && check(counter)) {
      return fact('missed-piece-gives-countercheck','miss',
        `${move.san}로 먼저 체크하자 ${reply.san} ${second.san} 뒤 ${third.san}로 ${piece(option.captured)}${option.captured==='n'?'가':'이'} 빠져나가며 역으로 체크합니다. ${option.san}로 잡았다면 ${counter.san}에 ${idea.san}로 피할 수 있습니다.`,3,3);
    }
  }
  if(key==='blunder' && !move.captured && top>=250 && check(option) && check(idea)
    && option.captured && shared(2) && attacks(reply,own).some(p=>p.type==='q')
    && played.slice(2,6).some(s=>s.captured===option.captured && s.to===option.to && !check(s))) {
    const loss=played.slice(1,6).find(s=>s.to===move.to && s.captured===move.piece);
    if(loss && child.slice(1,6).some(s=>same(s,loss)))
      return fact('check-before-counterattack','mistake',
        `${option.san}로 ${object(option.captured)} 잡으며 체크하면 ${counter.san} 뒤 ${idea.san}로 공격을 이어갑니다. ${move.san} 뒤에는 ${reply.san}로 퀸을 공격해 시간을 벌고 ${loss.san}로 ${object(move.piece)} 잡습니다.`,played.indexOf(loss),3);
  }

  if((key==='miss' || key==='mistake') && top>=300 && low>=150) {
    if(check(move) && move.piece==='q' && check(option) && option.piece==='q' && check(idea) && check(best[4])
      && shared(4) && check(second) && second.piece==='r' && noCapture(played,4) && noCapture(best,5)
      && third.piece==='k' && Math.abs(runner-low)<=50) {
      return fact('checks-keep-pressure','good',
        `${move.san} ${reply.san} ${second.san}로 퀸과 룩이 번갈아 체크해 우세를 유지합니다. ${option.san}로 시작했다면 ${counter.san} ${idea.san} ${best[3].san} ${best[4].san}까지 한 번 더 체크할 수 있었습니다.`,3,5);
    }
    if(check(move) && move.piece==='b' && shared(4) && guards(reply,move.to) && second.from===move.to
      && (third.isKingsideCastle() || third.isQueensideCastle()) && low>=300 && option.captured && check(best[4]))
      return fact('check-leaves-time-to-castle','good',
        `우세는 유지하지만 ${reply.san}로 체크를 막으며 비숍을 공격합니다. ${second.san}로 물러나면 상대는 ${third.san}로 왕을 피신시킵니다. ${option.san}로 ${option.to}의 ${object(option.captured)} 먼저 잡았다면 ${best[4].san}로 체크하는 수순이 있습니다.`,3,5);
    if(!move.captured && !check(move) && shared(4) && second.captured==='r' && third.captured===second.piece
      && second.to===third.to && ['n','b'].includes(second.piece) && low>=300
      && best[4]?.captured==='r' && same(best[4],second) && idea.captured==='p' && !counter.captured) {
      return fact('intermediate-pawn-before-exchange','good',
        `${reply.san} 뒤 ${second.san} ${third.san}로 ${object(second.piece)} 룩과 바꿔 이득을 봅니다. ${option.san} ${counter.san} ${idea.san}로 폰까지 챙긴 뒤 ${best[3].san}에 ${best[4].san}로 같은 룩을 잡는 방법도 있습니다.`,3,5);
    }
    if(key==='miss' && shared(2) && low>=240 && !move.captured) {
      if(shared(5) && same(move,idea) && same(option,second) && check(option) && (fourth?.isKingsideCastle() || fourth?.isQueensideCastle())
        && fifth?.captured===move.piece && fifth.to===move.to && played[6]?.to===move.to && played[6].captured===fifth.piece) {
        return fact('development-before-check','inaccuracy',
          `${option.san}로 체크한 뒤 ${counter.san}에 ${idea.san}로 전개할 수 있었습니다. 순서를 바꾸자 ${reply.san}로 ${object(move.piece)} 공격합니다. ${second.san} ${third.san} ${fourth.san} 뒤 ${fifth.san} ${played[6].san}로 교환됩니다.`,6,3);
      }
      if(reply.piece==='n' && check(reply) && idea.captured==='n' && idea.to===reply.from
        && option.to===idea.from && check(idea) && !move.promotion && !check(move))
        return fact('knight-escapes-with-check','inaccuracy',
          `${option.san} 뒤 ${counter.san}에 ${idea.san}로 나이트를 잡으며 체크할 수 있었습니다. ${move.san} 뒤에는 ${reply.san}로 그 나이트가 빠져나오면서 먼저 체크합니다. 그래도 우세는 유지합니다.`,2,3);
      if(shared(3) && move.promotion && reply.captured===move.promotion && second.to===reply.to && second.captured===reply.piece
        && low>=350 && check(option) && option.captured==='p' && best[4]?.promotion && best[4].from!==move.from) {
        return fact('preserve-second-promotion','inaccuracy',
          `${move.san}에 ${reply.san} ${second.san}로 ${object(reply.piece)} 얻어도 승격한 ${object(move.promotion)} 내줍니다. 먼저 ${option.san}로 체크하면 ${counter.san} ${idea.san} ${best[3].san} 뒤 다른 폰을 ${best[4].san}로 승격하는 길이 있습니다.`,2,5);
      }
    }
    if(key==='miss' && move.captured==='p' && reply.to===move.to && reply.captured===move.piece && !move.promotion
      && second.to===third.to && second.captured && third.captured===second.piece && ['n','b'].includes(second.captured)
      && ['n','b'].includes(second.piece) && idea.captured==='r' && option.from!==move.from && low>runner && low>=300
      && child[2].captured && child[2].to===child[1].to && child[3].to===child[2].to && child[3].captured)
      return fact('retains-edge-by-trading','excellent',
        `${move.san}로 폰을 없애고 ${reply.san} ${second.san} ${third.san}로 교환해도 우세가 남습니다. 더 적극적인 방법은 ${option.san} ${counter.san} 뒤 ${idea.san}로 룩을 잡는 것입니다.`,3,3);
    if(key==='miss' && move.piece==='q' && option.captured==='p' && !move.captured && shared(4)
      && same(counter,reply) && reply.captured==='p' && second.captured==='p' && second.to===reply.to
      && board.get(option.to)?.color===enemy && !new Chess(option.after).isAttacked(option.to,enemy) && high<top-100)
      return fact('recapture-instead-of-extra-pawn','inaccuracy',
        `${move.san} 뒤 ${reply.san} ${second.san}로 폰을 맞바꿉니다. ${option.san}로 ${option.to} 폰을 먼저 잡으면 같은 ${counter.san}에 ${idea.san}로 공격을 이어갈 수 있었습니다.`,2,3);
  }

// An exchange or a series of checks can spend part of a winning margin
  // without giving the opponent a path back to equality. Compare the
  // move orders and the actual targets instead of just the size of the drop.
  if(key==='mistake' && top>=300 && low>=160 && runner>=200) {
    const detail=(kind,reason,n,m)=>fact(kind,'inaccuracy',reason,n,m);
    if(shared(3) && same(second,option) && reply.captured && !move.captured
      && counter.to===option.to && counter.captured===option.piece && idea.to===counter.to && idea.captured===counter.piece)
      return detail('delay-allows-capture',
        `${move.san}를 먼저 두자 ${reply.san}로 ${reply.to}의 ${object(reply.captured)} 내준 뒤에야 ${second.san}를 둡니다. 바로 ${option.san}라면 ${counter.san} ${idea.san}로 ${option.to}에서 교환하는 수순입니다.`,2,3);
    if(shared(3) && move.captured==='r' && reply.captured==='r' && second.to===reply.to && second.captured===reply.piece
      && option.from===move.from && check(option) && option.captured && counter.captured===move.piece && counter.to===option.to
      && idea.piece==='q' && best[3]?.captured==='q' && best[3].to===idea.to && best[4]?.captured==='q' && best[4].to===idea.to)
      return detail('exchange-with-check-available',
        `${move.san}로 룩을 잡아도 ${reply.san}에 내 룩이 잡힙니다. ${second.san}로 되잡아 우세는 남지만 ${option.san}로 먼저 체크하면 ${counter.san} ${idea.san} ${best[3].san} ${best[4].san}로 퀸까지 교환할 수 있습니다.`,2,5);
    if(shared(2) && check(move) && move.captured===move.piece && reply.captured===move.piece && reply.to===move.to
      && option.captured==='p' && counter.captured===move.piece && counter.to===move.from && idea.to===counter.to && idea.captured===counter.piece)
      return detail('extra-pawn-before-trade',
        `${move.san} ${reply.san}로 ${object(move.piece)} 맞바꿉니다. ${option.san}로 폰을 먼저 잡았다면 ${counter.san}에 ${idea.san}로 되잡아 폰 하나가 더 남습니다.`,1,3);
    if(shared(4) && same(reply,counter) && same(second,best[4]) && third.captured===second.piece
      && third.to===second.to && second.piece==='r' && !move.captured && !idea.captured && !second.captured)
      return detail('rook-entry-without-preparation',
        `${reply.san}에 바로 ${second.san}로 들어가면 ${third.san}에 룩을 잃습니다. ${option.san} ${counter.san} 뒤 ${idea.san}로 먼저 준비하면 ${best[3].san}에 같은 ${best[4].san}로 침투할 수 있습니다.`,3,5);
    if(!move.captured && check(option) && check(idea) && check(best[4]) && best[4].captured
      && check(reply) && check(third) && child.slice(1,4).some(s=>s.to===fifth?.to && s.captured===fifth.captured && s.captured))
      return detail('checking-sequence-reversed',
        `${move.san}로 한 수를 쓰자 ${reply.san} ${second.san} ${third.san}로 상대가 연달아 체크합니다. ${option.san} ${counter.san} ${idea.san}로 먼저 체크했다면 ${best[3].san} 뒤 ${best[4].san}로 ${object(best[4].captured)} 잡습니다.`,5,5);
    if(!move.captured && check(move) && check(second) && check(fourth) && shared(2) && fifth?.piece==='k'
      && same(option,child[2]) && !option.captured && idea.captured && low>=300)
      return detail('checks-delay-better-plan',
        `${move.san} ${reply.san} ${second.san} ${third.san} ${fourth.san}로 계속 체크해도 왕이 ${fifth.to}까지 피합니다. ${option.san}부터 두면 ${counter.san}에 ${idea.san}로 ${object(idea.captured)} 잡는 길이 있습니다.`,5,3);
    if(shared(3) && check(reply) && check(third) && !check(move) && check(option) && option.captured && idea.captured && idea.from===option.to)
      return detail('counterchecks-instead-of-capture',
        `${move.san} 뒤에는 ${reply.san} ${second.san} ${third.san}로 연달아 체크를 받습니다. ${option.san}로 ${object(option.captured)} 잡으며 먼저 체크하면 ${counter.san} 뒤 ${idea.san}로 ${object(idea.captured)} 하나 더 잡을 수 있습니다.`,3,3);
    if(shared(2) && (reply.isKingsideCastle() || reply.isQueensideCastle()) && same(move,idea)
      && !check(move) && check(idea) && option.captured && counter.to===option.to && counter.captured===option.piece)
      return detail('move-order-gives-up-check',
        `${move.san}부터 두면 ${reply.san}로 상대가 캐슬링할 시간을 줍니다. ${option.san} ${counter.san}로 먼저 교환하면 같은 칸으로 옮겨도 ${idea.san}로 체크가 됩니다.`,1,3);
  }

  if(key==='blunder' && !move.captured && equalStart && lost && ['n','b'].includes(option.captured)
    && option.to===reply.from && shared(2) && !reply.captured && !check(reply)
    && !new Chess(option.after).isAttacked(option.to,enemy) && high<=-300 && high>=-600
    && !after.isCheck() && noCapture(played,2)) {
    return fact('missed-minor-before-retreat','mistake',
      `${option.san}로 ${option.to}의 ${object(option.captured)} 바로 잡을 수 있었습니다. ${move.san} 뒤에는 ${reply.san}로 빠져나갑니다.`,1,2);
  }

  if(key==='blunder' && top< -120 && runner<=-350 && high<=-400 && shared(4)) {
    if(board.isCheck() && move.piece==='p' && option.piece==='k' && check(reply) && reply.piece==='q'
      && third.from===reply.to && third.captured==='r' && guards(reply,third.to) && counter.to===reply.to
      && !check(counter) && !guards(counter,third.to)) {
      return fact('block-opens-queen-fork','mistake',
        `${move.san}로 체크를 막자 ${reply.san}로 다시 체크하면서 ${third.to} 룩까지 공격합니다. ${second.san}에 ${third.san}로 룩을 잃습니다. ${option.san}라면 ${counter.san}에도 룩으로 향하는 길이 막혀 있습니다.`,3,2);
    }
    if(move.piece==='k' && check(reply) && reply.promotion && !move.captured && !counter.captured
      && counter.promotion && counter.to===reply.to && !check(counter) && idea.promotion && fourth?.promotion
      && fourth.from===idea.from && fifth?.captured===fourth.promotion && fifth.to===fourth.to) {
      return fact('promotion-lost-tempo','inaccuracy',
        `${move.san}에는 ${reply.san}가 체크라 왕부터 피해야 합니다. ${fourth.san}로 뒤늦게 승격해도 ${fifth.san}에 잡힙니다. ${option.san}라면 ${counter.san}가 체크가 아니어서 곧장 ${idea.san}로 맞설 수 있습니다.`,5,3);
    }
  }

  if(key==='blunder' && !move.captured && !option.captured && top>=200 && low>=-50 && high<=70) {
    const promotion=best.findIndex((s,i)=>i<7 && s.color===own && s.promotion && !s.captured);
    if(move.from===option.from && move.piece==='r' && promotion>0 && passed(idea) && best[promotion].from===idea.to
      && !played.slice(0,6).some(s=>s.promotion) && !child.slice(0,6).some(s=>s.promotion)
      && check(third) && third.piece==='n' && third.from===reply.to)
      return fact('promotion-before-knight-check','mistake',
        `${option.san} 뒤 ${counter.san}에 ${idea.san}로 밀면 ${best[promotion].san}로 승격할 수 있습니다. ${move.san} 뒤에는 ${reply.san}에 이어 ${third.san}로 나이트 체크가 들어와 우세가 사라집니다.`,3,promotion+1);
    if(passed(move) && check(reply) && reply.captured==='p' && reply.to===move.to && shared(2) && option.piece==='r') {
      const other=points.find(p=>p.type==='p' && p.color===own && guards(option,p.square) && after.isAttacked(p.square,enemy));
      if(other)return fact('passer-taken-with-check','mistake',
        `${move.san}로 민 통과 폰을 ${reply.san}로 잡으면서 체크합니다. 왕이 피해야 하니 상대가 한 수를 더 벌어 형세가 대등해집니다. ${option.san}라면 공격받는 ${other.square} 폰을 룩으로 지킵니다.`,2,2);
    }
  }
  if(key==='blunder' && Math.abs(top)<=150 && lost && !move.captured && !option.captured) {
    if(check(option) && check(idea) && Math.abs(top)<=35 && (!check(move) || move.piece===option.piece) && idea.from===option.to
      && (check(best[4]) || option.piece==='q' && counter.to===reply.to && best[3]?.to===counter.from)
      && !check(second) && shared(2) && runner<-125 && noCapture(played,4) && best[3] && noCapture(best,4)) {
      const run=check(best[4])?5:4;
      return fact('missed-checking-route','mistake',
        `${option.san} ${counter.san} ${idea.san}로 체크를 이어가야 균형을 지킬 수 있습니다. ${move.san} 뒤 ${reply.san} ${second.san}에는 ${third.san}로 상대가 주도권을 잡습니다.`,3,run);
    }
    if(move.piece==='p' && !check(move) && option.piece==='r' && check(reply) && reply.piece==='r'
      && shared(3) && guards(option,reply.to) && (same(move,idea) || same(move,best[4]))) {
      const n=same(move,idea)?3:5;
      return fact('defend-before-pawn-push','mistake',
        `${move.san}를 서두르면 ${reply.san}에 왕부터 피해야 합니다. ${option.san}로 ${reply.to} 칸을 먼저 지키면 ${counter.san} 뒤에도 ${move.san}로 폰을 밀 수 있습니다.`,2,n);
    }
    if(move.piece==='n' && check(move) && option.from===move.from && high>=-400 && high<=-200) {
      const lostPawn=played.slice(1,5).find(s=>s.color===enemy && s.captured==='p' && guards(option,s.to)
        && child.slice(1,5).some(t=>same(t,s)) && !best.slice(0,5).some(t=>same(t,s)));
      if(lostPawn)return fact('check-skips-pawn-defence','mistake',
        `${move.san}는 체크지만 ${reply.san}로 피하면 ${lostPawn.san}에 ${lostPawn.to} 폰을 잃는 수순입니다. ${option.san}라면 나이트가 그 폰을 지킵니다.`,played.indexOf(lostPawn),2);
    }
  }
  if(key==='inaccuracy' && top<-500 && high<top-400 && move.piece==='k' && option.piece==='k'
    && option.captured==='p' && option.to===reply.from && passed(reply) && shared(3) && check(second)
    && child.some(s=>s.promotion && s.from===reply.to) && !best.slice(0,5).some(s=>s.promotion)) {
    const end=child.findIndex(s=>s.promotion && s.from===reply.to);
    return {...fact('king-leaves-promotion-pawn','mistake',
      `${option.san}로 ${reply.from}의 통과 폰을 직접 잡을 수 있었습니다. ${move.san} 뒤에는 ${reply.san}로 승격까지 한 칸만 남습니다. 이 수순에서는 ${second.san}로 체크해도 ${child[end].san}로 승격합니다.`,end,2),independent:true};
  }
  return null;
}

// A previous mistake is not necessarily the cause of this loss. Compare
// the threatened squares in both continuations before overriding a miss.
export function tacticalSetback(played,best,child) {
  const [move,reply,answer,take,recapture,finish]=played;
  const [option,counter,follow]=best;
  if (!reply || !take || !follow || child.length<3 || move.promotion || option.promotion
    || played.slice(0,4).some(m=>m.promotion) || best.slice(0,3).some(m=>m.promotion)) return null;
  const check=m=>m?.san.endsWith('+');
  const confirms=n=>child.length>=n && played.length>n && played.slice(1,n+1).every((m,i)=>uci(m)===uci(child[i]));
  const targets=(m,t)=>m && m.captured===t.captured && m.to===t.to;
  const saved=t=>!best.slice(0,5).some(m=>m.color===t.color && targets(m,t));
  const action=(kind,reason,afterMoveEnd,alternativeEnd)=>({kind,reason,afterMoveEnd,alternativeEnd});
  const victim=m=>subjectOfAttack({square:m.to,type:m.captured});
  if (check(reply) && answer.piece==='k' && !answer.captured && take.captured && saved(take)
    && child[0].san.endsWith('+') && child[1].piece==='k' && targets(child[2],take)) {
    if (reply.piece==='r' && take.from===reply.to && reply.captured==='p'
      && (take.captured==='p' || (take.captured==='r' && recapture?.to===take.to && recapture.captured==='r'))
      && move.piece==='p' && !move.captured && !targets(counter,reply)) {
      const detail=take.captured==='p'?`이 수순에서 폰 두 개를 잃습니다.`:
        `${recapture.san}로 룩을 되잡아도 ${reply.to}의 폰은 잃습니다.`;
      return action('rook-check-and-sweep',`룩이 ${reply.san}로 폰을 잡으며 체크합니다. 왕이 ${answer.to}로 피하면 ${take.san}로 ${victim(take)} 잡습니다. ${detail} 대안은 ${option.san}입니다.`,take.captured==='r'?4:3,3);
    }
    if (take.captured==='p' && take.to===option.from && option.piece==='p' && !option.captured
      && !reply.captured && reply.to===take.from && isPassedPawn(new Chess(move.before),take.to,move.color)) {
      return action('loses-passer-after-check',`상대가 ${reply.san}로 체크한 뒤 ${answer.san}에 ${take.san}로 통과 폰을 잡습니다. ${option.san}로 폰을 먼저 밀면 이 공격에서 벗어납니다.`,3,3);
    }
    if (['n','b','r'].includes(take.captured) && !reply.captured && check(option)
      && option.from===take.to && option.piece===take.captured
      && !(recapture?.to===take.to && recapture.captured) && !child[3]?.captured
      && !new Chess(take.after).moves({verbose:true}).some(m=>m.to===take.to && m.captured
        && !new Chess(m.after).moves({verbose:true}).some(r=>r.to===m.to && r.captured))) {
      return action('leaves-piece-to-check',`${option.san}로 먼저 체크하면서 ${victim(take)} 피할 수 있었습니다. 실전에서는 상대가 ${reply.san}로 먼저 체크하고 ${answer.san} 뒤 ${take.san}로 그 기물을 잡습니다.`,3,3);
    }
    if (!reply.captured && option.piece===take.captured && option.to===take.from && option.captured===take.piece
      && take.to===option.from && recapture?.to===take.to && recapture.captured===take.piece
      && finish?.captured && finish.to===move.to && confirms(5)) {
      return action('check-before-countertrade',`${option.san}로 먼저 교환할 기회가 있었습니다. 상대가 ${reply.san}로 체크하면 ${answer.san} ${take.san} ${recapture.san} 뒤 ${finish.san}로 ${victim(finish)} 되잡습니다.`,5,3);
    }
  }
  if (!confirms(1))return null;
  if (move.piece==='p' && !move.captured && reply.captured==='p' && reply.to===move.to && reply.piece==='p'
    && answer.piece==='p' && answer.to===move.to && answer.captured==='p'
    && take.to===move.to && take.captured==='p' && check(take) && !recapture?.captured
    && confirms(3) && /[kq]/.test(option.flags) && !new Chess(take.after).moves({verbose:true}).some(m=>m.to===take.to && m.captured)) {
    return action('pawn-trade-ends-in-check',`${reply.san} ${answer.san} 뒤 ${take.san}로 상대가 폰을 하나 더 잡으며 체크합니다. ${option.san}로 먼저 캐슬링하면 왕이 이 공격선에서 벗어납니다.`,3,3);
  }
  if (!move.captured && !check(move) && reply.captured===move.piece && reply.to===move.to
    && ['b','n','r','q'].includes(move.piece) && option.from===move.from && !option.captured
    && !answer.captured && !child[1].captured && !new Chess(reply.after).moves({verbose:true}).some(m=>m.to===reply.to && m.captured)
    && !new Chess(option.after).moves({verbose:true}).some(m=>m.to===option.to && m.captured)) {
    return action('unprotected-landing',`상대가 ${reply.san}로 ${victim(reply)} 잡으면 곧바로 되잡을 수 없습니다. 같은 기물을 ${option.to}로 옮기면 바로 잡히지 않습니다.`,1,2);
  }
  if (reply.captured==='p' && ['2','7'].includes(reply.to[1]) && reply.to[1]===(move.color==='w'?'7':'2')
    && !answer.captured && !child[1].captured && saved(reply) && move.piece==='r'
    && option.piece==='r' && new Chess(follow.after).get(reply.to)?.type==='p'
    && isPassedPawn(new Chess(move.after),reply.to,move.color)
    && !new Chess(reply.after).moves({verbose:true}).some(m=>m.to===reply.to && m.captured)) {
    return action('loses-promotion-threat',`${reply.san} 한 수로 승격을 앞둔 ${reply.to}의 통과 폰이 사라집니다. ${option.san} ${counter.san} ${follow.san} 수순에서는 이 폰을 남겨 승격을 노릴 수 있습니다.`,1,3);
  }
  if (/[kq]/.test(move.flags) && option.piece==='p' && reply.piece==='p' && ['n','b'].includes(reply.captured)
    && uci(counter)===uci(reply) && answer.captured==='p' && answer.to===reply.to && take.to===reply.to
    && take.captured===answer.piece && follow.from===option.to && ['n','b'].includes(follow.captured) && confirms(3)) {
    return action('castle-before-counterattack',`캐슬링하면 ${reply.san}로 ${victim(reply)} 잃습니다. ${answer.san}에도 ${take.san}로 다시 잡힙니다. 먼저 ${option.san}로 반격하면 ${counter.san}에 ${follow.san}로 ${victim(follow)} 잡을 수 있습니다.`,3,3);
  }
  if (move.piece==='q' && !move.captured && ['b','n'].includes(reply.captured)
    && answer.piece==='q' && take.captured==='q' && take.piece==='q' && take.to===answer.to
    && recapture?.to===take.to && recapture.captured==='q' && confirms(4) && saved(reply)
    && option.captured==='q' && counter.captured==='q' && follow.captured==='r' && follow.from===reply.to) {
    return action('loses-piece-before-queen-trade',`${reply.san}로 ${victim(reply)} 먼저 잃습니다. ${answer.san} ${take.san} ${recapture.san}로 퀸을 맞바꿔도 그 손해는 남습니다. ${option.san} ${counter.san}부터 두면 그 기물로 ${follow.to}의 룩을 잡을 수 있습니다.`,4,3);
  }
  return null;
}

// In a lost position the winning probability is almost flat. Look for
// a concrete new cost of delaying king safety in both played lines.
export function delayedKingSafety(played,best,child) {
  const [move,reply,answer,take,escape]=played,[option,counter,follow,last]=best;
  if (option?.piece!=='k' || option.captured || !last || !escape || child.length<4
    || uci(reply)!==uci(child[0]) || new Chess(move.before).isCheck()
    || move.captured || move.promotion || counter.promotion || counter.san.endsWith('+'))return null;
  const check=m=>m.san.endsWith('+');
  const agrees=n=>played.slice(1,n+1).every((m,i)=>uci(m)===uci(child[i]));
  if (check(move) && !reply.captured && !answer.captured && !take.captured && escape.piece==='k'
    && check(take) && uci(option)===uci(escape) && uci(escape)===uci(child[3])
    && check(child[2]) && take.piece===child[2].piece) {
    const castle=/[kq]/.test(take.flags) && uci(counter)===uci(take);
    if (castle || reply.piece==='k' && take.piece==='p' && uci(take)===uci(child[2])) {
      const cost=castle?`${reply.san}로 막고 ${answer.san} 뒤 ${take.san}로 캐슬링하면서 체크합니다.`:
        `왕이 ${reply.to}로 피한 뒤 ${answer.san}에 ${take.san}로 폰을 밀며 체크합니다.`;
      return {kind:'returns-check-with-tempo',afterMoveEnd:4,alternativeEnd:2,
        reason:`${move.san}로 체크해도 상대는 ${cost} 결국 왕이 ${escape.to}로 이동합니다. 처음부터 ${option.san}로 피하면 ${counter.san} 뒤 바로 다음 수를 둘 수 있습니다.`};
    }
  }
  if (!agrees(2))return null;
  if (move.piece==='q' && check(move) && check(answer) && answer.to===move.from && answer.from===move.to
    && !reply.captured && !take.captured && reply.piece!=='k' && take.piece!=='k' && agrees(3)
    && follow.captured==='q' && follow.piece==='q' && last.to===follow.to && last.captured==='q') {
    return {kind:'checks-instead-of-trading-queens',afterMoveEnd:3,alternativeEnd:4,
      reason:`상대가 ${reply.san}로 막으면 퀸이 ${answer.san}로 제자리로 돌아와도 ${take.san}로 다시 막습니다. ${option.san}로 왕을 옮기면 ${counter.san}에 ${follow.san} ${last.san}로 퀸을 교환할 수 있습니다.`};
  }
  if (reply.captured && reply.captured===reply.piece && answer.captured===reply.piece
    && answer.piece==='p' && answer.to===reply.to && take.captured==='p' && take.to===answer.to
    && check(take) && escape.piece==='k' && agrees(3) && best.slice(1,4).every(m=>!m.captured)) {
    return {kind:'recapture-allows-check',afterMoveEnd:4,alternativeEnd:4,
      reason:`${reply.san} ${answer.san}로 교환하면 상대가 ${take.san}로 ${take.to}의 폰까지 잡으며 체크합니다. ${option.san}로 먼저 왕을 옮긴 수순에서는 ${counter.san} ${follow.san} ${last.san}까지 기물 손실을 피합니다.`};
  }
  if (check(reply) && !reply.captured && answer.captured===reply.piece && answer.to===reply.to
    && answer.piece==='r' && ['n','b'].includes(reply.piece) && take.to===answer.to && take.captured==='r'
    && child[2].to===answer.to && child[2].captured==='r' && best.slice(1,4).every(m=>!m.captured)
    && !new Chess(option.after).moves({verbose:true}).some(m=>uci(m)===uci(reply) && check(m))) {
    return {kind:'check-costs-exchange',afterMoveEnd:3,alternativeEnd:4,
      reason:`${reply.san} 체크에 ${answer.san}로 대응하면 ${take.san} 뒤 룩을 ${pieceNames[reply.piece]}${reply.piece==='n'?'와':'과'} 바꾸게 됩니다. ${option.san}로 왕을 먼저 옮기면 ${reply.to}에서의 체크를 피할 수 있습니다.`};
  }
  return null;
}

export function criticalMovePurpose(move,played,alternative) {
  const other=alternative[0], reply=played[1];
  if (!other || !reply || move.promotion || move.san.startsWith('O-O'))return null;
  const before=new Chess(move.before),after=new Chess(move.after);
  const defense=interposition(move,before,after,played,alternative);
  if (defense) return defense;
  const timing=defendingKing(move,before,after,played,alternative)
    || preservesRookAttack(move,played,alternative) || bishopThreat(move,before,after,played,alternative)
    || racingTempi(move,played,alternative) || advancesBesideRook(move,played,alternative);
  if (timing) return timing;
  const breaking=pawnShieldBreak(move,played), capture=checkingCapture(move,played);
  if (breaking || capture) return breaking||capture;
  const exchange=pawnCapturesAfterAttack(move,before,after,played,alternative)
    || kingEnablesPawnCapture(move,played,alternative) || exchangesBeforeRookMove(move,played,alternative)
    || bishopClearsRookDefense(move,played,alternative) || queenFreesRookAndDefends(move,before,after,played,alternative);
  if (exchange) return exchange;
  if (move.piece==='q' && !move.captured && !move.san.endsWith('+')) {
    const targets=attackedBy(after,move.to,opponent(move.color)).filter(piece=>piece.type!=='k'
      && !before.attackers(piece.square,move.color).includes(move.from));
    const weight={p:1,n:3,b:3,r:5,q:9};
    const top=targets.sort((a,b)=>weight[b.type]-weight[a.type]).slice(0,2);
    const otherBoard=new Chess(other.after);
    if (top.length===2 && weight[top[0].type]+weight[top[1].type]>=8 && (top[1].type!=='p' || top[0].type==='q')
      && !top.every(piece=>otherBoard.attackers(piece.square,move.color).includes(other.to))) {
      return {kind:'queen-double-threat',end:1,
        reason:`${move.to}의 퀸이 ${targetText(top[0])}·${targetText(top[1])}${top[1].type==='n'?'를':'을'} 동시에 노리는 포크입니다.`};
    }
  }
  const passer=createsOutsidePasser(played,alternative);
  if (passer) return passer;
  const rook=activeRook(move,before,after,alternative);
  if(rook)return {...rook,end:1};
  const hold=defendsAdvancedPawn(move,before,after,played,alternative)
    || defendsPasserAgainstRook(move,played,alternative) || blocksPasserForKing(move,played,alternative);
  if (hold) return hold;
  const attack=checkingRook(move,played,alternative,before,after);
  if (attack) return attack;
  if (move.piece==='p' && !move.captured && reply.piece==='n' && after.attackers(reply.from,move.color).includes(move.to)
    && !before.attackers(reply.from,move.color).includes(move.from)) {
    const front=move.to[0]+(Number(move.to[1])+(move.color==='w'?1:-1));
    const opposingPawn=after.get(front);
    const stopsAdvance=opposingPawn?.type==='p' && opposingPawn.color!==move.color;
    if (alternative[1]?.from===reply.from && !stopsAdvance) return null;
    return {kind:'pawn-attacks-knight',end:1,
      reason:`${move.to}로 폰을 전진시켜 ${reply.from}의 나이트를 공격합니다.`
        +(stopsAdvance?` ${front}의 상대 폰이 앞으로 나오는 길도 막습니다.`:` 나이트는 ${reply.to}로 이동합니다.`)};
  }
  return reinforcesQueen(move,before,after,played,alternative) || rookBattery(move,before,after,alternative)
    || bishopPawnEntry(move,before,after,played,alternative);
}

export function contestedPawnAdvance(move,played,best) {
  const [push]=best;
  const reply=played[1];
  if (push?.piece!=='p' || push.captured || push.promotion || reply?.piece!=='p' || reply.captured
    || reply.promotion || push.to!==reply.to || push.from[0]!==push.to[0] || reply.from[0]!==reply.to[0]
    || Math.abs(Number(push.from[1])-Number(reply.from[1]))!==2) return null;
  return { square:push.to, advance:push.san, afterMoveEnd:1, alternativeEnd:Math.min(3,best.length),
    reason:`${push.from} 폰을 ${push.to}로 먼저 밀 수 있었습니다. ${move.san} 뒤에는 상대가 ${reply.from} 폰으로 ${reply.to} 칸을 차지해 이 폰의 전진을 막습니다.` };
}

// Losing the race to a square is not necessarily losing the position.
// Both searches must identify the same concrete source of counterplay.
export function playAfterBlockade(played,child,{winning,level}) {
  const [move,block]=played;
  if(!child[1] || uci(child[0])!==uci(block) || !played[2] || uci(child[1])!==uci(played[2]))return null;
  for(let i=1;i<Math.min(8,child.length);i+=2) {
    const step=child[i];
    if(!played.slice(2,9).some(s=>uci(s)===uci(step) && s.captured===step.captured))continue;
    const line=child.slice(0,i+1).map(s=>s.san).join(' ');
    if(winning && step.piece==='p' && !step.captured && step.to[1]===(move.color==='w'?'7':'2')
      && isPassedPawn(new Chess(step.after),step.to,step.color)) {
      return {end:i+1,reason:`그래도 ${line}로 이어지면 ${step.to}의 통과 폰이 승격을 한 칸 앞둡니다.`};
    }
    if(level && move.piece==='p' && step.piece==='p' && step.from===move.to && step.captured==='p'
      && ['d4','e4','d5','e5'].includes(step.to)) {
      return {end:i+1,reason:`대신 ${line}처럼 ${move.to}의 폰으로 중앙의 ${step.to} 폰을 잡을 수 있습니다.`};
    }
  }
  return null;
}

export function exposedKingAfterMove(move,played,best) {
  if (move.piece!=='k' || move.captured || move.san.startsWith('O-O') || played.length<4 || best.length<3) return null;
  const preparing=played[1];
  if (preparing.piece!=='b' || preparing.san.endsWith('+')) return null;
  const check=played.slice(2,6).find(step=>step.color!==move.color && step.piece==='b' && step.san.endsWith('+')
    && step.from===preparing.to);
  const end=played.indexOf(check);
  if (!check || best.slice(1,end+1).some(step=>step.color!==move.color && step.san.endsWith('+'))) return null;
  const retreat=played.slice(2,end+2).find(step=>step.color===move.color && step.piece==='k'
    && Math.abs(Number(step.to[1])-Number(move.from[1]))<Math.abs(Number(move.to[1])-Number(move.from[1])));
  if (!retreat) return null;
  const forward=move.color==='w'?1:-1;
  if ((Number(move.to[1])-Number(move.from[1]))*forward<=0) return null;
  return {retreat:retreat.to,retreatBeforeCheck:played.indexOf(retreat)<end,preparing:preparing.san,check:check.san,
    afterMoveEnd:Math.max(end,played.indexOf(retreat)),alternativeEnd:Math.min(4,best.length)};
}

export function pawnExchangeAdmitsQueenChecks(move,played,best) {
  const [push]=best;
  const [,queen]=played;
  if (move.piece!=='p' || move.captured!=='p' || move.promotion || !push || push.piece!=='p'
    || push.captured || push.from!==move.from || push.to[0]!==move.from[0] || push.to[1]!==move.to[1]
    || queen?.piece!=='q' || queen.captured!=='p' || queen.to!==move.to) return null;
  const first=played.findIndex((step,i)=>i>1 && i<5 && step.from===queen.to
    && step.piece==='q' && step.color===queen.color && step.san.endsWith('+'));
  if (first<0) return null;
  const chase=played[first];
  const last=played.findIndex((step,i)=>i>first && i<11 && step.piece==='q'
    && step.color===queen.color && step.san.endsWith('+') && step.to!==chase.to);
  if (last<0) return null;
  const defended=new Chess(push.after);
  const attempt=defended.moves({square:queen.from,verbose:true}).find(step=>step.to===chase.to
    && step.piece==='q' && step.san.endsWith('+'));
  if (!attempt) return null;
  defended.move(uci(attempt));
  const refutation=defended.moves({square:push.to,verbose:true}).find(step=>step.piece==='p'
    && step.to===chase.to && step.captured==='q');
  if (!refutation) return null;
  return {afterMoveEnd:last,alternativeEnd:Math.min(4,best.length),recapture:queen.san,firstCheck:chase.san,
    lastCheck:played[last].san,push:push.san,checkSquare:chase.to,refutation:refutation.san};
}

export function bishopLetsRookCheck(move,played,best) {
  const [exchange,retake]=best;
  if (move.piece!=='b' || move.captured || move.san.endsWith('+') || exchange?.piece!=='r'
    || exchange.captured!=='r' || retake?.piece!=='r' || retake.captured!=='r' || retake.to!==exchange.to) return null;
  const before=new Chess(move.before),after=new Chess(move.after),enemy=opponent(move.color);
  const entry=played.find((step,i)=>i>1 && i<8 && step.color===enemy && step.piece==='r'
    && step.from===retake.from && !step.captured && step.san.endsWith('+')
    && before.attackers(step.to,move.color).includes(move.from) && !after.attackers(step.to,move.color).includes(move.to));
  if (!entry) return null;
  const atCheck=new Chess(entry.after);
  const king=pieces(atCheck).find(piece=>piece.type==='k' && piece.color===move.color);
  if (!king || !atCheck.attackers(king.square,enemy).includes(entry.to)) return null;
  return {afterMoveEnd:played.indexOf(entry),alternativeEnd:2,square:entry.to,rook:entry.san,trade:exchange.san,retake:retake.san};
}

export function backedRookEntry(move,front,played) {
  const attack=played.findIndex((step,i)=>i>0 && i<10 && step.from===front && step.piece==='r'
    && step.color===move.color && step.to[0]===move.to[0] && step.san.endsWith('+'));
  if (attack<1) return null;
  const entry=played[attack],capture=played[attack+1];
  if (capture?.to!==entry.to || capture.captured!=='r') return null;
  const back=played.findIndex((step,i)=>i>attack+1 && i<=attack+5 && step.from===move.to
    && step.piece==='r' && step.color===move.color && step.to===capture.to);
  if (back<0 || played.slice(1,attack).some(step=>step.from===front || step.from===move.to)
    || played.slice(attack+2,back).some(step=>step.from===move.to || step.from===capture.to)
    || played[back].captured!==capture.piece) return null;
  return {end:back,entry:entry.san,capture:capture.san,retake:played[back].san};
}

export function closesRookEntry(move,entry,played) {
  let rook=entry.from;
  for (const [index,step] of played.slice(0,12).entries()) {
    if (step.color===move.color && step.from===rook && step.piece==='r') {
      if (step.to===entry.to && step.san.endsWith('+')) return null;
      rook=step.to;
    }
    if (step.color===move.color) continue;
    if (step.to===rook && step.captured==='r') return {end:index,close:step.san,trade:true};
    if (step.piece==='b' && new Chess(step.after).attackers(entry.to,step.color).includes(step.to)
      && !new Chess(step.before).attackers(entry.to,step.color).includes(step.from)) {
      return {end:index,close:step.san,trade:false};
    }
  }
  return null;
}

export function opensFileForOpponent(move,played,best) {
  const [hold]=best, [,recapture]=played;
  if (move.piece!=='p' || move.captured!=='p' || hold?.piece!=='p' || hold.from!==move.from
    || hold.captured || recapture?.piece!=='p' || recapture.captured!=='p'
    || recapture.to!==move.to || recapture.from[0]!==move.from[0]) return null;
  const openedFile=move.from[0];
  const entry=played.slice(2,WINDOW).find(step=>step.color!==move.color && step.piece==='r' && step.to[0]===openedFile
    && !pieces(new Chess(step.after)).some(piece=>piece.type==='p' && piece.square[0]===openedFile));
  if (!entry || new Chess(hold.after).get(hold.to)?.color!==move.color) return null;
  return {file:openedFile,entry:entry.san,hold:hold.san,afterMoveEnd:played.indexOf(entry),alternativeEnd:Math.min(4,best.length)};
}

export function pawnThreatEscape(move,played,best) {
  const [push,capture,escape]=best;
  if (push?.piece!=='p' || push.captured || capture?.piece!=='n' || capture.captured!=='p'
    || escape?.piece!=='k' || escape.captured || !new Chess(push.after).attackers(capture.from,move.color).includes(push.to)) return null;
  const position=new Chess(move.before);
  if (!position.attackers(escape.to,opponent(move.color)).includes(capture.from)
    || position.moves({square:escape.from,verbose:true}).some(step=>step.to===escape.to)) return null;
  const firstReply=played[1],stillTrapped=played.slice(1,4).every(step=>step.from!==capture.from && step.from!==escape.from);
  if (!firstReply || !stillTrapped || !new Chess(move.after).attackers(escape.to,opponent(move.color)).includes(capture.from)) return null;
  return {push:push.san,knight:capture.from,capture:capture.san,escape:escape.san,
    afterMoveEnd:Math.min(3,played.length-1),alternativeEnd:3};
}

export function missedFlankPawn(move,played,best) {
  const [take,rook,advance]=best;
  if (take?.captured!=='p' || take.piece==='p' || rook?.piece!=='r' || rook.to[0]!==take.to[0]
    || advance?.piece!=='p' || advance.captured || take.to===move.to || rook.captured) return null;
  const pawn=take.to, position=new Chess(move.before), enemy=opponent(move.color);
  const king=pieces(position).find(piece=>piece.color===move.color && piece.type==='k');
  const rank=Number(pawn[1]), f=move.color==='w'?-1:1;
  if (Math.abs(file(pawn)-file(king.square))>1 || Math.abs(rank-Number(king.square[1]))>3
    || !position.attackers(advance.to,enemy).includes(pawn)) return null;
  const [reply]=played.slice(1);
  if (reply?.piece!=='r' || reply.to[0]!==pawn[0] || reply.captured) return null;
  const replyBoard=new Chess(reply.after);
  if (replyBoard.get(pawn)?.type!=='p' || replyBoard.get(pawn)?.color!==enemy
    || !replyBoard.attackers(pawn,enemy).includes(reply.to)) return null;
  const push=played.slice(2,WINDOW).find(step=>step.from===pawn && step.piece==='p' && step.color===enemy && Number(step.to[1])===rank+f);
  return {pawn,guardedSquare:advance.to,take:take.san,rook:reply.san,afterMoveEnd:push?played.indexOf(push):1,alternativeEnd:3};
}

export function missedKnightInvasion(move,played,best) {
  const [jump,defense,check]=best, reply=played[1];
  if (jump?.piece!=='n' || jump.captured || defense?.piece!=='p' || defense.captured
    || !reply || uci(reply)!==uci(defense) || check?.from!==jump.to || !check.san.endsWith('+')) return null;
  if (!new Chess(reply.after).attackers(jump.to,reply.color).includes(reply.to)) return null;
  return {jump:jump.san,pawn:reply.san,block:jump.to,check:check.san,afterMoveEnd:1,alternativeEnd:3};
}

export function retreatsWithCounterattack(move,played,best) {
  const [escape,enemyReply]=best;
  if (move.captured || !['n','b','r','q'].includes(move.piece) || escape?.from!==move.from || escape.captured
    || !enemyReply || !['n','b','r','q'].includes(enemyReply.piece) || played[1]?.from===enemyReply.from) return null;
  const before=new Chess(move.before),actual=new Chess(move.after),alternative=new Chess(escape.after),threat=enemyReply.from;
  if (!before.attackers(move.from,enemyReply.color).includes(threat)
    || actual.isAttacked(move.to,enemyReply.color) || alternative.isAttacked(escape.to,enemyReply.color)
    || before.attackers(threat,move.color).includes(move.from)
    || !alternative.attackers(threat,move.color).includes(escape.to)
    || actual.attackers(threat,move.color).includes(move.to)) return null;
  return {escape:escape.san,reply:enemyReply.san,threat:targetText({square:threat,type:enemyReply.piece}),afterMoveEnd:1,alternativeEnd:2};
}

export function kingAllowsPawnRun(move,played,best) {
  if (move.piece!=='k' || move.captured || move.san.startsWith('O-O')) return null;
  const [,take,quiet,push]=played, [,otherTake,recapture]=best;
  if (take?.piece!=='p' || take.captured!=='p' || quiet?.captured || push?.from!==take.to
    || push.captured!=='p' || !otherTake || uci(take)!==uci(otherTake) || recapture?.to!==take.to || recapture.captured!=='p') return null;
  const relativeRank=move.color==='w'?Number(push.to[1]):9-Number(push.to[1]);
  if (relativeRank>2 || Math.abs(file(push.to)-file(move.to))>2) return null;
  return {take:take.san,advance:push.san,recapture:recapture.san,afterMoveEnd:3,alternativeEnd:Math.min(5,best.length)};
}

export function supportedAdvanceNearKing(push,capture) {
  if (push?.piece!=='p' || push.captured || push.promotion || capture?.captured!=='p' || push.color===capture.color
    || (push.color==='b'?Number(push.to[1])>3:Number(push.to[1])<6)) return null;
  const after=new Chess(push.after);
  const supporter=after.get(capture.to);
  if (supporter?.type!=='p' || supporter.color!==push.color || !after.attackers(push.to,push.color).includes(capture.to)) return null;
  const king=pieces(after).find(piece=>piece.type==='k' && piece.color===capture.color);
  if (!king) return null;
  return attackedBy(after,push.to,capture.color).find(piece=>piece.type==='p'
    && Math.abs(file(piece.square)-file(king.square))<=1 && Math.abs(Number(piece.square[1])-Number(king.square[1]))<=2) || null;
}

export function knightsEnterNearKing(move,played,alternative) {
  const [,first,reply,second]=played;
  if (!first || !reply || !second || alternative.length<4 || first.piece!=='n' || second.piece!=='n'
    || first.captured || second.captured || first.to===second.from || move.captured || reply.captured) return null;
  const before=new Chess(move.before),after=new Chess(second.after),other=new Chess(alternative[3].after);
  const king=pieces(after).find(piece=>piece.type==='k' && piece.color===move.color);
  if (!king || [first.to,second.to].some(square=>Math.abs(file(square)-file(king.square))>2
    || Math.abs(Number(square[1])-Number(king.square[1]))>3)) return null;
  const target=attackedBy(after,second.to,move.color).find(piece=>['n','b','r','q'].includes(piece.type)
    && before.get(piece.square)?.type===piece.type && !before.attackers(piece.square,second.color).includes(second.from)
    && !other.attackers(piece.square,second.color).some(square=>other.get(square)?.type==='n'));
  if (!target) return null;
  return {first:first.san,second:second.san,target:targetText(target),afterMoveEnd:3,alternativeEnd:4};
}

export function kingAllowsRookChecks(move,played,best) {
  const [defense]=best, [,capture,,check]=played;
  if (move.piece!=='k' || move.captured || defense?.piece!=='k' || defense.captured
    || capture?.piece!=='r' || capture.captured!=='p' || !capture.san.endsWith('+')
    || check?.piece!=='r' || check.from!==capture.to || !check.san.endsWith('+')) return null;
  const safe=new Chess(defense.after);
  const sameCapture=safe.moves({verbose:true}).find(step=>uci(step)===uci(capture));
  if (!sameCapture) return null;
  safe.move(uci(sameCapture));
  if (!safe.moves({verbose:true}).some(step=>step.piece==='k' && step.captured==='r' && step.to===capture.to)) return null;
  const finish=played.slice(4,WINDOW).find(step=>step.color===capture.color && step.from===check.to && step.piece==='r'
    && ['r','q'].includes(step.captured));
  if (!finish || played.slice(4,played.indexOf(finish)).some(step=>step.from===check.to || step.to===check.to)) return null;
  return {capture:capture.san,pawn:capture.to,check:check.san,finish:finish.san,defense:defense.san,
    afterMoveEnd:played.indexOf(finish),alternativeEnd:Math.min(4,best.length)};
}

export function delayedPassedPawnCounterplay(move,played,best) {
  const [push]=best, reply=played[1];
  if (move.piece!=='r' || move.captured || push?.piece!=='p' || push.captured
    || reply?.piece!=='p' || reply.captured || reply.promotion || reply.to[1]!== (reply.color==='w'?'7':'2')) return null;
  const before=new Chess(move.before);
  if (!isPassedPawn(before,push.from,move.color) || !isPassedPawn(before,reply.from,reply.color)) return null;
  const secondPasser=pieces(before).find(piece=>piece.type==='p' && piece.color===reply.color
    && piece.square!==reply.from && Math.abs(file(piece.square)-file(reply.from))>=2
    && piece.square[1]===reply.from[1] && isPassedPawn(before,piece.square,reply.color));
  const counter=best.slice(2,6).find(step=>step.from===push.to && step.piece==='p' && step.color===move.color
    && step.to[1]===(move.color==='w'?'7':'2') && step.san.endsWith('+'));
  if (!secondPasser || !counter) return null;
  return {advance:reply.san,other:secondPasser.square,push:push.san,counter:counter.san,
    counterIndex:best.indexOf(counter),passedFiles:[reply.to[0],secondPasser.square[0]]};
}

export function opensQueenDefense(move,played,best) {
  const [,capture,,queen]=played;
  if (move.piece!=='p' || move.captured || capture?.piece!=='p' || capture.captured!=='p' || capture.to!==move.to
    || queen?.piece!=='q' || queen.captured || !between(queen.from,queen.to,capture.from)) return null;
  const check=best.slice(1,5).find(step=>step.piece==='q' && step.color===move.color && step.san.endsWith('+'));
  if (!check || new Chess(check.before).get(capture.from)?.type!=='p' || played.slice(1,6).some(step=>step.color===move.color && step.san.endsWith('+'))) return null;
  return {capture:capture.san,cleared:capture.from,queen:queen.san,check:check.san,
    afterMoveEnd:3,alternativeEnd:best.indexOf(check)+1};
}

export function createdMaterialTarget(move,played,end) {
  const before=new Chess(move.before),after=new Chess(move.after),enemy=opponent(move.color);
  const recent=played.slice(1,end);
  return recent.find((capture,index)=>{
    if (capture.color!==enemy || !['n','b','r','q'].includes(capture.captured)) return false;
    const target=capture.to;
    const earlier=recent.slice(0,index);
    if (earlier.some(step=>step.from===target || step.to===target)) return false;
    if (target===move.to && capture.captured===move.piece) {
      return !before.isAttacked(move.from,enemy) || index===0 && ['r','q'].includes(move.piece);
    }
    if (before.get(target)?.type!==capture.captured || before.get(target)?.color!==move.color || index!==0) return false;
    return !before.attackers(target,enemy).includes(capture.from)
      || before.attackers(target,move.color).includes(move.from) && !after.attackers(target,move.color).includes(move.to);
  }) || null;
}

export function stopsImmediatePromotion(move,played,alternative) {
  const [,recapture]=played, [,promotion]=alternative;
  if (move.captured!=='p' || !move.flags.includes('c') || !recapture?.captured || recapture.to!==move.to
    || recapture.captured!==move.piece || !promotion?.promotion || promotion.from!==move.to) return null;
  const check=played.slice(2,WINDOW).findIndex(step=>step.color===move.color && step.san.endsWith('+'));
  return {promotion:promotion.san,recapture:recapture.san,
    afterMoveEnd:check<0?Math.min(3,played.length-1):check+2,alternativeEnd:2};
}

export function attackAfterSacrifice(move,offer,moves) {
  const [take]=moves;
  if (take?.to!==offer.square || take.captured!==offer.piece || offer.square===move.to) return null;
  const check=moves.slice(1,WINDOW).find(step=>{
    if (step.color!==move.color || !step.san.endsWith('+') || !step.captured) return false;
    const board=new Chess(step.after), king=pieces(board).find(piece=>piece.type==='k' && piece.color===take.color);
    // The played piece either gives the check itself or takes away the king's
    // legal capture of the checking piece on an adjacent square.
    if (step.from===move.to && step.piece===move.piece) return true;
    const distance=Math.max(Math.abs(file(king.square)-file(step.to)),Math.abs(Number(king.square[1])-Number(step.to[1])));
    return distance===1 && board.get(move.to)?.type===move.piece && board.get(move.to)?.color===move.color
      && board.attackers(step.to,move.color).includes(move.to);
  });
  if (!check) return null;
  const escape=moves[moves.indexOf(check)+1];
  if (!escape) return null;
  const checkDetail=check.from===move.to
    ?`${check.san}로 상대 왕 앞의 기물을 잡으며 체크합니다.`
    :`${check.san}로 상대 왕 앞의 기물을 잡으며 체크할 수 있습니다. ${move.to}의 ${pieceNames[move.piece]}${move.piece==='n'?'가':'이'} 체크하는 기물을 지킵니다.`;
  const end=moves.indexOf(escape)+1,recover=moves[end];
  const retakes=recover && recover.color===move.color && recover.to===take.to && recover.captured===take.piece
    && !moves.slice(1,end).some(s=>s.from===take.to || s.to===take.to);
  const recovery=retakes?` ${escape.san} 뒤에는 ${recover.san}로 ${subjectOfAttack({square:take.to,type:take.piece})} 되잡습니다.`:'';
  return {end:end+Number(!!retakes),reason:`상대가 ${take.san}로 ${subjectOfAttack({square:offer.square,type:offer.piece})} 잡으면 ${checkDetail}${recovery}`};
}
