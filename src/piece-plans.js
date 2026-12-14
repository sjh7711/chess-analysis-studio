import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { isPassedPawn } from './endgame-evidence.js';
import {
  attacks, check, decision, developed, ko, moveText, passed, pieceObject,
  prefix, quiet, same, sameTarget, takes, target, withCounterCapture
} from './line-comparison.js';

// Use the engine's played line, a different root choice and the fresh
// opponent search. Compare targets and timings, not just the first SAN.
// An index in p or c includes the actual move. b starts with the alternative.
const rook=m=>m?.piece==='r';
const king=m=>m?.piece==='k';
const minor=m=>m?.piece==='n'||m?.piece==='b';
const pawn=m=>m?.piece==='p';
const push=m=>pawn(m) && !m.captured && !m.promotion;
const castle=m=>m?.san.startsWith('O-O');
const capture=(m,type)=>m?.captured===type;
const doubleCheckRun=(line,n)=>check(line[n]) && king(line[n+1]) && check(line[n+2]);
const moveIndex=(line,m)=>line.findIndex(x=>same(x,m));
const movedLater=(line,m)=>moveIndex(line,m)>0;
const attacked=(m,sq=m.from)=>new Chess(m.before).isAttacked(sq,m.color==='w'?'b':'w');
const commonTarget=(line,m)=>line.findIndex(x=>sameTarget(m,x));
const passedPawnAt=(m,sq)=>passers(m,m.color).includes(sq);
const attacksBefore=(m,sq)=>new Chess(m.before).attackers(sq,m.color).includes(m.from);
const file=sq=>sq[0];
const rank=sq=>sq[1];
const distanceFromEdge=sq=>Math.min(sq.charCodeAt(0)-97,104-sq.charCodeAt(0),rank(sq)-1,8-rank(sq));
const home=side=>side==='w'?'1':'8';
const last=side=>side==='w'?'8':'1';
const transit=(a,b)=>a && b && b.from===a.to && a.color===b.color && a.piece===b.piece;
const best=(kind,reason,end,other,useChild)=>decision(kind,'best',reason,end,other,useChild);
const close=(kind,reason,end,other,useChild)=>decision(kind,'excellent',reason,end,other,useChild);
const cost=(kind,reason,end,other,useChild)=>decision(kind,'good',reason,end,other,useChild);
const moveRun=(line,i,j)=>moveText(line.slice(i),j-i+1);

// Track who takes a piece originally on this square. A newly arrived
// piece of the same type is a different target.
function taken(line,sq){
  for(const [i,m] of line.entries()){
    if(m.from===sq)return -1;
    if(m.to===sq)return m.captured?i:-1;
  }
  return -1;
}
function passers(m,side){
  const board=new Chess(m.before);
  return board.findPiece({type:'p',color:side}).filter(sq=>isPassedPawn(board,sq,side));
}
function pointsAt(m,sq,type,own=false){
  const x=new Chess(m.after).get(sq);
  return x?.type===type && (x.color===m.color)===own && attacks(m,sq);
}

// Look at the material after the reply. Two ways to take the same
// target can be close even if only one of them starts with a capture.
function rookCapture(p,b,c,{leading,won,lost,level}){
  const [m,r,a,s,t,u]=p,[alt,j,k,l,h,y]=b;
  if(m.captured){
    const delayed=taken(b,m.to);
    if(leading && won && minor({piece:m.captured}) && check(alt) && rook(alt) && alt.from===m.from
      && j.from===m.to && takes(j,k) && check(k) && king(r) && king(c[1]) && check(a)
      && transit(m,a) && rook(t) && rank(t.to)===home(m.color)
      && rook(c[2]) && c[2].to===t.to && c[3]?.promotion && attacks(t,c[3].to) && takes(c[3],c[4])){
      return close('rook-takes-and-covers-promotion',
        ko`먼저 ${target(m)} 잡습니다. ${r.san} 뒤 ${moveRun(p,2,4)}로 룩을 되돌려 승격 칸을 지킬 수 있습니다. ${moveText(b,3)} 순서로 체크를 먼저 걸어도 같은 기물을 잡습니다.`,4,3);
    }
    if(delayed>1 && leading && won && m.captured==='p' && same(r,c[1]) && rook(r)
      && rook(alt) && alt.from!==m.from && same(a,alt)
      && check(k) && capture(h,'r') && takes(h,y) && king(y) && b[delayed].from===m.from){
      return close('rook-takes-before-swap',
        ko`${target(m)} 바로 잡고 ${r.san} 뒤 ${a.san}로 다른 룩을 옮깁니다. ${alt.san}부터 두면 ${moveRun(b,2,5)}로 룩을 교환한 뒤에도 ${b[delayed].san}로 그 폰을 잡을 수 있습니다.`,2,delayed+1);
    }
    if(delayed>1 && leading && lost && check(alt) && alt.piece==='q' && takes(alt,j) && takes(j,k)
      && j.piece==='q' && check(k) && same(r,b[delayed+1]) && same(r,c[1]) && minor({piece:r.captured})
      && a.piece==='q' && !a.captured){
      return cost('rook-takes-before-queen-check',
        ko`바로 잡으면 ${r.san}로 ${target(r)} 내줍니다. ${moveText(b,3)}로 퀸을 먼저 교환하면 ${l.san} 뒤에도 ${b[delayed].san}가 가능해 상대 퀸의 공격을 줄입니다.`,2,delayed+2);
    }
    if(leading && capture(m,'p') && capture(r,'p') && capture(a,'p') && prefix(p,c,3) && rook(r)
      && transit(m,a) && rook(alt) && j.from===m.to && sameTarget(a,k) && sameTarget(r,l) && takes(j,h)
      && !check(j)){
      return close('rook-collects-same-pawns',
        ko`${moveText(p,3)}로 상대 폰 둘을 잡고 ${r.to} 폰 하나를 내줍니다. ${moveText(b,5)} 순서라면 상대가 ${j.san}로 밀어도 같은 두 폰을 잡습니다.`,2,5);
    }
    if(!leading && delayed>1 && level && capture(m,'p') && capture(r,'p') && king(alt) && check(a)
      && prefix(p,c,4) && sameTarget(l,r) && push(k) && push(h) && check(h)){
      return cost('rook-grab-before-pawn-check',
        ko`${m.san}에 ${r.san}로 폰을 맞바꾸고 ${a.san}로 체크합니다. ${alt.san} 쪽에서는 ${moveRun(b,1,4)}로 폰을 전진시키면서 체크한 뒤에도 ${b[delayed].san}가 가능합니다.`,2,delayed+1);
    }
    if(!leading && won && capture(m,'p') && capture(r,'p') && r.piece==='n' && check(a) && king(s)
      && t && transit(m,t) && attacks(t,r.to) && u?.from===r.to && commonTarget(c,r)>0
      && k.piece==='b' && k.captured==='n' && takes(k,l) && k.to===r.from && passed(l)){
      return best('rook-removes-passer-first',
        ko`비숍과 나이트를 바꾸면 ${moveText(b,4)}로 상대에게 새 통과폰이 생깁니다. 먼저 ${target(m)} 없애면 ${r.san}에 ${a.san} ${s.san} ${t.san}로 체크 후 나이트를 공격할 수 있습니다.`,5,4);
    }
    if(leading && won && capture(m,'p') && r.piece==='b' && prefix(p,c,2) && same(r,j)
      && rook(a) && a.from!==m.from && a.to===m.from && takes(m,s) && takes(s,t) && t.piece==='q'
      && alt.piece==='q' && k.piece==='r' && k.from===m.from && !k.captured && movedLater(c,a)){
      return close('double-rooks-after-taking',
        ko`${target(m)} 잡고 ${r.san} 뒤 ${a.san}로 뒤에서 룩을 받칩니다. ${s.san}에는 ${t.san}로 퀸이 되잡을 수도 있습니다. ${alt.san} 쪽에서는 ${j.san}에 ${k.san}로 룩을 먼저 준비합니다.`,4,3);
    }
    return null;
  }
  if(!leading && lost && !check(r) && king(r) && prefix(p,c,2) && c[2].captured && minor({piece:c[2].captured})
    && transit(m,c[2]) && attacks(m,c[2].to) && castle(j) && push(l) && passed(l)
    && t?.captured==='p' && t.to===l.from && sameTarget(s,c[3]) && king(s)){
    return best('rook-fork-pawn-or-minor',
      ko`${m.san}로 ${c[2].to} ${pieceObject({piece:c[2].captured})} 노립니다. ${r.san}에는 ${c[2].san}로 잡을 수 있습니다. ${alt.san} 쪽에서는 ${j.san} ${k.san} 뒤 상대 통과폰이 ${l.to}까지 전진합니다.`,3,4,true);
  }
  if(leading && lost && same(r,j) && capture(r,'p') && prefix(p,c,4) && a.captured==='p'
    && transit(m,a) && check(a) && king(s) && rook(alt) && k.piece==='b'
    && movedLater(p,k) && movedLater(c,k) && k.to[1]===last(r.color)){
    const sq=k.to[0]+(r.color==='w'?'7':'2');
    if(passers(m,r.color).includes(sq))return close('countercheck-before-blockade',
      ko`${r.san}에 ${a.san}로 폰을 잡으며 체크합니다. 이어 ${k.san}로 ${sq} 통과폰 앞을 막습니다. ${moveText(b,3)} 순서라면 반격보다 승격 방어를 먼저 합니다.`,moveIndex(p,k),3);
  }
  return null;
}

