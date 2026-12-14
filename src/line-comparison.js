import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { isPassedPawn } from './endgame-evidence.js';

// Compare what the players can actually do in the first few moves of the
// two lines. The caller binds these to the root, verifies the independent
// reply and replays both branches with the original repetition history.
const names={k:'왕',q:'퀸',r:'룩',b:'비숍',n:'나이트',p:'폰'};
const check=m=>m?.san.endsWith('+');
const same=(a,b)=>!!a && !!b && a.from===b.from && a.to===b.to && a.piece===b.piece
  && a.captured===b.captured && a.promotion===b.promotion;
const sameTarget=(a,b)=>!!a?.captured && a.captured===b?.captured && a.to===b.to;
const takes=(a,b)=>!!a && b?.to===a.to && b.captured===(a.promotion||a.piece);
const quiet=m=>m && !m.captured && !m.promotion && !check(m);
const moveText=(line,n)=>line.slice(0,n).map(m=>m.san).join(' ');
const target=m=>m.to+' '+names[m.captured]+(m.captured==='n'?'를':'을');
const prefix=(line,other,n)=>line.length>=n && line.slice(0,n).every((m,i)=>same(m,other[i]));
const attacks=(m,square)=>new Chess(m.after).attackers(square,m.color).includes(m.to);
const developed=m=>!!m && ['b','n'].includes(m.piece) && m.from[1]===(m.color==='w'?'1':'8')
  && m.to[1]!==m.from[1] && !m.captured;
const countPieces=m=>m.before.split(' ')[0].replace(/[^a-z]/gi,'').length;
const passed=m=>m?.piece==='p' && !m.promotion && isPassedPawn(new Chess(m.after),m.to,m.color);
const decision=(kind,key,reason,afterMoveEnd,alternativeEnd,independent=false)=>
  ({kind,key,reason,afterMoveEnd,alternativeEnd,independent});
const strong=(kind,reason,end,alt,independent)=>decision(kind,'best',reason,end,alt,independent);
const comparable=(kind,reason,end,alt,independent)=>decision(kind,'excellent',reason,end,alt,independent);


export { attacks, check, decision, developed, moveText, names, passed, prefix, quiet, same, sameTarget, takes, target };

export function compareCandidateLines(p,b,c,{leading,top,runner,actual,child}){
  if(!p[1] || !b[2] || !c[1] || !same(p[0],c[0]) || same(p[0],b[0]) || countPieces(p[0])<=3
    || ![top,runner,actual,child].every(Number.isFinite) || top<runner || leading && top!==actual)return null;
  const relevant=[top,actual,child];
  const won=Math.min(...relevant)>=350, lost=Math.max(...relevant)<=-350;
  const level=relevant.every(x=>Math.abs(x)<=60);
  const gap=top-(leading?runner:actual);
  const ctx={won,lost,level,gap,top,actual,child,runner,leading};
  if(!p[2] || !c[2])return !leading && level && gap<=10 ? drawnExchange(p,c) : null;
  if(leading) {
    if(won && runner<350 || !won && !lost && !level)return null;
    return flexibleOrder(p,b,c,ctx) || defensiveCost(p,b,c,ctx) || exchangedOrder(p,b,c,ctx) || tacticalObject(p,b,c,ctx);
  }
  if(!won && !lost && !(level && gap<=10))return null;
  return directSolution(p,b,c,ctx) || improvePosition(p,b,c,ctx) || exchangedOrder(p,b,c,ctx) || tacticalObject(p,b,c,ctx);
}


