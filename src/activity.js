import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import {
  attacks, check, decision, developed, ko, moveText, names, passed, pieceObject,
  prefix, quiet, same, sameTarget, takes, target, withCounterCapture
} from './line-comparison.js';

// Compare the next task for a minor piece or queen in the played line,
// the independent reply search and the other root candidate. The caller
// validates the complete history before publishing either continuation.
const knight=m=>m?.piece==='n';
const bishop=m=>m?.piece==='b';
const minor=m=>knight(m) || bishop(m);
const queen=m=>m?.piece==='q';
const rook=m=>m?.piece==='r';
const king=m=>m?.piece==='k';
const pawn=m=>m?.piece==='p';
const castle=m=>m?.san.startsWith('O-O');
const captures=(m,type)=>m?.captured===type;
const enemy=m=>m.color==='w'?'b':'w';
const exposed=m=>new Chess(m.before).isAttacked(m.from,enemy(m));
const attacksBefore=(m,sq)=>new Chess(m.before).attackers(sq,m.color).includes(m.from);
const attackedOnArrival=m=>new Chess(m.after).isAttacked(m.to,enemy(m));
const again=(m,n)=>!!m && !!n && n.from===m.to && m.color===n.color && n.piece===m.piece;
const later=(line,m)=>line.findIndex(x=>same(m,x));
const part=(line,from,to)=>moveText(line.slice(from),to-from+1);
const matched=(kind,reason,end,alt,independent)=>decision(kind,'excellent',reason,end,alt,independent);
const resource=(kind,reason,end,alt,independent)=>decision(kind,'best',reason,end,alt,independent);
const concession=(kind,reason,end,alt,independent)=>decision(kind,'good',reason,end,alt,independent);

function targets(m,type,side=enemy(m)){
  const board=new Chess(m.after);
  return board.findPiece({type,color:side}).filter(sq=>board.attackers(sq,m.color).includes(m.to));
}

function threatTempo(p,b,c,{leading,lost,won,level}){
  const [m,r,a,s,t,u,v]=p,[alt,j,k,l,h,y]=b;
  if(!quiet(m))return null;
  // Both candidates hit the very same rook. Track it to the new
  // square and check who actually collects material before promotion.
  if(!leading && minor(m) && minor(alt) && rook(r) && prefix(p,c,6)
    && attacks(m,r.from) && attacks(alt,r.from) && again(m,a) && attacks(a,r.to)
    && again(a,t) && takes(r,t) && u?.promotion && same(j,s) && same(l,r)
    && takes(alt,y) && again(l,y)){
    return resource('pursuit-before-promotion',
      ko`두 후보 모두 ${r.from} 룩을 공격합니다. ${r.san}에 ${a.san}로 한 번 더 쫓으면 ${s.san} ${t.san}로 승격 직전에 룩을 잡습니다. ${moveText(b,6)} 순서로는 반대로 룩이 ${pieceObject(alt)} 잡습니다.`,5,6);
  }
  if(!leading && level && knight(m) && queen(r) && attacks(m,r.from) && prefix(p,c,3)
    && castle(alt) && same(a,h) && !attackedOnArrival(m)){
    return resource('chase-queen-before-regrouping',
      ko`${r.from} 퀸을 공격해 ${r.san}로 물러나게 하고 곧바로 ${a.san}를 둡니다. ${moveText(b,5)}처럼 캐슬링부터 하면 상대가 두 번 움직인 뒤에야 같은 수를 둡니다.`,2,5);
  }
  if(!leading && lost && knight(m) && bishop(r) && !same(r,c[1])
    && bishop(c[1]) && r.from===c[1].from && attacks(m,r.from)
    && knight(alt) && alt.from===m.from && !attacks(alt,r.from) && !attackedOnArrival(m)
    && again(m,a) && again(r,s) && again(a,t) && rook(y) && check(y)){
    return resource('develop-with-tempo-on-bishop',
      ko`${m.san}로 ${r.from} 비숍을 쫓습니다. ${r.san}로 피하면 ${a.san} ${s.san} ${t.san}로 나이트를 깊이 전진시킵니다. ${alt.san}부터 두면 ${part(b,1,5)}로 상대 룩이 체크합니다.`,4,6);
  }
  if(leading && knight(m) && rook(r) && attacks(m,r.from) && prefix(p,c,2)
    && knight(alt) && alt.from===m.from && !attacks(alt,r.from) && exposed(m)
    && !attackedOnArrival(m) && !check(r)){
    if(again(m,a) && takes(a,u) && takes(u,v) && pawn(v) && passed(v)
      && pawn(h) && takes(h,y)){
      return matched('knight-escape-creates-passer',
        ko`공격받은 나이트를 피하면서 ${r.from} 룩을 공격합니다. ${part(p,1,6)}로 교환하면 ${v.to}에 통과폰이 생깁니다. ${alt.san} 쪽에서는 ${h.san}에 ${y.san}로 폰이 잡힙니다.`,6,6);
    }
  }
  if(leading && won && knight(m) && knight(alt) && m.from===alt.from && rook(r)
    && rook(c[1]) && r.from===c[1].from && attacks(m,r.from) && exposed(m)
    && !attackedOnArrival(m) && check(j) && j.from===r.from && king(k)
    && pawn(s) && again(s,u) && takes(u,v)){
    return matched('escape-with-rook-tempo',
      ko`나이트가 공격을 피하며 ${r.from} 룩을 쫓습니다. ${part(p,1,6)}로 상대가 밀어 온 폰까지 잡습니다. ${moveText(b,3)}처럼 피하면 룩이 체크로 반격합니다.`,6,3);
  }
  if(leading && queen(m) && !attackedOnArrival(m) && queen(alt) && m.from===alt.from && exposed(m)){
    if(knight(r) && castle(l) && targets(m,'n').length===1 && same(j,r)
      && check(a) && bishop(a) && prefix(p,c,5) && pawn(s) && takes(a,u) && v?.captured==='b'){
      return matched('queen-escape-hits-knight',
        ko`퀸을 피하며 ${targets(m,'n')[0]} 나이트를 되공격합니다. ${r.san} 뒤 ${a.san}로 체크하고 ${part(p,3,6)}로 비숍을 맞바꿉니다. ${moveText(b,4)} 순서라면 상대가 먼저 캐슬링합니다.`,6,4);
    }
    if(won && t && again(m,t) && again(alt,k) && t.to===k.to && j.from!==r.from && rook(j)
      && attacks(j,alt.to) && minor(s) && attacks(s,m.to) && knight(r) && attacks(m,r.to)
      && again(m,c[2])){
      return matched('queen-escapes-two-attacks',
        ko`공격받은 퀸을 살립니다. ${part(p,1,4)}로 ${names[s.piece]}의 공격을 피해 ${t.to}까지 갑니다. ${moveText(b,3)} 순서로는 룩이 쫓아와도 같은 칸으로 빠질 수 있습니다.`,4,3);
    }
  }
  if(leading && lost && bishop(m) && queen(r) && attacks(m,r.from) && check(r)
    && same(r,c[1]) && again(m,a) && a.to===m.from && same(t,alt)
    && same(u,j) && same(v,k) && check(j) && takes(k,l)){
    return matched('bishop-chase-allows-countercheck',
      ko`퀸을 공격했지만 ${r.san}로 되레 체크를 받아 ${a.san}로 비숍이 돌아옵니다. 대신 ${moveText(b,3)}로 바로 방어해도 같은 칸에서 체크를 막습니다.`,6,3);
  }
  if(!leading && lost && bishop(m) && developed(m) && rook(alt) && attacks(m,alt.from)
    && exposed(alt) && prefix(p,c,2) && pawn(r) && attacks(r,m.to) && castle(t) && takes(r,a) && takes(a,s)
    && king(h) && check(l)){
    return resource('develop-and-guard-rook',
      ko`${alt.from} 룩을 지키며 비숍을 전개합니다. ${part(p,1,4)}로 비숍을 내준 뒤에도 캐슬링할 수 있습니다. 룩부터 피하는 ${moveText(b,5)} 쪽은 왕이 직접 움직여 캐슬링을 잃습니다.`,4,5);
  }
  if(leading && won && bishop(m) && exposed(m) && rook(a) && a.to===m.from
    && !attackedOnArrival(m) && queen(alt) && attacks(alt,m.from) && prefix(p,c,4)
    && queen(k) && check(k) && takes(k,y) && takes(y,b[6]) && rook(b[6])){
    return matched('vacate-square-for-rook',
      ko`비숍을 피하며 룩이 들어갈 ${m.from} 칸을 비웁니다. ${r.san} 뒤 ${a.san}가 가능합니다. ${alt.san}로 비숍을 지키는 수순에서는 ${part(b,4,6)}로 퀸을 맞바꿉니다.`,2,7);
  }
  return null;
}