// A rook can either stand behind its passer or try to stop the
// opponent's. Require the actual continuation to demonstrate the race.
function rookRace(p,b,c,{leading,won,lost,level}){
  const [m,r,a,s,t,u,v]=p,[alt,j,k,l,h,y]=b;
  if(!quiet(m))return null;
  if(!leading && lost && passed(r) && passed(s) && transit(r,s)
    && prefix(p,c,4) && u?.promotion && u.from===s.to && same(u,c[5]) && takes(u,c[6])
    && rook(c[6]) && takes(c[6],c[7]) && rook(alt) && h?.captured==='p' && h.to===r.from){
    return close('promotion-costs-rook',
      ko`상대가 ${r.san}에 이어 ${s.san}까지 밉니다. ${moveRun(c,4,7)}로 승격한 기물을 없애려면 룩을 내줘야 합니다. ${alt.san} 수순에서는 ${h.san}로 그 폰을 먼저 제거합니다.`,7,5,true);
  }
  if(!leading && level && attacked(m) && alt.from===m.from && t?.to===alt.to
    && transit(m,t) && prefix(p,c,5) && r.piece==='n' && !check(r) && king(a) && j.from===r.from && check(j)
){
    const victim=new Chess(m.after).findPiece({type:'p',color:r.color}).find(sq=>attacks(m,sq));
    if(victim && attacks(r,victim))return close('rook-detour-ties-knight',
      ko`룩을 피하며 ${victim} 폰을 공격해 ${r.san}로 나이트가 지키게 합니다. ${a.san} ${s.san} 뒤에는 ${t.san}로 갈 수 있습니다. 곧장 ${alt.san}로 가면 ${j.san}로 체크를 받습니다.`,4,2);
  }
  if(leading && won && same(alt,a) && king(alt) && check(r) && capture(t,'p') && check(t)
    && transit(m,t) && commonTarget(c,t)>0 && attacks(m,t.to) && passed(k) && same(v,k) && passed(h)){
    return close('capture-before-passer',
      ko`${r.san} ${a.san} ${s.san} 뒤 ${t.san}로 폰을 잡으며 체크한 다음 ${v.san}로 통과폰을 밉니다. 왕부터 옮기는 ${alt.san} 쪽에서는 그 전에 폰이 ${h.to}까지 갑니다.`,6,5);
  }
  if(leading && lost && push(alt) && same(alt,t) && rook(r) && prefix(p,c,2) && capture(s,'p')
    && sameTarget(s,c[3]) && transit(r,s) && rook(a) && rook(c[2]) && c[4]?.captured==='p'
    && v?.captured==='p' && transit(a,v) && check(j) && takes(alt,j) && takes(j,k)){
    return close('rook-activity-for-pawn',
      ko`${r.san} 뒤 ${a.san}로 룩을 돌립니다. ${s.san}로 폰을 잃어도 ${t.san} ${u.san} 뒤 ${v.san}로 폰을 돌려받습니다. ${alt.san}부터 두면 ${j.san} 체크에 ${k.san}로 왕이 되잡습니다.`,6,3);
  }
  if(!leading && lost && pawn(s) && passed(s) && same(s,l) && same(r,j) && king(r)
    && capture(h,'p') && takes(s,h) && check(h) && takes(h,y) && minor(h)
    && c[3]?.captured===h.piece && c[3].to===h.from && c[4]?.to===s.from && c[4].captured==='p'){
    return cost('blockade-before-pawn-exchange',
      ko`${r.san} 뒤 ${a.san}에는 상대가 ${s.san}로 통과폰을 밉니다. ${moveText(b,4)} 순서라면 ${h.san}로 ${target(h)} 잡으며 체크해 ${y.san}로 교환할 수 있습니다.`,3,6);
  }
  if(!leading && lost && rook(r) && check(r) && same(r,c[1]) && king(a) && passed(t)
    && takes(t,u) && king(u) && c[3]?.piece==='r' && check(c[3]) && takes(c[3],c[4])
    && takes(c[4],c[5]) && rook(alt) && check(l) && check(y) && takes(alt,y) && b[6]?.captured==='r'){
    return cost('rook-checks-stop-passer',
      ko`${r.san}로 먼저 체크를 받아 ${a.san} ${s.san} 뒤 ${t.san}로 밀어도 ${u.san}로 폰이 잡힙니다. ${alt.san} 쪽에서는 ${moveRun(b,5,6)}로 룩을 하나씩 잡을 수 있습니다.`,5,7);
  }
  if(!leading && rook(alt) && alt.from===m.from && rook(r) && rook(c[1]) && !check(r) && !check(c[1])
    && check(j) && movedLater(p,j) && king(k) && check(c[3]) && passed(c[2]) && file(c[2].to)!==file(m.to)
    && Math.abs(+rank(c[2].to)-Number(last(m.color)))===1 && attacks(m,c[2].from) && !attacks(alt,c[2].from) && lost){
    return best('rook-guards-advanced-pawn',
      ko`룩으로 ${c[2].from} 통과폰을 지킵니다. ${c[1].san} 뒤에는 ${c[2].san}로 승격까지 한 칸만 남길 수 있습니다. ${alt.san}에는 상대가 바로 ${j.san}로 체크합니다.`,2,3,true);
  }
  if(leading && rook(alt) && alt.from===m.from && same(r,c[1]) && rook(r) && king(a)
    && t?.to===m.from && transit(m,t) && prefix(p,c,5) && pawn(k) && capture(h,'p') && king(h)
    && takes(k,y) && rook(y) && check(l) && passers(m,r.color).includes(h.to)){
    return close('rook-return-or-countercapture',
      ko`${moveText(p,5)}로 룩이 처음 자리로 돌아옵니다. ${alt.san}부터 두면 ${k.san} ${l.san} ${h.san} ${y.san}로 폰을 맞바꾸면서 상대 통과폰을 없애는 길도 있습니다.`,4,6);
  }
  return null;
}

