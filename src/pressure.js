import { isPassedPawn } from './endgame-evidence.js';
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import {
  attacks, check, decision, developed, ko, pieceObject, moveText, names, passed,
  prefix, quiet, same, sameTarget, takes, withCounterCapture
} from './line-comparison.js';

const king=m=>m?.piece==='k';
const rook=m=>m?.piece==='r';
const queen=m=>m?.piece==='q';
const knight=m=>m?.piece==='n';
const bishop=m=>m?.piece==='b';
const pawn=m=>m?.piece==='p';
const castle=m=>m?.san.startsWith('O-O');
const captured=(m,type)=>m?.captured===type;
const again=(m,x)=>m && x && m.color===x.color && m.to===x.from && m.piece===x.piece;
const part=(line,from,to)=>moveText(line.slice(from),to-from+1);
const inDanger=m=>new Chess(m.before).isAttacked(m.from,m.color==='w'?'b':'w');
const mistake=(kind,reason,n,k,independent)=>decision(kind,'mistake',reason,n,k,independent);
const small=(kind,reason,n,k,independent)=>decision(kind,'inaccuracy',reason,n,k,independent);
const blunder=(kind,reason,n,k,independent)=>decision(kind,'blunder',reason,n,k,independent);

// Use the independent search to corroborate a concession, including
// cases where the opponent makes the same threat in a different order.
export function comparePressure(p,b,c,{key,top,actual,child}){
  if(!p[2] || !b[2] || !c[2] || !same(p[0],c[0]) || same(p[0],b[0])
    || ![top,actual,child].every(x=>Number.isFinite(x) && Math.abs(x)<90000)
    || Math.max(actual,child)>=top)return null;
  const high=Math.max(actual,child),low=Math.min(actual,child);
  const ctx={high,low,top};
  let proof;
  if(key==='inaccuracy' && top-high>=30 && low>=-700)proof=concededTempo(p,b,c,ctx);
  if(key==='mistake')proof=compensation(p,b,c,ctx) || collapse(p,b,c,ctx);
  if(key==='blunder' && top<150 && high<0)proof=counterplay(p,b,c,ctx);
  if(!proof)return null;
  return withCounterCapture(proof,p,c);
}


// Pressure is more serious when the opponent can use our move to
// develop with tempo or force a king move before castling.
function concededTempo(p,b,c,{top,low,high}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y]=b;
  if(queen(m) && inDanger(m) && queen(alt) && pawn(r) && new Chess(r.after).findPiece({color:r.color,type:'n'}).some(sq=>attacks(m,sq) && attacks(alt,sq) && attacks(r,sq))
    && prefix(p,c,2) && castle(s) && same(s,c[3]) && same(u,c[5]) && !castle(j) && s.san===v?.san && ![r,u].some(castle)
    && castle(v) && castle(h) && h.san!==v.san && again(alt,k) && high<=-100){
    return mistake('queen-retreat-cedes-castling-tempo',
      ko`퀸을 피했지만 ${r.san}로 상대가 나이트를 지킵니다. ${part(p,2,6)}로 양쪽 왕이 같은 방향으로 캐슬링합니다. ${moveText(b,5)} 순서로 두면 반대쪽에 캐슬링할 수 있었습니다.`,6,5);
  }
  if(bishop(m) && prefix(p,c,6) && rook(r) && r.to[0]===m.to[0] && new Chess(m.after).isAttacked(m.to,r.color) && again(m,a)
    && v?.promotion && takes(v,w) && rook(alt) && rook(j) && check(j) && takes(j,k) && takes(k,l)){
    return mistake('deflection-before-promotion',
      ko`${r.san}로 상대가 룩을 옮기면 비숍이 ${a.san}로 물러납니다. ${part(p,3,7)}처럼 폰이 승격해도 바로 잡힙니다. 대신 ${moveText(b,4)}로 룩을 움직여 비숍을 상대 룩과 바꿀 수 있습니다.`,7,4);
  }
  if(rook(m) && !m.captured && again(m,a) && a.to===m.from && same(a,c[4])
    && same(r,c[1]) && rook(r) && rook(s) && same(s,c[5]) && pawn(u) && passed(u)
    && bishop(alt) && same(j,u) && rook(h) && high< -100){
    return mistake('rook-round-trip-against-passer',
      ko`${r.san} 뒤 ${a.san}로 룩이 제자리로 돌아오는 동안 ${part(p,3,5)}로 상대 통과폰이 전진합니다. ${moveText(b,5)} 순서로 두면 룩을 ${h.to}에 둘 수 있습니다.`,5,5);
  }
  if(pawn(m) && prefix(p,c,5) && developed(r) && queen(a) && attacks(r,a.from) && pawn(s) && castleAllowed(m.before,m.color)
    && knight(alt) && same(r,j) && queen(k) && again(j,l) && takes(t,c[5]) && king(c[6]) && takes(c[5],c[6])){
    return mistake('queen-tempo-costs-castling',
      ko`${r.san}로 퀸을 공격받은 뒤 ${part(c,2,6)}로 나이트와 비숍을 교환하면 왕이 움직여 캐슬링할 수 없습니다. ${moveText(b,4)} 순서에서는 상대 비숍이 물러납니다.`,6,4,true);
  }
  if(knight(m) && pawn(r) && pawn(a) && pawn(s) && again(a,v) && same(r,c[1])
    && same(a,c[2]) && same(s,c[3]) && again(r,c[5]) && again(s,c[7])
    && rook(alt) && rook(j) && again(alt,k) && same(l,r) && same(m,h) && check(y)){
    return mistake('adjacent-pawns-get-moving',
      ko`${part(c,1,3)}로 양쪽에서 폰을 밀면 ${part(c,4,7)}로 상대 폰 두 개가 ${c[5].to}와 ${c[7].to}까지 전진합니다. ${moveText(b,5)}로 룩을 먼저 쓰고 나이트를 옮길 수 있었습니다.`,7,5,true);
  }
  if(bishop(m) && captured(m,'n') && rook(r) && takes(m,r) && same(r,c[1]) && queen(a)
    && captured(a,'p') && same(a,c[4]) && same(alt,c[2]) && pawn(alt) && bishop(j)
    && attacks(alt,j.from) && knight(k) && castle(h) && captured(v,'p') && again(a,v) && same(v,c[6])){
    return mistake('queen-raid-before-castling',
      ko`${r.san} 뒤 ${part(p,2,6)}로 퀸이 폰 두 개를 잡지만 왕은 중앙에 남습니다. ${alt.san}로 비숍을 먼저 쫓으면 ${part(b,1,4)}로 나이트를 전개하고 캐슬링할 수 있습니다.`,6,5);
  }
  if(rook(m) && check(m) && prefix(p,c,7) && again(m,a) && check(s) && rook(s)
    && again(s,u) && captured(u,'p') && rook(alt) && alt.from!==m.from
    && alt.to===a.to && check(h) && rook(h) && high< -100){
    return mistake('check-cedes-rook-entry',
      ko`${r.san} 뒤 ${a.san}로 룩을 옮기면 ${part(p,3,5)}로 상대 룩이 체크한 뒤 ${u.to} 폰을 잡습니다. ${alt.san}로 다른 룩을 그 자리에 놓으면 ${part(b,1,4)}로 우리가 체크합니다.`,5,5);
  }
  if(bishop(m) && takes(a,s) && prefix(p,c,8) && captured(a,'b')
    && queen(r) && queen(t) && check(s) && takes(t,u) && takes(u,v) && check(w) && castle(w)
    && king(alt) && sameTarget(r,j) && takes(j,k) && takes(k,l) && high< -300){
    return mistake('interposition-allows-castling-check',
      ko`${part(p,1,3)}로 비숍을 교환하며 체크를 받습니다. ${part(p,4,7)}로 퀸까지 바꿔도 상대가 캐슬링하며 다시 체크합니다. ${moveText(b,4)}처럼 왕을 옮겨 퀸부터 교환할 수도 있었습니다.`,7,4);
  }
  return pawnTempo(p,b,c,{top,low,high});
}