// Keep an intervening check with the capture it makes possible. If the
// opponent can instead take the attacker, the motif is not confirmed.
function directSolution(p,b,c,{won,lost,level,gap}) {
  const [m,r,f,u,v]=p,[alt,a,s,t,h]=b;
  if(won && m.promotion==='q' && takes(m,r) && r.piece==='r' && !check(r)
    && check(alt) && same(f,alt) && s && check(s) && h?.captured==='r'
    && prefix(b,p.slice(2),5) && prefix(p,c,7) && r.to!==h.to && r.from!==h.to){
    return strong('promote-before-checks',
      `${m.san}로 퀸을 만들고 ${r.san}로 잡혀도 ${moveText(b,5)} 순으로 다른 룩을 잡습니다. 바로 ${alt.san}로 체크할 때와 같은 공격이 이어집니다.`,6,5);
  }
  if(won && m.captured==='p' && check(m) && sameTarget(f,alt) && m.from===alt.from && f.from===m.to
    && alt.captured==='b' && same(r,a) && r.piece==='k' && r.captured==='p' && u?.captured==='b'
    && u.from===r.to && v?.captured==='p' && v.from===f.to && prefix(p,c,5) && sameTarget(v,h)
    && s.from===u.to && !s.captured && !takes(v,p[5])){
    return strong('intermediate-check-before-bishop-trade',
      `${m.san}로 폰을 잡으며 체크합니다. ${moveText(p.slice(1),4)} 순으로 비숍을 하나씩 교환하고, 폰은 두 개를 잡고 하나를 내줍니다. ${moveText(b,3)} 순으로 두면 내 비숍을 빼낼 수 있습니다.`,4,3);
  }
  if(check(m) && r.piece==='k' && !r.captured && same(r,c[1]) && !check(alt)) {
    if(won && m.captured && sameTarget(f,alt) && m.from===alt.from && f.from===m.to
      && same(f,c[2]) && !takes(f,u) && !takes(f,c[3]) && m.captured==='p'
      && ['n','b','r','q'].includes(alt.captured)){
      return strong('take-extra-pawn-with-check',
        `${m.san}로 체크를 걸며 폰을 잡습니다. 왕이 ${r.san}로 피하면 ${f.san}로 ${target(f)} 잡습니다. 바로 ${alt.san}로 잡을 때보다 폰 하나를 먼저 챙기는 순서입니다.`,2,1);
    }
    if(won && !m.captured && check(f) && u?.piece==='k' && !u.captured
      && f.from!==m.to && m.piece!==f.piece && gap<=50 && (f.captured && check(a) || v?.captured && v.from!==m.to && v.from!==f.to)
      && (same(f,c[2]) || c[2].from===m.to && c[3]?.piece==='k') && !takes(m,c[3])){
      if(!f.captured && (takes(v,p[5]) || !p[5]))return null;
      const gain=f.captured?`${target(f)} 잡으면서 `:'';
      return strong('relay-checks',
        `${m.san}에 왕이 ${r.to} 칸으로 피하면 ${f.san}로 ${gain}다시 체크합니다. `
        +(f.captured?`${alt.san}로 시작하면 오히려 ${a.san}로 먼저 체크를 받습니다.`:`왕이 ${u.san}로 비키면 ${v.san}로 ${target(v)} 잡습니다.`),f.captured?3:4,2);
    }
    if(level && check(a) && check(u) && same(a,u) && same(a,c[3]) && gap<=0 && m.piece==='r'){
      return strong('check-before-countercheck',
        `${alt.san}에는 상대가 곧바로 ${a.san}로 체크합니다. ${m.san}로 먼저 체크하면 ${r.san} 뒤 ${f.san}까지 두고 나서 그 체크를 받습니다.`,3,2);
    }
  }
  const draw=level && drawnExchange(p,c);
  if(draw)return draw;
  if(won && m.captured==='p' && check(alt) && a.piece==='k' && !a.captured
    && sameTarget(m,s) && m.piece===s.piece && same(r,t) && same(r,c[1])
    && gap<=10 && check(f) && check(c[2]) && !f.captured && !c[2].captured){
    return strong('take-before-checking',
      `${m.san}로 ${target(m)} 바로 잡고 ${r.san}에는 ${f.san}로 체크합니다. 먼저 체크하는 ${moveText(b,3)} 순서와 달리 폰을 잡은 다음에 왕을 몰아갑니다.`,2,3);
  }
  if(lost && m.piece==='b' && m.captured==='r' && takes(m,r) && r.piece==='r'
    && same(r,c[1]) && f.promotion && check(f) && takes(f,u) && !alt.captured){
    return strong('liquidate-rook-before-promotion',
      `${m.san}로 룩을 잡고 ${r.san}로 되잡혀도 비숍과 룩을 바꿨습니다. 다만 ${f.san}로 승격해도 ${u.san}로 잡혀 열세가 남습니다.`,3,2);
  }
  return null;
}

function drawnExchange([m,r],c){
  // If the last pawn is taken with check and recapturing leaves a single
  // knight or bishop, stop right there. No continuation can win from it.
  if(countPieces(m)===5 && ['b','n'].includes(r.piece) && m.piece==='r' && m.captured==='p' && check(m) && takes(m,r)
    && same(r,c[1]) && new Chess(r.after).isInsufficientMaterial()) {
    return strong('liquidate-to-drawn-minor',
      `${m.san}로 마지막 폰을 잡으며 체크합니다. ${r.san}로 룩을 되잡으면 왕 둘과 ${names[r.piece]} 하나만 남아 무승부입니다.`,1,1);
  }
  return null;
}


