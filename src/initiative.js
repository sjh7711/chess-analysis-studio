import { isPassedPawn } from './endgame-evidence.js';
import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { attacks, check, decision, developed, moveText, passed, prefix, quiet, same, takes, target } from './line-comparison.js';

const castle=m=>m?.san.startsWith('O-O');
const piece=(fen,square)=>new Chess(fen).get(square);
const covers=(fen,color,from,to)=>new Chess(fen).attackers(to,color).includes(from);
const enemy=color=>color==='w'?'b':'w';
const threatened=m=>new Chess(m.before).isAttacked(m.from,enemy(m.color));
const canTakeBack=m=>new Chess(m.after).moves({verbose:true}).some(n=>takes(m,n));
const base=(color,file)=>file+(color==='w'?1:8);
const central=square=>/^[de][45]$/.test(square);
const minor=(kind,reason,end,alt)=>decision(kind,'inaccuracy',reason,end,alt);
const playable=(kind,reason,end,alt)=>decision(kind,'good',reason,end,alt);
const sound=(kind,reason,end,alt)=>decision(kind,'excellent',reason,end,alt);

function pinnedToKing(m,square){
  const board=new Chess(m.after);
  if(!attacks(m,square)||board.inCheck()||board.get(square)?.color===m.color)return false;
  board.remove(square);
  return board.inCheck();
}

function opensBishop(m){
  if(m.piece!=='p'||!quiet(m))return null;
  const board=new Chess(m.before);
  for(const f of ['c','f']){
    const sq=base(m.color,f),b=board.get(sq);
    if(b?.type==='b' && b.color===m.color && board.attackers(m.from,m.color).includes(sq)
      && covers(m.after,m.color,sq,m.from))return sq;
  }
  return null;
}

// Both searches must support the direction of the evaluation. Bind any
// specific example to one line, even if another search changes move order.
export function compareInitiative(p,b,c,{key,top,runner,actual,child}){
  if(!p[2]||!b[2]||!c[2]||!same(p[0],c[0])||same(p[0],b[0])
    || !['inaccuracy','good','excellent'].includes(key)
    || ![top,runner,actual,child].every(Number.isFinite)
    || top<runner || Math.max(actual,child)>=top)return null;
  const low=Math.min(actual,child),high=Math.max(actual,child);
  const ctx={top,runner,actual,child,key,low,high,winning:low>250,losing:top< -250};
  const early=Number(p[0].before.split(' ')[5])<=15;
  if(key==='inaccuracy'){
    return compensation(p,b,c,ctx) || activeDefence(p,b,c,ctx);
  }
  return (early && development(p,b,c,ctx)) || pressure(p,b,c,ctx)
    || defence(p,b,c,ctx) || passedPawnRace(p,b,c,ctx);
}

function development(p,b,c,{top,low,high}){
  const [m,r,f,u,v,w,g]=p,[alt,a,s,t,h]=b;
  if(Math.abs(top)>250 || low< -250 || !quiet(m))return null;
  if(developed(m) && m.piece==='n' && quiet(r) && r.piece==='p' && central(r.to) && attacks(r,m.to)
    && f.from===m.to && developed(alt) && alt.piece==='b' && s.captured==='p' && s.to===r.from
    && h?.captured==='n' && h.from===s.to && pinnedToKing(alt,h.to)){
    return minor('development-into-centre-push',
      `${m.san}에 ${r.san}로 중앙 폰이 전진하면 나이트가 ${f.san}로 다시 움직입니다. ${alt.san}로 ${h.to} 나이트를 왕 앞에 핀으로 묶으면 ${a.san} 뒤 ${s.san}로 그 폰을 잡을 수 있습니다.`,2,3);
  }
  if(m.piece==='b' && developed(m) && developed(alt) && alt.from===m.from && f.piece==='n'
    && u?.piece==='p' && attacks(u,f.to) && attacks(u,m.to) && v?.from===f.to && takes(r,v) && takes(m,w)
    && same(f,s) && same(u,t) && !attacks(t,alt.to)){
    return minor('bishop-in-pawn-fork',
      `${moveText(p,4)} 순으로 두면 폰이 비숍과 나이트를 한꺼번에 공격하는 포크를 겁니다. ${v.san}에 ${w.san}로 내 비숍도 잡힙니다. ${alt.san}로 전개해 두면 같은 ${t.san}에 비숍은 공격받지 않습니다.`,5,4);
  }
  if(developed(m) && m.piece==='b' && r.piece==='b' && r.captured==='n' && check(r)
    && takes(r,f) && f.piece==='p' && prefix(p,c,3) && developed(alt) && alt.piece==='n'
    && takes(alt,a) && takes(a,s) && same(r,t) && same(f,h) && castle(b[6])){
    const board=new Chess(f.after);
    if(board.board().flat().some(q=>q?.type==='p' && q.color===f.color && q.square!==f.to && q.square[0]===f.to[0])){
      return minor('exchange-before-doubled-pawns',
        `${r.san} ${f.san}로 ${f.to[0]}파일에 겹친 폰(더블폰)이 생기는 건 두 수순이 같습니다. 먼저 ${moveText(b,3)}로 나이트를 교환하면 체크를 받은 뒤에도 ${moveText(b.slice(3),4)} 순으로 캐슬링할 수 있습니다.`,2,7);
    }
  }
  if(m.piece==='n' && !developed(m) && !threatened(m) && !attacks(m,r.from)
    && quiet(alt) && s.piece==='p' && same(alt,c[2]) && r.piece==='p' && previousRank(m)===2
    && piece(m.before,base(m.color,'e'))?.type==='k'){
    const sq=opensBishop(alt);
    if(sq && !central(m.to))return minor('repeat-knight-before-bishop',
      `${m.san}로 나이트를 다시 움직인 뒤 ${r.san}에 ${f.san}로 두면 ${sq} 비숍이 아직 막혀 있습니다. ${alt.san}로 먼저 폰을 밀면 비숍이 ${alt.from} 칸으로 나올 수 있습니다.`,2,1);
  }
  if(m.piece==='p' && quiet(r) && r.piece==='p' && f.piece==='n' && f.captured==='b'
    && attacks(r,f.from) && takes(f,u) && castle(alt) && check(alt) && a.piece==='k'
    && s.from===m.from && s.piece==='p' && central(s.to) && castle(g)){
    return minor('castle-before-knight-chase',
      `${m.san} 뒤 ${r.san}로 나이트가 쫓기면 ${f.san} ${u.san}로 비숍과 교환하게 됩니다. 먼저 ${alt.san}로 체크하면서 캐슬링하면 왕이 ${a.san}로 피하는 동안 ${s.san}로 중앙을 차지할 수 있습니다.`,3,3);
  }
  if(m.piece==='p' && opensBishop(m) && developed(alt) && alt.piece==='n' && same(alt,c[2])
    && developed(r) && developed(f) && s.piece==='b' && developed(s) && a.piece==='p'
    && t?.piece==='p' && h?.captured==='n' && h.from===s.to && pinnedToQueen(s,h.to)){
    return minor('pin-before-fianchetto',
      `${m.san}로 비숍 길을 여는 동안 상대는 ${r.san}로 나이트를 꺼냅니다. ${alt.san} ${a.san} ${s.san} 순으로 먼저 전개하면 ${h.to} 나이트를 퀸 앞에 묶을 수 있습니다.`,1,3);
  }
  if(m.piece==='p' && central(alt.to) && alt.piece==='p' && quiet(alt) && !central(m.to)
    && same(alt,f) && same(m,s) && prefix(p,c,4) && r.piece==='p' && u.piece==='n'
    && piece(m.before,base(m.color,'e'))?.type==='k' && central(a.to)===false && t?.piece==='p'
    && t.from===r.from && developmentTarget(alt) && developed(u)){
    return minor('central-pawn-move-order',
      `${m.san} 뒤 ${moveText(p.slice(1),3)} 순으로 중앙에 나서면 상대 나이트도 전개됩니다. ${alt.san}부터 두면 ${developmentTarget(alt)} 폰을 바로 공격하고 ${a.san} 뒤에 ${s.san}를 둘 수 있습니다.`,3,3);
  }
  if(m.piece==='p' && ['a','h'].includes(m.to[0]) && previousRank(m)>=4 && f.piece==='b'
    && developed(f) && same(f,s) && castle(h) && castle(g) && developed(v) && v.piece==='n' && !developed(alt) && alt.piece==='q' && quiet(alt) && r.piece==='p'){
    return minor('flank-push-delays-castling',
      `${m.san} 뒤 ${moveText(p.slice(1),6)} 순으로 두면 비숍과 나이트를 모두 움직인 뒤에야 캐슬링합니다. ${moveText(b,5)}처럼 비숍을 먼저 꺼내면 한 수 일찍 왕을 피할 수 있습니다.`,6,5);
  }
  if(m.piece==='p' && attacks(m,r.from) && r.piece==='n' && c[1].from===r.from && developed(alt)
    && alt.piece==='n' && developed(f) && f.piece==='b' && a.piece==='p' && s.piece==='q' && attacks(a,s.from)
    && piece(m.before,base(m.color,'e'))?.type==='k' && attacks(alt,s.from)){
    return minor('develop-to-guard-queen',
      `${m.san}로 나이트를 쫓아도 ${r.san}로 피할 수 있습니다. ${alt.san}는 나이트를 전개하면서 ${s.from} 퀸을 지킵니다. ${a.san}로 퀸을 공격하면 ${s.san}로 피합니다.`,1,3);
  }
}
function developmentTarget(m){
  return new Chess(m.after).board().flat().find(x=>x?.type==='p' && x.color!==m.color && central(x.square) && attacks(m,x.square))?.square;
}
function previousRank(m){return m.color==='w'?Number(m.from[1]):9-Number(m.from[1]);}
function pinnedToQueen(m,sq){
  const board=new Chess(m.after),q=board.board().flat().find(p=>p?.type==='q' && p.color!==m.color);
  if(!q||!attacks(m,sq)||attacks(m,q.square))return false;
  board.remove(sq);
  return board.attackers(q.square,m.color).includes(m.to);
}