function pawnTempo(p,b,c,{top,low,high}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z]=b;
  if(developed(m) && pawn(alt) && m.piece==='n' && captured(alt,'p') && r.from===alt.to
    && takes(alt,j) && captured(r,'p') && alt.from===r.to && captured(a,'p') && again(m,a)
    && pawn(t) && u?.flags?.includes('e') && again(r,u) && again(u,w) && captured(w,'p')
    && c.some(x=>sameTarget(x,r)) && queen(k)){
    return mistake('pawn-break-allows-en-passant',
      ko`${r.san} ${a.san}로 폰을 교환하고 ${s.san} 뒤 ${t.san}로 밀면 ${part(p,5,7)}로 상대가 앙파상에 이어 폰을 하나 더 잡습니다. ${moveText(b,3)}로 먼저 교환했다면 ${alt.to} 폰을 미리 잡을 수 있었습니다.`,7,3);
  }
  if(!pawn(m) || !quiet(m))return null;
  if(knight(alt) && captured(alt,'b') && rook(j) && takes(alt,j) && bishop(r) && r.from===alt.to
    && prefix(p,c,4) && rook(s) && s.to===l?.to && rook(l) && again(j,l) && top>0 && high<=0){
    return mistake('bishop-escapes-before-rook-entry',
      ko`${r.san}로 비숍이 빠지고 ${a.san} 뒤 ${s.san}로 상대 룩이 나옵니다. 먼저 ${moveText(b,4)}로 나이트와 비숍을 교환했으면 룩이 같은 자리에 와도 그 비숍은 남지 않습니다.`,3,4);
  }
  if(knight(alt) && bishop(r) && attacks(m,r.from) && same(r,c[1]) && captured(j,'b')
    && knight(k) && takes(j,k) && again(alt,k) && pawn(s) && same(s,l) && high< -100){
    return mistake('chased-bishop-stays-active',
      ko`${r.from} 비숍을 쫓아도 ${r.san}로 피하고 ${a.san} 뒤 ${s.san}로 상대가 중앙에 폰을 세웁니다. ${moveText(b,3)}로 나이트를 옮겨 비숍을 교환할 수도 있었습니다.`,3,3);
  }
  if(rook(alt) && pawn(r) && prefix(p,c,3) && rook(a) && rook(t) && same(t,c[4]) && knight(c[3])
    && queen(c[5]) && bishop(c[7]) && check(c[7]) && rook(s) && same(s,j) && rook(h)
    && again(h,z) && takes(z,b[7]) && captured(z,'r') && high<=-150){
    return mistake('rook-exchange-before-kingside-attack',
      ko`${r.san} 뒤 ${part(c,2,5)}로 룩을 모으는 사이 상대 나이트와 퀸이 함께 들어옵니다. ${c[6].san}에 ${c[7].san}로 체크까지 받습니다. ${alt.san}로 시작하면 ${part(b,4,7)}로 룩을 교환할 수 있었습니다.`,7,8,true);
  }
  return null;
}

function castleAllowed(fen,color){
  return (color==='w'?/[KQ]/:/[kq]/).test(fen.split(' ')[2]);
}

function collapse(p,b,c,{top,high,low}){
  const [m,r,a,s,t,u,v]=p,[alt,j,k,l,h,y,z]=b;
  if(rook(m) && pawn(r) && same(r,c[1]) && captured(r,'p') && takes(r,a)
    && queen(s) && takes(a,s) && check(alt) && queen(alt) && rook(j)
    && pawn(b[8]) && again(b[8],b[10]) && b[10].to[1]===(m.color==='w'?'7':'2') && queen(h) && h.to===m.to && same(y,r) && same(z,a) && same(a,c[4]) && high<0 && low<=-100 && top>=0){
    return blunder('check-before-defending-pawn',
      ko`룩을 옮긴 뒤 ${part(p,1,3)} 순서로 폰을 하나 더 잃습니다. ${alt.san}로 먼저 체크하면 ${part(b,1,6)}로 폰을 맞바꾸고 ${part(b,7,10)}로 ${b[8].from} 폰을 승격 한 칸 앞까지 밀 수 있었습니다.`,3,11);
  }
  if(pawn(m) && pawn(r) && bishop(a) && captured(a,'n') && rook(s) && takes(a,s)
    && prefix(p,c,4) && knight(t) && takes(t,u) && takes(u,v) && king(v)
    && pawn(alt) && bishop(j) && attacks(alt,j.from) && queen(z) && takes(y,z) && castle(b[10]) && bishop(h)
    && captured(h,'n') && takes(h,y) && castleAllowed(m.before,m.color) && top>=150 && high<=40){
    return blunder('pawn-push-costs-castling',
      ko`${part(p,1,3)}로 비숍과 나이트를 바꾼 뒤 ${part(p,4,6)}로 왕이 되잡으면 캐슬링할 수 없습니다. ${alt.san}로 먼저 비숍을 쫓았다면 ${part(b,1,6)}로 교환하고 ${part(b,7,10)}로 캐슬링할 수 있었습니다.`,6,11);
  }
  return null;
}