function improvePosition(p,b,c,{won,lost,level,gap,child,actual}) {
  const [m,r,f,u,v]=p,[alt,a,s,t,h]=b;
  if(won && m.piece==='k' && quiet(m) && r.piece==='n' && c[1].piece==='n'
    && f.promotion && check(f) && same(f,c[2]) && s.promotion && !check(s)
    && same(s,f) && a.piece==='k' && attacks(m,r.from) && new Chess(m.before).isCheck()){
    return strong('escape-attacking-knight',
      `${m.san}로 체크를 피하면서 ${r.from} 나이트를 공격합니다. ${r.san} 뒤에는 ${f.san}로 체크하며 승격합니다. ${moveText(b,3)} 순서에서는 왕이 미리 비켜서 승격해도 체크가 아닙니다.`,2,3);
  }
  if(won && developed(m) && m.piece==='n' && f.from===m.to && v?.from===f.to
    && check(v) && quiet(f) && prefix(p,c,5) && gap<=50 && developed(alt) && !check(alt)){
    return strong('knight-route-to-check',
      `${m.san}는 ${f.to} 칸을 거쳐 체크할 길을 엽니다. ${moveText(p,5)} 순으로 나이트가 ${v.to}까지 들어가 상대 왕을 공격합니다.`,4,1);
  }
  if(!level || gap>10)return null;
  const board=new Chess(m.after);
  if(m.san.startsWith('O-O') && !check(m) && !alt.captured && [s,h,b[6]].some(y=>same(m,y))
    && [c[2],c[4],c[6]].some(y=>same(y,alt)) && f.captured && u && takes(f,u) && takes(u,v) && check(v)){
    const end=b.findIndex(y=>same(y,m))+1;
    return strong('castle-before-rook-activity',
      `${m.san}로 왕을 먼저 안전하게 옮깁니다. ${r.san}에는 ${moveText(p.slice(2),3)} 순으로 체크할 수 있습니다. ${alt.san}부터 둬도 ${moveText(b,end)} 순으로 캐슬링할 수 있습니다.`,4,end);
  }
  if(m.piece==='p' && quiet(m) && alt.piece==='p' && quiet(alt) && f.piece==='k' && f.to===m.from
    && same(m,h) && same(alt,c[2]) && Math.abs(+m.from[1]-Number(m.to[1]))===1
    && !board.isAttacked(m.from,r.color) && attacks(f,m.to)){
    return strong('make-flight-square',
      `${m.san}로 왕이 ${m.from} 칸으로 피할 길을 먼저 만듭니다. ${r.san} 뒤 ${f.san}로 왕이 그 칸에 들어가 폰을 지킵니다. ${moveText(b,5)} 순으로 두면 나중에 같은 길을 열 수 있습니다.`,2,5);
  }
  if(quiet(m) && m.piece==='p' && f.piece==='p' && quiet(f) && f.from!==m.to && f.to[0]!==m.to[0] && !check(m)
    && same(f,c[2]) && r.piece==='q' && c[1].piece==='q' && quiet(r) && quiet(c[1])){
    const pawn=board.attackers(m.to,m.color).find(sq=>board.get(sq).type==='p');
    if(pawn && a.piece==='q' && alt.piece==='q' && s.piece==='k')return strong('link-pawns-and-push',
      `${m.san}로 ${pawn} 폰의 보호를 받는 폰 사슬을 만듭니다. ${r.san}에는 ${f.san}로 다른 폰도 전진시킬 수 있습니다.`,2,2);
  }
  if(m.piece==='q' && alt.piece==='q' && quiet(m) && quiet(alt) && check(r) && check(a)
    && r.piece==='q' && c[1].piece==='q' && actual===0 && !c[1].captured){
    const targets=board.board().flat().filter(y=>y?.type==='p' && y.color!==m.color && attacks(m,y.square));
    const hit=targets.find(y=>attacks(c[1],y.square) && targets.some(t=>!attacks(alt,t.square)));
    if(hit && targets.length>1 && !check(c[1]) && !new Chess(m.after).attackers(hit.square,r.color).includes(c[1].from))return strong('queen-pressures-pawn',
      `${m.san}로 ${targets.map(t=>t.square).join("·")} 폰을 동시에 공격합니다. ${c[1].san}로 상대 퀸이 ${hit.square} 폰을 지키면 ${c[2].san}로 이어갈 수 있습니다.`,2,2,true);
  }
  if(quiet(m) && m.piece==='r' && f.from===m.to && f.to===m.from && same(f,c[2])
    && r.piece==='p' && c[1].piece==='p' && c[1].from===r.from && attacks(m,r.from) && quiet(r) && quiet(c[1])
    && r.to!==c[1].to && alt.piece==='r' && !attacks(alt,r.from)){
    return strong('rook-provokes-advance',
      `${m.san}로 ${r.from} 폰을 압박합니다. ${r.san}처럼 폰이 전진하면 ${f.san}로 룩을 원래 자리로 돌릴 수 있습니다.`,2,2);
  }
  return null;
}