// A recapture may be postponed to insert a check or move the king.
// Compare both ways of settling the exchange, including any recapture.
function tradeTempo(p,b,c,{leading,level,lost,won,gap,key}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z]=b;
  if(leading && queen(m) && level && quiet(m) && queen(r) && takes(m,r) && takes(r,a)
    && pawn(a) && prefix(p,c,4) && king(alt) && check(j) && same(h,m)
    && same(y,r) && same(z,a) && rook(t) && !t.captured){
    return concession('queen-trade-before-king-move',
      ko`${r.san}에 ${a.san}로 되잡아 퀸을 교환합니다. ${s.san} 뒤 ${t.san}로 룩을 쓸 수 있습니다. ${moveText(b,3)}로 왕부터 옮겨도 ${part(b,4,6)}로 같은 교환이 가능합니다.`,4,7);
  }
  if(!m.captured)return null;
  // Exchanges in distinct orders reaching a common position are evidence
  // about the plan, not evidence that one move lost the advantage.
  if(takes(m,r) && same(r,c[1]) && later(b,m)>0 && later(p,alt)>0){
    for(let i=3;i<Math.min(p.length,b.length);i++){
      const position=x=>x.after.split(' ').slice(0,4).join(' ');
      if(position(p[i])!==position(b[i]) || !p.slice(0,i+1).some(check))continue;
      // At the first common position a piece may still be hanging.
      // Include an identical recapture in both playback ranges.
      while(p[i].captured && takes(p[i],p[i+1]) && takes(b[i],b[i+1])
        && same(p[i+1],b[i+1]) && position(p[i+1])===position(b[i+1]))i++;
      return decision('same-exchange-by-transposition',key,
        ko`${moveText(p,i+1)} 순서로 교환합니다. ${alt.san}부터 둬도 ${part(b,1,i)}로 이어지면 기물 배치와 차례가 같아집니다.`,i,i+1);
    }
  }
  if(!leading && bishop(m) && level && captures(m,'p') && !attackedOnArrival(m)
    && knight(r) && knight(a) && same(r,c[1]) && pawn(alt) && bishop(j) && attacks(alt,j.from)
    && captures(j,'n') && bishop(h) && takes(j,k) && takes(h,y) && check(h) && captures(h,'n')){
    return resource('take-pawn-before-minor-exchanges',
      ko`${target(m)} 잡습니다. 이 칸을 공격하는 상대 기물이 없습니다. ${r.san} 뒤 ${a.san}로 나이트를 움직일 수 있습니다. ${alt.san}로 비숍부터 쫓으면 ${part(b,1,5)}로 양쪽 모두 비숍과 나이트를 하나씩 잃습니다.`,2,6);
  }
  if(!leading && bishop(m) && lost && captures(m,'r') && prefix(p,c,2)
    && takes(m,r) && a.promotion && check(a) && takes(a,s) && king(s)
    && pawn(alt) && rook(j) && j.from===m.to && rook(l) && !again(j,l) && again(l,y) && captures(y,'p')){
    return resource('remove-rook-before-promotion',
      ko`${target(m)} 잡아 ${r.san}로 비숍과 룩을 바꿉니다. ${a.san}에는 ${s.san}로 새 기물이 잡힙니다. ${alt.san}부터 두면 ${j.san}로 룩이 빠지고 다른 룩이 ${l.san} 뒤 ${y.san}로 폰을 잡습니다.`,3,6);
  }
  if(leading && bishop(m) && !lost && !won && captures(m,'b') && m.from[1]===(m.color==='w'?'1':'8')
    && check(alt) && same(m,k) && same(r,l) && prefix(p,c,6) && castle(a) && check(a)
    && king(s) && same(j,s) && same(h,t) && same(y,u) && takes(t,u)){
    return concession('recapture-or-check-first',
      ko`${target(m)} 잡으면 ${r.san}에 ${a.san}로 캐슬링하며 체크합니다. ${moveText(b,3)}로 체크부터 걸어도 같은 비숍을 잡습니다. 두 수순 모두 ${t.san} ${u.san}로 교환을 이어갈 수 있습니다.`,5,6);
  }
  if(leading && bishop(m) && captures(m,'b') && takes(m,r) && pawn(r) && castle(a)
    && same(a,alt) && captures(j,'b') && j.from===m.to && j.to===m.from
    && takes(j,k) && queen(k) && prefix(p,c,4) && castle(s) && same(s,l) && gap<=50){
    return concession('castle-or-trade-bishops',
      ko`비숍을 교환하고 ${r.san} 뒤 ${a.san}로 캐슬링합니다. ${moveText(b,3)}로 먼저 캐슬링했으면 상대 폰을 ${r.to}에 들이지 않고 퀸으로 되잡을 수 있습니다.`,2,3);
  }
  if(leading && lost && bishop(m) && captures(m,'b') && exposed(m) && takes(m,r)
    && king(r) && prefix(p,c,3) && rook(a) && m.from===alt.from
    && bishop(alt) && !alt.captured && rook(j) && captures(z,'n') && z.from===alt.to && takes(z,b[7])){
    return concession('trade-bishop-or-retain-pressure',
      ko`${r.san}로 비숍을 맞바꾼 뒤 ${a.san}로 룩을 씁니다. 비숍을 ${alt.san}로 피하면 ${part(b,5,7)}처럼 나중에 ${z.to} 나이트와 교환할 수 있습니다.`,2,8);
  }
  if(leading && bishop(m) && captures(m,'n') && check(m) && takes(m,r)
    && prefix(p,c,6) && pawn(a) && takes(a,s) && takes(s,t) && takes(t,u)
    && check(u) && bishop(alt) && alt.from===m.from && !alt.captured && pawn(j) && takes(j,k)){
    const settled=bishop(k) && takes(k,l) && takes(l,h) && pawn(l);
    const line=settled
      ? ko`${alt.san}로 피하면 ${part(b,1,4)}로 폰 두 개를 잡는 대신 비숍을 내줍니다.`
      : ko`${alt.san}로 피하면 ${j.san}에 ${k.san}로 폰을 잡을 수 있습니다.`;
    return concession('bishop-trade-allows-countercheck',
      ko`체크하며 나이트를 잡지만 ${r.san}로 비숍도 잡힙니다. ${part(p,2,5)}로 교환하면 상대가 체크합니다. ${line}`,5,settled?5:3);
  }
  if(!leading && knight(m) && captures(m,'n') && queen(r) && takes(m,r) && prefix(p,c,5)
    && knight(alt) && attacks(alt,r.from) && pawn(a) && attacks(a,r.to) && again(r,s)
    && check(j) && captures(j,'n') && j.to===m.from && takes(j,k) && queen(l) && l.from===r.from){
    return concession('exchange-or-chase-queen',
      ko`${r.san}로 나이트를 교환한 뒤 ${a.san}로 퀸을 쫓아 ${s.san}로 물러나게 합니다. ${alt.san}로 곧바로 퀸을 공격하면 ${part(b,1,3)}로 체크를 받아도 퀸이 물러납니다.`,3,4);
  }
  if(leading && level && bishop(m) && pawn(alt) && sameTarget(m,alt) && queen(r)
    && same(r,c[1]) && queen(a) && same(a,k) && takes(m,c[3]) && takes(c[3],c[4])
    && c[4].from===alt.from && check(c[5]) && takes(c[5],c[6])){
    return concession('choice-of-recapturing-piece',
      ko`비숍으로 잡으면 ${part(c,1,4)}로 나이트와 비숍이 교환됩니다. ${alt.san}로 폰이 잡으면 그 비숍을 남겨 두고 ${j.san}에 ${k.san}로 맞설 수 있습니다.`,4,3,true);
  }
  if(!leading && lost && bishop(m) && captures(m,'p') && rook(alt) && captures(alt,'b')
    && r.from===alt.to && same(r,c[1]) && queen(s) && same(s,j) && queen(k) && takes(j,k)
    && again(m,a) && takes(a,u) && takes(u,v) && pawn(v) && takes(k,l)){
    return concession('grab-pawn-instead-of-bishop',
      ko`${target(m)} 잡는 사이 ${r.san}로 상대 비숍이 빠집니다. ${part(p,2,6)}로 룩을 얻어도 비숍을 잃습니다. ${alt.san}로 비숍부터 잡으면 ${part(b,1,3)}로 퀸을 교환할 수 있습니다.`,6,4);
  }
  return null;
}