function compensation(p,b,c,{top,high,low}){
  const [m,r,a,s,t,u,v,w,x]=p,[alt,j,k,l,h,y,z,d]=b;
  // Trade relief has to be demonstrated in both the unrestricted
  // evaluation and the move search. Never discount a mating line here.
  if(rook(m) && prefix(p,c,5) && captured(a,'p') && again(m,a) && attacks(m,a.to)
    && castle(s) && queen(alt) && takes(j,k) && check(k) && queen(j) && takes(k,l) && castle(h)
    && high<100 && low>=0 && top<150){
    return small('pawn-instead-of-queen-trade',
      ko`${r.san}에 ${a.san}로 폰을 얻지만 상대는 ${s.san}로 캐슬링합니다. ${moveText(b,5)} 순서였다면 퀸을 교환한 뒤 먼저 캐슬링할 수 있었습니다.`,3,5);
  }
  if(bishop(m) && quiet(m) && prefix(p,c,7) && pawn(s) && takes(s,t) && takes(t,u) && pawn(u)
    && knight(v) && developed(v) && bishop(alt) && m.from===alt.from && captured(alt,'n') && takes(alt,j)
    && pawn(j) && queen(h) && top<=50 && low>=-100){
    return small('retreat-keeps-bishop-pair',
      ko`비숍을 남겨 두고 ${part(p,1,6)}로 중앙 폰을 교환한 뒤 나이트를 전개합니다. 대신 ${alt.san}로 나이트를 잡으면 ${part(b,1,4)}로 퀸을 꺼낼 수 있었습니다.`,6,5);
  }
  if(pawn(m) && prefix(p,c,3) && queen(r) && captured(r,'p') && queen(a)
    && king(alt) && inDanger(alt) && new Chess(m.before).inCheck() && check(j) && check(l) && queen(j) && same(j,y)
    && top>=100 && low>=0 && high<50 && check(c[4]) && again(a,c[4])){
    return small('block-check-and-countercheck',
      ko`폰으로 체크를 막으면 ${r.san}로 다른 폰을 잃지만 ${part(c,2,4)}로 퀸이 반격하며 체크합니다. ${alt.san}로 왕을 피하면 ${part(b,1,5)}로 상대 체크가 이어집니다.`,4,6,true);
  }
  if(pawn(m) && prefix(p,c,4) && pawn(r) && takes(m,r) && knight(a) && bishop(s)
    && same(alt,c[4]) && queen(alt) && same(m,k) && takes(k,l) && knight(l) && castle(c[5])
    && captured(h,'p') && again(alt,h) && attacks(alt,h.to) && top>=0 && low>=-110){
    return small('queen-pressure-before-pawn-break',
      ko`${r.san}로 폰을 내준 뒤 ${part(c,2,5)}로 퀸을 꺼내도 상대는 캐슬링합니다. ${alt.san}로 먼저 ${h.to} 폰을 겨냥했다면 ${part(b,1,4)}로 폰을 하나씩 잡습니다.`,5,5,true);
  }
  if(pawn(m) && top>=500 && low>=200 && check(alt) && rook(alt)
    && same(a,c[2]) && t?.promotion && takes(t,u) && rook(u)
    && c[6]?.promotion && takes(c[6],c[7]) && same(t,c[6])
    && l?.promotion && takes(l,h) && rook(h) && again(alt,k)){
    return small('each-side-can-catch-a-promotion',
      ko`${part(p,1,5)}로 승격한 퀸이 잡혀도 우세는 남습니다. 대신 ${alt.san}로 먼저 체크하면 ${part(b,1,4)}로 상대가 승격한 퀸을 우리 룩이 잡습니다.`,5,5);
  }
  if(top> -150 || high> -300)return null;
  if(queen(m) && check(m) && prefix(p,c,3) && takes(m,r) && queen(r) && takes(r,a)
    && s?.promotion && takes(a,c[3]) && c[5]?.promotion && pawn(alt)
    && check(alt) && check(k) && check(h) && captured(h,'p') && check(z)){
    return small('queen-trade-cannot-stop-promotion',
      ko`${r.san} ${a.san}로 퀸을 교환해도 ${s.san}로 상대가 새 기물을 만듭니다. ${moveText(b,7)}로 폰부터 밀면 퀸을 남겨 두고 체크를 이어갈 수 있었습니다.`,3,7);
  }
  if(queen(m) && quiet(m) && queen(r) && takes(m,r) && rook(a) && takes(r,a) && check(t)
    && again(a,t) && captured(v,'p') && again(t,v) && queen(c[1]) && takes(c[2],c[3])
    && queen(c[3]) && takes(c[3],c[4]) && queen(alt) && m.from===alt.from
    && captured(b[8],'p') && sameTarget(v,b[8]) && check(b[8])){
    return small('same-pawn-after-queen-swap',
      ko`${r.san} ${a.san}로 퀸을 교환해도 ${part(p,3,6)}로 룩이 폰을 잡습니다. ${alt.san}로 퀸을 남겨 뒀다면 ${part(b,6,8)}로 같은 폰을 체크와 함께 잡을 수 있었습니다.`,6,9);
  }
  if(pawn(m) && check(m) && knight(r) && bishop(c[1]) && developed(alt) && same(a,alt)
    && sameTarget(s,j) && captured(s,'p') && captured(w,'p') && takes(m,w)
    && c.slice(1,9).some(n=>sameTarget(n,s))){
    return small('check-develops-opponent',
      ko`${r.san}로 상대 나이트가 체크를 막습니다. ${part(p,2,7)}로 나중에 체크를 건 폰도 잡힙니다. ${alt.san}로 먼저 전개했다면 ${j.san}로 ${s.to} 폰을 내줘도 ${m.from} 폰은 남길 수 있었습니다.`,7,2);
  }
  if(pawn(m) && prefix(p,c,7) && castle(a) && same(a,alt) && same(m,k) && same(r,l)
    && captured(s,'p') && takes(s,t) && takes(t,u) && check(u) && queen(u)
    && queen(h) && takes(h,y) && takes(y,z) && queen(y)){
    return small('castle-before-opening-file',
      ko`${r.san} 뒤 ${a.san}로 캐슬링해도 ${part(p,3,6)}로 상대 퀸이 체크합니다. ${alt.san}로 먼저 캐슬링하면 ${part(b,1,6)}로 같은 폰을 잡은 뒤 퀸을 바꿀 수 있었습니다.`,6,7);
  }
  if(pawn(m) && prefix(p,c,6) && queen(r) && captured(r,'p') && takes(r,a) && takes(a,s)
    && knight(s) && castle(u) && bishop(alt) && attacks(alt,s.from) && captured(h,'n') && h.to===s.from && takes(h,y)){
    return small('trade-queen-or-remove-knight',
      ko`${part(p,1,3)}로 폰을 내주고 퀸을 교환하면 상대 나이트가 ${s.to}까지 나옵니다. ${t.san}에 ${u.san}로 캐슬링도 허용합니다. ${alt.san}로 그 나이트를 노리면 ${part(b,1,5)}로 교환할 수 있었습니다.`,5,6);
  }
  return null;
}