// Two candidates can deliver the same threat with different move orders.
// Describe the tempo gained or conceded; don't infer a forced continuation.
function flexibleOrder(p,b,c,{won,level,lost,gap,top,child}) {
  const [m,r,f,u,v]=p,[alt,a,s,t,h]=b;
  if(won && check(m) && !m.captured && f.captured && same(f,c[2])){
    if(check(alt) && same(r,c[1]) && !alt.captured && sameTarget(s,f) && m.to===alt.to && m.piece!==alt.piece
      && r.piece==='k' && a.piece==='k' && m.to===f.from && alt.to===s.from && !takes(f,u) && !takes(s,t)){
      return comparable('two-forks-one-target',
        `${m.san}로 체크하면서 ${f.to} ${names[f.captured]}도 노립니다. ${r.san} 뒤 ${f.san}로 잡습니다. ${moveText(b,3)}처럼 다른 기물로도 같은 기물을 잡을 수 있습니다.`,2,3);
    }
    if(check(alt) && same(r,c[1]) && check(s) && s.to===m.to && s.from===alt.to && m.from===alt.from
      && same(t,r) && same(h,f) && !alt.captured && !a.captured && !s.captured && !takes(f,u)){
      return comparable('extra-check-same-prize',
        `${moveText(p,3)} 순으로 ${target(f)} 잡습니다. ${moveText(b,5)}처럼 ${alt.san}로 체크를 한 번 더 넣어도 같은 기물을 잡을 수 있습니다.`,2,5);
    }
    if(f.captured==='p' && c[1].piece==='k' && same(alt,f) && same(h,m) && r.piece==='k' && v?.promotion && !alt.promotion
      && v.from[0]===m.from[0] && v.to===m.from && !check(a)){
      return comparable('vacate-promotion-square',
        `${m.san}로 체크하면서 ${v.to} 칸을 비웁니다. ${moveText(p.slice(1),4)} 순으로 승격할 수 있습니다. ${moveText(b,5)}처럼 폰을 먼저 잡고 승격 칸을 비워도 됩니다.`,4,5);
    }
  }
  if(won && m.captured && !check(m) && check(alt) && !alt.captured && same(m,h)
    && check(s) && prefix(p,c,3) && f.from===m.to && !f.captured && f.to===m.from && m.piece==='n'){
    return comparable('checks-before-collecting',
      `${m.san}로 ${target(m)} 잡지만 ${r.san}에 ${f.san}로 나이트가 원래 자리로 돌아옵니다. ${moveText(b,5)} 순으로 체크를 두 번 넣은 뒤에 잡을 수도 있습니다.`,2,5);
  }
  if(won && developed(m) && quiet(m) && alt.san.startsWith('O-O') && same(alt,f)
    && prefix(p,c,3) && r.piece==='k' && !check(a) && s.captured && !takes(s,t)){
    return comparable('development-before-castle',
      `${m.san}로 기물을 전개하고 ${r.san} 뒤 ${f.san}로 왕을 안전하게 옮깁니다. 먼저 캐슬링하면 ${a.san}에 ${s.san}로 ${target(s)} 잡을 수 있습니다.`,2,3);
  }
  if(won && developed(m) && developed(alt) && quiet(m) && quiet(alt) && alt.piece!==m.piece
    && same(r,a) && developed(f) && s.san.startsWith('O-O') && same(c[2],alt)
    && c[4]?.san===s.san && gap<=25){
    return comparable('development-or-castle',
      `${m.san}는 ${r.san} 뒤 ${f.san}로 다른 기물까지 전개할 수 있는 수입니다. ${moveText(b,3)} 순으로 캐슬링을 먼저 마치는 방법도 있습니다.`,2,3);
  }
  if(won && m.piece==='p' && passed(m) && same(f,c[2]) && f.from===m.to && f.piece==='p' && !f.promotion
    && alt.piece==='r' && quiet(alt) && same(m,s) && same(f,h) && alt.to[0]===m.to[0] && attacks(alt,m.from)){
    return comparable('rook-behind-before-push',
      `${m.san}로 통과폰을 밀고 ${r.san} 뒤 ${f.san}까지 전진합니다. ${moveText(b,5)} 순으로 룩을 폰 뒤에 배치한 다음 같은 칸까지 밀어도 됩니다.`,2,5);
  }
  if(won && m.piece==='k' && alt.piece==='k' && new Chess(m.before).isCheck()
    && countPieces(m)===new Chess(m.before).board().flat().filter(y=>y?.type==='p').length+2
    && s.to===m.to && s.from===alt.to && quiet(s) && same(r,a) && same(f,h)
    && same(f,c[2]) && f.piece==='p' && attacks(m,f.to) && check(h)){
    return comparable('king-escorts-push',
      `${m.san}로 체크를 피하면 왕이 ${f.to} 칸을 지켜 ${r.san}에 ${f.san}로 전진할 수 있습니다. ${moveText(b,5)} 순으로 한 걸음 돌아가면 그 폰으로 체크하며 전진합니다.`,2,5);
  }
  if(level && gap<=40 && m.piece==='p' && ['d','e'].includes(m.from[0]) && quiet(m)
    && m.from[1]===(m.color==='w'?'2':'7') && same(m,s) && (developed(alt) || alt.piece==='p' && quiet(alt))
    && (developed(r)||r.piece==='p'&&quiet(r)) && (developed(f)||f.piece==='p'&&quiet(f))
    && (developed(c[1]) || c[1].piece==='p'&&quiet(c[1])) && developed(c[2])
    && Math.abs(top)<=35 && Math.abs(child)<=35){
    const attacked=['d4','d5','e4','e5'].filter(s=>attacks(m,s));
    if(!attacked.length)return null;
    return comparable('central-pawn-or-development',
      `${m.san}로 ${attacked.join("·")} 칸을 지키고 ${r.san}에 ${f.san}로 ${developed(f)?"기물을 전개합니다":"중앙을 압박합니다"}. ${moveText(b,3)} 순으로 같은 폰을 나중에 밀어도 됩니다.`,2,3);
  }
  return null;
}