// Find the first irreversible concession or forcing tempo that distinguishes
// the lines. A loose pawn is not necessarily lost if it can be recaptured.
function pressure(p,b,c,{top,low,high}){
  const [m,r,f,u,v,w]=p,[alt,a,s,t,h]=b;

  if(m.piece==='b' && developed(m) && developed(r) && r.piece==='b' && takes(r,f)
    && takes(f,u) && f.from===m.to && u.piece==='n' && u.from===base(r.color,'g')
    && developed(alt) && alt.piece==='n' && a.piece==='p' && c[1].piece==='p'
    && same(f,c[6]) && same(r,c[5]) && top>0 && high>0){
    return minor('trade-helps-knight-develop',
      `${moveText(p,4)} 순으로 비숍을 교환하면 상대가 나이트를 전개하며 되잡습니다. ${alt.san}로 나이트부터 전개하면 비숍을 일찍 바꾸지 않아도 됩니다.`,3,1);
  }
  if(m.piece==='r' && m.captured==='p' && f.from===m.to && f.to===m.from && alt.from===m.from
    && check(alt) && check(s) && takes(s,t) && takes(t,h) && check(h) && b[6]?.captured==='n'
    && b[6].piece==='k' && c[2].piece==='r' && c[2].to===alt.to && check(c[2]) && Math.abs(top)<100){
    return minor('check-first-to-pick-up-knight',
      `${m.san}로 폰을 잡은 뒤 ${r.san}에 ${f.san}로 룩이 제자리로 돌아옵니다. 먼저 ${moveText(b,5)}로 체크하며 룩을 교환하면 ${b[5].san} 뒤 ${b[6].san}로 나이트를 잡을 수 있습니다.`,2,7);
  }
  if(m.piece==='q' && m.captured==='p' && prefix(p,c,5) && r.piece==='p' && takes(r,f)
    && f.piece==='p' && alt.piece==='k' && quiet(alt) && s.piece==='r' && same(r,t) && same(f,h)
    && same(m,b[6]) && same(p[6],alt) && u.piece==='q' && b[5]?.to===u.to && b[5].piece==='q' && low<0){
    return minor('king-shelter-before-pawn-grab',
      `${m.san}로 폰을 잡으면 ${moveText(p.slice(1),6)} 순으로 상대 퀸이 들어온 뒤에야 왕을 피합니다. ${moveText(b,3)} 순으로 왕과 룩부터 옮겨도 ${moveText(b.slice(3),4)}처럼 같은 폰을 잡을 수 있습니다.`,6,7);
  }
  if(m.piece==='n' && check(m) && r.piece==='k' && same(f,alt) && f.piece==='k'
    && u?.promotion && same(u,a) && prefix(p,c,4) && s.piece==='n' && s.from===m.from
    && top< -500 && !attacks(m,u.to) && !attacks(m,u.from)){
    return minor('check-does-not-stop-promotion',
      `${m.san}로 체크해도 ${moveText(p.slice(1),3)} 순으로 승격을 막지 못합니다. ${moveText(b,3)}처럼 왕을 먼저 옮기면 승격 직후 나이트를 ${s.to}에 놓을 수 있습니다.`,3,3);
  }
  if(m.piece==='r' && m.captured==='p' && r.piece==='n' && r.captured==='p' && check(r)
    && takes(m,u) && u.from===r.to && attacks(r,m.to) && check(c[1]) && top< -1000
    && alt.captured==='b' && check(a) && t?.captured==='r' && t.from===a.to){
    return minor('lose-rook-to-knight-fork',
      `${m.san}로 폰 하나를 잡으면 ${r.san}가 체크와 동시에 룩을 노립니다. ${f.san} 뒤 ${u.san}로 룩이 잡힙니다. ${moveText(b,4)} 순으로도 룩을 잃지만 그 전에 비숍을 잡습니다.`,3,4);
  }
  if(m.piece==='b' && quiet(m) && r.piece==='n' && attacks(r,f.from) && f.piece==='q'
    && prefix(p,c,3) && alt.piece==='r' && quiet(alt) && s.from===alt.to && s.captured==='q'
    && attacks(alt,s.to) && takes(s,t) && low>200){
    return minor('counterattack-on-queen',
      `${m.san}에 ${r.san}로 퀸이 공격받아 ${f.san}처럼 피해야 합니다. ${alt.san}로 상대 퀸을 공격하면 ${a.san} 뒤 ${s.san} ${t.san}로 룩과 퀸을 바꿀 수 있습니다.`,2,4);
  }
  if(top>0 && m.piece==='q' && quiet(m) && developed(alt) && same(f,alt) && r.piece==='p'
    && prefix(p,c,3) && f.piece==='b' && s.piece==='n' && attacks(r,s.from)
    && h?.piece==='q' && b[6]?.from===s.to && b[6].captured==='r' && attacks(s,b[6].to)){
    return minor('tempo-for-bishop-and-knight',
      `${m.san}로 퀸을 옮기면 ${r.san}로 나이트가 공격받고 나서야 ${f.san}로 비숍을 꺼냅니다. ${moveText(b,3)} 순으로 먼저 전개하면 나이트가 ${b[6].to} 룩을 노립니다.`,2,3);
  }
  if(m.piece==='r' && quiet(m) && r.piece==='r' && r.captured==='p' && !canTakeBack(r)
    && prefix(p,c,2) && quiet(alt) && alt.piece==='p' && attacks(alt,r.to)
    && !covers(m.before,m.color,alt.from,r.to) && a.from===r.from && top>=0){
    return minor('defend-pawn-before-lift',
      `${m.san}를 두면 ${r.san}로 ${target(r)} 내주고 바로 되잡을 수 없습니다. ${alt.san}로 그 폰을 지키면 상대 룩이 ${a.san}로 갈 때 ${s.san}로 이어갈 수 있습니다.`,1,3);
  }
  if(check(m) && m.piece==='r' && same(r,c[1]) && r.piece==='k' && f.from===m.to
    && u?.piece==='r' && u.captured==='p' && v?.captured==='p' && v.from===f.to
    && alt.piece==='r' && takes(a,s) && takes(s,t) && h?.captured==='p'
    && top>0 && low>=0 && !canTakeBack(h)){
    return minor('trade-rooks-before-taking-pawn',
      `${moveText(p,5)} 순으로 체크한 뒤 폰을 잡으면 상대도 ${u.to} 폰을 챙깁니다. ${moveText(b,5)}처럼 룩을 먼저 교환하면 ${target(h)} 잡고 바로 되잡히지 않습니다.`,4,5);
  }
  if(m.piece==='k' && quiet(m) && alt.piece==='b' && a.piece==='n' && attacks(alt,a.from)
    && r.piece==='r' && u?.from===a.from && u.captured==='p' && prefix(p,c,2)
    && same(u,c[3]) && covers(r.after,r.color,r.to,u.to) && top>0){
    return minor('chase-knight-before-rook-backs-it',
      `${m.san} 뒤 ${r.san}로 룩이 ${u.to} 칸을 겨누면 ${f.san}에 ${u.san}로 폰을 잃습니다. 먼저 ${alt.san}로 나이트를 공격하면 ${a.san}로 물러날 때 ${s.san}로 이어갈 수 있습니다.`,3,3);
  }
  if(m.piece==='p' && r.piece==='p' && quiet(r) && same(r,c[1]) && f.piece==='n' && same(f,alt)
    && attacks(r,f.from) && u?.captured==='p' && check(u) && s.captured==='p' && check(s) && low>150){
    return minor('knight-chased-before-countercheck',
      `${m.san} 뒤 ${r.san}로 나이트가 공격받고 ${f.san}로 피하면 ${u.san}로 폰을 내주며 체크를 받습니다. ${alt.san}로 미리 옮기면 ${a.san}에 ${s.san}로 먼저 체크할 수 있습니다.`,3,3);
  }
  if(m.piece==='k' && quiet(m) && alt.piece==='k' && r.piece==='n' && developed(r) && prefix(p,c,3)
    && u?.from===r.to && v?.from===m.to && v.piece==='k' && check(a) && check(t)
    && t.from===a.to && t.to===a.from && h?.piece==='k' && !developed(a) && low>100){
    return minor('king-retreat-gives-development',
      `${moveText(p,5)} 순으로 두면 왕을 다시 움직이는 동안 상대 나이트가 ${u.to}까지 들어옵니다. ${moveText(b,5)} 순으로 체크를 피하면 체크를 건 나이트는 제자리로 돌아갑니다.`,4,5);
  }
  if(Math.abs(top)>160)return null;
  if(m.piece==='n' && quiet(m) && alt.piece==='q' && alt.captured==='p' && check(alt)
    && m.to[1]===base(m.color,'a')[1] && check(s) && s.from===alt.to && same(c[2],alt)
    && r.piece==='k' && check(f) && a.piece==='k' && top===0){
    return minor('take-pawn-during-checks',
      `${m.san} ${r.san} ${f.san}로 뒤늦게 체크를 겁니다. 바로 ${alt.san}로 체크하면 ${target(alt)} 잡으면서 ${a.san} 뒤 ${s.san}로 다시 체크할 수 있습니다.`,2,3);
  }
  if(m.captured==='n' && m.piece==='r' && takes(m,r) && r.piece==='q' && f.captured==='p'
    && prefix(p,c,3) && check(u) && check(w) && u.from===r.to && alt.piece==='q' && quiet(alt)
    && h?.from===m.from && h.piece==='r' && low===0 && high===0 && top>0){
    return minor('exchange-allows-queen-checks',
      `${moveText(p,3)} 순으로 나이트와 폰을 얻지만 룩을 내줍니다. ${moveText(p.slice(3),3)}로 퀸의 체크가 이어집니다. ${alt.san}로 두면 ${moveText(b.slice(1),4)}처럼 룩을 남길 수 있습니다.`,5,5);
  }
  if(m.piece==='p' && m.captured==='p' && r.piece==='b' && takes(m,r) && same(r,c[1])
    && alt.piece==='r' && same(m,s) && a.piece==='r' && t?.from===r.from && quiet(t)
    && h?.from===s.to && passed(h) && !canTakeBack(h)){
    return minor('rook-first-to-keep-passer',
      `${m.san}에는 ${r.san}로 폰을 바로 잃습니다. ${alt.san}로 룩을 먼저 옮기면 ${moveText(b.slice(1),4)} 순으로 ${h.to}까지 통과폰을 밀 수 있습니다.`,1,5);
  }
  if(quiet(m) && m.piece==='p' && alt.piece==='r' && check(alt) && alt.from===v?.from && same(alt,v)
    && r.piece==='r' && f.piece==='p' && attacks(r,f.from) && prefix(p,c,3)
    && s.from===alt.to && a.piece==='k' && t?.piece==='k' && top>0 && high<=0){
    return minor('rook-check-before-pawn-push',
      `${m.san}에 ${r.san}로 룩이 ${f.from} 폰을 공격합니다. ${f.san} 뒤 ${u.san}까지 허용한 다음에야 ${v.san}로 체크합니다. 먼저 ${moveText(b,4)} 순으로 체크하고 룩을 옮길 수 있었습니다.`,4,4);
  }
  if(m.piece==='n' && quiet(m) && r.captured==='p' && check(r) && r.piece==='r' && same(r,c[1])
    && alt.piece==='r' && check(alt) && alt.to===m.to && s.from===alt.to && s.captured==='r' && takes(s,t)
    && check(u) && u.piece==='r' && u.from===s.to && same(u,c[3])){
    return minor('trade-attacker-before-double-checks',
      `${m.san} 뒤 ${moveText(p.slice(1),3)} 순으로 두 룩이 차례로 체크합니다. 같은 칸에 룩을 보내 ${moveText(b,4)} 순으로 교환하면 두 번째 체크를 건 룩을 없앨 수 있습니다.`,3,4);
  }
  if(m.piece==='p' && quiet(m) && alt.piece==='q' && r.piece==='b' && same(r,c[1])
    && u?.piece==='p' && attacks(u,p[7]?.to||f.from) && p[7]?.from===u.to && p[7].captured==='p' && attacks(m,p[7].to) && takes(p[7],p[8]) && same(u,c[3]) && v?.from===alt.from && same(v,c[4])
    && h?.piece==='q' && low<0 && top>=0){
    return minor('pawn-target-before-queen-reposition',
      `${m.san} 뒤 ${moveText(p.slice(1),4)}로 퀸을 옮기는 동안 ${u.san}로 ${p[7].to} 폰이 공격받습니다. ${moveText(b,3)}처럼 퀸을 먼저 옮길 수 있었습니다.`,4,3);
  }
}