function counterplay(p,b,c,{top,low,high}){
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z]=b;
  if(pawn(m) && knight(r) && same(r,c[1]) && captured(r,'p') && takes(r,c[2]) && takes(c[2],c[3])
    && queen(c[3]) && check(c[3]) && queen(alt) && same(m,k) && knight(l) && l.from===r.from
    && c[4] && c[4].piece==='q' && high> -400){
    return mistake('knight-capture-with-queen-followup',
      ko`${r.san}에 ${c[2].san}로 나이트를 잡으면 ${c[3].san}로 체크를 받아 ${c[4].san}로 막습니다. ${moveText(b,4)}로 퀸부터 움직이면 같은 폰을 밀어도 나이트가 다른 쪽으로 갑니다.`,4,4,true);
  }
  if(rook(m) && captured(m,'n') && prefix(p,c,7) && check(r) && queen(r) && again(m,a)
    && check(s) && rook(s) && takes(s,t) && captured(u,'q') && v.captured==='p'
    && pawn(alt) && same(v,alt) && same(r,j) && !check(j) && takes(h,y) && queen(h)){
    return mistake('rook-capture-permits-checks',
      ko`나이트를 얻어도 ${part(p,1,6)}로 체크를 연달아 받으며 룩을 잡고 퀸을 내줍니다. ${alt.san}로 폰부터 잡으면 ${j.san}가 체크가 되지 않아 ${part(b,2,5)}로 퀸을 교환할 수 있었습니다.`,6,6);
  }
  if(rook(m) && prefix(p,c,7) && r?.promotion==='q' && takes(r,a) && takes(a,s)
    && u?.promotion==='q' && v?.promotion==='q' && rook(alt) && captured(h,'p') && h.to===u.from && rook(h)
    && !b.slice(0,5).some(x=>x.promotion)){
    const recapture=takes(c[6],c[7]) && takes(c[7],c[8]) && rook(c[7]) && rook(c[8]);
    const finish=recapture?ko` ${part(c,7,8)}로 우리 퀸은 잡히고 상대 퀸은 남습니다.`:'';
    return mistake('second-passer-after-rook-trade',
      ko`${part(p,1,3)}로 첫 번째 퀸을 잡아도 ${part(p,4,6)}로 상대의 다른 폰이 우리 폰보다 먼저 승격합니다.${finish} ${alt.san}로 시작했다면 ${part(b,1,4)}로 두 번째 통과폰을 잡을 수 있었습니다.`,recapture?8:6,5,recapture);
  }
  if(bishop(m) && captured(m,'b') && check(alt) && m.from===alt.from && prefix(p,c,5)
    && check(r) && takes(m,s) && check(s) && king(a) && king(t) && bishop(j)
    && takes(j,k) && takes(k,l) && check(k) && top<=-100){
    return mistake('bishop-exchange-concedes-checks',
      ko`비숍을 잡아도 ${part(p,1,4)}로 상대가 두 번 체크하며 비숍을 되찾습니다. ${moveText(b,4)} 순서였다면 먼저 체크하며 비숍을 교환할 수 있었습니다.`,4,4);
  }
  return null;
}


// A favourable evaluation alone doesn't explain a plan. Compare the
// usable tempo, the destination of a rook, or what the passer forces.
// Limit this pass to positions where the outcome survives both searches.
export function compareResources(p,b,c,{key,top,runner,actual,child,leading}){
  if(!p[2] || !b[2] || !c[2] || !same(p[0],c[0]) || same(p[0],b[0])
    || !['best','good','excellent'].includes(key)
    || ![top,runner,actual,child].every(x=>Number.isFinite(x) && Math.abs(x)<90000)
    || top<runner || (leading && top!==actual))return null;
  const won=Math.min(top,actual,child)>=350,lost=Math.max(top,actual,child)<=-250;
  const equal=[top,actual,child].every(x=>Math.abs(x)<=50);
  const gap=top-(leading?runner:actual);
  if(!(won || lost || equal) || gap>200 || gap< -25 || Math.abs(actual-child)>200)return null;
  const proof=activityBeforeTrade(p,b,c,{leading,won,lost,equal})
    || passerTiming(p,b,c,{leading,won,lost,equal});
  return !proof || key===proof.key?null:withCounterCapture(proof,p,c);
}

function activityBeforeTrade(p,b,c,{leading,won,lost}){
  if(leading)return null;
  const [m,r,a,s,t,u,v,w]=p,[alt,j,k,l,h,y,z,d]=b;
  if(lost && captured(m,'n') && rook(m) && pawn(alt) && passed(alt)
    && king(y) && takes(alt,y) && check(j) && check(l)
    && prefix(p,c,3) && again(m,a) && same(t,c[4]) && check(u) && check(c[5]) && again(a,v) && same(v,c[6])){
    return decision('remove-knight-before-pawn-falls','best',
      ko`나이트를 먼저 잡습니다. ${part(p,1,6)}로 체크를 받아도 그 룩으로 막을 수 있습니다. 대신 ${alt.san}로 통과폰을 밀면 ${part(b,1,5)}로 두 번 체크를 받은 뒤 폰을 잃습니다.`,6,6);
  }
  if(lost && king(m) && rook(alt) && attacks(m,j.from) && same(a,alt)
    && takes(alt,j) && takes(j,k) && takes(a,u) && takes(u,v) && king(v) && sameTarget(w,l) && captured(w,'p')
    && check(s) && again(m,t) && same(t,c[2]) && rook(c[3]) && rook(c[4]) && c[4].from===alt.from){
    return decision('king-approach-before-rook-swap','best',
      ko`왕으로 ${j.from} 룩을 공격합니다. ${part(p,1,7)}로 룩을 교환하면 폰이 잡히지만 ${alt.san}로 먼저 교환해도 ${part(b,1,3)}로 같은 폰을 잃습니다.`,7,4);
  }
  if(won && rook(m) && queen(r) && same(r,c[1]) && pawn(a) && again(r,s)
    && captured(s,'p') && queen(alt) && check(j) && check(l) && king(k) && pawn(h) && !b.slice(0,5).some(x=>x.to===s.to || x.from===s.to)
    && pawn(c[2]) && c[2].from===s.to && !attacks(m,s.to) && Math.abs(a.from.charCodeAt(0)-s.to.charCodeAt(0))===1 && c[4]?.from===alt.from){
    return decision('rook-activation-leaves-wing-pawn','good',
      ko`${r.san}에 ${a.san}로 밀면 ${s.san}로 옆 폰을 잃습니다. 대신 ${alt.san}로 퀸을 옮기면 ${part(b,1,4)}로 체크를 두 번 받아도 ${s.to} 폰은 남습니다.`,3,5);
  }
  if(won && rook(m) && knight(r) && same(r,c[1]) && same(alt,a) && pawn(a)
    && again(m,t) && again(r,s) && takes(a,u) && again(s,u) && check(u)
    && knight(j) && same(v,z) && king(v) && pawn(k) && again(alt,k) && check(y) && again(j,l)
    && new Chess(t.after).findPiece({type:'p',color:r.color}).some(sq=>attacks(t,sq))){
    const target=new Chess(t.after).findPiece({type:'p',color:r.color}).find(sq=>attacks(t,sq));
    return decision('rook-creates-second-pawn-target','excellent',
      ko`${part(p,1,4)}로 룩이 ${target} 폰을 노립니다. 다만 ${u.san}로 전진한 폰을 잃고 체크를 받습니다. ${moveText(b,3)}로 폰부터 밀면 한 칸 더 전진합니다.`,6,3);
  }
  if(lost && pawn(m) && knight(alt) && captured(alt,'p') && attacks(m,alt.to)
    && same(r,j) && prefix(p,c,5) && bishop(a) && attacks(r,a.from) && rook(t) && again(t,v) && knight(l) && knight(h)
    && captured(v,'p') && again(t,v) && takes(l,h) && again(alt,h) && takes(h,y) && check(h)){
    return decision('retreat-enables-rook-counterplay','excellent',
      ko`${r.san}에 ${a.san}로 비숍을 피하고 ${part(p,3,6)}로 룩이 폰을 잡습니다. ${alt.san}로 중앙 폰을 먼저 잡으면 ${part(b,1,5)}로 나이트를 교환할 수 있었습니다.`,6,6);
  }
  if(lost && pawn(m) && captured(m,'p') && prefix(p,c,6) && takes(m,r) && check(r)
    && knight(r) && castle(u) && knight(alt) && captured(alt,'p') && check(alt)
    && king(j) && again(alt,k) && k.to===alt.from && castleAllowed(m.before,r.color)){
    return decision('take-pawn-with-check-instead','good',
      ko`${r.san}로 체크를 받으며 폰을 맞바꾸고 ${part(p,2,5)}로 상대가 캐슬링합니다. ${alt.san}로 다른 폰을 잡으며 먼저 체크했다면 ${j.san}로 상대 왕이 움직이고 ${k.san}로 나이트가 돌아옵니다.`,5,3);
  }
  if(won && knight(m) && captured(m,'p') && knight(alt) && m.from===alt.from
    && inDanger(m) && captured(alt,'b') && takes(alt,j) && castle(l) && castle(h)
    && queen(a) && rook(s) && again(a,t) && again(s,u) && attacks(u,t.to)
    && again(t,v) && bishop(c[1]) && c[1].from===alt.to && queen(c[2]) && c[2].from===a.from){
    return decision('knight-escape-keeps-material','excellent',
      ko`공격받은 나이트를 피하며 ${m.to} 폰을 얻습니다. 다만 ${part(p,1,6)}로 상대가 룩을 옮겨 퀸을 쫓습니다. ${moveText(b,5)}처럼 나이트와 비숍을 교환하면 캐슬링을 마칠 수 있습니다.`,6,5);
  }
  if(lost && rook(m) && captured(m,'r') && rook(alt) && m.from===alt.from && captured(alt,'r')
    && inDanger(m) && takes(alt,j) && king(j) && same(r,c[1]) && again(m,a) && check(a)
    && takes(a,s) && knight(s) && same(k,c[2]) && pawn(k) && again(m,c[8])){
    return decision('rook-recapture-keeps-check-option','best',
      ko`두 룩 중 ${m.to} 룩을 잡으면 ${r.san}에 ${a.san}로 체크할 수 있습니다. 다만 ${s.san}로 룩이 잡힙니다. ${alt.san}로 다른 룩을 잡으면 ${j.san}로 왕이 바로 되잡습니다.`,3,2);
  }
  return null;
}