// Distinguish a useful defensive tempo from a lasting solution. A reply
// witnessed twice is a possibility, not proof it is the only legal move.
function defensiveCost(p,b,c,{lost,level,gap,top,won}) {
  const [m,r,f,u,v]=p,[alt,a,s,t,h]=b;
  if(level && gap<=10 && quiet(m) && prefix(p,c,3)) {
    if(m.piece==='k' && same(r,a) && alt.piece==='k' && quiet(alt)
      && check(f) && same(f,s) && same(u,t) && same(c[3],u)){
      return comparable('king-choice-same-countercheck',
        `${m.san}와 ${alt.san} 중 어느 쪽으로 피하더라도 ${r.san}에는 ${f.san}로 체크하며 반격할 수 있습니다. 두 수순 모두 상대 왕이 ${u.to} 칸으로 피합니다.`,3,4);
    }
    if(m.piece==='k' && v?.captured==='p' && v.from===m.to && h?.from===m.to && sameTarget(h,v)
      && alt.piece==='n' && s.to===m.to && check(u) && check(t) && u.to===t.to && u.piece===t.piece && attacks(alt,v.to)
      && v.to[0]===m.to[0] && passedCapture(v)){
      return comparable('two-ways-to-stop-passer',
        `${m.san}로 ${v.to} 통과폰 앞을 막습니다. ${moveText(p.slice(1),4)} 순으로 폰을 잡습니다. ${moveText(b,5)}처럼 나이트로 먼저 압박해도 같은 폰을 잡을 수 있습니다.`,4,5);
    }
    if(m.piece==='b' && alt.piece==='b' && alt.from!==m.from && same(r,a) && same(s,m)
      && quiet(alt) && r.piece==='q' && quiet(r) && f.piece==='r'){
      return comparable('interchangeable-bishop-retreats',
        `${m.san}로 비숍을 빼고 ${r.san}에 ${f.san}로 룩을 움직일 수 있습니다. ${moveText(b,3)}처럼 다른 비숍부터 움직여도 ${m.to} 칸으로 물러날 수 있습니다.`,2,3);
    }
    if(m.piece==='b' && f.piece==='p' && same(f,alt) && u?.piece==='q' && same(u,c[3])
      && a.piece==='p' && takes(alt,a) && s.piece==='p' && !s.captured && v?.from===m.to && v.piece==='b'){
      return comparable('prepare-pawn-break',
        `${m.san}로 비숍을 옮긴 뒤 ${r.san}에 ${f.san}로 폰을 밉니다. 곧바로 ${alt.san}를 두고 ${a.san}로 잡히면 ${s.san}로 다른 폰을 밀어 반격할 수 있습니다.`,2,3);
    }
  }
  if(level && gap===0 && m.piece==='n' && m.captured==='p' && prefix(p,c,3)
    && r.piece==='q' && attacks(m,r.from) && f.from===m.to && f.to===m.from && alt.piece==='p'
    && takes(alt,a) && takes(a,s) && t?.captured==='q' && takes(t,h)){
    return comparable('knight-tempo-or-queen-trade',
      `${m.san}로 폰을 잡으며 퀸을 공격합니다. ${r.san}로 퀸이 피하면 ${f.san}로 돌아옵니다. ${moveText(b,5)}처럼 중앙을 열고 퀸을 교환하는 길도 있습니다.`,2,5);
  }
  if(!lost)return null;
  if(r.piece==='p' && check(r) && !r.captured && same(r,c[1]) && f.piece==='k' && c[2].piece==='k'
    && alt.piece==='k' && quiet(alt) && !check(a) && !check(m) && !m.captured
    && ['p','k'].includes(m.piece) && attacks(r,f.from) && !attacks(r,alt.to) && gap<=30){
    return comparable('king-chased-by-pawn',
      (m.piece==='k'?`${m.san}로 왕을 옮겨도`:`${m.san}로 폰을 밀어도`)+
      ` ${r.san}로 체크를 받아 ${f.san}처럼 왕을 옮겨야 합니다. ${alt.san}로 피하면 이 폰이 같은 자리에 와도 체크가 아닙니다.`,2,2);
  }
  if(m.piece==='n' && !m.captured && !check(m) && same(r,c[1]) && f.from===m.to && prefix(p,c,3)
    && u && same(u,c[3]) && (a.captured==='p' && same(u,a)) && same(m,s)
    && attacks(m,a.to) && !attacks(f,a.to) && r.piece==='b' && attacks(r,a.to)){
    return comparable('temporary-pawn-defense',
      `${m.san}로 ${a.to} 폰을 지키지만 ${r.san}로 비숍까지 그 폰을 노립니다. ${f.san}로 물러나면 ${u.san}로 그 폰이 잡힙니다. ${alt.san}보다 폰을 잡는 시점만 늦춘 셈입니다.`,3,2);
  }
  if(m.piece==='k' && quiet(m) && same(r,c[1]) && r.piece==='r' && quiet(r)
    && alt.piece==='k' && sameTarget(a,u) && u.from===r.to && a.captured==='p' && a.from===r.from && f.to===m.from
    && attacks(m,a.to) && attacks(m,r.from) && !attacks(f,a.to)){
    return comparable('king-guards-pawn-temporarily',
      `${m.san}로 룩을 쫓으며 ${a.to} 폰을 지킵니다. 하지만 ${moveText(p.slice(1),3)} 순으로 왕이 돌아오면 룩이 그 폰을 잡습니다.`,3,2);
  }
  if(m.piece==='n' && quiet(m) && f.from===m.to && f.to===m.from && prefix(p,c,3)
    && check(f) && r.piece==='k' && attacks(r,m.to) && alt.piece==='n' && quiet(alt)){
    return comparable('knight-retreat-with-check',
      `${m.san}로 옮긴 나이트가 ${r.san}에 공격받습니다. ${f.san}로 체크하면서 원래 칸으로 돌아올 수 있지만 ${alt.san}처럼 다른 길을 택하는 방법도 있습니다.`,2,2);
  }
  if(quiet(m) && m.piece==='p' && passed(m) && r.piece==='r' && !r.captured && same(r,c[1])
    && same(a,r) && r.to[0]===m.to[0] && m.to[1]===(m.color==='w'?'7':'2') && same(m,h) && attacks(m,r.from)){
    return comparable('promotion-blockade',
      `${m.san}로 룩을 공격하면서 승격을 노립니다. ${r.san}로 룩이 바로 앞을 막으면 더 밀 수 없습니다. ${moveText(b,5)} 순으로 나중에 밀어도 룩이 그 칸을 막고 있습니다.`,1,5);
  }
  return null;
}
function passedCapture(m){
  return isPassedPawn(new Chess(m.before),m.to,m.color==='w'?'b':'w');
}