// In a difficult position distinguish a lost tempo from an unavoidable
// exchange. Only credit a defence for what the alternative line achieves.
function defence(p,b,c,{losing,top,low,high}){
  if(!losing)return null;
  const [m,r,f,u,v,w,g,z]=p,[alt,a,s,t,h]=b;
  if(m.piece==='p' && passed(m) && r.captured==='p' && check(r) && same(r,a) && check(u)
    && r.piece==='r' && alt.piece==='r' && w?.captured==='r' && w.to===alt.from && u.from===r.to && w.from===u.to
    && takes(w,g) && same(r,c[1]) && same(w,c[5]) && takes(t,h) && h.from===alt.to && takes(h,b[5]) && h.piece==='r' && b[5].piece==='b' && b[6]?.captured==='p' && b[6].piece==='k'){
    return minor('rook-lost-between-checks',
      `${m.san} 뒤 ${moveText(p.slice(1),6)} 순으로 체크가 이어져 룩을 하나씩 교환합니다. ${alt.san}로 먼저 룩을 빼 두면 ${moveText(b.slice(1),5)} 순으로 교환한 뒤 ${b[6].san}로 폰 하나를 챙깁니다.`,6,7);
  }
  if(m.piece==='r' && m.captured==='p' && takes(m,r) && prefix(p,c,2)
    && alt.from===m.from && check(alt) && s.from===alt.to && t?.promotion && h?.captured===t.promotion
    && h.from===s.to && t.from===m.to && takes(h,b[5]) && !canTakeBack(r)){
    return minor('rook-for-passer-without-check',
      `${m.san}에 ${r.san}로 폰 하나와 룩을 바꿉니다. ${moveText(b,6)} 순으로 승격 직후에 잡아도 룩은 잃지만 먼저 체크해 상대 왕을 ${a.to}로 옮기게 합니다.`,1,6);
  }
  if(check(m) && m.captured==='p' && m.piece==='r' && takes(m,r) && takes(m,c[1]) && r.piece!==c[1].piece
    && alt.piece==='p' && check(a) && t?.captured==='r' && t.from===a.to && t.to===m.from && high< -90000){
    return minor('checking-rook-for-pawn',
      `${m.san}로 폰을 잡고 체크해도 ${r.san}로 룩을 잃습니다. ${moveText(b,4)} 순으로도 룩은 잡히지만 왕을 ${s.to}로 옮기고 폰을 전진시킬 시간이 생깁니다.`,1,4);
  }
  if(m.piece==='k' && alt.piece==='k' && same(r,c[1]) && r.piece==='k' && check(f)
    && f.piece==='n' && takes(f,u) && u.piece==='q' && c[2].from===f.from
    && s.from===f.from && takes(s,t) && same(s,f) && covers(alt.after,m.color,alt.to,r.to) && !check(s) && check(t) && high< -800){
    return minor('king-allows-closer-approach',
      `${m.san} 뒤 ${r.san}로 왕이 다가옵니다. ${f.san}로 체크해도 ${u.san}로 나이트가 잡힙니다. ${alt.san}는 상대 왕이 갈 ${r.to} 칸을 지킵니다.`,3,1);
  }
  if(m.piece==='r' && quiet(m) && r.piece==='p' && passed(r) && prefix(p,c,4)
    && alt.piece==='k' && alt.captured==='p' && r.from===alt.to && check(f) && f.from===m.to
    && takes(f,u) && z?.promotion && z.from===r.to){
    return minor('rook-check-too-late',
      `${m.san}에 ${r.san}로 통과폰이 전진합니다. ${f.san}로 체크해도 ${u.san}로 잡히고 이 수순에서는 ${z.san}로 승격합니다. ${alt.san}로 폰부터 없앨 수 있었습니다.`,7,1);
  }
  if(m.piece==='k' && alt.piece==='k' && check(r) && r.piece==='r' && takes(r,f) && takes(f,u)
    && u.piece==='n' && c[1].piece==='n' && c[1].to===r.to && a.piece==='r' && s.from===f.from && quiet(s)){
    return minor('king-steps-into-rook-trade',
      `${m.san}에 ${r.san}로 체크를 받으면 ${f.san} ${u.san} 순으로 룩이 교환됩니다. ${alt.san} 뒤에는 ${a.san}에 ${s.san}로 룩을 남겨 둘 수 있습니다.`,3,3);
  }
  if(m.piece==='r' && quiet(m) && r.piece==='r' && check(r) && prefix(p,c,3) && f.piece==='k' && alt.piece==='k'
    && g?.piece==='r' && takes(g,z) && g.from===v.to && v.from===m.to && g.to===m.from
    && takes(z,p[8]) && p[9]?.captured==='p' && p[9].piece==='k' && c[4]?.from===m.to && takes(c[4],c[5]) && c[4].to===g.to && s.from===m.from && check(t)){
    return minor('rook-forced-back-to-block',
      `${m.san} 뒤 ${r.san} ${f.san}로 왕이 밀립니다. ${moveText(p.slice(3),5)} 순으로 룩을 교환한 뒤 ${p[8].san} ${p[9].san}로 폰까지 잃습니다. 먼저 ${alt.san}로 피하면 ${a.san}에 ${s.san}로 룩을 옮길 수 있습니다.`,9,3);
  }
  if(m.piece==='k' && same(r,a) && check(r) && r.piece==='r' && same(r,c[1]) && same(f,c[2])
    && f.piece==='k' && s.piece==='b' && s.captured==null && alt.piece==='p' && s.to[0]===m.to[0]
    && m.from[0]===m.to[0] && high< -1000){
    return minor('block-rook-instead-of-king-walk',
      `${m.san}에 ${r.san}로 체크를 받아 ${f.san}로 왕을 다시 움직입니다. ${alt.san}를 두면 같은 체크에 ${s.san}로 비숍을 끼워 막을 수 있습니다.`,2,3);
  }
  if(m.piece==='q' && m.captured==='p' && check(m) && alt.from===m.from && check(alt)
    && !alt.captured && same(r,c[1]) && f.from===m.to && takes(f,u) && u.piece==='q'
    && v?.piece==='k' && !canTakeBack(u) && s.piece==='k' && h?.from===alt.to){
    return minor('queen-lost-after-pawn-check',
      `${m.san} ${r.san} 뒤 ${f.san}로 다시 체크하면 ${u.san}로 퀸이 잡히고 되잡지 못합니다. ${moveText(b,5)}처럼 폰을 잡지 않고 체크하면 퀸을 남길 수 있습니다.`,3,5);
  }
  if(m.piece==='n' && alt.from===m.from && check(r) && r.piece==='q' && prefix(p,c,3)
    && f.piece==='k' && check(u) && u.from===r.to && a.captured==='p' && same(a,c[3])
    && t?.from===r.from && t.to===r.to && !check(t) && pinnedToKing(t,alt.to)){
    return minor('knight-opens-checking-diagonal',
      `${m.san} 뒤 ${moveText(p.slice(1),3)}로 퀸의 체크가 이어집니다. ${alt.san}로 옮기면 ${a.san} ${s.san} 뒤 같은 ${t.to} 칸에 퀸이 와도 ${alt.to} 나이트가 대각선을 막고 있습니다.`,3,4);
  }
}