function passerTiming(p,b,c,{leading,lost,equal}){
  const [m,r,a,s,t,u,v,w,x]=p,[alt,j,k,l,h,y,z,d]=b;
  if(leading && equal && pawn(m) && pawn(alt) && Math.abs(m.from.charCodeAt(0)-alt.from.charCodeAt(0))===1 && inDanger(m) && same(r,j) && rook(r)
    && again(r,w) && check(w) && same(w,c[7]) && king(a) && again(a,t) && t.to===a.from
    && same(a,v) && same(a,c[2]) && same(t,c[4]) && same(v,c[6])
    && rook(k) && again(k,z) && knight(h)){
    return decision('king-shuffle-instead-of-rook-entry','good',
      ko`${r.san} 뒤 ${part(p,2,7)}로 왕이 오가는 동안 상대 룩이 체크합니다. ${alt.san}로 옆 폰을 밀면 ${j.san}에 ${k.san}로 우리 룩을 먼저 침투시킬 수 있었습니다.`,7,3);
  }
  if(!lost || leading)return null;
  if(pawn(m) && takes(m,r) && pawn(r) && same(r,c[1]) && rook(a) && again(a,t)
    && check(t) && again(t,v) && captured(v,'p') && captured(w,'p') && check(w)
    && king(alt) && check(j) && king(k) && sameTarget(c[7],w) && captured(c[8],'p')
    && rook(c[2]) && c[2].from===a.from){
    return decision('pawn-clearance-for-rook-check','best',
      ko`${r.san}로 폰을 내주지만 ${part(p,2,7)}로 룩이 체크하고 ${v.to} 폰을 잡습니다. 상대도 ${w.to} 폰을 잡으며 체크합니다. ${alt.san}로 왕부터 움직이면 ${j.san}에 ${k.san}로 피해야 합니다.`,7,3);
  }
  if(king(m) && rook(alt) && pawn(r) && check(r) && passed(r) && attacks(m,r.from)
    && same(r,j) && same(r,c[1]) && king(a) && again(a,t) && again(t,v) && king(c[2]) && t.to===c[2].to
    && same(v,c[4]) && again(r,w) && same(w,c[5]) && same(w,y) && same(x,c[6])
    && check(h) && again(alt,h) && rook(x)){
    return decision('king-approach-against-promotion','best',
      ko`${r.san}에 ${part(c,2,6)}로 왕을 옮기고 룩을 ${x.to}에 둡니다. ${alt.san}로 룩부터 옮겨도 ${part(b,1,5)}로 체크한 뒤 상대 통과폰은 같은 칸까지 옵니다.`,6,6,true);
  }
  if(king(m) && king(alt) && same(r,j) && king(r) && same(r,c[1])
    && pawn(s) && passed(s) && attacks(m,s.from) && again(m,a) && a.to===m.from
    && pawn(c[2]) && takes(c[2],c[3]) && pawn(c[3]) && same(s,c[5]) && pawn(c[8])
    && c[2].from[0]!==c[8].from[0] && attacks(r,s.from) && pawn(k) && same(l,s)){
    return decision('king-threat-creates-pawn-race','best',
      ko`${s.from} 통과폰을 공격합니다. 상대 왕이 ${r.san}로 지키면 ${part(c,2,8)}로 폰을 하나 내주고 옆 폰을 ${c[8].to}까지 밀 수 있습니다. ${moveText(b,4)}로 두면 ${s.to}까지 상대 폰이 전진합니다.`,8,4,true);
  }
  if(pawn(m) && rook(alt) && !m.captured && m.from[1]===(m.color==='w'?'2':'7')
    && king(k) && c[2].from[0]!==m.from[0] && rook(r) && rook(a) && a.from===alt.from && same(s,l) && same(t,h)
    && pawn(c[1]) && pawn(c[2]) && king(c[4]) && c[4].to===c[2].from && c[4].to!==k.to && takes(z,d) && captured(z,'b')){
    return decision('pawn-move-makes-king-exit','best',
      ko`${c[1].san}에 ${c[2].san}로 옆 폰도 밀면 왕이 움직일 자리가 생깁니다. ${c[3].san} 뒤 ${c[4].san}로 피할 수 있습니다. ${alt.san}로 먼저 룩을 쓰면 ${part(b,1,2)}로 왕이 다른 칸에 갑니다.`,4,3,true);
  }
  return null;
}

// Find an actual rook confrontation. A file without pawns is insufficient:
// there must be a clear attack, and the two rooks must actually trade in the PV.
export function openFileExchange(line) {
  const [enter,wait,take,back]=line;
  if(!rook(enter) || !quiet(enter) || !quiet(wait) || !again(enter,take)
    || take.captured!=='r' || take.to[0]!==enter.to[0] || !takes(take,back))return null;
  const board=new Chess(enter.after),file=enter.to[0];
  if(board.board().flat().some(p=>p?.type==='p' && p.square[0]===file)
    || board.get(take.to)?.type!=='r' || board.get(take.to).color===enter.color
    || !attacks(enter,take.to))return null;
  return {file,target:take.to,trade:moveText(line,4)};
}

function forkedPawns(step) {
  if(!knight(step) || !quiet(step))return [];
  const board=new Chess(step.after);
  return board.board().flat().filter(p=>p?.type==='p' && p.color!==step.color
    && board.attackers(p.square,step.color).includes(step.to)).map(p=>p.square);
}