// Look for a shared destination under different move orders, including a
// capture that is preserved even when the opponent gives an in-between check.
function exchangedOrder(p,b,c,{level,won,lost,gap,leading,actual,child}) {
  const [m,r,f,u,v]=p,[alt,a,s,t,h]=b;
  if(!leading){
    if(lost && m.captured && ['n','b'].includes(m.captured) && f.from===m.to && f.to===m.from
      && same(u,a) && check(a) && same(a,c[1]) && same(v,s) && same(s,c[2])
      && same(r,c[3]) && same(f,c[4]) && sameLayout(v,c[4]) && gap<=10 && !alt.captured){
      return strong('capture-before-intermezzo',
        `${m.san}로 ${target(m)} 먼저 잡습니다. ${moveText(c.slice(1),4)}처럼 상대가 중간에 체크를 넣어도 ${f.san}로 원래 자리까지 돌아올 수 있습니다.`,4,3,true);
    }
    if(level && gap<=10 && m.piece==='r' && alt.piece==='r' && quiet(m)
      && r.piece==='n' && attacks(m,r.from) && check(alt) && same(r,a)
      && f.from===m.to && f.to[1]===r.to[1] && attacks(f,r.to)
      && check(c[1]) && c.slice(3).some(y=>same(y,r))){
      return strong('keep-pressure-on-knight',
        `${m.san}로 ${r.from} 나이트를 공격합니다. ${r.san}로 피하면 ${f.san}로 다시 노릴 수 있습니다. ${alt.san}로 먼저 체크하면 오히려 나이트가 ${a.san}로 체크를 막습니다.`,2,2);
    }
    if(level && gap<=10 && m.piece==='r' && quiet(m) && prefix(p,c,5)
      && f.piece==='n' && f.captured==='p' && v?.from===f.to && v.piece==='n'
      && quiet(v) && p[5]?.piece==='q' && attacks(v,p[5].from) && c[5]?.from===p[5].from
      && new Chess(v.after).attackers(v.to,m.color).includes(m.to)
      && check(s) && h && check(h) && t.piece==='q'){
      return strong('rook-supports-knight-entry',
        `${m.san}로 룩을 옮겨 나이트가 들어갈 ${v.to} 칸을 뒷받침합니다. ${moveText(p.slice(1),4)} 순으로 폰을 잡고 퀸까지 공격할 수 있습니다.`,4,3);
    }
    if(won && check(m) && m.piece==='n' && quiet(alt) && r.piece==='k' && !r.captured
      && f.piece==='r' && quiet(f) && prefix(p,c,3) && passed(a) && a.to[1]===(a.color==='w'?'7':'2')
      && attacks(f,a.to) && !attacks(alt,a.to) && gap<=100){
      return strong('check-before-blockading',
        `${alt.san}에는 ${a.san}로 통과폰이 승격 직전까지 갑니다. ${m.san}로 먼저 체크해 ${r.san}로 왕을 물리면 ${f.san}로 룩이 ${a.to} 칸을 지킬 수 있습니다.`,2,2);
    }
    if(won && check(m) && m.piece==='r' && alt.from===m.from && !check(alt)
      && r.piece==='k' && !r.captured && !check(a) && prefix(p,c,4) && f.piece==='p' && f.captured==='p'
      && takes(f,u) && same(f,s) && same(u,t) && c[4]?.from===m.to && c[4].to===alt.to
      && c[6]?.captured==='p' && c[6].from===alt.to && !takes(c[6],c[7])){
      return strong('rook-check-before-exchange',
        `${m.san}로 왕을 ${r.to} 칸으로 몰고 ${f.san} ${u.san} 순으로 폰을 교환합니다. ${moveText(c.slice(4),3)} 순으로 룩이 ${target(c[6])} 하나 더 잡을 수 있습니다.`,6,4,true);
    }
    if(level && m.piece==='q' && check(m) && f.piece==='q' && check(f) && !m.captured && !f.captured
      && r.piece==='k' && u?.piece==='q' && check(v) && p[6]?.to===m.to && check(p[6])
      && c[1]?.piece==='q' && check(c[2]) && check(c[4]) && !check(alt) && actual===0){
      return strong('keep-queen-checks',
        `${m.san}로 상대 왕을 계속 압박할 수 있습니다. ${moveText(p.slice(1),6)}처럼 퀸이 돌아오면서 다시 체크합니다.`,6,2);
    }
    return null;
  }
  if(won && m.piece==='r' && quiet(m) && r.captured==='p' && sameTarget(r,c[1])
    && check(alt) && check(s) && same(m,h) && b[5]?.captured==='p' && sameTarget(r,b[5])
    && r.piece!==c[1].piece){
    return comparable('checks-before-rook-move',
      `${m.san}로 룩을 옮기면 ${r.san}로 ${r.to} 폰이 잡힙니다. ${moveText(b,6)}처럼 체크를 두 번 넣어 상대 왕을 움직인 뒤 룩을 옮겨도 같은 폰이 잡힙니다.`,1,6);
  }
  if(won && quiet(m) && m.piece==='n' && alt.piece==='n' && quiet(alt)
    && m.from===alt.from && same(r,a) && prefix(p,c,3) && f.piece==='q' && check(f)
    && v?.from===m.to && h?.from===alt.to && h.to===v.to && same(v,c[4]) && quiet(v) && quiet(h)){
    return comparable('knight-routes-converge',
      `${m.san}로 전개하면 ${r.san} 뒤 ${f.san}로 체크하고 ${v.to} 칸에 나이트를 놓을 수 있습니다. ${moveText(b,5)}처럼 ${alt.to} 칸을 거쳐도 같은 자리로 갑니다.`,4,5);
  }
  if(lost && m.piece==='n' && quiet(m) && r.captured==='b' && f.from===m.to && f.captured==='b'
    && alt.piece==='b' && alt.from===r.to && prefix(p,c,3) && h && same(h,m)
    && !takes(f,u) && v?.captured){
    return comparable('development-allows-bishop-trade',
      `${m.san}로 나이트를 전개하면 ${r.san}로 비숍을 잃어도 ${f.san}로 상대 비숍을 잡습니다. ${moveText(b,5)}처럼 비숍부터 옮긴 뒤에 전개해도 됩니다.`,2,5);
  }
  if(lost && m.piece==='k' && alt.piece==='k' && quiet(m) && quiet(alt)
    && new Chess(m.before).isCheck() && r.piece==='r' && same(r,a) && same(r,c[1])
    && attacks(m,r.from) && attacks(alt,r.from) && !r.captured && !check(r)
    && r.to[0]===r.from[0] && new Chess(m.before).board().flat().some(z=>z?.type==='p' && z.color===m.color
      && z.square[0]===r.from[0] && isPassedPawn(new Chess(m.before),z.square,z.color))){
    return comparable('escape-and-chase-rook',
      `${m.san}로 체크를 피하면서 ${r.from} 룩을 공격합니다. ${alt.san}로 피해도 룩을 공격할 수 있고, 어느 쪽이든 ${r.san}로 물러나면 룩이 통과폰 앞에 남습니다.`,1,2);
  }
  if(lost && m.piece==='p' && quiet(m) && passed(r) && quiet(r) && same(r,a) && same(r,c[1])
    && r.to[1]===(r.color==='w'?'7':'2') && c[3]?.promotion && c[3].from===r.to && alt.piece==='k'
    && child < -90000 && actual > -90000){
    return comparable('too-late-in-pawn-race',
      `${m.san}로 반대편에서 폰을 밀어도 ${moveText(c.slice(1),3)} 순으로 상대가 먼저 승격할 수 있습니다. ${alt.san}에도 ${a.san}로 승격을 노립니다.`,3,2,true);
  }
  return null;
}
function sameLayout(a,b) {
  return a.after.split(' ').slice(0,4).join(' ')===b.after.split(' ').slice(0,4).join(' ');
}