// Tempo in a pawn race is measured in actual moves to promotion.
// A check may buy a move even when neither line stops promotion.
function passedPawnRace(p,b,c,{losing}){
  if(!losing)return null;
  const [m,r,f,u,v,w,g,z]=p,[alt,a,s,t,h]=b;
  if(m.piece==='n' && m.captured==='p' && r.piece==='p' && passed(r) && u?.promotion && u.from===r.to
    && same(r,c[1]) && same(u,c[3]) && same(a,r) && alt.from===m.from && s.from===alt.to && check(s)
    && t?.piece==='k' && same(u,b[5]) && !check(f)){
    return minor('pawn-grab-loses-checking-tempo',
      `${m.san}로 폰을 잡아도 ${moveText(p.slice(1),3)} 순으로 승격합니다. ${moveText(b,4)} 순으로 나이트 체크를 준비하면 승격을 한 수 늦출 수 있습니다.`,3,6);
  }
  if(m.piece==='k' && alt.piece==='p' && passed(alt) && same(f,alt) && s.from===alt.to && h?.from===s.to
    && c[2].from===alt.from && takes(c[2],c[3]) && check(c[3]) && c[3].piece==='r' && a.piece==='b'){
    return decision('push-before-king-enters-check-line','inaccuracy',
      `${m.san} ${c[1].san} 뒤 ${c[2].san}로 밀면 ${c[3].san}로 폰을 내주며 체크까지 받습니다. ${moveText(b,5)}처럼 통과폰을 바로 밀면 ${h.to}까지 갈 수 있습니다.`,3,5,true);
  }
  if(m.piece==='k' && alt.piece==='k' && same(r,c[1]) && same(u,c[3]) && check(u)
    && u.from===r.to && r.piece==='r' && f.captured==='p'
    && w?.from===u.to && w.captured==='p' && same(w,c[5]) && g?.promotion && takes(g,z)
    && b[5]?.promotion && b[5].from===f.to && takes(b[5],b[6]) && b[6].from===b[4].to && b[4].from===f.from){
    return minor('rook-check-breaks-promotion-race',
      `${m.san} 뒤 ${moveText(p.slice(1),5)} 순으로 승격을 앞둔 ${w.to} 폰이 잡힙니다. 다른 폰도 ${g.san} ${z.san}로 잃습니다. ${alt.san} 뒤에는 ${b[4].san}로 룩을 옮겨 ${b[5].san}에 ${b[6].san}로 승격한 퀸을 잡을 수 있습니다.`,7,7);
  }
  if(m.piece==='p' && quiet(m) && takes(m,r) && check(r) && takes(r,f) && u?.piece==='r'
    && same(u,a) && same(u,c[1]) && alt.piece==='r' && check(s) && check(h) && v?.from===alt.from
    && takes(v,w) && z?.promotion && z.from===w.to){
    return minor('counterchecks-before-promotion',
      `${m.san} ${r.san} ${f.san}로 폰을 바꾸자 ${u.san}로 상대 룩이 들어옵니다. ${moveText(p.slice(4),4)} 순으로 승격합니다. ${alt.san}로 먼저 룩을 옮기면 ${moveText(b.slice(1),4)} 순으로 체크를 이어갈 수 있습니다.`,7,5);
  }
}