function winsTarget(line,targets) {
  return line.slice(2,5).findIndex((m,i)=>i%2===0 && m.captured==='p' && targets.includes(m.to)
    && !line.slice(1,i+2).some(s=>s.from===m.to || s.to===m.to));
}

// A knight retreat that also creates a forcing threat. Check the reply in
// the root line and in the independent search from the resulting position.
export function knightCounterattack(p,b,c) {
  const [m,r]=p,[other]=b;
  if(!knight(m) || !quiet(m) || !knight(other) || other.from!==m.from || !quiet(other)
    || !r || !c[1] || !same(m,c[0]))return null;
  const board=new Chess(m.before),end=new Chess(m.after);
  if(!board.attackers(m.from,r.color).some(s=>board.get(s).type==='p')
    || end.isAttacked(m.to,r.color))return null;
  if(bishop(r) && quiet(r) && same(r,c[1]) && attacks(m,r.from) && !attacks(other,r.from)
    && !board.isAttacked(r.from,m.color) && !attacks(m,r.to)){
    return decision('knight-escape-with-tempo','great',
      ko`${m.san}로 폰의 공격을 피하면서 ${r.from}의 비숍을 공격합니다. 상대가 ${r.san}로 비숍을 피하는 동안 주도권을 잡습니다. ${other.san}로는 비숍을 공격할 수 없습니다.`,1,1);
  }
  const targets=forkedPawns(m);
  if(targets.length<2 || forkedPawns(other).length>=2)return null;
  const gain=winsTarget(p,targets),confirmed=winsTarget(c,targets);
  if(gain<0 || confirmed<0 || p[gain+2].to!==c[confirmed+2].to)return null;
  return decision('knight-escape-with-fork','great',
    `폰의 공격을 피한 나이트가 ${targets.join('·')} 폰을 동시에 노리는 포크를 겁니다. ${moveText(p.slice(1),gain+2)} 수순으로 ${p[gain+2].to} 폰을 잡습니다.`,gain+2,1);
}

export function fileOrFork(p,b,c,{key,top,actual,child}) {
  const [m,r]=p,[a]=b;
  if(!quiet(m) || !same(r,c[1]) || !['miss','inaccuracy','mistake'].includes(key)
    || Math.max(actual,child)>=top || top-Math.min(actual,child)>150)return null;
  const exchange=openFileExchange(b);
  if(exchange && rook(m) && m.to[0]!==exchange.file && !attacks(m,exchange.target) && r.from!==exchange.target && r.to[0]!==exchange.file
    && quiet(r) && top<0 && top-Math.min(actual,child)<=100) {
    return small('unchallenged-open-file',
      ko`${m.san} 뒤에는 상대 룩이 ${exchange.file}파일에 남습니다. ${a.san}로 열린 ${exchange.file}파일(오픈 파일)에서 ${exchange.target}의 룩에 맞서면 ${moveText(b.slice(1),3)}로 룩을 교환할 수 있습니다.`,1,4);
  }
  if(!pawn(m) || !['inaccuracy','mistake'].includes(key))return null;
  const targets=forkedPawns(r),gain=winsTarget(p.slice(1),targets);
  if(exchange && targets.includes(m.to) && targets.length>=2 && attacks(m,r.from) && gain>=0) {
    return mistake('pawn-push-allows-fork',
      ko`${m.san}로 나이트를 쫓았지만 ${r.san}로 피하면 ${targets.join('·')} 폰이 나이트 포크에 걸립니다. ${a.san}로 열린 ${exchange.file}파일(오픈 파일)에서 룩 교환을 먼저 제안할 수 있었습니다.`,gain+3,4);
  }
  const counter=openFileExchange(p.slice(1));
  if(counter && prefix(p,c,5) && same(p[2],a) && knight(a) && p[3].san.endsWith('+')
    && top>0 && b[2]?.captured==='p' && attacks(a,b[2].to)) {
    return mistake('counterplay-before-rook-exchange',
      ko`${m.san}로 한 수를 쓰면 상대가 ${r.san}로 열린 ${counter.file}파일(오픈 파일)에 도전합니다. 이제 ${a.san}에는 ${p[3].san}로 체크하며 룩을 교환합니다. 먼저 ${a.san}를 두면 ${b[2].to} 폰을 노릴 수 있습니다.`,4,3);
  }
  return null;
}

// An error on the previous move does not turn every subsequent loss into
// a missed opportunity. Look for a fresh material or defensive failure.
export function concreteLoss(p,b,c,{key,top,actual,child}) {
  const [m,r,s,t]=p,[a]=b,high=Math.max(actual,child),low=Math.min(actual,child);
  if(!r || !s || !c[1] || !b[1] || high>=top || !['miss','inaccuracy','mistake','blunder'].includes(key))return null;
  const initial=new Chess(m.before),now=new Chess(m.after);
  if(key==='miss' && Math.abs(top)<=50 && high<=-100 && same(r,c[1])
    && m.captured && !m.promotion && r.captured==='r' && !takes(r,s) && !takes(r,c[2])
    && rook(a) && a.from===r.to && !new Chess(a.after).isAttacked(a.to,r.color)
    && ['b','n'].includes(m.captured) && !r.promotion) {
    return blunder('capture-concedes-exchange',
      ko`${m.san}로 ${pieceObject({piece:m.captured})} 잡아도 ${r.san}에 룩을 잃어 교환에서 손해를 봅니다. 먼저 ${a.san}로 ${a.from}의 룩을 피할 수 있었습니다.`,1,1);
  }
  if(['miss','blunder'].includes(key) && top>=100 && high<=-100 && pawn(m) && quiet(m) && same(r,c[1])
    && r.captured==='p' && !takes(r,s) && !takes(r,c[2]) && !r.promotion && !king(r)
    && initial.attackers(r.to,m.color).includes(m.from) && !now.isAttacked(r.to,m.color)
    && new Chess(a.after).isAttacked(r.to,m.color) && knight(a)
    && a.to===m.to && attacks(a,r.from) && quiet(a)) {
    return blunder('pawn-leaves-defender',
      ko`${m.san}로 ${m.from} 폰이 전진하면서 ${r.to} 폰을 지킬 기물이 사라집니다. ${r.san}로 폰을 잡히면 우세가 뒤집힙니다. ${a.san}로 나이트를 옮기면 ${r.to} 폰을 계속 지키면서 ${r.from}의 ${pieceObject(r)} 공격합니다.`,1,1);
  }
  if(key==='mistake' && top>=100 && low>=-60 && high<=50 && pawn(m) && quiet(m)
    && bishop(a) && quiet(a) && r.captured==='b' && r.to===a.from && pawn(s)
    && s.captured==='b' && s.from===m.to && pawn(t) && takes(s,t)
    && !new Chess(a.after).isAttacked(a.to,r.color) && initial.isAttacked(a.from,r.color)) {
    return blunder('counterattack-costs-pawn',
      ko`${m.san}로 상대 비숍을 공격해도 ${moveText(p.slice(1),3)} 순으로 비숍을 하나씩 교환하고 폰까지 잃습니다. ${a.san}로 공격받던 비숍을 피하면 우세를 지킬 수 있었습니다.`,3,1);
  }
  if(key==='blunder' && top<=-100 && high<-300 && quiet(m) && same(r,c[1])
    && ['n','b'].includes(r.captured) && r.to===a.from && !takes(r,s)
    && !takes(r,c[2]) && quiet(a) && !new Chess(a.after).isAttacked(a.to,r.color)
    && initial.attackers(r.to,r.color).includes(r.from) && !now.isAttacked(r.to,m.color)){
    return mistake('neglected-minor-piece',
      ko`이미 불리한 국면에서 ${m.san}로는 ${r.san}를 막지 못해 ${r.to}의 ${names[r.captured]}까지 잃습니다. ${a.san}로 공격받던 기물을 피할 수 있었습니다.`,1,1);
  }
  if(!pawn(a) || !quiet(a) || !knight(b[1]) || !attacks(a,b[1].from))return null;
  if(key==='miss' && Math.abs(top)<=50 && high<=-200 && pawn(m) && quiet(m) && same(r,c[1])
    && same(r,b[1]) && attacks(r,m.to) && quiet(r)) {
    const square=pawnAdvanceLeavesPasser(m);
    if(!square)return null;
    return mistake('advance-creates-protected-passer',
      ko`${m.san}로 상대에게 ${square} 통과폰을 만들어 줍니다. 이 폰은 다른 폰이 지키고, ${r.san} 뒤에는 ${m.to} 폰도 공격받습니다. ${a.san}로 ${r.from} 나이트를 먼저 쫓을 수 있었습니다.`,1,2);
  }
  if(['miss','inaccuracy'].includes(key) && top<=-150 && top-low<=120 && bishop(m) && quiet(m)
    && rook(r) && quiet(r) && attacks(m,r.from) && again(m,s) && quiet(s)
    && !attacks(s,r.to) && !attacks(m,r.to) && rook(c[1])
    && c[1].from===r.from && !attacks(m,c[1].to)){
    return decision('bishop-tempo-under-pressure','good',
      ko`${m.san}로 룩을 공격해 시간을 벌지만 ${r.san}로 룩이 피하면 상대 나이트는 ${b[1].from}에 남습니다. ${a.san}로 나이트를 먼저 쫓는 편이 더 좋습니다.`,1,2);
  }
  return null;
}