// Which side uses the first free tempo? Require the second search
// to support the same pressure even when the reply order changes.
function rookTiming(p,b,c,{leading,level,lost,won,top,child}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y]=b;
  if(!quiet(m))return null;
  if(!leading && rook(r) && prefix(p,c,2) && king(alt) && same(a,alt) && same(s,j) && passed(j)
    && same(r,l) && movedLater(b,m) && moveIndex(c,a)>0 && movedLater(c,j) && child>=top){
    const pawnSquare=new Chess(m.before).findPiece({type:'p',color:r.color})
      .find(sq=>pointsAt(m,sq,'p') && attacks(r,sq));
    if(pawnSquare && moveIndex(c,j)>moveIndex(c,a))return best('rook-pressure-before-king',
      ko`룩이 ${pawnSquare} 폰을 노려 ${r.san}로 수비를 유도합니다. ${a.san}로 왕을 옮기고 나서야 ${s.san}가 나옵니다. ${alt.san}부터 두면 상대는 곧바로 통과폰을 ${j.to}까지 밉니다.`,3,4);
  }
  if(leading && rook(alt) && m.from!==alt.from && same(r,j) && minor(r) && prefix(p,c,2)
    && rook(a) && rook(k) && a.from===alt.from && k.from===m.from && a.to===k.to
    && transit(m,t) && file(m.to)===file(a.to) && file(t.to)===file(a.to)
    && movedLater(c,a) && passed(b[6]) && same(v,b[6])){
    const defended=new Chess(m.after).findPiece({type:'p',color:m.color}).find(sq=>
      attacked(m,sq) && attacks(m,sq) && attacks(alt,sq) && !attacks(t,sq));
    if(defended)return cost('rook-defends-then-redeploys',
      ko`두 룩 모두 ${defended} 폰을 지킬 수 있습니다. 실전 수순은 ${moveRun(p,1,4)}로 룩을 다시 옮깁니다. ${moveText(b,3)} 순서라면 ${alt.to} 룩을 수비에 남겨 둡니다.`,4,3);
  }
  if(leading && won && prefix(p,c,2) && check(alt) && sameTarget(a,k) && capture(a,'p')
    && movedLater(b,m) && c[4]?.captured && check(c[4]) && transit(m,c[4]) && attacks(m,c[4].to) && minor({piece:c[4].captured})){
    return close('rook-threat-or-check',
      ko`룩이 ${c[4].to} ${pieceObject({piece:c[4].captured})} 겨냥합니다. ${r.san} 뒤 ${a.san}로 폰을 잡을 수 있고, ${moveText(b,3)}로 먼저 체크해도 같은 폰을 잡습니다.`,2,3);
  }
  if(!leading && won && attacked(m) && a.piece==='r' && transit(m,a) && capture(a,'p') && minor(r) && rook(c[2])
    && prefix(p,c,2) && t?.piece==='r' && check(t) && v?.captured==='p' && transit(t,v)
    && file(v.to)===file(a.to) && check(alt) && movedLater(b,m) && pointsAt(m,r.from,r.piece)){
    return best('rook-fork-wins-doubled-pawns',
      ko`룩을 피하면서 ${r.from} ${pieceObject(r)} 공격합니다. ${r.san} 뒤 ${moveRun(p,2,6)}로 같은 세로줄의 폰 두 개를 잡습니다. ${alt.san}부터 두면 ${moveRun(b,1,3)} 뒤에야 룩을 옮깁니다.`,6,moveIndex(b,m)+1);
  }
  if(!leading && lost && castle(r) && same(j,r) && prefix(p,c,4) && transit(m,a) && rook(s)
    && movedLater(p,k) && movedLater(c,k) && developed(k) && push(alt) && minor(t)
    && movedLater(b,t) && file(m.to)!==file(a.to)){
    const sq=new Chess(a.after).findPiece({type:'p',color:r.color}).find(q=>attacks(a,q));
    if(sq)return best('rook-swing-after-castling',
      ko`상대가 캐슬링하면 ${a.san}로 룩을 돌려 ${sq} 폰을 노립니다. ${alt.san} ${j.san} ${k.san}로 나이트부터 전개하는 것보다 룩을 먼저 공격에 씁니다.`,2,3);
  }
  if(!leading && lost && rook(r) && rook(c[1]) && push(a) && same(c[2],a)
    && transit(a,t) && capture(t,'p') && sameTarget(t,c[4]) && commonTarget(b,t)>4
    && attacks(m,t.to) && rook(alt) && b[commonTarget(b,t)].piece==='r'){
    return close('rook-converts-pin-to-capture',
      ko`룩으로 ${t.to} 폰을 압박합니다. ${moveRun(p,1,4)}로 폰을 밀어 잡는 길입니다. ${alt.san}로 시작하면 ${b[commonTarget(b,t)].san}로 룩이 같은 폰을 잡습니다.`,4,commonTarget(b,t)+1);
  }
  if(!leading && level && check(r) && same(r,c[1]) && rook(r) && doubleCheckRun(p,1) && check(c[3])
    && capture(alt,'p') && check(alt) && same(m,k) && takes(m,u) && takes(u,v) && rook(v)){
    return cost('rook-skips-pawn-with-check',
      ko`${moveRun(p,1,4)}로 왕이 쫓긴 뒤 ${u.san} ${v.san}로 룩을 교환합니다. ${alt.san}로 폰을 잡으며 체크하면 ${j.san} 뒤에도 ${k.san}가 가능합니다.`,6,3);
  }
  if(!leading && level && same(r,c[1]) && push(r) && push(alt) && same(a,alt)
    && prefix(p,c,4) && push(s) && takes(j,k) && takes(k,l) && k.piece==='q'
    && movedLater(b,m) && t?.captured==='r' && takes(t,u) && file(r.to)!==file(s.to)){
    return cost('two-pawns-before-rook-swap',
      ko`${r.san} ${a.san} ${s.san}로 상대가 두 폰을 전진시킨 뒤 ${t.san} ${u.san}로 룩을 교환합니다. ${moveText(b,4)}로 퀸을 먼저 바꾼 뒤에도 ${m.san}로 둘 수 있습니다.`,5,moveIndex(b,m)+1);
  }
  if(leading && level && king(a) && rook(r) && prefix(p,c,5) && s.captured==='r'
    && takes(s,t) && pawn(t) && alt.captured==='r' && takes(alt,j) && check(alt) && check(k)
    && rook(k) && k.from===m.from && king(l) && check(w) && takes(t,w) && w.piece==='n'){
    return close('different-rook-trades',
      ko`${s.san}에 ${t.san}로 룩을 바꾸면 ${u.san} ${v.san} 뒤 ${w.san}로 나이트가 그 폰을 잡으며 체크합니다. ${moveText(b,4)}처럼 룩을 먼저 교환하고 체크를 이어 가는 길도 있습니다.`,7,4);
  }
  if(!leading && level && king(alt) && king(r) && minor(a) && prefix(p,c,3) && rook(t)
    && transit(m,t) && check(t) && same(t,c[4]) && !check(s) && !check(c[3])){
    const protectedPawn=new Chess(m.after).findPiece({type:'p',color:m.color})
      .find(q=>attacked(m,q) && attacks(m,q) && !attacks(alt,q));
    if(protectedPawn && b[4] && !b.slice(0,5).some(check))return best('rook-defence-becomes-check',
      ko`룩으로 ${protectedPawn} 폰을 지킵니다. ${moveRun(p,1,4)}로 나이트를 옮긴 뒤 같은 룩이 체크합니다. ${alt.san} 쪽에서는 ${moveRun(b,1,4)}까지 체크가 없습니다.`,4,5);
  }
  if(leading && king(alt) && rook(r) && prefix(p,c,5) && same(r,j) && capture(a,'p')
    && transit(m,a) && check(s) && king(t) && t.to===h?.to && check(k) && passed(h)){
    return cost('rook-takes-but-yields-check',
      ko`${r.san} 뒤 ${a.san}로 폰을 잡지만 ${s.san}에 ${t.san}로 왕을 옮깁니다. ${moveText(b,5)}로 왕부터 옮기면 이쪽이 먼저 체크하면서 통과폰을 전진시킵니다.`,4,5);
  }
  if(!leading && prefix(p,c,2) && king(r) && transit(m,a) && !a.captured && alt.from===m.from
    && file(alt.to)===file(m.from) && rank(alt.to)!==rank(m.to) && pawn(t) && pawn(c[4])
    && same(t,c[4]) && push(h) && h.from===t.from && rank(h.to)!==rank(t.to) && check(u) && pawn(u)){
    return cost('sideways-before-pawn-check',
      ko`${r.san} 뒤 ${a.san}로 룩을 다시 옮깁니다. ${s.san} ${t.san} 뒤 상대가 ${u.san}로 체크합니다. ${alt.san} 쪽에서는 ${h.san}로 같은 폰을 한 칸 더 밀 수 있습니다.`,5,5);
  }
  if(!leading && level && king(alt) && rook(r) && rook(j) && minor(a) && same(a,k)
    && attacked(m) && same(t,alt) && same(h,m) && check(s) && !check(l)
    && c[2].from===a.from && rook(c[3]) && !m.captured){
    return cost('rook-escape-lets-check',
      ko`룩을 피했지만 ${r.san} ${a.san} 뒤 ${s.san}에 ${t.san}로 왕도 옮깁니다. ${moveText(b,5)}처럼 왕부터 움직이면 체크를 받지 않고 같은 칸에 룩을 둘 수 있습니다.`,4,5);
  }
  if(leading && lost && r.piece==='b' && takes(r,a) && takes(a,s) && king(s)
    && rook(alt) && alt.from!==m.from && king(j) && same(j,c[1]) && k.piece==='b'
    && k.from===a.from && check(l) && same(l,c[3]) && push(t)){
    return close('rook-before-bishop-trade',
      ko`${moveRun(p,1,3)}로 비숍을 바꾸고 ${t.san}로 폰을 전진시킵니다. 다른 룩을 쓰는 ${alt.san} 쪽에서는 ${j.san} ${k.san} 뒤 ${l.san}로 상대 비숍이 체크합니다.`,4,4);
  }
  if(!leading && won && attacked(m) && castle(r) && c.some(castle) && transit(m,a) && a.captured==='p'
    && rook(s) && same(s,l) && k.captured==='r' && y?.to===m.from && y.captured==='r' && takes(y,b[6])
    && alt.captured==='p' && commonTarget(c,alt)>0 && t?.piece==='b' && takes(t,u) && takes(u,v)){
    return close('save-attacked-rook',
      ko`잡힐 뻔한 룩을 살리며 ${target(a)} 노립니다. ${r.san} 뒤 ${a.san}로 잡습니다. 대신 ${alt.san}로 시작하면 ${k.san}로 룩을 잡아도 ${y.san}로 이쪽 룩도 잃습니다.`,2,7);
  }
  if(leading && rook(alt) && alt.from===m.from && push(r) && capture(a,'p') && takes(a,s) && pawn(s)
    && capture(y,'p') && rook(y) && pointsAt(m,y.to,'p',true) && rook(h) && !attacks(h,y.to)
    && same(j,c[1]) && c[2].captured==='p' && transit(m,c[2]) && !same(r,c[1])){
    return close('rook-protects-flank',
      ko`${y.to} 폰을 룩으로 지킵니다. ${r.san}에는 ${a.san} ${s.san}로 폰을 맞바꿉니다. ${alt.san} 쪽에서는 ${moveRun(b,2,5)}로 룩이 수비를 떠나 ${target(y)} 내줍니다.`,3,6);
  }
  if(!leading && won && king(r) && prefix(p,c,2) && check(a) && minor(a) && takes(a,s)
    && takes(s,t) && check(alt) && minor(alt) && takes(alt,j) && takes(j,k) && s.piece==='r' && sameTarget(t,k)
    && a.to===alt.to && s.from===j.from && t.from===alt.from && rook(k)){
    return cost('delay-of-minor-check',
      ko`${r.san} 뒤 ${a.san} ${s.san} ${t.san}로 ${pieceObject(a)} 룩과 바꿉니다. 곧장 ${moveText(b,3)}로 교환하면 같은 칸에 룩이 남아 중앙을 압박합니다.`,4,3);
  }
  return null;
}

