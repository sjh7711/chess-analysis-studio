import { isPassedPawn } from './endgame-evidence.js';
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { ko, pieceObject, withCounterCapture, attacks, check, decision, moveText, names, passed, prefix, quiet, same, sameTarget, takes, target } from './line-comparison.js';

// A check changes the value of a tempo. Compare the first move each
// side is free to play after the king escapes, including interpositions.
// The independently searched line confirms the resource, not necessarily
// every intervening king step. Keep the quoted moves on one playable PV.
const passedPawnAt=(m,sq)=>isPassedPawn(new Chess(m.after),sq,m.color);
const king=m=>m?.piece==='k';
const castle=m=>m?.san.startsWith('O-O');
const checks=(line,i)=>check(line[i]) && check(line[i+2]);
const runs=(line,i)=>checks(line,i) && king(line[i+1]) && king(line[i+3]);
const shows=(line,m,end)=>line.slice(1,end).some(v=>same(v,m));
const pawn=m=>m?.piece==='p' && quiet(m);
const onlyKings=(p,q)=>king(p) && king(q) && quiet(p) && quiet(q);
const sketch=(kind,key,reason,end,alt)=>decision(kind,key,reason,end,alt);

function evade(p,b,c,{won,lost,level,leading}){
  const [m,r,a,s,t,u]=p,[other,j,k,l]=b;
  const otherKing=king(other) && !castle(other);
  if(!king(m)){
    if(otherKing && m.piece==='q' && quiet(m) && level && runs(p,1) && checks(b,2)
      && r.piece==='q' && s.piece==='q' && k.piece==='q' && c[1] && !c[1].captured && !check(c[1])){
      return sketch('queen-block-or-countercheck','excellent',
        ko`퀸으로 막으면 ${moveText(p.slice(1),4)}처럼 왕이 계속 체크를 받을 수 있습니다. ${other.san}로 피하는 수순에서는 ${j.san} 뒤 ${k.san} ${l.san} ${b[4].san}로 이쪽이 체크를 이어 갑니다.`,4,5);
    }
    if(!otherKing || !quiet(m) || !check(r) || !same(r,c[1]))return null;
    if(takes(m,r) && takes(r,a) && king(a) && prefix(p,c,3) && quiet(j) && lost){
      return sketch('exposed-recapture','good',
        ko`체크를 막은 ${m.to} ${pieceObject(m)} 상대가 ${r.san}로 잡습니다. ${a.san}로 되잡으면 왕이 앞으로 나옵니다. ${other.san}로 바로 피하는 수순에서는 그 기물을 남길 수 있습니다.`,2,2);
    }
    if(won && !leading && r.piece==='q' && king(a) && king(c[2])
      && m.piece==='b' && !r.captured && attacks(r,m.to) && runs(b,1)){
      return sketch('counterattack-block-checked','good',
        ko`${m.to}에서 체크를 막았지만 ${r.san}로 퀸이 체크를 이어 가며 ${m.to}까지 겨냥합니다. ${other.san}로 피하면 ${pieceObject(m)} 그 자리에 내놓지 않아도 됩니다.`,2,2);
    }
    return null;
  }
  if(!otherKing)return null;
  if(!leading && onlyKings(m,other)){
    // A capture with check in just one branch can cost a whole move.
    if(pawn(a) && r.captured && !check(r) && sameTarget(r,l) && check(l)
      && check(j) && king(k) && prefix(p,c,3) && passed(a)){
      return sketch('escape-gains-pawn-tempo','best',
        ko`${other.san} 뒤에는 ${j.san} ${k.san} ${l.san}로 상대가 체크를 걸며 ${target(r)} 잡습니다. ${m.san}로 피하면 ${r.san}가 체크가 아니어서 곧바로 ${a.san}로 통과폰을 밀 수 있습니다.`,2,4);
    }
    if(quiet(r) && r.piece!=='k' && attacks(m,r.from) && r.from===c[1].from
      && quiet(c[1]) && !attacks(other,r.from)){
      if(check(a) && check(j) && j.from===r.from && king(k) && same(a,b[4]) && prefix(p,c,4) && pawn(t)){
        return sketch('evasion-with-countercheck','excellent',
          ko`왕이 ${r.from} ${pieceObject(r)} 공격해 ${r.san}에 바로 ${a.san}로 반격합니다. ${s.san} 뒤에는 ${t.san}로 폰을 밀 수 있습니다. ${other.san}로 피하면 ${j.san}를 먼저 받아야 합니다.`,4,5);
      }
      if(won && a?.captured==='p' && a.piece==='r'
        && new Chess(m.before).attackers(m.from,r.color).includes(r.from)
        && k?.captured==='p' && k.piece===a.piece && k.from===a.from){
        return sketch('king-attacks-checker','best',
          ko`체크를 건 ${r.from} ${pieceObject(r)} 왕으로 직접 공격합니다. ${r.san}로 물러나면 ${a.san}로 폰을 잡습니다. ${other.san}로 피할 때와 달리 왕이 기물을 쫓으며 전진합니다.`,2,3);
      }
    }
    if(!check(r) && r.piece==='n' && r.captured && same(r,j) && prefix(p,c,2)
      && check(s) && check(c[3]) && l && !check(l) && quiet(k)){
      return sketch('check-after-knight-capture','good',
        ko`두 길 모두 ${r.san}로 ${target(r)} 내줍니다. ${a.san} 뒤에는 ${s.san}로 또 체크를 받지만 ${moveText(b,4)}로 진행하면 바로 다음 체크는 피합니다.`,3,4);
    }
    if(checks(p,1) && r.piece==='r' && s.piece==='r' && king(a) && quiet(t) && !king(t)
      && u?.captured==='p' && prefix(p,c,6) && runs(b,1) && sameTarget(u,b[7])){
      return sketch('double-rook-block','good',
        ko`${r.san} ${a.san} ${s.san} 뒤 ${t.san}로 가로막는 사이 ${u.san}로 ${target(u)} 잃습니다. ${other.san}로 피하면 ${moveText(b.slice(1),4)}로 왕이 직접 피하면서 폰을 조금 더 오래 지킵니다.`,5,8);
    }
    if(r.captured==='p' && same(r,j) && prefix(p,c,2) && quiet(a) && a.piece==='r' && k?.piece==='r'
      && same(k,c[2]) && !sameTarget(t,c[4]) && sameTarget(b[4],c[4]) && sameTarget(u,b[5]) && sameTarget(u,c[5])
      && t?.captured==='p' && u?.captured==='p' && b[4].captured==='p'){
      return sketch('king-route-rook-pawn-trade','excellent',
        ko`어느 쪽으로 피하든 ${r.san} 뒤 룩으로 폰을 노릴 수 있습니다. ${moveText(p.slice(2),4)}에서는 ${t.to}와 ${u.to} 폰을 맞바꾸고, ${other.san} 쪽에서는 ${b[4].san} ${b[5].san}로 교환합니다.`,5,6);
    }
  }
  if(!leading && level && runs(p,1) && check(u) && check(j) && k?.piece==='r'
    && takes(k,l) && takes(l,b[4]) && c[2]?.piece==='r' && takes(c[2],c[3]) && takes(c[3],c[4])){
    return sketch('king-loop-or-rook-trade','excellent',
      ko`${moveText(p,6)}로 체크가 이어질 수 있습니다. ${other.san}에는 ${moveText(b.slice(1),4)}로 룩을 맞바꾸면서 체크를 끊는 길도 있습니다.`,5,5);
  }
  if(!leading)return null;
  if(onlyKings(m,other) && same(r,j) && prefix(p,c,2) && r.piece==='r'){
    if(r.captured==='p' && prefix(p,c,5) && king(t) && t.to===m.from && king(k)
      && king(b[4]) && b[4].to===other.to && quiet(a) && !king(a)){
      return sketch('king-returns-after-pawn-loss','excellent',
        ko`${r.san}로 폰을 잃은 뒤 ${a.san} ${s.san} ${t.san}로 왕이 원래 자리로 돌아옵니다. ${other.san}로 피해도 ${j.san}를 막지 못하고 ${k.san} ${l.san} ${b[4].san}로 왕이 다시 돌아옵니다.`,4,5);
    }
    if(quiet(r) && level && a?.piece==='n' && k?.piece==='n' && a.from===k.from && same(c[2],k)
      && pawn(s) && same(s,c[3]) && pawn(l) && attacks(r,a.from)){
      return sketch('save-knight-after-rook-attack','excellent',
        ko`두 수순 모두 ${r.san}로 ${a.from} 나이트가 공격받습니다. ${m.san} 뒤에는 ${a.san}, ${other.san} 뒤에는 ${k.san}로 나이트를 살릴 수 있습니다.`,2,3);
    }
    if(lost && quiet(r) && pawn(a) && takes(a,s) && pawn(t) && passed(t) && shows(c,t,6) && same(t,b[6]) && king(k)){
      return sketch('advance-before-king-march','excellent',
        ko`${r.san} 뒤 ${a.san} ${s.san}로 폰 하나를 내주며 ${t.san}로 다른 통과폰을 전진시킵니다. ${other.san} 쪽에서는 ${k.san}로 왕을 먼저 옮긴 뒤 같은 폰을 밉니다.`,4,7);
    }
  }
  if(lost && onlyKings(m,other) && runs(b,1) && check(b[5]) && checks(p,2) && checks(c,2) && king(r) && king(c[1])){
    return sketch('switch-checking-sides','excellent',
      ko`${other.san} 쪽에서는 ${moveText(b.slice(1),5)}로 계속 체크를 받습니다. ${m.san} 뒤 상대 왕이 ${r.to}로 오면 오히려 ${a.san} ${s.san} ${t.san}로 체크를 이어 갈 수 있습니다.`,4,6);
  }
  if(m.captured==='p' && !other.captured && lost && r.captured==='p' && j.piece==='q' && l?.captured==='p'
    && r.piece==='q' && sameTarget(m,b[4]) && c.slice(1,5).some(x=>sameTarget(x,r)) && shows(c,a,6) && quiet(a)){
    return sketch('king-takes-before-queen','excellent',
      ko`왕이 ${target(m)} 바로 잡지만 상대 퀸도 ${r.san}로 폰을 가져갑니다. ${other.san}로 피한 뒤에도 ${l.san} ${b[4].san}로 서로 폰 하나씩을 잡습니다.`,2,5);
  }
  if(won && m.captured==='p' && r.captured==='p' && prefix(p,c,3) && check(a) && a.piece==='q'
    && check(j) && sameTarget(m,k) && t?.captured==='r' && attacks(a,t.to) && j.from===t.to && l?.from===j.to){
    return sketch('take-before-rook-escapes','excellent',
      ko`${other.san}에는 ${j.san} ${k.san} ${l.san}로 룩이 빠져나갑니다. 지금 ${target(m)} 잡으면 ${r.san}에 ${a.san}로 왕과 룩을 함께 노릴 수 있어 ${s.san} 뒤 ${t.san}로 룩을 잡습니다.`,4,4);
  }
  return null;
}