// A fork is a threat only if the same knight could legally give check
// and attack the rook from that square. The explanatory playback still
// uses the real reply, never a null move.
function forkThreat(m,square){
  if(!knight(m) || check(m))return null;
  const fields=m.after.split(' ');
  fields[1]=m.color;fields[3]='-';
  const board=new Chess(fields.join(' '));
  return board.moves({square:m.to,verbose:true}).find(x=>check(x) && attacks(x,square));
}

function minorPlay(p,b,c,{leading,level,won,lost}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z]=b;
  if(knight(m)){
    if(leading && lost && quiet(m) && knight(alt) && m.from===alt.from && exposed(m)
      && queen(r) && attacks(m,r.from) && king(a) && captures(a,'p') && captures(s,'p')
      && same(a,c[2]) && sameTarget(s,c[3]) && pawn(j) && j.from===a.to && check(j)
      && attacksBefore(m,s.to) && !attacks(m,s.to)){
      return concession('knight-chase-unprotects-pawn',
        ko`퀸을 쫓지만 ${s.to} 폰의 수비를 풉니다. ${part(p,1,3)}로 폰을 하나씩 잡습니다. ${alt.san}로 피하면 상대가 ${j.san}로 체크하며 폰을 밀 수 있습니다.`,3,2);
    }
    if(!leading && won && quiet(m) && check(alt) && knight(alt) && alt.from===m.from
      && same(a,c[2]) && again(m,a) && pawn(c[1]) && attacks(m,c[1].from)
      && c[3]?.promotion && check(c[4]) && again(a,c[4]) && takes(c[3],c[6])
      && rook(c[6]) && takes(c[6],c[7]) && king(c[7]) && rook(k) && k.to===c[3].to){
      return resource('knight-check-enables-promotion-capture',
        ko`${c[1].from} 폰을 공격합니다. ${part(c,1,3)}로 상대가 승격해도 ${part(c,4,7)}로 체크한 뒤 룩과 새 기물을 맞바꿉니다. ${moveText(b,3)}로 먼저 체크하면 룩이 승격 칸을 미리 막습니다.`,7,3,true);
    }
    if(leading && lost && check(m) && exposed(m) && !attackedOnArrival(m)
      && king(r) && prefix(p,c,3) && again(m,a) && captures(a,'p') && attacks(m,a.to)
      && king(alt) && captures(j,'n') && j.to===m.from && check(j)){
      return matched('evade-and-fork-pawn',
        ko`잡힐 수 있는 나이트를 피하며 왕과 ${a.to} 폰을 동시에 공격합니다. ${r.san}에 ${a.san}로 폰을 잡습니다. 왕을 먼저 옮기면 ${moveText(b,2)}로 나이트가 체크와 함께 잡힙니다.`,2,2);
    }
    if(leading && lost && captures(m,'p') && exposed(m) && queen(r) && check(r)
      && same(a,alt) && king(a) && prefix(p,c,8) && again(m,t) && takes(t,w)
      && again(r,u) && again(u,w) && check(u) && check(j) && captures(l,'p') && check(l)){
      return matched('pawn-capture-queen-pursuit',
        ko`${target(m)} 잡고 ${part(p,1,4)}로 나이트를 피하지만 ${part(p,5,7)}로 퀸이 따라잡습니다. ${moveText(b,4)}로 왕부터 옮겨도 체크가 이어지며 ${l.to} 폰이 잡힙니다.`,7,4);
    }
    if(!leading && lost && quiet(m) && check(r) && sameTarget(r,j) && !check(j)
      && king(alt) && prefix(p,c,3) && again(m,v) && v.to===m.from && same(v,c[4])
      && attacksBefore(m,r.to)){
      return concession('knight-leaves-pawn-with-check',
        ko`나이트가 지키던 ${r.to} 폰을 ${r.san}로 내주면서 체크를 받습니다. ${part(c,2,4)}로 나이트가 원래 자리로 돌아옵니다. ${alt.san}에 ${j.san}로 같은 폰이 잡혀도 체크는 피합니다.`,4,2,true);
    }
    if(leading && lost && quiet(m) && knight(alt) && alt.from===m.from && rook(c[1])
      && again(m,c[2]) && check(c[2]) && king(c[3]) && again(c[2],c[4]) && knight(k) && a.to===k.to && same(s,l) && passed(s)){
      const fork=forkThreat(m,c[1].from);
      if(same(fork,c[2]))return matched('knight-threat-deflects-rook',
        ko`다음에 ${fork.to}에서 왕과 ${c[1].from} 룩을 동시에 공격하는 포크를 노립니다. ${c[1].san}로 룩을 피하면 ${part(c,2,4)}로 체크하며 나이트를 옮깁니다. ${moveText(b,4)} 쪽에서는 상대가 통과폰을 밉니다.`,4,4,true);
    }
    if(!leading && level && quiet(m) && rook(r) && same(a,alt) && pawn(alt)
      && same(s,j) && same(r,l) && prefix(p,c,5) && knight(j) && check(y) && attacks(alt,j.from)){
      const fork=forkThreat(m,r.from);
      if(fork)return concession('rook-escapes-knight-fork',
        ko`${fork.to}에서 왕과 ${r.from} 룩을 동시에 공격하는 포크를 노리지만 ${r.san}로 룩이 피합니다. ${a.san} ${s.san}가 이어집니다. ${moveText(b,4)}로 먼저 폰을 밀어 상대 나이트를 쫓을 수도 있습니다.`,3,4);
    }
    if(!leading && lost && quiet(m) && knight(alt) && m.from===alt.from && r.promotion
      && same(r,j) && prefix(p,c,5) && again(m,a) && queen(s) && check(s) && king(t)
      && king(k) && t.to===k.to && check(l) && check(y) && !check(u) && targets(m,'p',m.color).length){
      const sq=targets(m,'p',m.color)[0];
      return resource('guard-pawn-after-promotion',
        ko`${sq} 폰을 지킵니다. ${part(p,1,4)}로 승격 뒤 한 번 체크를 받고 왕을 피합니다. ${moveText(b,6)} 순서라면 체크가 두 번 이어집니다.`,4,6);
    }
    if(lost && captures(m,'p') && pawn(alt) && same(r,j) && passed(r)
      && again(m,a) && a.to===m.from && again(a,t) && again(t,v) && captures(v,'p')
      && again(r,u) && same(alt,c[2]) && same(r,c[3]) && takes(k,l)){
      return matched('knight-raid-or-pawn-push',
        ko`${target(m)} 잡고 ${part(p,1,6)}로 폰을 하나 더 얻습니다. 그 사이 상대 통과폰은 ${u.to}까지 옵니다. ${moveText(b,4)}로 맞달리면 이쪽 폰이 먼저 잡힙니다.`,6,4);
    }
    if(leading && won && captures(m,'b') && takes(m,r) && king(r) && same(r,c[1])
      && castle(a) && same(a,c[4]) && same(t,c[2]) && pawn(t)
      && captures(j,'n') && takes(j,k) && pawn(k) && queen(alt)){
      return matched('king-recapture-and-castle',
        ko`비숍과 나이트를 교환해 ${r.san}로 상대 왕을 끌어냅니다. ${a.san}로 우리 왕은 캐슬링합니다. ${moveText(b,3)}처럼 퀸부터 움직이면 나이트를 내주고 폰으로 되잡습니다.`,2,3);
    }
    if(leading && !level && developed(m) && developed(r) && pawn(alt) && same(a,alt)
      && same(k,m) && takes(a,s) && takes(alt,j) && knight(s) && bishop(j) && same(r,c[1])
      && check(l) && same(l,c[3])){
      return concession('develop-before-pawn-offer',
        ko`나이트를 전개하고 ${r.san} 뒤 ${a.san}로 폰을 밀면 ${s.san}로 상대 나이트가 잡습니다. ${moveText(b,4)} 순서라면 비숍이 폰을 잡은 뒤 상대 룩이 체크합니다.`,3,4);
    }
    if(!leading && lost && quiet(m) && pawn(r) && pawn(a) && takes(m,s) && again(a,t)
      && captures(t,'n') && attacks(a,t.to) && check(u) && developed(alt) && knight(j)
      && j.from===t.to && same(alt,c[4]) && c[6]?.captured==='n'){
      return matched('pair-of-knight-captures',
        ko`${r.san}에 ${a.san}로 상대 나이트를 공격합니다. ${s.san}로 우리 나이트가 잡히면 ${t.san}로 상대 나이트를 잡습니다. ${alt.san}로 비숍부터 꺼내면 나이트가 ${j.san}로 피합니다.`,4,2);
    }
    if(!leading && lost && captures(m,'p') && bishop(j) && captures(j,'n') && j.to===m.from
      && pawn(alt) && captures(k,'n') && attacks(alt,k.to) && !same(s,c[3])
      && bishop(c[1]) && captures(c[3],'p') && check(c[3]) && knight(c[3])
      && king(c[4]) && takes(c[5],c[6]) && captures(c[5],'q') && captures(c[7],'r') && again(c[3],c[7]) && c[3].from===k.to){
      return concession('pawn-grab-leaves-knight-fork',
        ko`${target(m)} 잡지만 ${part(c,1,4)}로 나이트가 체크합니다. ${part(c,5,7)}로 퀸 교환 뒤 룩까지 잡힙니다. ${moveText(b,3)}처럼 폰으로 먼저 공격하면 서로 나이트를 잡습니다.`,7,3,true);
    }
  }
  return redeployment(p,b,c,{leading,level,won,lost});
}