// In the opening ask what the pawn move does to development. In an
// ending, follow the pawn until it is blocked, captured or promoted.
function pawnPush(p,b,c,state){
  const [m,r,a,s,t,u,v,w,next]=p,[alt,j,k,l,h,y]=b;
  const {leading,lost,won,level,key}=state;
  if(!push(m))return null;
  // Compare actual positions (including turn and legal ep/castling rights),
  // not just the set of moves. Do not punish a transposition by itself.
  if(level && (developed(alt)||push(alt)) && !same(m,alt)){
    const id=step=>step.after.split(' ').slice(0,4).join(' ');
    for(const i of [2,3,4,5,6]){
      if(!p[i] || !b[i] || !c[i])break;
      if(id(p[i])!==id(b[i]) || id(c[i])!==id(p[i]))continue;
      if(!p.slice(0,i+1).some(developed) || !b.slice(0,i+1).some(developed))continue;
      return decision('opening-transposition',key,
        ko`${moveText(p,i+1)} 순서와 ${moveText(b,i+1)} 순서는 같은 배치로 이어집니다. 움직일 차례와 캐슬링 가능 여부도 같습니다.`,i,i+1);
    }
  }
  if(!leading && lost && passed(m) && check(r) && r.piece==='q' && same(r,c[1]) && king(a)
    && transit(m,t) && takes(t,u) && u.piece==='q' && c[3]?.piece==='q' && takes(m,c[3])
    && minor(alt) && check(j) && king(k)){
    return cost('queen-catches-passer',
      ko`통과폰을 밀었지만 ${r.san} 체크에 왕이 피해야 합니다. ${moveRun(p,2,5)}처럼 승격 직전에 퀸이 폰을 잡습니다. ${alt.san}로 ${pieceObject(alt)} 먼저 옮기면 ${j.san}에 ${k.san}로 피합니다.`,5,3);
  }
  if(!leading && won && passed(m) && transit(m,a) && push(a) && rook(t) && t.to===k.to && rook(k) && capture(alt,'p')
    && same(c[2],t) && takes(m,c[3]) && king(c[3]) && capture(c[4],'p')
    && movedLater(b,m) && movedLater(b,a) && attacksBefore(c[2],m.to) && !attacks(c[2],m.to)){
    return decision('rook-leaves-passer','good',
      ko`${c[1].san} 뒤 ${c[2].san}로 룩이 수비를 떠나면 ${c[3].san}에 통과폰을 잃고 ${c[4].san}로 다른 폰을 잡습니다. 먼저 ${moveText(b,3)}로 폰을 챙기면 그 뒤에도 ${m.san}와 ${a.san}로 전진할 수 있습니다.`,4,moveIndex(b,a)+1,true);
  }
  if(leading && pawn(r) && transit(m,a) && push(a) && minor(s) && prefix(p,c,5) && attacks(a,s.from)
    && rook(alt) && same(m,k) && same(a,h) && y?.captured==='p' && rook(y)){
    return decision('pawn-chase-rook-counterplay',key,
      ko`${r.san}에 ${a.san}로 ${s.from} ${pieceObject(s)} 쫓지만 ${s.san}로 빠져나갑니다. ${alt.san}로 룩부터 움직이는 수순에서는 ${k.san}와 ${h.san}로 같은 공격을 할 때 ${y.san}로 폰을 내줍니다.`,4,6);
  }
  if(leading && passed(m) && r.piece==='n' && c[1].piece==='n' && same(a,c[2]) && capture(s,'p') && sameTarget(s,c[3])
    && transit(m,t) && same(c[4],t) && s.piece==='n' && king(alt) && rook(k)
    && passedPawnAt(m,s.to) && !check(r) && file(m.to)!==file(s.to)){
    return cost('passer-left-to-knight',
      ko`${m.san}로 바깥쪽 폰을 밀면 ${r.san} ${a.san} ${s.san}로 나이트가 다른 통과폰을 잡습니다. ${t.san}로 계속 밀 수 있지만, ${moveText(b,3)}로 왕과 룩부터 움직이는 길도 있습니다.`,4,3);
  }
  if(leading && passed(m) && king(alt) && same(r,c[1]) && minor(r) && same(a,alt) && transit(m,v)
    && movedLater(c,v) && same(h,m) && same(b[6],v) && check(k) && takes(j,k) && takes(k,l)
    && rook(k) && minor(j) && w?.captured==='p' && next?.promotion && next.from===v.to){
    return cost('passer-or-checking-exchange',
      ko`${moveRun(p,1,6)} 뒤 ${w.san}로 ${w.to} 폰을 내주지만 ${next.san}로 승격합니다. ${alt.san}부터 두면 ${j.san}에 ${k.san} ${l.san}로 룩과 ${pieceObject(j)} 바꾼 뒤에도 ${h.san}와 ${b[6].san}가 가능합니다.`,8,7);
  }
  if(leading && passed(m) && transit(m,a) && transit(a,t) && rook(r) && transit(r,s)
    && rank(s.to)===home(m.color) && c.some(x=>rook(x) && x.to===r.to) && movedLater(c,a)
    && passed(alt) && rook(k) && check(h) && same(b[6],m)){
    return cost('pawn-run-allows-rook-entry',
      ko`${moveText(p,5)}로 통과폰을 전진시키는 사이 상대 룩이 ${s.to}에 침투합니다. 옆 폰부터 미는 ${alt.san} 쪽에서는 ${moveRun(b,2,4)}로 이쪽 룩이 먼저 체크합니다.`,4,5);
  }
  if(leading && lost && prefix(p,c,3) && capture(a,'p') && transit(m,a) && push(t) && transit(a,t)
    && same(t,c[4]) && u && attacks(t,u.from) && rook(u) && rook(alt) && king(k) && same(j,r)){
    return close('pawn-takes-with-tempo',
      ko`${r.san} 뒤 ${a.san}로 폰을 잡습니다. ${s.san}에 ${t.san}로 더 밀어 ${u.from} 룩을 공격하고 ${u.san}로 물러나게 합니다. ${alt.san} ${j.san} 쪽에서는 ${k.san}로 왕부터 옮깁니다.`,5,3);
  }
  if(!leading && lost && same(a,alt) && push(a) && push(t) && transit(m,v) && takes(v,w)
    && check(next) && transit(t,next) && same(c[1],j) && same(c[2],k) && same(c[3],l)
    && Math.abs(file(m.to).charCodeAt(0)-file(t.to).charCodeAt(0))===1 && moveIndex(b,m)<0){
    return best('connected-pawns-create-check',
      ko`${m.san}와 ${a.san}에 이어 ${t.san}로 폰을 나란히 세웁니다. ${u.san} ${v.san} ${w.san} 뒤에는 옆 폰이 ${next.san}로 체크합니다. ${moveText(b,3)}로 시작하면 먼저 룩을 옮깁니다.`,8,3);
  }
  if(!leading && lost && same(r,c[1]) && same(a,c[2]) && passed(r) && transit(r,s) && same(s,c[3])
    && rook(a) && capture(u,'p') && sameTarget(u,c[5]) && commonTarget(b,u)>5 && king(alt)
    && passedPawnAt(m,u.to)){
    return close('enemy-passer-before-our-pawn',
      ko`${r.san} ${a.san} ${s.san}로 상대 통과폰이 승격을 앞둡니다. ${t.san} 뒤 ${u.san}로 이쪽 통과폰이 잡힙니다. ${alt.san}로 시작해도 ${b[commonTarget(b,u)].san}로 같은 폰이 잡힙니다.`,5,commonTarget(b,u)+1);
  }
  if(!leading && lost && takes(m,r) && sameTarget(r,c[3]) && sameTarget(r,y) && king(a)
    && same(a,c[2]) && same(h,m) && takes(alt,j) && check(j) && pawn(alt)
    && u?.promotion && same(u,c[5]) && b[7]?.promotion){
    return best('deflect-pawn-without-check',
      ko`${alt.san}에는 ${j.san}로 폰이 잡히면서 체크를 받습니다. ${m.san} ${r.san}에는 체크가 없어 ${a.san}로 왕이 직접 자리를 고릅니다. 그래도 ${u.san} 승격까지 막을 수는 없습니다.`,5,8);
  }
  if(!leading && level && push(m) && doubleCheckRun(c,5) && transit(m,c[2]) && c[3]?.to===m.to
    && c[3].piece==='q' && alt.piece==='p' && !passed(alt) && doubleCheckRun(p,2)
    && j.piece==='p' && k.piece==='q' && l?.piece==='q' && c[1].to===l.to){
    return decision('queen-behind-advanced-pawn','good',
      ko`폰을 ${c[2].san}까지 밀면 ${c[3].san}로 퀸이 바로 뒤에 침투합니다. ${moveRun(c,4,7)}로 왕이 쫓길 수 있습니다. ${moveText(b,4)} 순서라면 상대 퀸이 ${l.to}에 올 때 ${m.from} 폰이 아직 전진하지 않아 같은 틈이 생기지 않습니다.`,7,4,true);
  }
  if(!leading && level && attacked(m) && r.piece==='q' && same(r,c[1]) && check(s) && king(t)
    && movedLater(c,s) && push(j) && doubleCheckRun(b,4) && k.to===j.from
    && k.piece==='q' && alt.piece==='q' && !alt.captured){
    return best('save-pawn-before-queen-checks',
      ko`공격받던 ${m.from} 폰을 살립니다. ${moveRun(p,1,4)}로 체크를 받아도 왕은 ${t.to}로 피합니다. ${alt.san} 쪽에서는 ${j.san}로 전진한 폰 뒤에 ${k.san}로 퀸을 붙여 체크를 노립니다.`,4,3);
  }
  if(!leading && won && attacked(m) && king(alt) && same(t,alt) && check(s) && u?.to===j.to && u.piece==='q'
    && doubleCheckRun(p,3) && same(j,c[1]) && check(j) && push(r) && !check(a)
    && attacks(r,a.from) && a.piece==='q' && king(b[2])){
    return cost('pawn-save-allows-queen-tempo',
      ko`${m.from} 폰은 피했지만 ${r.san}로 퀸이 공격받습니다. ${a.san} 뒤에는 ${moveRun(p,3,5)}로 체크가 이어집니다. 왕부터 움직이는 ${alt.san} 쪽에서는 ${j.san}에 바로 ${k.san}로 피합니다.`,5,3);
  }
  if(!leading && lost && king(alt) && doubleCheckRun(p,1) && same(r,j) && prefix(p,c,3)
    && a.to===m.from && king(a) && king(t) && same(c[4],t) && file(m.to)===file(a.to)
    && check(c[3]) && king(h) && distanceFromEdge(h.to)<distanceFromEdge(t.to)){
    return best('pawn-clears-king-route',
      ko`폰이 비운 ${m.from} 칸이 왕의 피난처가 됩니다. ${moveRun(p,1,4)}로 체크를 피하면서 왕이 중앙 쪽 ${t.to}에 닿습니다. ${alt.san} 쪽에서는 ${moveRun(b,1,4)}로 왕이 ${h.to}까지 밀립니다.`,4,5);
  }
  if(!leading && attacked(m) && check(r) && king(a) && sameTarget(s,c[1]) && sameTarget(t,c[2])
    && sameTarget(u,c[3]) && capture(s,'p') && capture(t,'p') && capture(u,'p') && check(v)
    && alt.piece==='p' && k.from===m.from && push(k) && pawn(l) && Math.abs(+rank(m.to)-rank(m.from))===2 && k.to!==m.to && check(l)
    && a.to===l.to && t.piece==='r' && w && king(w)){
    return best('pawn-anchors-king-and-check',
      ko`${r.san}에 ${a.san}로 왕이 상대 폰이 전진할 칸을 먼저 차지합니다. ${moveRun(p,3,6)}로 폰을 주고받으며 다시 체크합니다. ${moveText(b,4)} 순서로 한 칸만 밀면 오히려 상대가 체크합니다.`,7,4);
  }
  return openingPlan(p,b,c,state);
}