// Follow the same tactical object, not just the score. These comparisons
// rely on the squares the piece protects or vacates after a legal reply.
function tacticalObject(p,b,c,{leading,level,won,lost,gap,actual,child}) {
  const [m,r,f,u,v,w,last]=p,[alt,a,s,t,h]=b;
  if(!leading){
    if(won && quiet(m) && m.piece==='p' && r.piece==='p' && f.captured==='n' && f.piece==='b'
      && prefix(p,c,4) && u?.captured==='n' && v?.piece==='q' && takes(u,v) && takes(v,w) && takes(w,last)
      && last.from===f.to && gap<=25
      && attacks(f,v.to)
      && !new Chess(m.before).attackers(f.to,m.color).includes(f.from) && attacksFrom(m.after,f.from,f.to,m.color)){
      return strong('open-bishop-to-trade',
        `${m.san}로 비숍의 길을 열어 ${r.san} 뒤 ${f.san}로 나이트를 잡습니다. ${moveText(p.slice(3),4)} 순으로 내 나이트도 잃지만 비숍이 마지막에 퀸을 되잡습니다.`,6,2);
    }
    if(won && m.piece==='k' && quiet(m) && alt.piece==='k' && quiet(alt)
      && a.piece==='n' && quiet(a) && attacks(m,a.from) && !attacks(alt,a.from)
      && passed(s) && gap<=50 && prefix(p,c,3)){
      const push=same(f,s)?2:same(v,s)&&prefix(p,c,5)?4:0;
      if(push && p.slice(1,push+1).every(quiet)){
        return strong('king-gains-tempo-on-knight',
          `${m.san}로 왕을 움직여 ${a.from} 나이트를 공격합니다. ${moveText(p.slice(1),push)} 순으로 통과폰도 전진시킬 수 있습니다. ${alt.san}로는 나이트를 공격할 수 없습니다.`,push,1);
      }
    }
    if(lost && m.piece==='q' && quiet(m) && r.captured==='r' && check(r) && f.from===m.to && quiet(f)
      && prefix(p,c,3) && takes(f,c[3]) && takes(c[3],c[4]) && c[3].captured==='q' && c[3].from===r.to
      && alt.from===m.from && alt.captured && takes(alt,a) && a.captured==='q' && alt.captured!=='q'){
      return strong('queen-interposes-after-rook-loss',
        `${alt.san}에는 ${a.san}로 퀸이 잡힙니다. ${m.san}를 두면 ${r.san}로 룩은 잃어도 ${moveText(c.slice(2),3)} 순으로 체크를 막고 퀸을 교환할 수 있습니다.`,4,2,true);
    }
    if(lost && gap<=25 && quiet(m) && m.piece==='q' && c[2].from===f.from && check(c[2])
      && takes(c[2],c[3]) && c[3].piece==='q' && c[4]?.from===m.to && c[4].captured==='p'
      && f.piece==='r' && check(f)
      && takes(f,u) && takes(u,v) && v.from===m.to && check(v) && r.piece==='q' && attacks(m,f.to)){
      return strong('queen-backs-rook-check',
        `${m.san}로 ${f.to} 칸을 지켜 둡니다. ${r.san} 뒤에는 ${moveText(p.slice(2),3)}처럼 룩을 교환하면서 퀸으로 다시 체크할 수 있습니다.`,4,2);
    }
    return null;
  }
  if(won && m.piece==='n' && quiet(m) && takes(m,r) && r.piece==='b' && takes(r,f) && f.piece==='r'
    && prefix(p,c,3) && v?.from===f.to && v.to===f.from && same(v,c[4]) && passed(alt) && same(last,alt) && same(c[6],alt)){
    return comparable('minor-trade-before-advance',
      `${m.san}로 ${r.san} ${f.san}의 교환을 유도합니다. ${moveText(p.slice(3),4)} 순으로 룩이 돌아온 뒤 통과폰을 밀 수 있고, 곧바로 ${alt.san}로 전진하는 방법도 있습니다.`,6,2);
  }
  if(won && m.piece==='n' && alt.from===m.from && quiet(m) && quiet(alt) && same(r,a) && same(f,s)
    && takes(r,f) && check(u) && takes(m,u) && takes(u,v) && same(c[3],u) && same(c[4],v)
    && quiet(t) && !takes(alt,t)){
    return comparable('knight-choice-allows-exchange',
      `${m.san}에 ${r.san} ${f.san}로 교환한 뒤 ${u.san}로 체크를 받아도 ${v.san}로 되잡을 수 있습니다. ${alt.san}에는 같은 교환 뒤 ${t.san}로 이어지며 나이트가 남습니다.`,4,4);
  }
  if(won && m.piece==='p' && m.captured==='p' && alt.piece==='k' && quiet(alt) && takes(m,u)
    && same(f,alt) && same(c[2],alt) && a.from===m.to && a.to===m.from && a.captured==='p' && takes(a,s) && s.piece==='p'){
    return comparable('pawn-exchange-before-king',
      `${m.san}로 폰을 잡아도 ${moveText(p.slice(1),3)} 순으로 그 폰을 잃습니다. ${moveText(b,3)}처럼 왕을 먼저 옮긴 뒤에도 폰을 하나씩 교환할 수 있습니다.`,3,3);
  }
  if(lost && quiet(m) && m.piece==='q' && r.piece==='r' && attacks(m,r.from) && same(r,c[1]) && !r.captured
    && same(m,s) && same(r,t) && developed(alt) && h?.san.startsWith('O-O') && v?.san.startsWith('O-O') && v.san!==h.san){
    return comparable('chase-rook-before-castling',
      `${m.san}로 룩을 공격해 ${r.san}로 물러나게 하고 ${moveText(p.slice(2),3)} 순으로 캐슬링합니다. ${moveText(b,5)}처럼 기물을 먼저 전개하면 반대쪽으로 캐슬링할 수 있습니다.`,4,5);
  }
  if(lost && quiet(m) && m.piece==='r' && r.piece==='r' && same(r,c[1]) && f.piece==='q'
    && attacks(r,f.from) && check(f) && s.piece==='b' && check(s) && f.to===s.to && alt.to===s.from
    && u?.piece==='k' && same(u,t) && prefix(p,c,4)){
    return comparable('same-check-different-piece',
      `${m.san} 뒤 ${r.san}에 공격받은 퀸을 ${f.san}로 옮겨 체크합니다. ${moveText(b,4)}처럼 비숍으로 같은 칸에서 체크해도 왕이 ${u.to} 칸으로 피합니다.`,3,4);
  }
  if(lost && m.piece==='q' && m.captured==='p' && r.san.startsWith('O-O') && prefix(p,c,5)
    && same(f,alt) && u?.captured==='p' && check(u) && same(u,a) && same(v,s)){
    return comparable('collect-before-castling',
      `${m.san}로 폰 하나를 챙기면 상대는 ${r.san}로 캐슬링합니다. 이후 ${moveText(p.slice(2),3)} 순으로 두면 ${alt.san}부터 두었을 때와 마찬가지로 ${u.to} 폰을 체크와 함께 내줍니다.`,4,3);
  }
  return null;
}
function attacksFrom(fen,square,target,color){
  return new Chess(fen).attackers(target,color).includes(square);
}