// Compare a temporary retreat with the move it enables. A threat
// against a rook can disappear without gaining a tempo.
function redeployment(p,b,c,{leading,level,won,lost}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z,last]=b;
  if(knight(m) && quiet(m)){
    if(!leading && level && same(r,c[1]) && same(a,c[2]) && same(s,c[3])
      && same(t,c[4]) && pawn(r) && again(r,s) && rook(a) && again(a,t)
      && t.to[1]===(m.color==='w'?'8':'1') && rook(alt) && alt.from===a.from && same(l,r)
      && same(j,u) && again(m,v) && same(v,c[6])){
      return matched('knight-supports-rook-entry',
        ko`상대가 ${r.san}로 폰을 밀면 ${part(p,2,4)}로 룩을 상대 진영 끝까지 보냅니다. ${u.san}에는 ${v.san}로 나이트를 중앙에 둡니다. ${moveText(b,4)}로 두면 상대가 룩부터 옮깁니다.`,6,4);
    }
    if(!leading && level && same(m,v) && check(v) && again(m,a) && a.to===m.from
      && same(r,j) && same(s,l) && same(m,h) && captures(y,'r') && takes(y,z)
      && rook(t) && same(c[2],t) && check(c[6]) && rook(c[6])){
      return matched('repeat-knight-move-with-check',
        ko`${r.san}에 ${a.san}로 돌아옵니다. ${part(p,3,6)}처럼 상대 왕이 옮긴 뒤에는 같은 칸에서 체크합니다. ${moveText(b,7)}로 나이트를 나중에 움직이면 룩이 교환됩니다.`,6,7);
    }
    if(!leading && level && bishop(r) && attacks(m,r.from) && same(r,c[1]) && pawn(alt)
      && same(m,z) && same(r,last) && same(a,k) && same(t,h) && pawn(a) && pawn(t)
      && again(m,v) && later(c,alt)>0){
      return concession('knight-chase-can-wait',
        ko`${r.from} 비숍을 ${r.san}로 쫓지만 ${part(p,2,6)}로 나이트를 다시 움직입니다. ${alt.san}로 시작해 ${k.san}와 ${h.san}를 먼저 둬도 ${z.san} ${last.san}로 같은 비숍을 쫓을 수 있습니다.`,6,8);
    }
    if(leading && level && knight(alt) && alt.from===m.from && exposed(m) && pawn(s)
      && attacks(s,m.to) && again(m,t) && same(s,c[5]) && same(t,c[6])
      && prefix(p,c,3) && !attackedOnArrival(alt) && pawn(l) && takes(l,h)){
      return concession('knight-chased-by-central-pawn',
        ko`${part(p,1,4)}로 상대 폰이 ${s.to}까지 오면 나이트가 다시 움직입니다. ${alt.san}로 피하면 ${part(b,1,4)}로 전진한 폰을 잡습니다.`,4,5);
    }
    if(!leading && lost && queen(r) && attacks(m,r.from) && same(r,c[1])
      && same(a,alt) && captures(r,'p') && prefix(p,c,7) && takes(a,s) && check(s)
      && !t.captured && takes(t,u) && takes(u,v) && queen(t) && queen(u)
      && sameTarget(s,j) && same(t,k) && same(u,l) && same(v,h)){
      return resource('knight-tempo-before-queen-trade',
        ko`나이트로 퀸을 공격합니다. ${r.san}로 폰 하나를 내주지만 ${part(p,2,6)}로 퀸이 교환됩니다. ${alt.san}로 바로 교환할 때보다 나이트가 ${m.to}까지 전진해 있습니다.`,6,5);
    }
    if(!leading && won && rook(r) && rook(c[1]) && r.from===c[1].from && attacks(m,r.from)
      && bishop(alt) && check(k) && takes(j,k) && pawn(j) && same(a,c[2]) && bishop(a)
      && again(a,t) && same(t,c[4]) && again(r,s) && again(s,u)){
      return concession('rook-chase-or-pawn-with-check',
        ko`룩을 쫓아도 ${part(p,1,5)}처럼 룩이 비숍을 따라 움직입니다. ${alt.san}로 비숍부터 옮기면 ${j.san}에 ${k.san}로 폰을 잡으며 체크할 수 있습니다.`,5,3);
    }
  }
  if(!bishop(m))return null;
  if(!leading && lost && quiet(m) && exposed(m) && rook(alt) && captures(j,'b') && j.to===m.from
    && takes(j,k) && pawn(k) && captures(r,'p') && r.to===k.from
    && check(s) && again(r,s) && again(m,a) && again(a,t) && takes(t,u)
    && takes(u,v) && rook(v) && c[2].to===alt.to && check(c[2])){
    return resource('save-bishop-and-block-check',
      ko`공격받은 비숍을 피합니다. ${part(p,1,4)}로 비숍이 체크를 막으면 ${u.san} ${v.san}로 맞바꿀 수 있습니다. ${moveText(b,3)}로 룩부터 옮겨도 비숍을 교환하지만 폰으로 되잡습니다.`,6,3);
  }
  if(!leading && won && quiet(m) && pawn(alt) && pawn(a) && a.from===alt.from
    && castle(k) && same(alt,c[2]) && castle(c[6]) && again(m,v) && v.to===m.from
    && queen(t) && queen(h) && check(h) && h.to===t.to && !check(t)){
    return matched('bishop-detour-delays-castle',
      ko`${part(p,1,6)}로 퀸을 ${t.to}에 놓고 비숍은 제자리로 돌아옵니다. ${moveText(b,5)}로 중앙 폰부터 밀면 더 일찍 캐슬링하고 같은 칸에서 체크합니다.`,6,5);
  }
  if(!leading && level && bishop(alt) && m.from===alt.from && captures(r,'p') && queen(r)
    && takes(a,s) && pawn(a) && same(a,h) && queen(t) && queen(c[6]) && t.to===c[6].to
    && same(r,c[7]) && captures(j,'b') && captures(k,'n') && again(alt,k)
    && new Chess(m.before).attackers(j.to,r.color).includes(r.from) && j.from===r.from && !new Chess(m.after).attackers(j.to,r.color).includes(r.from)){
    return concession('bishop-retreat-concedes-pawn',
      ko`${m.san}로 퀸이 ${j.to} 비숍을 잡는 길을 막아도 ${r.san}로 폰을 내줍니다. ${a.san} ${s.san} 뒤 ${t.san}로 퀸을 옮깁니다. ${moveText(b,3)}로 두면 비숍이 잡혀도 상대 나이트를 잡을 수 있습니다.`,4,3);
  }
  if(!leading && won && quiet(m) && bishop(alt) && m.from===alt.from && rook(r) && rook(j)
    && r.from===j.from && attacks(m,r.from) && same(j,c[1]) && again(m,c[2]) && again(j,c[3])
    && again(m,a) && again(r,s) && rook(k) && again(s,u) && king(t)){
    return concession('bishop-chases-active-rook',
      ko`룩을 공격하면 ${part(p,1,3)}로 빠져나갑니다. ${moveText(b,3)}처럼 비숍을 옮기고 곧바로 우리 룩을 쓰는 길도 있습니다.`,3,3);
  }
  if(!leading && won && developed(m) && developed(alt) && m.from===alt.from
    && prefix(p,c,4) && pawn(a) && attacks(a,r.to) && pawn(s) && attacks(s,m.to)
    && takes(r,c[4]) && takes(m,c[5]) && castle(c[6]) && knight(r) && queen(k)){
    return matched('bishop-development-cross-attack',
      ko`${r.san}에 ${a.san}로 나이트를 쫓자 ${s.san}로 비숍도 공격받습니다. ${part(c,4,6)}로 두 기물을 맞바꾸고 캐슬링합니다. ${alt.san}로 비숍을 꺼내면 ${j.san} 뒤 ${k.san}로 퀸을 움직입니다.`,6,3,true);
  }
  if(!leading && level && developed(m) && developed(alt) && prefix(p,c,3)
    && queen(r) && developed(a) && again(a,t) && attacks(t,r.to) && check(u)
    && queen(c[5]) && captures(c[5],'p') && attacksBefore(m,c[5].to) && !attacks(m,c[5].to)
    && same(h,a) && castle(z)){
    return concession('development-vacates-pawn',
      ko`비숍을 전개하면서 ${c[5].to} 폰의 수비를 풉니다. ${part(c,1,5)}로 상대 퀸이 그 폰을 잡을 수 있습니다. ${alt.san}로 다른 비숍부터 전개하면 ${h.san} ${y.san} ${z.san}로 캐슬링할 수 있습니다.`,5,7,true);
  }
  if(!leading && lost && captures(m,'p') && bishop(alt) && alt.from===m.from && attacks(alt,j.from)
    && exposed(m) && takes(alt,j) && takes(j,k) && knight(r) && takes(m,u)
    && again(r,u) && bishop(c[1]) && c[1].from===j.from && again(c[1],c[3]) && captures(c[3],'r')){
    return concession('bishop-misses-defensive-exchange',
      ko`${target(m)} 잡지만 ${part(c,1,3)}로 상대 비숍이 룩을 잡을 수 있습니다. ${moveText(b,3)}처럼 그 비숍을 먼저 교환하는 방법도 있습니다.`,3,3,true);
  }
  if(!leading && lost && exposed(m) && quiet(m) && prefix(p,c,3) && pawn(r) && attacks(r,m.to)
    && again(m,a) && check(alt) && same(m,k) && same(a,z) && king(j) && again(j,y)){
    return matched('bishop-retreat-or-intermediate-check',
      ko`${r.san}로 다시 공격받아 ${a.san}로 비숍을 피합니다. ${moveText(b,3)}로 먼저 체크해 왕을 움직여도 ${part(b,4,6)}로 같은 칸에 비숍을 놓을 수 있습니다.`,2,7);
  }
  return null;
}