function pawnAdvanceLeavesPasser(m) {
  const before=new Chess(m.before),after=new Chess(m.after);
  return after.board().flat().find(p=>p?.type==='p' && p.color!==m.color
    && !isPassedPawn(before,p.square,p.color) && isPassedPawn(after,p.square,p.color)
    && after.attackers(p.square,p.color).some(s=>after.get(s).type==='p'))?.square;
}

// Compare development with tempo against the immediate concession. The
// earlier queen capture matters only if the queen is still the target.
export function lostTempo(p,b,c,prior,{key,top,actual,child}) {
  const [m,r,s]=p,[a,x,y]=b;
  if(!r || !s || !x || !c[1] || !quiet(m))return null;
  const low=Math.min(actual,child),high=Math.max(actual,child);
  if(key==='mistake' && top>=75 && high<=0 && queen(m) && queen(prior) && prior.captured==='p'
    && knight(a) && developed(a) && queen(x) && x.from===prior.to && attacks(a,x.from)
    && !attacks(m,x.from) && developed(r) && same(s,a) && queen(p[3]) && p[3].from===x.from
    && prefix(p,c,3)) {
    return decision('missed-queen-tempo','miss',
      ko`상대 퀸이 ${x.from}에서 폰을 잡았습니다. ${a.san}로 나이트를 전개하며 퀸을 쫓을 기회였습니다. ${m.san} 뒤에는 상대가 먼저 ${r.san}로 기물을 전개합니다.`,3,2);
  }
  if(key==='miss' && top>=250 && low>=175 && top-low<=125 && rook(m) && knight(a)
    && quiet(a) && rook(x) && quiet(x) && rook(y) && y.from===m.from && quiet(y)
    && pawn(prior) && !prior.captured && attacks(a,prior.to) && !attacks(m,prior.to)
    && b[4]?.captured==='p' && b[4].to===prior.to && same(r,x)
    && !b.slice(1,4).some(step=>step.from===prior.to || step.to===prior.to)) {
    return small('delayed-pawn-pressure',
      ko`${m.san} 뒤에도 우세하지만 ${a.san}로 ${prior.to} 폰부터 압박할 수 있었습니다. ${moveText(b.slice(1),4)} 순으로 폰을 잡습니다.`,1,5);
  }
  if(key==='good' && Math.abs(top)<=30 && low>=-50 && high<0 && pawn(a) && quiet(a)
    && ['d','e'].includes(a.to[0]) && Math.abs(a.to[1]-a.from[1])===2 && x.captured==='p' && takes(x,y)
    && bishop(y) && knight(m) && developed(m) && knight(r) && takes(m,r) && bishop(s) && takes(r,s)
    && prefix(p,c,3)) {
    return small('development-traded-immediately',
      ko`${m.san}로 전개한 나이트는 ${r.san} ${s.san}로 바로 교환됩니다. 먼저 ${a.san}로 중앙을 다투면 ${x.san}에 ${y.san}로 되잡으며 비숍을 활성화합니다.`,2,3);
  }
  if(key==='good' && Math.abs(top)<=30 && low>=-50 && high<0 && pawn(m) && ['b','g'].includes(m.from[0])
    && pawn(a) && ['d','e'].includes(a.to[0]) && quiet(a) && pawn(r) && ['d','e'].includes(r.to[0])
    && Math.abs(r.to[1]-a.to[1])===1 && bishop(s) && developed(s) && s.to===m.from && prefix(p,c,3)
    && same(x,r) && takes(x,y) && takes(y,b[3]) && queen(b[4]) && b[4].captured==='q'
    && king(b[5]) && takes(b[4],b[5])
    && (m.color==='w'?/[kq]/:/[KQ]/).test(m.before.split(' ')[2])) {
    return small('fianchetto-before-central-break',
      ko`${m.san}로 ${s.san}를 준비하는 동안 상대가 ${r.san}로 중앙을 차지합니다. ${a.san}로 중앙부터 다투면 ${moveText(b.slice(1),5)} 순으로 상대의 캐슬링 권리를 없앨 수 있습니다.`,2,6);
  }
  if(key==='good' && top>50 && low>=0 && top-high>=20 && pawn(m) && rook(a) && quiet(a)
    && rook(r) && quiet(r) && same(r,c[1]) && r.from[1]===r.to[1] && r.to[0]!==a.to[0]
    && pawn(y) && same(y,s) && p[4]?.captured==='p' && same(p[4],b[4])
    && p[4].from===s.to && p[4].to[0]===a.to[0] && ['d','e'].includes(a.to[0])){
    const board=new Chess(m.before);
    if(!board.board().flat().some(q=>q?.type==='n' && q.color===m.color
      && board.attackers(q.square,m.color).includes(m.from) && !attacks(m,q.square)))return null;
    return small('rook-before-pawn-break',
      ko`${m.san} 뒤에는 상대가 ${r.san}로 룩을 옮깁니다. 나이트를 지키는 폰을 남겨 두고 ${a.san}로 룩을 중앙에 둔 뒤 ${y.san}로 ${p[4].to} 폰을 공격하는 편이 좋았습니다.`,1,3);
  }
  if(key==='mistake' && Math.abs(top)<=30 && low>=-100 && high<-50 && bishop(m) && pawn(a)
    && rook(r) && quiet(r) && knight(c[1]) && quiet(c[1]) && !check(s)) {
    const center=['d','e'].map(f=>f+(a.color==='w'?'4':'5')).find(t=>attacks(a,t) && !attacks(m,t));
    if(!center)return null;
    return small('bishop-instead-of-center-control',
      ko`${m.san}로 비숍을 옮기는 사이 상대가 ${r.san}로 룩을 활동시킬 수 있습니다. ${a.san}로 중앙의 ${center} 칸을 먼저 견제하면 균형을 지키기 좋습니다.`,1,1);
  }
  return null;
}