// In a race, count actual pawn moves and checks, not distance from
// the centre. A pawn must still qualify as passed after advancing.
function kingPlan(p,b,c,{won,lost,leading,level,top,actual,child}){
  const [m,r,a,s,t,u,v]=p,[other,j,k,l]=b;
  if(!king(m) || !quiet(m))return null;
  if(castle(m)){
    if(won && leading && checks(p,2) && a.captured==='p' && prefix(p,c,5)
      && runs(b,1) && sameTarget(a,b[6])){
      return sketch('castle-before-queen-checks','excellent',
        ko`캐슬링으로 왕을 피신시키면 ${r.san}에 ${a.san}로 폰을 잡으며 체크합니다. ${other.san}부터 두면 ${moveText(b.slice(1),4)}로 왕이 쫓긴 뒤에야 같은 폰을 잡습니다.`,4,7);
    }
    if(won && leading && a?.piece==='r' && a.from[1]===m.from[1] && quiet(a)
      && other.piece==='q' && same(t,other) && castle(b[6]) && c[4]?.piece==='r' && c[4].from===a.from && c[4].captured){
      return sketch('castle-activates-rook','excellent',
        ko`캐슬링으로 룩이 ${a.from}에 와서 ${r.san} 뒤 ${a.san}로 중앙에 합류합니다. 퀸부터 움직이는 ${other.san} 수순에서도 ${b[5].san} 뒤에 캐슬링할 수 있습니다.`,2,7);
    }
    if(level && !leading && other.piece==='r' && castle(k) && same(r,l) && same(a,b[4]) && prefix(p,c,5)
      && r.piece==='n' && t.piece==='k' && a.piece==='b' && attacks(r,a.from)){
      return sketch('castle-before-rook-development','good',
        ko`${r.san}로 비숍이 공격받아 ${a.san}로 피하고 ${s.san} 뒤 왕을 다시 ${t.to}로 옮깁니다. ${moveText(b,3)} 순서라면 같은 나이트 공격을 받기 전에 룩까지 전개합니다.`,4,5);
    }
    return null;
  }
  if(!leading && won && check(r) && king(a) && a.to===m.from && prefix(p,c,3) && runs(b,2)
    && other.piece==='r' && attacks(m,r.from) && r.piece==='r'){
    return sketch('king-chase-rebuffed','good',
      ko`${r.from} 룩을 쫓으려 했지만 ${r.san}에 ${a.san}로 왕이 원래 자리로 돌아갑니다. ${other.san}부터 두면 ${j.san} 뒤 ${moveText(b.slice(2),3)}로 상대 왕을 몰아갈 수 있습니다.`,2,5);
  }
  if(!leading && won && check(r) && king(a) && prefix(p,c,3) && check(t) && same(c[4],t)
    && k?.promotion && takes(k,l) && takes(l,b[4]) && a.to===k.to && attacks(m,k.from) && passedPawnAt(m,k.from)){
    return sketch('king-guards-promotion','excellent',
      ko`${k.from} 폰을 왕으로 지키며 ${r.san}에 ${a.san}로 승격 칸을 막습니다. 이후 ${t.san}로 역체크할 수 있습니다. 더 직접적인 길은 ${moveText(b,5)}로 승격한 퀸을 상대 룩과 바꾸는 것입니다.`,4,5);
  }
  if(!leading && pawn(r) && passed(r) && prefix(p,c,4) && checks(b,0) && check(b[4])
    && check(a) && a.piece==='q' && king(t) && king(c[4]) && king(b[6]) && Math.abs(t.to[1]-r.to[1])<Math.abs(m.to[1]-r.to[1]) && same(b[7],r)
    && top>=0 && actual>=0 && child>=top-10){
    return sketch('king-joins-queen-checks','best',
      ko`${other.san}로 시작하면 ${moveText(b.slice(1),5)}로 체크를 거듭한 뒤에야 왕이 움직입니다. ${m.san}는 왕을 먼저 움직이는 수입니다. ${r.san}에 ${a.san} ${s.san} ${t.san}로 체크를 활용해 왕을 한 칸 더 전진시킵니다.`,4,8);
  }
  if(lost && !leading && other.piece==='r' && prefix(p,c,4) && check(r) && king(a) && a.to===m.from
    && s.captured==='p' && takes(other,j) && takes(j,k) && takes(k,l) && l.captured==='p' && other.piece===j.piece && new Chess(s.after).findPiece({type:'r',color:m.color}).length===2){
    return sketch('keep-rooks-for-pawn','excellent',
      ko`${r.san} ${a.san} ${s.san}로 폰을 내주지만 룩 두 개는 남습니다. ${moveText(b,4)}로 룩을 교환해도 폰 하나를 잃습니다.`,3,4);
  }
  if(lost && !leading && pawn(other) && same(r,j) && pawn(r) && passed(r) && prefix(p,c,3)
    && a.piece==='n' && pawn(k) && other.to===k.from && pawn(b[4]) && k.to===b[4].from && same(u,l)){
    return sketch('delayed-pawn-race','good',
      ko`왕과 나이트를 움직이는 사이 상대 통과폰은 ${r.san}에서 ${u.san}까지 전진합니다. ${moveText(b,5)} 순서라면 그동안 이쪽 폰도 ${b[4].to}까지 밀 수 있습니다.`,5,5);
  }
  if(!leading && lost && same(a,other) && prefix(p,c,4) && a.piece==='n' && same(r,l) && same(j,s)
    && pawn(v) && same(b[4],v) && passed(v) && attacks(m,v.from)){
    return sketch('support-before-knight','excellent',
      ko`왕이 ${v.from} 폰을 지킵니다. ${r.san}에 ${a.san}로 나이트를 옮긴 뒤 ${s.san} ${t.san} ${u.san} ${v.san}로 통과폰을 밀 수 있습니다. ${other.san}부터 두면 같은 전진이 한 수 빠릅니다.`,6,5);
  }
  if(lost && leading && other.piece==='n' && a?.from===other.from && other.from===c[2].from
    && same(k,m) && same(r,j) && r.piece==='r' && attacks(m,r.from) && a.piece==='n'){
    return sketch('chase-rook-before-knight','excellent',
      ko`왕이 ${r.from} 룩을 쫓아 ${r.san} 뒤 ${a.san}로 나이트를 옮깁니다. 순서를 바꿔도 ${moveText(b,3)}로 왕은 같은 칸을 차지합니다.`,2,3);
  }
  if(level && leading && prefix(p,c,3) && r.piece==='n' && same(r,j) && !check(r) && check(j)
    && pawn(a) && attacks(a,r.to) && runs(p,3) && p[7]?.captured==='p' && takes(a,p[7]) && king(k)){
    return sketch('pawn-chase-opens-rook-checks','good',
      ko`${other.san}와 달리 ${r.san}가 체크가 아니어서 ${a.san}로 나이트를 공격할 수 있습니다. 다만 상대 룩이 ${moveText(p.slice(3),5)}로 방금 민 폰을 잡습니다.`,7,3);
  }
  if(level && leading && pawn(other) && same(a,other) && same(r,j) && r.piece==='n' && shows(c,a,6)
    && king(k) && s?.piece==='r' && t?.piece==='p' && attacks(s,t.from) && attacks(m,a.to) && attacks(k,a.to)){
    return sketch('rook-target-before-push','good',
      ko`${moveText(p,3)} 뒤 ${s.san}가 ${t.from} 폰을 겨냥해 ${t.san}로 밀어 피합니다. ${other.san}부터 두면 ${j.san}에 ${k.san}로 왕이 폰을 뒷받침합니다.`,4,3);
  }
  if(!leading && won && pawn(r) && passed(r) && same(r,j) && same(c[1],r) && same(other,c[2]) && same(m,b[4])
    && pawn(c[3]) && c[3].from===r.to && pawn(c[5]) && c[5].from===c[3].to && other.piece==='b' && same(k,c[4])){
    return decision('bishop-before-king','good',
      ko`${r.san} 뒤에야 ${other.san}로 비숍을 돌리면 ${moveText(c.slice(3),3)}로 상대 통과폰이 ${c[5].to}까지 내려옵니다. ${moveText(b,3)} 순서라면 폰이 ${j.to}에 있을 때 비숍이 이미 ${k.to}에 닿습니다.`,5,3,true);
  }
  return null;
}