// Compare the pawn that survives an exchange with the one on the
// alternative route. Do not describe pawn structure from a capture
// that is missing in the independent reply.
function pawnTrade(p,b,c,{leading,level,won,lost}){
  const [m,r,a,s,t,u,v]=p,[alt,j,k,l,h,y]=b;
  if(m.captured){
    if(leading && capture(m,'p') && pawn(alt) && capture(alt,'p') && same(k,m) && same(alt,t)
      && prefix(p,c,3) && a.piece==='n' && takes(m,u) && u.piece==='b' && takes(alt,l) && l.piece==='n'){
      return cost('two-central-pawn-captures',
        ko`두 폰을 모두 잡을 수 있지만 순서에 따라 상대가 어떤 기물로 되잡는지가 달라집니다. ${moveText(p,6)}에서는 비숍이 ${m.to}로 나오고, ${moveText(b,4)}에서는 나이트가 ${alt.to}로 나옵니다.`,5,4);
    }
    if(!leading && capture(m,'p') && capture(r,'p') && same(r,j) && same(a,k) && king(k) && prefix(p,c,3)
      && same(m,b[6]) && takes(m,s) && same(s,b[7]) && rook(t) && !t.captured){
      return close('capture-before-king-retreat',
        ko`어느 쪽이든 ${r.san}에 ${a.san}로 왕을 피합니다. ${m.san}로 먼저 잡는 수순에서는 ${s.san}로 상대가 되잡은 뒤 ${t.san}로 룩을 투입합니다. ${alt.san} 수순에서는 ${m.san} ${s.san} 교환이 나중에 나옵니다.`,4,8);
    }
    return null;
  }
  if(!leading && !check(r) && takes(m,r) && pawn(r) && takes(r,a) && pawn(a) && prefix(p,c,4)
    && rook(s) && rook(t) && capture(v,'p') && transit(t,v) && king(alt) && check(l) && rook(l)){
    const original=new Chess(m.before).get(v.to);
    if(original?.type==='p' && taken(p,v.to)===6 && file(m.to)===file(v.to)){
      return close('pawn-exchange-rook-target',
        ko`${moveText(p,3)}로 폰을 교환한 뒤 ${s.san}에 ${t.san}로 ${v.to} 폰을 겨냥합니다. ${u.san}에는 ${v.san}로 잡습니다. ${alt.san} 쪽에서는 ${moveRun(b,1,3)}로 상대 룩이 체크합니다.`,6,4);
    }
  }
  if(leading && pawn(m) && takes(m,r) && pawn(r) && prefix(p,c,2) && push(a) && a.from===c[2].from
    && takes(r,c[2]) && minor(alt) && push(j) && j.to===m.to){
    return close('pawn-break-or-block',
      ko`${r.san}로 상대 폰을 끌어낸 뒤 ${a.san}로 옆 폰을 밀 수 있습니다. ${alt.san}부터 두면 상대가 ${j.san}로 같은 칸을 먼저 차지합니다.`,2,2);
  }
  if(!leading && takes(m,r) && r.piece==='n' && prefix(p,c,2) && takes(r,a) && a.piece==='n'
    && takes(a,s) && minor(s) && castle(t) && same(k,t) && sameTarget(l,u) && same(h,v) && capture(u,'p')
    && check(c[4]) && c[4].to===m.to && rook(v) && attacks(v,u.to) && u.piece==='b'){
    return close('trade-before-castling',
      ko`${moveText(p,4)}로 중앙에서 폰을 내주며 나이트를 맞바꾼 뒤 캐슬링합니다. ${alt.san}부터 두면 ${k.san}가 더 빠르지만 두 수순 모두 ${u.san}에 ${v.san}로 비숍을 공격할 수 있습니다.`,6,5);
  }
  if(leading && lost && r.piece==='n' && capture(r,'p') && takes(r,a) && pawn(a)
    && prefix(p,c,5) && rook(s) && same(t,alt) && attacks(m,r.from) && u?.captured==='p' && transit(s,u)){
    return close('pawn-chases-knight',
      ko`폰으로 ${r.from} 나이트를 공격합니다. ${r.san}에 ${a.san}로 나이트를 잡지만 ${s.san} ${t.san} ${u.san}로 폰을 하나 더 내줍니다. ${alt.san}로 먼저 전개하면 ${j.san} 뒤 ${k.san}도 가능합니다.`,5,3);
  }
  if(!leading && level && developed(a) && file(m.from)===file(a.to) && a.to===m.from
    && takes(u,v) && u.piece==='b' && v.from===m.to && same(k,m)
    && takes(c[1],c[2]) && sameTarget(u,c[1]) && same(v,c[2]) && same(a,h)
    && push(s) && same(s,y) && push(alt) && u.captured==='n' && u.piece===c[1].piece){
    return cost('bishop-development-and-recapture',
      ko`${m.san}는 비숍이 ${a.to}로 나올 길을 열지만 ${u.san}에는 ${v.san}로 폰이 옆 세로줄로 갑니다. ${moveText(b,5)}처럼 다른 폰부터 움직여도 비숍을 같은 곳에 전개할 수 있습니다.`,6,5);
  }
  if(!leading && won && push(m) && movedLater(b,m) && check(r) && takes(r,a) && king(a) && moveIndex(c,r)>0
    && takes(r,c[moveIndex(c,r)+1]) && minor(c[moveIndex(c,r)+1]) && l?.captured==='p' && l.piece==='b'){
    return best('pawn-push-answers-check',
      ko`상대가 ${r.san}로 체크해도 ${a.san}로 그 폰을 잡습니다. ${alt.san}부터 두는 수순에서는 ${moveRun(b,1,3)}로 ${target(l)} 내주고 나서야 ${m.san}가 나옵니다.`,2,moveIndex(b,m)+1);
  }
  return null;
}