// A drop in the numerical score does not erase a concrete resource.
// Compare what the player gets in return and whether the advantage holds.
function compensation(p,b,c,{winning,top,low,high}){
  const [m,r,f,u,v,w,g]=p,[alt,a,s,t,h]=b;
  if(!winning)return null;
  const mateFinish=top>90000 && b.at(-1).san.endsWith('#') && b.at(-1).color===m.color;
  if(m.piece==='r' && check(m) && f.from===m.to && f.captured==='p' && r.piece==='k'
    && prefix(p,c,3) && attacks(m,f.to) && check(alt) && mateFinish && low>450 && !canTakeBack(f)){
    return sound('rook-check-wins-pawn',
      `${m.san}는 체크하면서 ${f.to} 폰도 노립니다. 왕이 ${r.san}로 피하면 ${f.san}로 폰을 잡고 큰 우세를 유지합니다. ${alt.san}로 시작하면 이 수순에서는 ${b.at(-1).san}로 체크메이트합니다.`,2,b.length);
  }
  if(m.piece==='n' && quiet(m) && threatened(m) && prefix(p,c,4) && castle(f) && mateFinish
    && check(alt) && alt.piece==='r' && takes(a,s) && check(s) && low>450){
    return playable('save-knight-before-castling',
      `${m.san}로 공격받던 나이트를 피하고 ${r.san} 뒤 ${f.san}로 캐슬링해도 크게 앞섭니다. ${moveText(b,3)}로 체크를 이어가면 이 수순에서는 ${b.at(-1).san}로 체크메이트합니다.`,2,b.length);
  }
  if(m.piece==='p' && quiet(m) && f.piece==='n' && f.captured==='p' && check(f)
    && same(f,c[2]) && covers(m.after,m.color,m.to,f.from) && check(alt) && check(s)
    && h?.from===f.from && h.captured==='r' && low>350 && !check(u)){
    return playable('support-knight-before-check',
      `${m.san}로 ${f.from} 나이트를 지키면 ${r.san}에 ${f.san}로 폰을 잡으며 체크합니다. ${moveText(b,5)} 순으로 체크를 이어가면 같은 나이트가 룩을 잡을 수도 있었습니다.`,2,5);
  }
  if(m.piece==='p' && r.piece==='b' && attacks(m,r.from) && same(f,alt) && f.captured==='p'
    && prefix(p,c,3) && check(v) && v.piece==='q' && low>300 && developed(s)){
    return playable('chase-bishop-before-centre-capture',
      `${m.san}로 비숍을 ${r.to}까지 쫓고도 ${f.san}로 ${target(f)} 잡습니다. ${u.san}에는 ${v.san}로 체크할 수 있습니다. 바로 ${alt.san}를 두면 ${a.san}에 ${s.san}로 전개할 수 있습니다.`,4,3);
  }
  if(m.piece==='p' && quiet(m) && r.captured==='b' && r.piece==='n' && takes(r,f) && f.from===m.to
    && attacks(m,r.to) && alt.from===r.to && same(r,c[5]) && takes(c[5],c[6]) && low>300){
    return playable('guard-bishop-by-pawn-break',
      `${m.san}로 공격받던 ${r.to} 비숍을 지킵니다. ${r.san}에 ${f.san}로 되잡아 나이트와 바꾸고도 우세합니다. ${alt.san}로 비숍을 피하면 교환을 미룰 수 있습니다.`,2,1);
  }
  if(m.piece==='r' && m.captured==='p' && check(r) && prefix(p,c,3)
    && alt.from===m.from && check(alt) && s.captured==='n' && takes(s,t)
    && h?.captured==='b' && low>350 && passedPawnCreated(m)){
    return playable('rook-capture-creates-passer',
      `${m.san}로 ${target(m)} 없애 통과폰을 만듭니다. ${r.san}에 ${f.san}로 체크를 피할 수 있습니다. ${moveText(b,5)} 순으로 룩을 내주고 나이트와 비숍을 잡는 쪽이 더 강했습니다.`,2,5);
  }
  if(m.piece==='r' && quiet(m) && threatened(m) && alt.from===m.from && alt.to===f.to && f.from===m.to && v?.piece==='p' && passed(v)
    && same(v,c[2]) && same(v,s) && takes(f,w) && g?.promotion && g.from===v.to){
    return playable('rook-escape-keeps-promotion',
      `${m.san}로 공격받던 룩을 피합니다. ${moveText(p.slice(1),4)}로 밀면 ${w.san}로 룩을 내줘도 ${g.san}로 승격합니다. ${moveText(b,3)} 순으로 두면 폰을 한 수 먼저 밀 수 있습니다.`,6,3);
  }
  if(m.piece==='n' && r.piece==='p' && attacks(r,m.to) && f.to===m.from && f.from===m.to && prefix(p,c,3)
    && castle(alt) && same(v,alt) && low>300){
    return playable('knight-round-trip-keeps-castling',
      `${m.san}에 ${r.san}로 나이트가 쫓겨 ${f.san}로 돌아옵니다. 그래도 ${u.san}에 ${v.san}로 캐슬링해 우세를 지킵니다. 바로 ${alt.san}로 왕을 먼저 피할 수도 있었습니다.`,4,1);
  }
  if(m.piece==='b' && quiet(m) && r.piece==='n' && r.captured==='p' && prefix(p,c,2) && same(alt,c[2])
    && u?.from===r.to && takes(f,u) && takes(u,v) && alt.piece==='p' && a.piece==='b' && attacks(alt,a.from)
    && low>300 && piece(m.before,r.to)?.type==='p'){
    return playable('give-pawn-and-trade-knights',
      `${m.san}에 ${r.san}로 폰을 하나 내주지만 ${moveText(p.slice(2),3)} 순으로 나이트를 교환하고도 앞섭니다. 먼저 ${alt.san}로 비숍을 공격해 ${a.san}로 쫓을 수 있었습니다.`,4,2);
  }
  if(m.piece==='q' && threatened(m) && !new Chess(m.after).isAttacked(m.to,r.color) && prefix(p,c,4)
    && check(alt) && alt.piece==='p' && takes(alt,a) && check(s) && h?.captured==='n'
    && h.to===a.to && h.from===s.to && attacks(s,a.to) && low>=500){
    return sound('queen-escape-preserves-big-lead',
      `${m.san}로 퀸을 안전하게 피하면 ${moveText(p.slice(1),3)} 순으로도 우세가 큽니다. ${moveText(b,5)}처럼 폰을 내주고 퀸으로 체크와 동시에 나이트를 노리는 전술도 있었습니다.`,3,5);
  }
  if(m.piece==='q' && quiet(m) && castle(f) && check(alt) && alt.piece==='n' && s.from===m.from
    && s.captured==='r' && s.piece==='q' && covers(alt.after,m.color,s.from,s.to)
    && !covers(alt.before,m.color,s.from,s.to) && same(alt,c[2]) && low>450 && u?.captured==='n'){
    return playable('castle-or-fork-rook',
      `${m.san} 뒤 ${r.san} ${f.san} ${u.san}로 나이트를 내줘도 앞섭니다. 먼저 ${alt.san}로 나이트 체크를 걸면서 퀸의 길을 열면 ${a.san}에 ${s.san}로 룩을 잡을 수 있었습니다.`,3,3);
  }
  if(m.piece==='n' && quiet(m) && r.piece==='p' && passed(r) && check(r) && check(u)
    && v?.piece==='k' && takes(r,v) && check(alt) && s.captured==='p' && s.to===r.from
    && c[1].piece==='b' && takes(c[1],c[2]) && c[2].from===m.to && same(r,c[3]) && attacks(m,c[1].to)){
    return playable('king-catches-passer',
      `${m.san} 뒤 ${moveText(p.slice(1),4)} 순으로 체크를 두 번 받지만 왕이 통과폰을 잡습니다. ${moveText(b,3)} 순으로 먼저 체크하면 폰이 전진하기 전에 잡을 수 있습니다.`,4,3);
  }
  if(m.piece==='r' && check(m) && !m.captured && prefix(p,c,5) && castle(v)
    && alt.piece==='n' && check(alt) && alt.captured==='p' && castle(h) && !canTakeBack(alt)
    && openFile(m)){
    return playable('open-file-check-before-castling',
      `${m.san}로 열린 ${m.to[0]}열을 차지하면서 체크하고 ${moveText(p.slice(1),4)} 순으로 캐슬링합니다. ${alt.san}로 체크하면 ${target(alt)} 잡으면서 ${moveText(b.slice(1),4)} 순으로도 캐슬링할 수 있습니다.`,4,5);
  }
}
function openFile(m){
  return !new Chess(m.after).board().flat().some(q=>q?.type==='p' && q.square[0]===m.to[0]);
}
function passedPawnCreated(m){
  const a=new Chess(m.before),b=new Chess(m.after);
  return b.board().flat().some(q=>q?.color===m.color && q.type==='p'
    && isPassedPawn(b,q.square,m.color) && !isPassedPawn(a,q.square,m.color));
}