// Read ranks as Korean numbers and '+' as 체크.
function particle(text,form){
  const last=text.at(-1);
  if(form==='로')return /[36]/.test(last)?'으로':'로';
  if(!/[13678]/.test(last))return form;
  return ({가:'이',를:'을',는:'은',와:'과'})[form]||form;
}
function ko(parts,...values){
  return values.reduce((sentence,value,i)=>{
    const suffix=parts[i+1];
    return sentence+value+suffix.replace(/^[로가를는와]/,form=>particle(value,form));
  },parts[0]);
}
const pieceObject=({piece})=>names[piece]+(piece==='n'?'를':'을');

export { ko, pieceObject };

export function withCounterCapture(route,p,c){
  // Never stop with a loss of material if our next move takes back
  // material. Include captures on a different square as well.
  const path=route.independent?c:p;
  const end=route.afterMoveEnd;
  if(end%2===1 && path[end]?.captured && path[end+1]?.captured && !path[end+1].promotion){
    const next=path[end+1], exchange=takes(path[end],next);
    const actor=pieceObject({piece:next.captured});
    route.reason+=ko` ${path[end].san} 직후에는 ${next.san}로 ${next.to} ${actor} ${exchange?'되잡습니다':'잡아 반격합니다'}.`;
    route.afterMoveEnd=end+1;
  }
  return route;
}