// Giving check is not itself a gain. Identify what survives when it
// ends, or what the other candidate could have done one tempo sooner.
function forcingPlan(p,b,c,{won,lost,level,leading}){
  const [m,r,a,s,t,u,v,w]=p,[other,j,k,l]=b;
  if(!check(m))return null;
  if(m.piece==='p' && !m.captured && !leading && king(r) && king(s) && checks(p,2) && king(u) && u.to===r.to
    && same(other,a) && same(k,m) && same(c[1],j) && same(c[2],other) && same(c[3],l) && check(l)
    && !check(c[2]) && !check(k) && other.piece==='r' && !s.captured && !u.captured){
    return sketch('pawn-check-before-rook','good',
      ko`체크를 연달아 걸어도 ${moveText(p.slice(1),5)}로 왕이 ${r.to}에 돌아옵니다. ${other.san}로 먼저 체크하면 ${j.san}에 ${k.san}로 폰을 밀어도 왕은 ${j.to}에 있습니다.`,5,4);
  }
  if(!leading && m.piece==='q' && king(r) && prefix(p,c,3) && other.piece==='r'
    && a.piece==='r' && a.to===other.to && k?.captured && takes(k,l) && check(b[6]) && same(m,b[6])
    && !other.captured && !m.captured && a.from!==other.from
    && s?.from===k.to && attacks(a,s.from) && !s.captured && attacks(other,k.to)
    && t?.from===a.to && takes(t,u) && takes(u,v) && u.from===s.to){
    return sketch('check-before-rook-attack','best',
      ko`퀸으로 먼저 체크해 ${r.san}로 왕을 몰고 ${a.san}로 ${s.from} ${pieceObject(s)} 공격합니다. ${s.san} 뒤 ${t.san} ${u.san} ${v.san}로 룩을 비숍과 바꾸고 폰을 중앙에 세웁니다. ${other.san}부터 두면 ${j.san} ${k.san} ${l.san}로 상대 왕이 룩을 잡습니다.`,6,4);
  }
  if(!leading && won && m.piece==='r' && a.from===m.to && a.to===m.from && check(a)
    && king(r) && king(s) && s.to===r.from && prefix(p,c,4) && t?.piece==='r' && t.from!==a.to && !a.captured && !s.captured && quiet(t)
    && same(other,c[4]) && other.to[0]===t.from[0] && other.from===m.from && quiet(j) && !m.captured && !r.captured){
    return sketch('repeat-check-choose-rook','best',
      ko`${moveText(p,4)}로 상대 왕을 되돌려 보내고 다시 이쪽 차례가 됩니다. 이제 ${t.san}로 다른 룩을 움직일 수도, 처음부터 가능했던 ${other.san}로 룩 두 개를 같은 세로줄에 놓을 수도 있습니다.`,4,2);
  }
  if(leading && level && m.piece==='q' && r.piece==='q' && prefix(p,c,2)
    && check(a) && a.to===m.from && s?.to===r.from && other.captured==='p' && j.piece==='q' && check(j)
    && ![m,r,a,s].some(x=>x.captured)){
    return sketch('queen-check-loop','excellent',
      ko`${moveText(p,4)}로 두 퀸이 원래 칸에 돌아오면 같은 국면입니다. ${other.san}로 폰을 챙기는 길도 있지만 그때는 상대가 ${j.san}로 먼저 체크합니다.`,3,2);
  }
  if(!m.captured && king(r) && same(r,c[1]) && a.piece==='q' && m.piece==='q'
    && a.from===m.to && a.to===other.to && quiet(a) && quiet(other) && check(s) && check(j) && s.piece==='q' && king(t) && same(t,k) && level){
    return sketch('queen-check-before-retreat','excellent',
      ko`${r.san}로 왕을 몰고 퀸을 ${a.to}로 돌립니다. ${s.san}에는 ${t.san}로 피할 수 있습니다. 곧장 ${other.san}로 가도 ${j.san}에 같은 자리로 피합니다.`,4,3);
  }
  if(!leading && lost && quiet(a) && a.from===m.to && m.piece==='q' && prefix(p,c,3)){
    if(r.piece==='q' && attacks(r,m.to) && quiet(r) && quiet(other) && other.piece==='q' && pawn(j) && pawn(k)){
      return sketch('queen-check-met-by-attack','good',
        ko`${r.san}로 상대 퀸이 체크를 막으며 ${m.to} 퀸까지 공격합니다. 이 수순에서는 ${a.san}로 다시 물러납니다. ${other.san} 쪽에서는 ${j.san}에 ${k.san}로 폰을 전진시킵니다.`,2,3);
    }
    if(king(r) && s?.captured==='p' && prefix(p,c,4) && sameTarget(s,b[5]) && other.piece==='q'
      && s.piece==='q' && j.piece==='q' && quiet(other) && attacks(other,j.from)){
      return sketch('check-leaves-pawn-earlier','good',
        ko`${r.san} ${a.san} 뒤 ${s.san}로 ${target(s)} 내줍니다. ${other.san}로 상대 퀸을 먼저 공격하면 ${moveText(b.slice(1),4)} 뒤에야 같은 폰을 잡힙니다.`,3,6);
    }
  }
  if(!leading && lost && m.piece==='q' && check(other) && a.piece==='q' && a.to===other.to && check(a) && prefix(p,c,2)
    && check(c[2]) && s?.piece==='q' && quiet(s) && attacks(s,a.to) && w?.captured==='q'
    && w.to===a.to && king(k) && w.piece==='q' && w.from===s.to){
    return sketch('queen-counterblock','good',
      ko`${r.san} ${a.san}에는 ${s.san}로 상대 퀸이 막으며 이쪽 퀸을 노립니다. ${moveText(p.slice(4),4)}로 상대가 먼저 퀸을 잡습니다. 곧바로 ${other.san}로 체크하면 ${j.san}에 ${k.san}로 왕을 옮길 수 있습니다.`,7,3);
  }
  if(!leading && m.piece==='n' && check(a) && a.from===m.to && prefix(p,c,3) && king(r) && king(s)
    && lost && quiet(t) && quiet(c[4]) && t.from===a.to && c[4].from===a.to && quiet(other)
    && other.from===m.from && king(k) && !check(j) && ![m,r,a,s].some(x=>x.captured)){
    return sketch('knight-checks-without-gain','good',
      ko`${moveText(p,4)}로 체크를 두 번 걸어도 ${t.san}로 나이트를 다시 옮기는 동안 기물을 얻지 못합니다. ${other.san} 뒤에는 ${j.san}에 ${k.san}로 왕까지 움직일 시간이 생깁니다.`,4,3);
  }
  if(leading && prefix(p,c,3) && king(r) && a?.captured==='p'){
    if(won && m.piece==='q' && m.captured==='p' && check(a) && king(s) && same(m,k) && check(k)
      && quiet(other) && !j.captured && prefix(p,c,4)){
      return sketch('check-two-pawns','excellent',
        ko`${m.san} ${r.san} ${a.san}로 체크를 이어 가며 폰 두 개를 잡습니다. ${other.san}부터 두는 수순에서도 ${j.san} 뒤에 첫 폰을 체크로 잡을 수 있습니다.`,3,3);
    }
    if(won && m.piece==='p' && a.piece==='q' && same(m,b[6])
      && other.piece==='q' && quiet(other) && quiet(j) && same(t,k) && king(k)){
      return sketch('pawn-check-unlocks-capture','excellent',
        ko`폰으로 왕을 ${r.to}로 몰아 ${a.san}로 ${target(a)} 챙깁니다. ${other.san} 쪽에서는 ${j.san} 뒤 ${k.san}로 왕을 먼저 옮기고 나중에 같은 폰 체크를 둡니다.`,4,7);
    }
  }
  if(leading && lost && m.piece==='n' && check(a) && a.from===m.to && king(r) && king(s)
    && prefix(p,c,8) && w?.captured==='n' && w.to===a.to && u?.piece==='b' && w.from===u.to && check(u)
    && king(t) && king(v) && b[5]?.captured==='n' && b[5].to===m.from && pawn(other)){
    return sketch('knight-checks-delay-capture','excellent',
      ko`두 번 체크해도 ${moveText(p.slice(4),4)}로 나이트가 잡힐 수 있습니다. ${other.san}로 폰을 먼저 밀었다면 ${b[5].san}로 나이트가 잡힙니다.`,7,6);
  }
  if(leading && lost && m.piece==='r' && king(r) && king(c[1]) && pawn(a) && check(s) && check(u)
    && u.captured==='p' && other.piece==='r' && j.promotion && check(j) && takes(j,k) && takes(k,b[5])
    && r.to===j.to && !m.captured){
    return sketch('checking-rook-through-promotion','excellent',
      ko`${r.san}로 왕이 승격 칸을 막으면 ${a.san}로 폰을 밀 시간이 생깁니다. 그래도 ${moveText(p.slice(3),3)}로 폰을 잃을 수 있습니다. ${other.san}에는 곧바로 ${j.san}가 가능합니다.`,5,6);
  }
  if(leading && m.piece==='r' && king(r) && prefix(p,c,2)){
    if(!m.captured && lost && check(a) && a.captured==='r' && takes(a,s) && king(s)
      && pawn(other) && same(m,k) && same(l,r) && b[4]?.from===m.to && !b[4].captured){
      return sketch('checking-rook-trade','excellent',
        ko`${r.san} 뒤 ${a.san} ${s.san}로 룩을 교환합니다. ${moveText(b,5)} 순서라면 같은 체크를 걸고도 룩을 되돌려 남길 수 있습니다.`,3,5);
    }
    if(!m.captured && lost && !check(a) && a.from===m.to && !a.captured && s?.captured==='p'
      && sameTarget(s,c[3]) && king(other) && j?.piece===s.piece && j.from===s.from && quiet(j)){
      return sketch('check-before-pawn-concession','excellent',
        ko`룩으로 왕을 ${r.to}로 몰지만 ${a.san} 뒤에는 ${s.san}로 ${target(s)} 내줍니다. 왕부터 움직이는 ${other.san} 수순에서는 같은 기물이 ${j.san}로 다른 칸에 갑니다.`,3,2);
    }
    if(lost && !m.captured && pawn(other) && pawn(j) && passed(j) && king(k) && c[2].piece==='r'
      && same(s,c[3]) && quiet(s) && s.piece==='b' && a.piece==='r' && b[4]?.captured==='p' && takes(j,b[4]) && king(b[4])){
      return sketch('check-or-block-passer','excellent',
        ko`${r.san}로 왕을 물린 뒤 ${a.san}에 상대는 ${s.san}로 비숍을 옮깁니다. 통과폰을 먼저 막으려면 ${moveText(b,4)} 뒤 ${b[4].san}로 왕이 ${target(b[4])} 잡을 수 있습니다.`,3,5);
    }
    if(!m.captured && a.piece==='r' && a.from===m.to && s?.captured==='n' && t?.captured==='n'
      && t.from===a.to && prefix(p,c,5) && other.from===m.from && attacks(other,t.to) && j.piece==='n' && j.from===t.to && check(k)){
      return sketch('knight-trade-through-rook','excellent',
        ko`${r.san} 뒤 ${a.san}로 룩을 돌려 ${s.san}에 ${t.san}로 나이트를 맞바꿉니다. 바로 ${other.san}로 나이트를 노리면 ${j.san}로 빠져나가지만 ${k.san}로 체크할 수 있습니다.`,4,3);
    }
  }
  if(leading && won && !m.captured && r.piece==='b' && quiet(r) && same(a,other) && same(a,c[2])
    && takes(m,s) && takes(s,t) && m.piece==='b' && a.piece==='n' && b[2]?.piece==='b' && b[2].from===m.from && quiet(b[2])){
    return sketch('bishop-check-before-development','excellent',
      ko`${r.san}로 체크를 막으면 ${a.san}로 나이트를 전개한 뒤 ${s.san} ${t.san}로 비숍을 교환할 수 있습니다. ${other.san}부터 두면 ${j.san}에 ${k.san}로 비숍을 전개합니다.`,4,3);
  }
  if(leading && won && m.piece==='r' && r.piece==='b' && quiet(r) && prefix(p,c,2)
    && a.piece==='n' && a.from===c[2].from && same(k,a) && pawn(other) && same(j,s) && same(other,c[4])
    && pawn(t) && same(t,b[6])){
    return sketch('rook-check-before-knight','excellent',
      ko`${r.san}로 비숍이 막으면 ${a.san}로 나이트를 옮깁니다. ${s.san} 뒤 ${t.san}로 폰을 밀 수 있습니다. ${moveText(b,3)}로 시작해도 같은 배치를 준비할 수 있지만 폰 전진은 한 수 늦어집니다.`,4,7);
  }
  if(!leading && won && m.piece==='b' && m.captured==='b' && takes(m,r) && r.piece==='q'
    && prefix(p,c,3) && a.piece==='n' && s?.from===r.to && s.captured==='q' && check(s) && takes(s,t)
    && other.from===m.from && quiet(other) && j.piece==='b' && j.from===m.to && k.piece==='b' && quiet(k)){
    return sketch('bishop-trade-opens-queen-file','good',
      ko`비숍을 바꾸자 ${r.san}로 상대 퀸이 들어옵니다. ${a.san} 뒤에는 ${s.san} ${t.san}로 퀸까지 교환할 수 있습니다. ${moveText(b,3)}로 두면 비숍 두 개를 모두 전개해 활용할 수 있습니다.`,4,3);
  }
  if(leading && lost && m.piece==='q' && m.captured==='p' && check(a) && king(s) && king(other)
    && same(t,other) && shows(c,t,6) && quiet(j) && check(k) && c[1].piece==='k'){
    return sketch('take-before-king-flight','excellent',
      ko`폰을 잡으면서 체크하고 ${r.san} ${a.san} ${s.san}로 한 번 더 체크한 뒤 왕을 ${t.to}로 옮깁니다. ${other.san}로 왕부터 움직여도 ${j.san} 뒤 ${k.san}로 체크를 걸 수 있습니다.`,4,3);
  }
  return null;
}


export function compareKingRoutes(p,b,c,{key,leading,top,runner,actual,child}){
  if(!['best','excellent','good'].includes(key) || !p[2] || !b[2] || !c[2] || !same(p[0],c[0]) || same(p[0],b[0])
    || ![top,runner,actual,child].every(Number.isFinite) || top<runner || leading && actual!==top
    || Math.max(...[top,runner,actual,child].map(Math.abs))>=90000)return null;
  const scores=[top,actual,child],won=Math.min(...scores)>=350,lost=Math.max(...scores)<=-350;
  const sameOutlook=scores.every(x=>x>=200) || scores.every(x=>x<=-200);
  const level=scores.every(x=>Math.abs(x)<=60);
  const near=Math.abs(top-(leading?runner:actual))<=(won||lost || leading && sameOutlook?150:50) && Math.abs(actual-child)<=(won||lost?200:70);
  if(!near)return null;
  const m=p[0],state={key,leading,won,lost,level,top,actual,child};
  const checked=new Chess(m.before).inCheck();
  const route=checked?evade(p,b,c,state):check(m)?forcingPlan(p,b,c,state):kingPlan(p,b,c,state);
  if(!route || route.key===key)return null;
  return withCounterCapture(route,p,c);
}