function queenPlay(p,b,c,{leading,won,lost,level}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z]=b;
  if(!leading && level && check(m) && check(alt) && same(r,j) && king(r) && same(r,c[1])
    && king(a) && again(a,t) && pawn(s) && passed(s) && check(v)
    && check(k) && check(h) && same(r,y) && check(c[2])){
    return resource('queen-check-brings-king-closer',
      ko`${r.san} 뒤 ${part(p,2,4)}로 상대 통과폰이 전진하는 동안 왕이 두 칸 움직입니다. ${u.san}에는 ${v.san}로 다시 체크합니다. ${moveText(b,6)}로 계속 체크하면 상대 왕이 ${y.to}로 돌아옵니다.`,6,6);
  }
  if(leading && level && quiet(m) && bishop(r) && again(m,a) && captures(a,'p')
    && attacks(m,r.from) && attacks(m,a.to) && pawn(alt) && takes(alt,j) && takes(j,k)
    && captures(c[2],'b') && c[2].to===r.from && bishop(c[1]) && captures(c[3],'n')){
    return matched('queen-presses-bishop-and-pawn',
      ko`${r.from} 비숍과 ${a.to} 폰을 동시에 노립니다. ${r.san}로 비숍이 피하면 ${a.san}로 폰을 잡습니다. ${moveText(b,3)}처럼 폰으로 중앙에서 맞서는 수순도 있습니다.`,2,3);
  }
  if(m.captured){
    if(!leading && won && captures(m,'p') && exposed(m) && queen(alt)
      && attacks(m,r.from) && rook(r) && c[1].from===r.from
      && again(m,a) && captures(a,'p') && again(r,s) && s.to===c[1].to
      && same(t,c[2]) && same(t,k) && takes(u,v) && rook(u) && check(u)
      && captures(h,'q') && takes(h,y)){
      return resource('escape-and-take-two-pawns',
        ko`공격받은 퀸을 피하면서 ${target(m)} 잡고 룩까지 노립니다. ${r.san}에 ${a.san}로 폰을 하나 더 잡습니다. ${part(p,3,6)}로 룩의 침투에 맞설 수 있습니다. ${alt.san} 쪽은 ${part(b,3,5)}로 퀸을 교환합니다.`,6,6);
    }
    if(leading && lost && check(m) && captures(m,'p') && king(alt)
      && bishop(r) && again(m,a) && check(a) && king(s) && same(t,alt)
      && king(c[1]) && check(k) && king(l)){
      return matched('pawn-with-check-before-retreat',
        ko`${target(m)} 체크와 함께 잡습니다. ${part(p,1,4)}로 한 번 더 체크한 뒤 왕을 옮깁니다. ${moveText(b,4)}로 왕부터 옮겨도 퀸으로 체크할 수 있습니다.`,4,4);
    }
    if(leading && won && captures(m,'p') && later(b,m)>4 && rook(alt)
      && same(r,j) && same(a,k) && same(s,l) && knight(r) && takes(r,a) && takes(a,s)
      && attacks(m,a.from) && attacks(alt,a.from) && rook(c[1]) && attacks(m,c[1].from)){
      return matched('take-pawn-and-defend-knight',
        ko`${target(m)} 잡으면서 ${a.from} 나이트를 지키고 ${c[1].from} 룩을 공격합니다. ${part(p,1,3)}로 나이트를 교환할 수 있습니다. ${alt.san}로 나이트부터 지켜도 ${part(b,4,later(b,m))}로 같은 폰을 잡습니다.`,3,later(b,m)+1);
    }
    if(leading && won && captures(m,'n') && prefix(p,c,5) && pawn(r) && attacks(r,m.to)
      && again(m,a) && captures(s,'n') && queen(s) && captures(t,'r') && check(t)
      && again(a,t) && rook(alt) && j.from===m.to && captures(l,'b') && takes(l,h)
      && takes(h,y) && takes(y,z) && captures(z,'q')){
      return matched('knight-first-then-rook',
        ko`${target(m)} 잡고 ${r.san}에 ${a.san}로 퀸을 피합니다. ${s.san}로 나이트를 내줘도 ${t.san}로 룩을 잡으며 체크합니다. ${alt.san}로 시작하면 ${part(b,3,6)}로 상대 퀸을 잡는 길도 있습니다.`,4,7);
    }
    return null;
  }
  if(leading && lost && prefix(p,c,4) && queen(r) && again(m,a) && takes(r,a) && takes(a,s)
    && castle(v) && castle(c[4]) && check(y) && bishop(y) && king(z) && knight(alt)){
    return matched('queen-trade-enables-castle',
      ko`${part(p,1,3)}로 퀸을 교환한 뒤 ${part(p,4,6)}로 캐슬링합니다. ${alt.san}로 나이트를 옮기는 수순에서는 ${y.san}에 ${z.san}로 왕이 직접 움직입니다.`,6,7);
  }
  if(!leading && lost && quiet(m) && bishop(r) && prefix(p,c,2)
    && exposed(m) && attacks(r,m.to) && again(m,a) && again(m,c[2])
    && castle(s) && castle(l) && queen(alt) && rook(u) && same(u,y)
    && targets(m,'p').length>=2 && !attackedOnArrival(m)){
    return resource('escape-queen-with-pressure',
      ko`퀸을 피하면서 ${targets(m,'p').slice(0,2).join('·')} 폰을 공격합니다. ${r.san}로 비숍이 쫓아오면 ${a.san}로 피하고, 상대는 ${s.san}로 캐슬링합니다. ${alt.san}로 피한 수순에서도 상대는 ${l.san} 뒤 ${y.san}로 룩을 씁니다.`,3,6);
  }
  if(!leading && lost && check(m) && king(r) && prefix(p,c,6) && again(m,a) && captures(a,'p')
    && rook(s) && takes(s,t) && takes(t,u) && again(a,t) && same(v,alt)
    && rook(v) && captures(v,'b') && rook(u)){
    return matched('force-rook-trade-before-recapture',
      ko`${r.san} 뒤 ${a.san}로 폰을 얻습니다. ${part(p,3,6)}로 퀸을 룩과 바꾸고 비숍도 잡습니다. 바로 ${alt.san}로 비숍을 잡으면 ${j.san} 뒤 ${k.san}로 퀸을 남겨 둡니다.`,6,3);
  }
  if(!leading && lost && quiet(m) && pawn(alt) && queen(k) && captures(k,'q') && takes(k,l)
    && same(a,h) && same(t,z) && castle(t) && later(c,alt)>0 && later(c,a)>0
    && captures(v,'n') && takes(v,w) && knight(a) && again(a,v)){
    return matched('keep-queen-through-castling',
      ko`${part(p,1,4)}로 퀸을 남겨 두고 캐슬링합니다. ${part(p,5,7)}로 나이트가 교환됩니다. ${alt.san}부터 두면 ${part(b,1,4)}로 퀸을 바꾼 뒤 같은 나이트를 전개합니다.`,7,5);
  }
  if(!leading && lost && quiet(m) && rook(alt) && captures(alt,'b') && same(m,k)
    && bishop(r) && r.from===alt.to && prefix(p,c,2) && rook(a) && rook(c[2]) && a.from===alt.from
    && c[2].from===alt.from && same(s,c[3]) && queen(s) && takes(s,c[4]) && takes(c[4],c[5])){
    return matched('queen-instead-of-rook-recapture',
      ko`${r.san}로 비숍이 빠져나갑니다. ${part(c,2,5)}로 룩을 옮기고 퀸을 교환하는 길이 있습니다. ${moveText(b,3)}처럼 비숍부터 잡고 같은 칸에 퀸을 놓을 수도 있습니다.`,5,3,true);
  }
  if(!leading && won && quiet(m) && pawn(alt) && same(r,c[1]) && same(s,c[3]) && rook(s)
    && attacks(s,m.to) && again(m,t) && again(m,c[4]) && same(y,r) && captures(h,'p')
    && takes(j,h) && queen(h) && m.from===h.from){
    return matched('queen-escapes-developing-rook',
      ko`${r.san} 뒤 ${a.san}로 폰을 밀면 ${s.san}로 룩이 퀸을 쫓아 ${t.san}로 피합니다. ${moveText(b,5)}로 전개하면 퀸이 ${h.to} 폰을 잡습니다.`,4,5);
  }
  if(!leading && level && !check(m) && queen(r) && again(r,s) && attacks(s,m.to)
    && again(m,t) && t.to===m.from && pawn(a) && pawn(alt) && a.from===alt.from
    && same(a,c[6]) && pawn(k) && alt.to!==a.to && !alt.captured){
    return concession('queen-return-slows-wing',
      ko`${r.san} 뒤 ${a.san}로 한 칸 밀면 ${s.san}에 ${t.san}로 퀸이 되돌아옵니다. ${moveText(b,3)}로 처음부터 두 칸 밀면 옆 폰까지 전진할 수 있습니다.`,4,3);
  }
  return null;
}