function openingPlan(p,b,c,{level,leading,lost}){
  const [m,r,a,s,t,u,v]=p,[alt,j,k,l,h]=b;
  if(!leading && level && prefix(p,c,5) && developed(a) && developed(t) && push(alt) && minor(j)
    && prefix(p,b.slice(2),5) && attacks(alt,j.from) && j.piece==='b'){
    return cost('pawn-tempo-before-development',
      ko`${moveText(p,5)}로 ${pieceObject(a)} 전개하고 ${pieceObject(t)} 꺼냅니다. 먼저 ${alt.san}로 ${j.from} 비숍을 공격하면 ${j.san}로 물러난 뒤에도 같은 전개가 가능합니다.`,4,7);
  }
  if(leading && level && developed(alt) && alt.piece==='b' && developed(k) && castle(h) && prefix(p,c,3)
    && same(r,l) && push(a) && push(t) && Math.abs(file(a.to).charCodeAt(0)-file(t.to).charCodeAt(0))===7 && same(t,c[4]) && castle(u) && developed(v) && v.from===alt.from){
    return close('pawn-or-bishop-development',
      ko`${m.san}로 비숍의 길을 연 뒤 ${a.san}와 ${t.san}로 양쪽 가장자리 폰을 밀고 ${v.san}로 전개합니다. ${moveText(b,5)}처럼 비숍부터 꺼내면 더 일찍 캐슬링할 수 있습니다.`,6,5);
  }
  if(leading && level && developed(a) && developed(alt) && same(a,alt) && castle(s) && transit(a,t)
    && c.some(castle) && r.piece==='b' && movedLater(c,r) && push(k) && !b.slice(0,5).some(castle)
    && t.piece==='n' && castle(v)){
    return cost('knight-moves-again-before-castling',
      ko`${r.san}에 ${a.san}로 나이트를 꺼내지만 상대가 캐슬링한 뒤 ${t.san}로 같은 나이트를 또 옮깁니다. ${moveText(b,3)} 순서라면 중앙에 더 빨리 도전합니다.`,6,3);
  }
  if(leading && push(alt) && push(a) && same(a,k) && same(t,alt) && same(t,c[4]) && minor(u) && u.from===j.from
    && attacks(t,u.from) && u.piece==='n' && rank(u.to)===home(u.color) && same(u,c[5])
    && 'de'.includes(file(j.to)) && j.to!==u.to && pointsAt(m,alt.from,'p',true)){
    return close('supported-push-chases-knight',
      ko`${alt.from} 폰을 지킨 뒤 ${t.san}로 밀면 ${u.san}로 나이트가 첫 줄까지 물러납니다. 지금 바로 ${alt.san}로 밀면 ${j.san}로 상대 나이트가 중앙에 들어갑니다.`,5,2);
  }
  if(leading && level && r.piece==='b' && r.from===c[1].from && attacks(m,r.from) && castle(a)
    && same(a,c[2]) && s?.from===r.to && s?.captured==='n' && takes(s,t) && pawn(t)
    && push(alt) && developed(k) && new Chess(t.after).findPiece({type:'p',color:m.color})
      .some(sq=>sq!==t.to && file(sq)===file(t.to))){
    return cost('push-allows-doubled-pawns',
      ko`비숍을 쫓지만 ${r.san} ${a.san} ${s.san} ${t.san}로 교환하면 ${file(t.to)} 세로줄에 폰이 겹칩니다. ${moveText(b,3)} 순서로 비숍부터 전개할 수도 있습니다.`,4,3);
  }
  if(!leading && lost && developed(r) && r.piece==='b' && same(a,alt) && transit(r,s)
    && s.captured==='p' && transit(s,u) && u.captured==='r' && t?.captured==='n' && transit(a,t)
    && movedLater(c,r) && j.from===t.to && j.piece==='n' && k.captured==='q' && takes(k,l)){
    return cost('wing-push-allows-bishop-raid',
      ko`${r.san}로 비숍이 긴 대각선에 나옵니다. ${moveRun(p,2,5)}로 나이트를 잡아도 폰과 룩을 잃습니다. ${moveText(b,4)}로 나이트를 먼저 쫓으면 퀸을 교환할 수 있습니다.`,5,4);
  }
  if(leading && lost && passed(m) && check(r) && r.piece==='n' && s?.piece==='n' && r.from!==s.from
    && attacks(m,s.from) && same(s,c[1]) && c[3]?.piece==='n' && c[3]?.to===r.to && check(c[3]) && capture(t,'p') && t.piece==='b'
    && h?.to===r.from && h.captured==='n' && sameTarget(h,c[2])){
    return close('advanced-pawn-chases-knight',
      ko`${s.from} 나이트를 공격합니다. ${r.san} ${a.san} ${s.san} 뒤 ${t.san}로 폰을 잡습니다. ${alt.san}로 시작하는 수순에서는 ${h.san}로 다른 나이트를 잡을 수 있습니다.`,4,5);
  }
  return null;
}