// In a won game, prefer verifiable forcing sequences to raw changes in
// large centipawn scores. Compare the actual moves in both move orders.
export function forcingConversion(p,b,c,{key,leading,top,actual,child}) {
  if(leading || key!=='excellent' || !p[2] || !b[2] || !c[2] || !same(p[0],c[0]))return null;
  const [m,r,s,t,u]=p,[a,x,y]=b;
  if(pawn(m) && quiet(m) && knight(a) && developed(a)
    && knight(y) && developed(y) && m.to===y.to && !m.promotion && same(s,a) && knight(c[2])
    && c[2].from===y.from && c[2].to!==y.to && !c[2].captured
    && Math.abs(top)<=50 && top-child>=20 && child>=-50) {
    return decision('pawn-blocks-development','good',
      ko`${m.san}로 ${y.from} 나이트가 전개할 칸을 막습니다. ${a.san}로 먼저 전개하면 ${x.san} 뒤에 다른 나이트도 ${y.san}로 중앙을 향할 수 있습니다.`,1,3);
  }
  if(rook(m) && rook(a) && quiet(m) && quiet(a) && a.from===m.from && bishop(r)
    && quiet(r) && same(r,x) && same(s,y) && knight(s) && quiet(s) && prefix(p,c,3)
    && inDanger(m) && !new Chess(m.after).isAttacked(m.to,r.color)
    && !new Chess(a.after).isAttacked(a.to,r.color)
    && u?.captured==='p' && b[4]?.captured==='p' && u.to===b[4].to && attacks(s,u.to)
    && Math.min(top,actual,child)>=200 && Math.abs(top-actual)<=30) {
    return decision('rook-escape-same-threat','best',
      ko`${m.san}로 룩을 피하면 ${r.san} 뒤 ${s.san}로 ${u.to} 폰을 노릴 수 있습니다. ${a.san}로 피하는 수순과 마찬가지로 ${u.san}로 폰을 잡습니다.`,4,5);
  }
  if(Math.max(Math.abs(top),Math.abs(actual),Math.abs(child))<=40 && rook(m)
    && m.captured==='b' && pawn(r) && r.captured==='b' && pawn(s) && takes(r,s)
    && prefix(p,c,3) && bishop(a) && quiet(a) && a.from===r.to && bishop(x)
    && x.from===m.to && quiet(x) && Math.abs(top-actual)<=15) {
    return decision('liquidate-counterattack','best',
      ko`${m.san}로 상대 비숍부터 잡습니다. ${r.san}로 내 비숍을 잡아도 ${s.san}로 폰을 하나 더 챙겨 균형을 지킵니다. ${a.san}로 물러나면 상대 비숍도 ${x.san}로 빠져나갑니다.`,2,2);
  }
  if(Math.min(top,actual,child)<450 || ![top,actual,child].every(v=>v<90000))return null;
  if(rook(m) && check(m) && king(r) && r.captured && r.to!==m.to && same(r,c[1])
    && new Chess(m.after).moves().length===1 && top-Math.max(actual,child)>300
    && u?.captured==='p' && rook(u) && attacks(m,u.to) && r.captured==='b'
    && new Chess(m.after).get(u.to)?.color===r.color) {
    return decision('check-forces-material-return','good',
      ko`${m.san}로 체크하며 ${u.to} 폰도 노립니다. 다만 유일한 응수 ${r.san}로 상대 왕이 ${r.to}의 ${names[r.captured]}을 잡습니다. 여전히 유리하지만 기물 차이는 줄어듭니다.`,4,1);
  }
  if(rook(m) && m.captured==='b' && rook(a) && check(a) && king(x)
    && same(m,y) && same(a,s) && Math.abs(top-actual)<=60 && !takes(m,r) && !takes(m,c[1])){
    return decision('rook-collects-before-check','best',
      ko`${m.san}로 ${m.to}의 비숍을 바로 잡습니다. ${moveText(b,3)} 순으로 체크를 먼저 해도 같은 비숍을 잡아 큰 우세를 유지합니다.`,2,3);
  }
  if(bishop(m) && m.captured==='p' && b[4]?.piece==='b' && b[4].to===m.to && b[4].captured==='p'
    && actual>=top && child>=top && !takes(m,r) && !takes(m,c[1]) && rook(a)
    && !new Chess(m.after).isAttacked(m.to,r.color)) {
    return decision('collect-pawn-first','best',
      ko`${m.san}로 상대 폰을 잡습니다. 상대는 이 비숍을 바로 되잡을 수 없습니다. ${a.san}로 시작하는 수순에서도 결국 ${b[4].san}로 같은 폰을 잡습니다.`,1,5);
  }
  if(bishop(m) && check(m) && king(r) && king(c[1]) && rook(s) && rook(a)
    && s.to===a.to && rook(t) && takes(s,t) && rook(u) && takes(t,u)
    && takes(a,x) && takes(x,y) && rook(x) && rook(y) && same(s,c[2])
    && Math.abs(actual-top)<=15 && child>=top) {
    return decision('check-before-rook-trade','best',
      ko`${m.san}로 왕을 먼저 움직인 뒤 ${r.san}에 ${s.san}로 룩 교환을 제안합니다. ${t.san}에는 ${u.san}로 되잡습니다.`,4,3);
  }
  if(rook(m) && check(m) && !m.captured && king(r) && king(c[1]) && same(s,c[2])
    && !r.captured && !c[1].captured && child>=top && !m.promotion) {
    if(quiet(s) && king(s) && same(m,y) && same(s,a) && same(r,b[3]) && same(t,x)
      && new Chess(m.after).moves().length===1 && Math.abs(top-actual)<=30){
      return decision('forced-check-transposition','best',
        ko`${m.san}에 왕이 갈 수 있는 칸은 ${r.to}뿐입니다. ${s.san} ${t.san}까지 진행하면 ${moveText(b,4)} 순서로 둔 것과 같은 배치가 됩니다.`,3,4);
    }
    if(rook(s) && check(s) && king(t) && king(c[3]) && t.to===c[3].to && s.from!==m.to && s.to!==m.to
      && new Chess(s.after).moves().length===1 && new Chess(c[2].after).moves().length===1
      && same(u,a) && king(u) && quiet(u)){
      return decision('two-rook-pursuit','best',
        ko`두 룩이 번갈아 체크합니다. ${r.san}에 다른 룩으로 ${s.san}를 두면 상대는 ${t.san}로만 피할 수 있습니다. 그런 뒤 ${u.san}로 왕을 옮길 수 있습니다.`,4,1);
    }
  }
  return null;
}