export function compareActivity(p,b,c,{key,leading,top,runner,actual,child}){
  if(!['best','excellent','good'].includes(key) || !p[2] || !b[2] || !c[2]
    || !same(p[0],c[0]) || same(p[0],b[0]) || ![top,runner,actual,child].every(Number.isFinite)
    || top<runner || leading && top!==actual || [top,runner,actual,child].some(x=>Math.abs(x)>=90000))return null;
  const m=p[0];
  if(!minor(m) && !queen(m))return null;
  const scores=[top,actual,child],won=Math.min(...scores)>=300,lost=Math.max(...scores)<=-300;
  const level=scores.every(x=>Math.abs(x)<=100),gap=top-(leading?runner:actual);
  if(won && !leading && queen(m) && gap>=300 && Math.abs(child-actual)<=200){
    const [m,r,a,s,t,u,v,w,next]=p,[alt,j,k,l,h,y,z]=b;
    if(check(m) && king(alt) && same(t,alt) && prefix(p,c,3)
      && same(c[4],alt) && captures(c[6],'n') && check(c[6])
      && knight(j) && j.from===c[6].to && check(k) && check(h) && takes(j,z) && king(z)){
      return concession('checks-delay-king-advance',
        ko`먼저 체크를 걸면 ${part(c,1,4)}로 왕의 전진이 늦어집니다. ${part(c,5,6)}로 잡는 나이트는 ${moveText(b,7)}처럼 왕부터 옮겨도 잡습니다.`,6,7,true);
    }
    if(quiet(m) && castle(alt) && same(r,j) && prefix(p,c,7)
      && knight(r) && check(v)
      && v.to===k.to && queen(k) && check(t) && takes(v,w) && takes(w,next)){
      const sq=targets(m,'n',m.color).find(sq=>!attacksBefore(m,sq) && new Chess(m.before).isAttacked(sq,enemy(m)));
      if(sq)return concession('queen-defence-delays-castling',
        ko`${sq} 나이트를 지킵니다. ${part(p,1,6)}로 체크를 이어 가면 ${w.san} ${next.san}로 퀸이 교환됩니다. ${moveText(b,3)}로 캐슬링부터 하면 같은 칸에 퀸을 더 빨리 놓습니다.`,8,3);
    }
  }
  if(!(won || lost || level || scores.every(x=>x>0) || scores.every(x=>x<0))
    || gap< -50 || gap>(won || lost?200:100) || Math.abs(actual-child)>(won || lost?300:110))return null;
  const state={leading,won,lost,level,gap,key};
  const proof=threatTempo(p,b,c,state) || tradeTempo(p,b,c,state)
    || (minor(m)?minorPlay(p,b,c,state):queenPlay(p,b,c,state));
  if(!proof || proof.key===key && proof.kind!=='same-exchange-by-transposition')return null;
  return withCounterCapture(proof,p,c);
}