export function comparePiecePlans(p,b,c,{key,leading,top,runner,actual,child}){
  if(!['best','excellent','good'].includes(key) || !p[2] || !b[2] || !c[2] || !same(p[0],c[0])
    || same(p[0],b[0]) || ![top,runner,actual,child].every(Number.isFinite)
    || top<runner || leading && top!==actual || Math.max(...[top,runner,actual,child].map(Math.abs))>=90000)return null;
  const m=p[0];
  if(!rook(m) && !pawn(m) || check(m) || m.promotion || new Chess(m.before).isCheck())return null;
  const scores=[top,actual,child];
  const won=Math.min(...scores)>=300,lost=Math.max(...scores)<=-300;
  const level=scores.every(x=>Math.abs(x)<=100);
  const gap=top-(leading?runner:actual);
  // Require the child to confirm the same outlook. A swing between a
  // winning and a level position belongs to tactical loss analysis.
  if(!(won || lost || level || scores.every(x=>x>100) || scores.every(x=>x< -30))
    || gap< -50 || gap>(won || lost?250:leading && scores.every(x=>x<=-200)?175:100) || Math.abs(actual-child)>(won || lost?300:120))return null;
  const ctx={key,leading,top,child,won,lost,level};
  const proof=rook(m)
    ? rookCapture(p,b,c,ctx) || rookRace(p,b,c,ctx) || rookTiming(p,b,c,ctx)
    : pawnTrade(p,b,c,ctx) || pawnPush(p,b,c,ctx);
  if(!proof || proof.key===key && !['opening-transposition','pawn-chase-rook-counterplay'].includes(proof.kind))return null;
  return withCounterCapture(proof,p,c);
}