function pinnedAfterReply(reply,attacker,square){
  const board=new Chess(reply.after),queen=board.board().flat().find(q=>q?.type==='q' && q.color===reply.color);
  if(!queen)return false;
  board.remove(square);
  return board.attackers(queen.square,attacker.color).includes(attacker.to);
}
function activeDefence(p,b,c,{top,low,high,losing}){
  const [m,r,f,u,v,w]=p,[alt,a,s,t,h]=b;
  if(m.piece==='p' && f.from===m.to && quiet(m) && quiet(f) && prefix(p,c,4)
    && v?.from===f.to && v.captured==='p' && takes(v,w) && attacks(f,v.to)
    && alt.piece==='p' && takes(alt,a) && a.piece==='n' && takes(a,s) && takes(s,t)
    && check(t) && low>0 && top<150){
    return sound('counterplay-by-pawn-advance',
      `${moveText(p,3)} 순으로 폰을 밀면 ${v.to} 폰을 공격해 ${moveText(p.slice(3),3)}처럼 교환할 수 있습니다. ${moveText(b,4)}로 나이트를 잡는 길도 있지만 비숍의 체크를 받습니다.`,5,4);
  }
  if(m.piece==='r' && quiet(m) && (castle(r)||castle(c[3])) && f.captured==='b'
    && f.piece==='b' && takes(f,u) && c[1].from===f.to && takes(c[1],c[2])
    && !check(alt) && a.from===f.to && takes(a,s) && s.piece==='p'
    && !threatened(m) && low> -100 && Math.abs(s.to.charCodeAt(0)-100.5)<Math.abs(s.from.charCodeAt(0)-100.5)){
    return playable('activate-rook-before-bishop-exchange',
      `${m.san}로 룩을 옮긴 뒤 ${moveText(p.slice(1),3)} 순으로 비숍을 교환할 수 있습니다. ${alt.san}로 퀸부터 옮기면 ${a.san}에 ${s.san}로 폰이 중앙 쪽으로 옵니다.`,3,3);
  }
  if(m.piece==='b' && developed(m) && alt.captured==='p' && prefix(p,c,2) && r.piece==='b'
    && u?.piece==='n' && pinnedToQueen(m,u.from) && !pinnedAfterReply(r,m,u.from)
    && f.piece==='p' && attacks(f,u.from) && u.from!==r.to && s.captured==='p' && takes(alt,a) && losing){
    return sound('pin-to-queen-and-gain-tempo',
      `${m.san}로 ${u.from} 나이트를 퀸 앞에 묶습니다. ${r.san}로 핀을 풀어도 ${f.san}로 나이트를 쫓을 수 있습니다. ${moveText(b,3)} 순으로 먼저 폰을 챙기는 길도 있습니다.`,3,3);
  }
  if(m.piece==='r' && r.piece==='q' && quiet(m) && attacks(m,r.from) && openFile(m) && same(r,c[1])
    && alt.piece==='p' && s.from===alt.to && s.captured==='p' && check(t) && t.captured==='p'
    && low> -100 && top>=0){
    return playable('rook-tempo-on-queen',
      `${m.san}로 열린 ${m.to[0]}열을 차지하면서 퀸을 ${r.to}로 쫓습니다. ${moveText(b,4)} 순으로 폰을 교환하는 길도 있지만 체크를 받습니다.`,1,4);
  }
  if(m.piece==='q' && threatened(m) && quiet(m) && prefix(p,c,4) && f.piece==='r'
    && same(f,s) && alt.from===m.from && u.captured==='p' && u.from===r.to
    && takes(t,h) && h.from===s.to && low> -100 && top>=0){
    return playable('queen-escape-and-rook-entry',
      `${m.san}로 퀸을 피하면 ${r.san} ${f.san} ${u.san} 순으로 룩을 전개하는 대신 폰 하나를 내줍니다. ${moveText(b,5)}처럼 퀸을 ${alt.to}로 피하면 룩을 교환할 수 있습니다.`,3,5);
  }
  if(m.piece==='r' && quiet(m) && alt.piece==='p' && takes(alt,a) && same(s,m)
    && takes(r,f) && r.captured==='p' && f.piece==='p' && alt.from===r.to && r.from===alt.to
    && f.from!==alt.from && prefix(p,c,4) && check(u) && high<0 && low> -400){
    return playable('rook-activity-through-pawn-trade',
      `${m.san}로 룩을 먼저 옮기면 ${moveText(p.slice(1),3)}로 폰 교환 뒤 체크를 받습니다. ${moveText(b,3)} 순으로 먼저 교환하면 ${f.from} 폰을 남겨 둔 채 같은 자리에 룩을 놓을 수 있습니다.`,3,3);
  }
  if(m.piece==='n' && threatened(m) && m.from===alt.from && quiet(m)
    && previousRank(alt)===3 && alt.to[1]===base(m.color,'a')[1] && same(r,a)
    && f.piece==='n' && developed(f) && prefix(p,c,3) && r.piece==='p' && low> -100){
    return playable('keep-knight-developed',
      `${m.san}로 공격받던 나이트를 피한 뒤 ${r.san}에 ${f.san}로 다른 나이트도 꺼냅니다. ${alt.san}로 원래 줄에 돌아가면 ${a.san} 뒤 ${s.san}로 전개할 수 있습니다.`,2,3);
  }
  if(m.piece==='b' && developed(m) && r.piece==='q' && f.from===m.to && f.to===m.from
    && prefix(p,c,4) && castle(alt) && s.piece==='r' && low> -100
    && new Chess(m.after).board().flat().some(q=>q?.type==='n' && q.color===r.color && attacks(m,q.square))){
    return playable('bishop-sortie-before-castling',
      `${m.san}로 나이트를 공격하지만 ${r.san}에 ${f.san}로 돌아와 전개가 늦어집니다. ${moveText(b,3)}처럼 먼저 캐슬링하면 룩을 바로 활용합니다.`,2,3);
  }
  if(m.piece==='n' && developed(m) && developed(alt) && alt.piece==='n' && alt.from!==m.from
    && r.piece==='p' && attacks(r,m.to) && s.to===r.to && quiet(s) && s.piece==='p' && f.from===m.to && takes(f,u) && takes(u,v)
    && v.piece==='b' && prefix(p,c,5) && central(f.to) && !attacks(s,alt.to) && top<=0 && low> -100){
    return playable('knight-exchange-after-tempo',
      `${m.san}에 ${r.san}로 나이트가 쫓기지만 ${moveText(p.slice(2),3)}로 교환하면 비숍을 중앙에 둘 수 있습니다. ${moveText(b,3)} 순으로 다른 나이트를 꺼내면 ${r.to} 칸에 우리 폰을 먼저 놓을 수 있습니다.`,4,3);
  }
  if(!losing)return null;
  if(m.piece==='q' && threatened(m) && quiet(m) && alt.from===m.from && prefix(p,c,3)
    && takes(r,f) && r.piece==='p' && a.captured==='b' && takes(a,s) && h?.captured==='p' && h.from===alt.to
    && !new Chess(m.after).isAttacked(m.to,r.color)){
    return sound('queen-safety-before-recapture',
      `${m.san}로 공격받던 퀸을 피하면 ${r.san}에 ${f.san}로 폰을 되잡습니다. ${moveText(b,5)} 순으로 비숍을 교환한 뒤 퀸으로 폰을 잡는 길도 있습니다.`,2,5);
  }
  if(quiet(m) && m.piece==='r' && alt.piece==='r' && f.piece==='p' && f.captured==='p'
    && m.to===f.to[0]+(m.color==='w'?'3':'6') && attacks(m,f.to) && s.captured==='p' && s.from===alt.to
    && r.piece==='r' && c[1].piece==='r' && same(c[2],alt)){
    return sound('blockade-prepares-pawn-capture',
      `${m.san}로 ${f.to} 폰 앞을 막습니다. ${r.san}에 ${f.san}로 그 폰을 잡을 수 있습니다. ${moveText(b,3)}처럼 룩을 돌려 ${target(s)} 잡는 쪽이 더 나았습니다.`,2,3);
  }
  if(m.captured==='p' && m.piece==='n' && alt.piece==='p' && alt.to===m.to && r.from===a.from && takes(alt,a)
    && takes(m,r) && takes(r,f) && f.from===alt.from && takes(f,u) && prefix(p,c,4)
    && check(s) && s.piece==='q' && t?.piece==='n' && low> -600){
    return sound('equal-recapture-vs-queen-check',
      `${moveText(p,4)} 순으로 나이트와 폰을 하나씩 교환합니다. 폰부터 쓰면 ${moveText(b,4)} 순으로 퀸이 체크하면서 나이트를 끌어낼 수 있습니다.`,3,4);
  }
  if(m.piece==='n' && m.captured==='p' && r.captured==='b' && alt.from===r.to && prefix(p,c,4)
    && developed(f) && b[5]?.piece==='n' && b[5]?.captured==='b' && b[5].to===alt.to
    && takes(b[5],b[6]) && low> -650){
    return playable('pawn-before-bishop-loss',
      `${m.san}로 폰을 챙기지만 ${r.san}로 비숍을 잃습니다. ${alt.san}로 먼저 피했다면 ${moveText(b.slice(1),6)} 순으로 비숍을 내줄 때 나이트를 되잡을 수 있습니다.`,1,7);
  }
  if(m.piece==='k' && alt.piece==='k' && r.piece==='r' && check(r) && check(u) && u.piece==='p'
    && passed(u) && v?.from===f.to && prefix(p,c,5) && v.to[0]===u.to[0] && Number(v.to[1])-Number(u.to[1])===(m.color==='b'?1:-1)
    && !same(f,s) && f.to===s.to && check(a) && check(t) && h?.to===m.to){
    return sound('king-blockades-after-pawn-check',
      `${m.san} 뒤 ${moveText(p.slice(1),4)}로 체크를 두 번 받지만 왕이 ${v.to}에서 통과폰 앞을 막습니다. ${moveText(b,5)} 순으로도 룩의 체크를 피해야 합니다.`,4,5);
  }
}


// Two searches can stop one ply apart. Do not combine scores or splice
// their lines. An identical forcing sequence can still certify the loss
// of the very piece that took the pawn.
export function checkSequenceCost(p,b,c,{top,actual,child}){
  const [m,r,k,s,j,t,block,take]=p,[alt,a,king]=b;
  if(!m || !alt || !king || !prefix(p,c,8) || ![top,actual,child].every(Number.isFinite)
    || top<=-250 || Math.max(actual,child)>=-350 || m.piece!=='r' || m.captured!=='p'
    || !same(a,r) || !developed(alt) || alt.piece!=='b' || !check(r) || !check(s) || !check(t)
    || k.piece!=='k' || j.piece!=='k' || k.to!==m.from || king.piece!=='k'
    || king.to===k.to || s.from!==r.to || block.from!==m.to || !takes(block,take)
    || !b[3] || check(b[3]) || b[3].from!==r.to)return null;
  return decision('rook-returns-to-block-check','mistake',
    `${m.san}로 폰을 잡으면 ${moveText(c.slice(1),5)} 순으로 체크가 이어집니다. ${block.san}로 막으면 ${take.san}로 룩이 잡힙니다. 먼저 ${alt.san}로 비숍을 전개하면 같은 ${r.san}에 ${king.san}로 피한 뒤 상대 룩이 ${b[3].san}로 물러납니다.`,7,4,true);
}
