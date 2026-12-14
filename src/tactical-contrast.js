import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';
import { attacks, check, decision, developed, moveText, names, passed, prefix, quiet, same, takes, target } from './line-comparison.js';

const covers=(fen,from,to,color)=>new Chess(fen).attackers(to,color).includes(from);
const recapturable=m=>new Chess(m.after).moves({verbose:true}).some(n=>takes(m,n));
const castle=m=>m?.san.startsWith('O-O');
const miss=(kind,reason,resp,alt,independent)=>decision(kind,'miss',reason,resp,alt,independent);
const mistake=(kind,reason,resp,alt,independent)=>decision(kind,'mistake',reason,resp,alt,independent);
const minor=(kind,reason,resp,alt,independent)=>decision(kind,'inaccuracy',reason,resp,alt,independent);
const blunder=(kind,reason,resp,alt,independent)=>decision(kind,'blunder',reason,resp,alt,independent);

// A loss after an opponent's error can be a new threat or a missed
// opportunity. Compare the actual reply with the resource available one
// move earlier. A missing or incomplete second search proves neither.
export function tacticalContrast(p,b,c,{key,top,actual,child,previous,expected}){
  if(!p[0] || !previous || previous.after!==p[0]?.before || previous.color===p[0].color
    || !p[2] || !b[2] || !c[2] || same(p[0],b[0]) || !same(p[0],c[0])
    || ![top,actual,child].every(Number.isFinite) || Math.max(actual,child)>=top)return null;
  const low=Math.min(actual,child),high=Math.max(actual,child);
  const ctx={key,top,actual,child,low,high,previous,expected};
  const immediate=immediateResource(p,b,c,ctx);
  if(immediate)return immediate;
  if(key==='miss')return newLiability(p,b,c,ctx) || retainedChance(p,b,c,ctx);
  if(expected && top-high>=30 && (same(expected,b[0]) || (check(previous) && expected.from===b[0].from && expected.piece==='q') || (previous.piece==='n' && same(expected,p[0]) && previous.to===p[1].from))){
    const resource=missedTactic(p,b,c,ctx);
    if(resource)return resource;
  }
  return tacticalCost(p,b,c,ctx);
}


// A change to the opponent's annotation must not hide a concrete
// opportunity still on the board. Check the gain and the reply directly.
function immediateResource(p,b,c,{previous,expected,top,high}){
  const [m,r,f,u]=p,[alt,a,s]=b;
  if(top-high<30 || !same(r,c[1]))return null;
  if(check(m) && m.piece==='p' && check(alt) && alt.piece==='q' && a.piece==='k'
    && s.from===alt.to && s.captured==='p' && !recapturable(s)
    && previous.captured && (same(expected,m)||same(expected,alt)) && r.piece==='k'
    && b[8]?.from===s.to && b[8].captured==='r' && attacks(s,b[8].to)
    && !b.slice(3,8).some(n=>n.from===s.to||n.from===b[8].to||n.to===b[8].to)){
    return miss('check-then-attack-rook',
      `${alt.san} ${a.san} ${s.san}로 폰을 잡으며 ${b[8].to} 룩을 노릴 기회였습니다. 이 수순에서는 ${b[8].san}로 룩까지 잡습니다. ${m.san}에는 왕이 ${r.san}로 피합니다.`,1,9);
  }
  if(m.piece==='b' && developed(m) && r.piece==='p' && quiet(r) && attacks(r,m.to)
    && alt.piece==='p' && alt.captured==='p' && alt.to===r.from && takes(alt,a)
    && s.piece==='q' && s.captured==='p' && !recapturable(s) && expected?.captured==='p' && expected.to===s.to
    && f.from===m.to && u?.from===r.to && u.captured==='n' && attacks(r,u.to)
    && c[3]?.from===r.to && takes(m,c[3]) && top>=-100 && high<-200){
    return miss('win-pawn-remove-fork',
      `${moveText(b,3)} 순으로 ${s.to} 폰을 따내면서 포크를 걸 ${r.from} 폰도 없앨 수 있었습니다. ${m.san} 뒤에는 ${r.san}로 비숍과 나이트가 함께 공격받고 ${f.san}에 ${u.san}로 나이트가 잡힙니다.`,3,3);
  }
  if(quiet(m) && m.piece==='p' && check(alt) && alt.piece==='b' && alt.captured==='b'
    && alt.to===previous.to && takes(alt,a) && same(expected,alt) && developed(s) && s.piece==='n'
    && r.piece==='p' && quiet(r) && f.from===alt.from && attacks(r,f.from) && attacks(m,f.from)
    && prefix(p,c,4) && u.piece==='p' && quiet(u) && attacks(u,f.to) && p[4]?.from===f.to
    && c[4]?.from===m.to && takes(u,c[4]) && takes(c[4],c[5]) && c[6]?.from===f.to && high<-150){
    return mistake('bishop-chased-twice',
      `${m.san}로 비숍을 지켜도 ${moveText(p.slice(1),4)} 순으로 폰 두 개가 전진하는 동안 비숍이 두 번 물러납니다. ${alt.san} ${a.san}로 교환하면 ${s.san}로 ${names[s.piece]}를 전개할 수 있습니다.`,4,3);
  }
  return null;
}

// Require a real target in the alternative. An evaluation swing on its
// own doesn't establish a fork, pin, passed pawn or gain of material.
function missedTactic(p,b,c,{previous,low,high,top}){
  const [m,r,f,u,v]=p,[alt,a,s,t,h]=b;
  if(alt.piece==='r' && check(alt) && quiet(m) && passed(previous) && passed(r)
    && r.from===previous.to && same(r,c[1]) && a.piece==='k' && s.from===alt.to
    && s.to===previous.to && s.captured==='p' && covers(a.after,alt.to,s.to,m.color) && !recapturable(s)){
    return miss('rook-fork-of-passer',
      `${alt.san}로 먼저 체크할 기회였습니다. 왕이 ${a.san}로 피하면 룩의 길이 열려 ${s.san}로 폰을 잡습니다. ${m.san} 뒤에는 ${r.san}로 그 폰이 한 칸 더 갑니다.`,1,3);
  }
  if(previous.piece==='p' && alt.captured==='p' && alt.to===previous.to && alt.piece==='p' && takes(alt,a)
    && takes(a,s) && passed(s) && t?.to!==s.to && r.from===previous.to && r.captured==='p'
    && prefix(p,c,3) && takes(r,f) && !passed(f) && top>100 && high<50){
    return miss('create-passer-by-exchanging',
      `${moveText(b,3)} 순으로 교환하면 ${s.to}에 통과폰이 생깁니다. ${m.san} 뒤 ${r.san} ${f.san}로 되잡으면 ${f.to} 폰은 통과폰이 되지 않습니다.`,2,3);
  }
  if(alt.piece==='p' && quiet(alt) && check(a) && s.piece==='k' && t?.captured==='p' && t.piece==='b'
    && takes(alt,t) && takes(t,h) && h.piece==='p' && attacks(alt,t.from)
    && quiet(m) && quiet(r) && r.piece==='p' && same(r,c[1]) && r.from[0]===alt.to[0]
    && covers(r.after,t.from,r.from,r.color)){
    return miss('chase-bishop-before-escape',
      `${alt.san}로 비숍을 먼저 공격할 기회였습니다. ${moveText(b.slice(1),4)} 순으로 폰을 내주고 비숍을 잡습니다. ${m.san} 뒤에는 ${r.san}로 비숍이 빠질 ${r.from} 칸이 열립니다.`,1,5);
  }
  if(alt.captured==='p' && !check(alt) && !recapturable(alt) && m.from!==alt.from && !check(m)
    && prefix(p,c,2) && Math.abs(top)<200 && low>-100){
    if(alt.piece==='r' && r.piece==='r' && same(f,alt) && u?.captured==='p' && u.from===r.to && !recapturable(u)){
      return miss('take-pawn-before-rook-activation',
        `${alt.san}로 ${target(alt)} 먼저 잡을 수 있었습니다. ${m.san} 뒤 ${moveText(p.slice(1),3)} 순으로 같은 폰을 잡으면 상대 룩도 ${target(u)} 잡습니다.`,3,1);
    }
    if(alt.piece==='q' && castle(r) && a.piece==='r' && m.captured==='p'
      && covers(r.after,r.san.startsWith('O-O-O')?(r.color==='w'?'c1':'c8'):(r.color==='w'?'g1':'g8'),alt.to,r.color)){
      return miss('collect-before-king-defends',
        `${alt.san}로 ${target(alt)} 잡아도 바로 되잡히지 않습니다. ${m.san}에 ${r.san}로 캐슬링하면 왕이 ${alt.to} 폰을 지킵니다.`,1,1);
    }
  }
  if(previous.piece==='n' && alt.to===previous.to && alt.captured==='n' && takes(alt,a) && a.piece==='q'
    && s.piece==='r' && attacks(s,a.to) && quiet(s) && top>=300 && high<100 && prefix(p,c,4)
    && r.captured==='n' && f.captured==='q' && takes(r,f) && u.captured==='q'){
    const board=new Chess(s.after),king=board.board().flat().find(q=>q?.color===a.color && q.type==='k');
    board.remove(a.to);
    if(king && board.attackers(king.square,s.color).includes(s.to)){
      return miss('capture-knight-pin-queen',
        `${moveText(b,3)} 순으로 나이트를 잡고 룩으로 퀸을 핀에 걸 기회였습니다. ${m.san} 뒤에는 ${moveText(p.slice(1),3)} 순으로 양쪽 퀸이 모두 사라집니다.`,3,3);
    }
  }
  if(alt.piece==='r' && quiet(alt) && a.piece==='k' && s.from===alt.to && quiet(s)
    && m.piece==='p' && r.piece==='r' && same(r,c[1]) && r.to[0]===alt.to[0] && Math.abs(top)<=50 && high<=-250){
    const targets=new Chess(s.after).board().flat().filter(x=>x?.type==='p' && x.color===r.color && attacks(s,x.square));
    if(targets.length>=2)return miss('rook-fork-before-file-loss',
      `${alt.san}로 열린 ${alt.to[0]}파일(오픈 파일)을 먼저 차지하면 ${a.san}에 ${s.san}로 ${targets.map(x=>x.square).join('·')} 폰을 동시에 공격할 수 있습니다. ${m.san} 뒤에는 ${r.san}로 상대 룩이 먼저 들어옵니다.`,1,3);
  }
  return missedDevelopment(p,b,c,{previous,low,high,top});
}

// Opening opportunities are often about the order of development: gain
// time on the queen, prevent a pawn capture or pin the recapturing piece.
function missedDevelopment(p,b,c,{previous,low,high,top}){
  if(low < -300 || top>250)return null;
  const [m,r,f,u]=p,[alt,a,s,t,h]=b;
  if(previous.piece==='p' && quiet(previous) && alt.piece==='p' && quiet(alt)
    && 'de'.includes(alt.to[0]) && Math.abs(Number(alt.from[1])-Number(alt.to[1]))===2
    && 'cf'.includes(previous.to[0]) && Math.abs(previous.to.charCodeAt(0)-alt.to.charCodeAt(0))===1 && top>0
    && ['4','5'].includes(alt.to[1]) && a.piece==='p' && quiet(a) && f.piece==='p' && same(r,c[1])){
    const bishop=new Chess(alt.after).board().flat().find(x=>x?.type==='b'&&x.color===m.color&&covers(alt.after,x.square,alt.from,x.color));
    if(bishop && m.captured==='p' && takes(m,r) && r.from===previous.to && same(m,s) && same(alt,f) && check(h) && h.captured==='q' && takes(h,b[5])){
      return miss('center-before-giving-recapture',
        `${alt.san}로 ${bishop.square} 비숍의 길을 열고 ${moveText(b.slice(1),5)} 순으로 체크하며 퀸을 교환할 수 있었습니다. 먼저 ${m.san}로 잡으면 ${r.san}로 상대 폰이 중앙에 들어옵니다.`,1,6);
    }
    if(bishop && m.piece==='p' && quiet(m) && m.to[0]===previous.to[0] && r.piece==='p' && attacks(alt,r.to)
      && same(f,s) && quiet(s) && 'de'.includes(s.to[0]) && top>0 && high<0){
      return miss('claim-center-after-wing-pawn',
        `${alt.san}로 ${r.to} 칸을 잡고 ${bishop.square} 비숍의 길도 열 기회였습니다. ${a.san}에 ${s.san}로 중앙에 폰을 나란히 세울 수 있습니다. ${m.san} 뒤에는 상대가 ${r.san}로 먼저 중앙을 차지합니다.`,1,3);
    }
  }
  if(alt.piece==='n' && developed(alt) && m.captured==='p' && r.piece==='n' && r.captured==='p'
    && previous.to===r.from && same(r,c[1]) && attacks(alt,r.to) && castle(s) && same(h,m)){
    return miss('secure-center-before-exchange',
      `${alt.san}로 ${r.to} 폰을 지키며 나이트를 전개할 수 있었습니다. ${moveText(b.slice(1),4)} 순으로 캐슬링한 뒤에 잡아도 됩니다. 먼저 ${m.san}로 잡으면 ${r.san}로 중앙 폰을 내줍니다.`,1,5);
  }
  if(previous.piece==='q' && alt.piece==='n' && quiet(alt) && alt.from[1]!==alt.to[1]
    && attacks(alt,previous.to) && a.from===previous.to && covers(m.before,previous.to,alt.from,previous.color)
    && m.piece==='q' && quiet(m) && attacks(m,alt.from) && same(r,c[1]) && same(alt,c[2])){
    return miss('counterattack-the-queen',
      `${alt.san}로 공격받은 나이트를 피하면서 ${previous.to} 퀸을 공격할 수 있었습니다. ${m.san}로 나이트를 지키면 상대는 ${r.san}로 기물을 하나 더 전개한 뒤 ${alt.san}에 대응할 수 있습니다.`,2,2,true);
  }
  if(alt.piece==='n' && developed(alt) && developed(m) && m.piece==='b'
    && previous.piece==='q' && r.piece==='n' && r.from===a.from && same(r,a) && attacks(r,f.from)
    && f.captured==='q' && f.to===previous.to && takes(f,u) && same(r,c[1]) && prefix(p,c,4)
    && s.from===f.from && s.piece==='q' && quiet(s) && same(alt,p[4])){
    return miss('develop-before-trading-queens',
      `${alt.san}로 나이트를 먼저 전개하면 ${a.san}에 ${s.san}로 퀸을 피할 수 있습니다. ${m.san} 뒤 ${moveText(p.slice(1),4)} 순으로 두면 퀸을 교환하면서 상대 나이트도 전개됩니다.`,4,3);
  }
  if(alt.piece==='b' && developed(alt) && previous.piece==='q' && attacks(alt,previous.to)
    && m.piece==='q' && check(m) && a.from===previous.to && castle(s)
    && r.from===previous.to && f.from===m.to && quiet(f) && c[1].from===r.from && c[2].from===m.to){
    return miss('develop-with-tempo-instead-of-check',
      `${alt.san}로 비숍을 전개하며 ${previous.to} 퀸을 공격하면 ${a.san} 뒤 ${s.san}로 캐슬링할 수 있습니다. ${m.san}에는 ${r.san}로 체크를 막아 ${f.san}처럼 퀸을 다시 움직이게 됩니다.`,2,3);
  }
  if(alt.piece==='q' && check(previous) && quiet(alt) && m.piece==='b' && attacks(alt,previous.to)
    && a.from===previous.to && r.piece==='n' && attacks(r,f.from) && f.from===alt.from && prefix(p,c,3)){
    return miss('offer-queen-trade-in-check',
      `${alt.san}로 체크를 막으며 퀸 교환을 제안하면 ${a.san} 뒤에 ${s.san}로 이어갈 수 있습니다. ${m.san}에는 ${r.san}로 퀸이 공격받아 ${f.san}처럼 피해야 합니다.`,2,3);
  }
  if(castle(alt) && m.piece==='p' && m.captured==='p' && same(r,a) && r.piece==='r' && attacks(r,f.from)
    && f.piece==='q' && f.from===s.from && check(s) && !check(f) && u?.captured==='p'
    && prefix(p,c,4) && covers(alt.after,alt.to,u.to,m.color) && !covers(m.after,alt.from,u.to,m.color)){
    return miss('castle-and-countercheck',
      `${alt.san}로 캐슬링하면 왕이 ${u.to} 폰을 지킵니다. ${a.san}로 퀸을 공격해도 ${s.san}로 체크를 걸 수 있습니다. ${m.san} 뒤에는 ${moveText(p.slice(1),3)} 순으로 폰이 잡힙니다.`,3,3);
  }
  if(alt.piece==='b' && developed(alt) && quiet(alt) && m.piece==='p' && quiet(m) && same(m,s)
    && previous.piece==='q' && r.piece==='b' && t?.piece==='q' && new Chess(r.after).board().flat().some(x=>x?.color===m.color && x.type==='q' && attacks(r,x.square))
    && t.color!==m.color && same(r,c[1]) && a.piece==='b'){
    const board=new Chess(alt.after);
    const pinned=board.board().flat().find(x=>x?.color===r.color && x.type==='n' && attacks(alt,x.square));
    if(pinned){
      board.remove(pinned.square);
      if(board.inCheck())return miss('pin-before-pawn-break',
        `${alt.san}로 ${pinned.square} 나이트를 왕 앞에 핀으로 묶어 두고 ${a.san} 뒤 ${s.san}로 중앙을 열 기회였습니다. 바로 ${m.san}를 두면 ${r.san}로 퀸부터 공격받습니다.`,1,3);
    }
  }
  if(alt.piece==='q' && quiet(alt) && m.piece==='p' && quiet(m) && r.from===previous.to
    && previous.piece==='p' && takes(m,r) && same(r,c[1]) && a.piece==='p' && attacks(alt,a.from)
    && f.piece==='q' && f.from===alt.from && same(f,c[2]) && h?.captured==='p' && h.to===previous.to){
    return miss('pressure-flank-before-center',
      `${alt.san}로 ${a.from} 폰을 공격해 ${a.san}로 밀게 한 뒤 ${moveText(b.slice(2),3)} 순으로 중앙 폰을 잡을 수 있었습니다. ${m.san}에는 ${r.san}로 오히려 내 폰이 먼저 잡힙니다.`,1,5);
  }
  if(alt.piece==='p' && quiet(alt) && developed(m) && previous.piece==='n' && a.piece==='p'
    && same(r,a) && quiet(s) && s.piece==='p' && attacks(alt,s.from) && attacks(s,previous.to)
    && t?.from===previous.to && f.piece==='p' && attacks(f,s.from) && covers(previous.after,previous.to,s.from,previous.color)){
    return miss('defend-and-drive-back-knight',
      `${alt.san}로 공격받은 ${s.from} 폰을 지키면 ${a.san}에 ${s.san}로 나이트를 몰아낼 수 있습니다. ${m.san} 뒤에는 ${r.san}로 그 폰이 한 번 더 공격받습니다.`,1,4);
  }
  return null;
}

// Prioritize a new, concrete liability over a generic missed opportunity.
// The played line and an independent reply can show two different ways
// to exploit the same target. Play the one used in the explanation.
function newLiability(p,b,c,{previous,low,high,top}){
  const [m,r,f,u,v,w,g,z]=p,[alt,a,s,t,h]=b;
  if(high<=-200 && top-high>=200){
    if(quiet(m) && quiet(r) && r.piece==='p' && alt.captured && alt.piece==='n'){
      const fork=new Chess(r.after).board().flat().filter(x=>x?.color===m.color && x.type!=='p' && attacks(r,x.square));
      const queen=fork.find(x=>x.type==='q'),minor=fork.find(x=>x.type==='b'||x.type==='n');
      if(queen && minor && (takes(r,f) && takes(f,u) && takes(u,v) || same(r,c[1]) && c[3]?.captured==='q' && c[3].from===r.to)){
        const reply=c[3]?.captured==='q' && c[3].from===r.to && same(r,c[1]);
        return blunder('allow-pawn-fork-on-queen',
          `${m.san}에는 ${r.san}로 ${queen.square} 퀸과 ${minor.square} ${names[minor.type]}${minor.type==='n'?'가':'이'} 동시에 공격받는 포크에 걸립니다. `+
          (reply?`${c[2].san}에 ${c[3].san}로 퀸이 잡힙니다.`:`${f.san}로 폰을 없애도 ${u.san} ${v.san}로 폰과 나이트를 바꾸게 됩니다.`)+
          ` 먼저 ${alt.san}로 ${target(alt)} 잡을 기회였습니다.`,reply?3:4,1,!!reply);
      }
    }
    if(m.piece==='q' && quiet(m) && prefix(p,c,8) && check(r) && check(u)
      && check(w) && w.piece==='p' && takes(m,z) && z.piece==='q' && check(z)
      && takes(z,p[8]) && p[9]?.captured==='r' && p[9].from===r.to && alt.from===m.from && check(s) && h?.captured==='p' && h.to===w.from){
      return blunder('checks-pick-up-queen',
        `${m.san} 뒤 ${moveText(p.slice(1),7)} 순으로 체크가 이어집니다. ${p[8].san}로 퀸을 되잡아도 ${p[9].san}로 룩까지 잃습니다. ${moveText(b,5)}처럼 체크를 걸어 ${w.from} 폰을 없앨 수 있었습니다.`,9,5);
    }
    if(m.piece==='n' && quiet(m) && r.piece==='q' && attacks(m,r.from) && same(r,c[1])
      && alt.piece==='r' && attacks(alt,r.from) && previous.to===r.from && c[5]?.captured==='r'
      && c[5].to===alt.from && attacks(r,alt.from)){
      return blunder('chase-queen-leaves-rook',
        `${m.san}로 퀸을 공격해도 ${r.san}로 피하면 오히려 ${alt.from} 룩이 위험합니다. ${moveText(c.slice(2),4)} 순으로 룩을 잃습니다. ${alt.san}로 룩을 빼면서 퀸을 공격할 수 있었습니다.`,5,1,true);
    }
    if(m.piece==='b' && quiet(m) && r.captured==='r' && ['b','n'].includes(r.piece) && takes(r,f) && f.piece==='r' && prefix(p,c,3)
      && alt.from===m.from && alt.captured==='r' && same(r,a) && !takes(alt,a)){
      return blunder('lose-exchange-without-countercapture',
        `${m.san}에는 ${r.san} ${f.san} 순으로 룩을 내주고 ${names[r.piece]}만 되잡습니다. 먼저 ${alt.san}로 상대 룩을 잡으면 ${a.san}로 내 룩이 잡혀도 룩을 하나씩 교환합니다.`,2,2);
    }
    if(m.captured==='p' && r.piece==='r' && takes(r,f) && f.piece==='q' && takes(f,u)
      && alt.captured==='n' && alt.piece==='q' && takes(alt,a) && s.captured==='q'
      && c[1].to===m.to && takes(m,c[1]) && high<=-400 && Math.abs(top)<=100){
      return blunder('queen-for-rook-instead-of-exchange',
        `${m.san} 뒤에는 ${moveText(p.slice(1),3)} 순으로 퀸을 룩과 바꾸게 됩니다. ${moveText(b,3)}처럼 나이트를 먼저 잡으면 내 퀸을 내줘도 상대 퀸까지 잡을 수 있습니다.`,3,3);
    }
    if(alt.flags?.includes('e')){
      if(check(alt) && takes(alt,a) && quiet(m) && m.piece==='r' && c[1].captured==='p'
        && c[1].from===previous.to && previous.to[0]===alt.to[0] && Math.abs(top)<=100){
        return blunder('pass-up-en-passant-check',
          `${previous.san} 직후에만 ${alt.san}로 앙파상 체크를 걸 수 있었습니다. ${a.san}로 되잡혀도 상대 왕이 ${a.to} 칸으로 나옵니다. ${m.san} 뒤에는 ${c[1].san}로 그 폰이 오히려 내 폰을 잡습니다.`,1,2,true);
      }
    }
    if(m.piece==='q' && quiet(m) && alt.from===m.from && check(alt) && a.piece==='n'
      && r.piece==='n' && r.captured==='p' && same(r,c[1]) && a.from===r.from
      && same(s,f) && u?.piece==='q' && quiet(u) && prefix(p,c,4) && low<-300){
      return blunder('check-to-divert-knight',
        `${m.san}에는 ${r.san}로 폰을 잃고 ${f.san} 뒤 ${u.san}로 퀸까지 들어옵니다. ${alt.san}로 체크해 ${a.san}로 나이트를 끌어낸 뒤 ${s.san}로 잡을 수 있었습니다.`,3,3);
    }
  }
  return tacticalSwing(p,b,c,{previous,low,high,top});
}

function tacticalSwing(p,b,c,{previous,low,high,top}){
  const [m,r,f,u,v,w,g,z]=p,[alt,a,s,t,h]=b;
  if(m.captured==='r' && m.piece==='n' && alt.captured==='p' && c[1].piece==='q' && check(c[1])
    && low<-500 && queenTakesBothRooks(c,m.color) && r.piece==='p' && check(r) && r.from===alt.to){
    return blunder('countercheck-hits-two-rooks',
      `${m.san}로 룩을 잡아도 ${moveText(c.slice(1),3)} 순으로 퀸이 들어옵니다. ${moveText(c.slice(4),8)} 순으로 두 룩이 모두 잡힙니다. ${alt.san}로 체크를 위협하는 폰부터 잡을 수 있었습니다.`,11,1,true);
  }
  if(m.captured==='p' && alt.piece==='b' && castle(r) && same(r,a) && same(r,c[1]) && same(c[2],alt)
    && same(m,b[6]) && h?.captured==='r' && takes(h,b[5]) && low<-300){
    return mistake('capture-before-rook-trade',
      `${m.san}로 폰부터 잡으면 ${r.san}로 상대가 캐슬링합니다. ${moveText(b,7)} 순으로 비숍을 먼저 옮기면 룩을 교환한 뒤에도 그 폰을 잡을 수 있습니다.`,1,7);
  }
  if(m.captured && castle(alt) && same(r,c[1]) && check(r) && r.piece==='q' && f.piece==='k'
    && check(u) && u.from===r.to && c[2].piece==='k' && top>200 && high<=50){
    return mistake('capture-allows-queen-checks',
      `${m.san}로 ${target(m)} 잡아도 ${moveText(p.slice(1),3)} 순으로 체크가 이어집니다. 왕을 움직이면 캐슬링 권리도 잃습니다. ${alt.san}로 왕을 먼저 피할 수 있었습니다.`,3,1);
  }
  if(r.captured==='p' && r.piece==='p' && takes(r,f) && f.piece==='q' && u?.piece==='b' && attacks(u,f.to)
    && prefix(p,c,4) && c[5]?.captured==='q' && c[5].from===u.to && c[5].to===f.to
    && alt.captured==='p' && alt.to===r.from && low<-400){
    return mistake('recapture-exposes-queen',
      `${m.san}에는 ${moveText(c.slice(1),3)} 순으로 비숍이 퀸을 공격합니다. ${c[4].san}에는 ${c[5].san}로 퀸이 잡힙니다. 먼저 ${alt.san}로 그 폰을 없앨 수 있었습니다.`,5,1,true);
  }
  if(quiet(m) && m.piece==='b' && r.piece==='b' && attacks(m,r.to) && low>=100 && top>300
    && f.piece==='p' && takes(f,u) && takes(r,v) && takes(v,w) && same(alt,g) && prefix(p,c,6)
    && s.captured==='p' && s.from===alt.to){
    return mistake('trade-away-advanced-pawn',
      `${moveText(p,6)} 순으로 비숍은 교환되지만 ${f.from} 폰을 내줍니다. ${moveText(b,3)} 순으로 두면 ${target(s)} 잡으며 우세를 키울 수 있었습니다.`,5,3);
  }
  if(check(previous) && m.piece==='k' && quiet(m) && quiet(alt) && alt.piece==='k'
    && check(r) && check(a) && f.piece==='k' && prefix(p,c,4)){
    if(u?.piece==='n' && w?.captured==='b' && w.from===u.to && low>=100 && top>300){
      return mistake('check-prepares-knight-pickup',
        `${m.san} 뒤 ${moveText(p.slice(1),5)} 순으로 두면 나이트가 ${target(w)} 잡습니다. ${moveText(b,3)} 순으로 왕을 피하는 편이 우세를 더 잘 지킵니다.`,5,3);
    }
  }
  if(m.piece==='n' && quiet(m) && r.captured==='q' && takes(r,f) && f.piece==='p'
    && alt.piece==='b' && quiet(alt) && s.from===alt.to && s.captured==='r' && takes(s,t)
    && Math.abs(low)<100 && top>350 && prefix(p,c,3)){
    return mistake('queen-trade-instead-of-exchange-gain',
      `${m.san} 뒤 ${r.san} ${f.san} 순으로 퀸을 교환하면 우세가 사라집니다. ${moveText(b,4)} 순으로 두면 비숍을 내주고 룩을 잡을 수 있었습니다.`,2,4);
  }
  if(quiet(m) && m.piece==='p' && f.piece==='p' && u?.piece==='b' && check(u) && u.from===r.to
    && prefix(p,c,4) && alt.piece==='r' && attacks(alt,s.to) && s.from===alt.to && s.captured==='n'
    && low<0 && top>100){
    return mistake('countercheck-before-taking-knight',
      `${m.san}에는 ${moveText(p.slice(1),3)} 순으로 상대 비숍이 체크합니다. ${alt.san}로 나이트를 공격하면 ${a.san} 뒤 ${s.san}로 잡을 수 있었습니다.`,3,3);
  }
  return pawnAndFile(p,b,c,{previous,low,high,top});
}
function queenTakesBothRooks(c,color){
  return c[3]?.piece==='q' && c[3].captured==='p' && c[3].from===c[1].to
    && c[9]?.captured==='r' && c[9].from===c[3].to && c[9].color!==color && c[9].piece==='q'
    && c[11]?.captured==='r' && c[11].from===c[9].to;
}
function pawnAndFile(p,b,c,{previous,low,high,top}){
  const [m,r,f,u,v,w,g]=p,[alt,a,s,t,h]=b;
  if(m.captured==='p' && castle(r) && same(r,c[1]) && alt.piece==='r' && attacks(alt,a.from) && a.piece==='q'
    && same(h,m) && s.captured==='p' && covers(r.after,r.to,s.to,r.color) && low<0 && top>100){
    return mistake('castle-closes-pawn-window',
      `${m.san} 뒤 ${r.san}로 캐슬링하면 왕이 ${s.to} 폰을 지킵니다. 먼저 ${alt.san}로 퀸을 공격하면 ${moveText(b.slice(1),4)} 순으로 그 폰과 ${m.to} 폰을 모두 잡을 수 있었습니다.`,1,5);
  }
  if(m.piece==='k' && quiet(m) && top>100 && low===0 && high===0 && r.captured==='p' && r.piece==='r'
    && same(alt,f) && same(a,u) && same(s,v) && !recapturable(r)){
    const rook=new Chess(s.after).board().flat().find(q=>q?.type==='r' && q.color===r.color && attacks(s,q.square));
    if(!rook)return null;
    return mistake('lost-pawn-before-same-plan',
      `${m.san}에 ${r.san}로 폰을 내주면 ${moveText(p.slice(2),3)} 순으로 둬도 평가가 대등해집니다. ${moveText(b,3)} 순으로 두면 ${r.to} 폰을 내주지 않고 ${rook.square} 룩을 공격할 수 있습니다.`,4,3);
  }
  if(developed(m) && developed(alt) && alt.piece==='n' && r.captured==='p' && attacks(alt,r.to) && !attacks(m,r.to)
    && u?.captured==='p' && c[1].to===u.to && c[3]?.to===r.to && c[3].captured==='p' && c[1].captured==='p'
    && 'de'.includes(u.to[0]) && 'de'.includes(r.to[0]) && low<0){
    return mistake('leave-central-pawn-unprotected',
      `${m.san} 뒤 ${moveText(c.slice(1),3)} 순으로 ${r.to} 폰까지 내줍니다. ${alt.san}로 나이트를 먼저 전개하면 ${r.to} 폰을 지킬 수 있었습니다.`,3,1,true);
  }
  if(check(previous) && quiet(m) && m.piece==='k' && alt.piece==='k' && check(r) && f.piece==='p'
    && prefix(p,c,3) && r.piece==='b' && c[5]?.captured==='p' && takes(f,c[5]) && !check(a) && high<-300){
    return mistake('block-check-with-vulnerable-pawn',
      `${m.san}에는 ${r.san}로 다시 체크를 받습니다. ${moveText(c.slice(2),4)} 순으로 체크를 막은 폰이 잡힙니다. ${alt.san}로 피하면 ${a.san}에는 체크가 없어 ${s.san}로 대응할 수 있습니다.`,5,2,true);
  }
  if(m.piece==='p' && quiet(m) && r.piece==='r' && check(r) && f.piece==='k' && takes(m,u)
    && takes(u,v) && takes(v,w) && prefix(p,c,6) && check(alt) && h?.captured==='p' && top>300 && low>0){
    return mistake('check-before-rook-exchange',
      `${m.san}에 ${r.san}로 체크를 받으면 ${moveText(p.slice(2),4)} 순으로 룩을 교환하며 폰을 잃습니다. ${moveText(b,5)}처럼 먼저 체크하면 오히려 ${target(h)} 잡을 수 있었습니다.`,5,5);
  }
  if(m.piece==='p' && quiet(m) && passed(m) && takes(m,r) && check(r) && takes(r,f)
    && u?.captured==='r' && u.piece==='k' && prefix(p,c,4) && check(alt) && check(s) && check(h) && top===0){
    return mistake('trade-passer-instead-of-checks',
      `${m.san} 뒤 ${moveText(p.slice(1),3)} 순으로 룩을 하나씩 교환하면서 통과폰까지 잃습니다. ${moveText(b,5)}처럼 체크를 이어가면 균형을 지킬 수 있었습니다.`,3,5);
  }
  if(quiet(m) && m.piece==='k' && f.from===m.to && f.to===m.from && same(r,c[1]) && w?.captured==='p'
    && w.piece==='r' && w.to===c[5]?.to && alt.captured==='p' && check(alt) && h?.promotion && top>400 && high<100){
    return mistake('king-detour-loses-passer',
      `${m.san} 뒤 ${moveText(p.slice(1),5)} 순으로 왕이 돌아오는 사이 ${w.to} 폰이 잡힙니다. ${moveText(b,5)}처럼 먼저 체크하면 승격할 기회였습니다.`,5,5);
  }
  if(check(previous) && previous.piece==='q' && m.piece==='k' && alt.piece==='k'
    && check(u) && u.piece==='q' && v?.to===m.from && alt.to===c[4]?.to && same(a,c[5]) && high<0 && low<-350){
    return mistake('king-returns-under-check',
      `${m.san} 뒤 ${moveText(p.slice(1),4)} 순으로 체크를 받으면 왕이 출발점으로 되돌아갑니다. ${moveText(b,3)}처럼 피하는 쪽을 엔진은 더 높게 평가합니다.`,4,3);
  }
  if(check(m) && m.piece==='q' && quiet(alt) && alt.from===m.from && r.piece==='k' && same(r,c[1])
    && f.from===m.to && same(v,s) && same(s,c[2]) && s.piece==='r' && top>100 && high<0
    && a.piece==='b' && attacks(alt,a.from) && u.piece==='r'){
    return mistake('check-costs-queen-tempo',
      `${m.san}로 체크해도 ${r.san}로 피하면 ${f.san}처럼 퀸을 한 번 더 움직이게 됩니다. 그 사이 상대는 ${u.san}로 룩을 전개합니다. ${alt.san}로 ${a.from} 비숍을 공격하면 ${a.san}에 바로 ${s.san}를 둘 수 있습니다.`,4,3);
  }
  if(m.piece==='p' && quiet(m) && alt.piece==='r' && quiet(alt) && same(r,a) && same(f,s) && same(u,t)
    && prefix(p,c,4) && t.captured==='p' && h?.piece==='q' && quiet(h) && v?.piece==='k' && h.to[1]===(m.color==='w'?'7':'2') && high<0){
    return mistake('same-pawn-loss-different-counterplay',
      `${m.san} 뒤 ${moveText(p.slice(1),4)} 순으로 폰을 내주고 왕을 옮깁니다. ${moveText(b,5)}처럼 룩을 먼저 옮기면 같은 교환 뒤 ${h.san}로 퀸이 상대 진영에 들어갑니다.`,4,5);
  }
  return null;
}

function retainedChance(p,b,c,{previous,low,high,top}){
  const [m,r,f,u,v,w,g]=p,[alt,a,s,t,h]=b;
  if(low>=0 && top-high<=150 && alt.piece==='p' && quiet(alt)){
    if(developed(m) && check(previous) && previous.piece==='b' && m.piece==='b'
      && takes(m,r) && takes(r,f) && f.piece==='q' && prefix(p,c,3)
      && attacks(alt,previous.to) && a.from===previous.to && quiet(a) && s.piece==='p' && attacks(alt,s.to)){
      return minor('block-check-and-chase',
        `${m.san}로 체크를 막아도 ${r.san} ${f.san}로 비숍을 교환합니다. ${alt.san}로 막으면 비숍까지 공격해 ${a.san} 뒤 ${s.san}로 중앙에 폰을 세울 수 있었습니다.`,2,3);
    }
    if(m.captured==='p' && takes(m,r) && takes(r,f) && f.piece==='n' && takes(f,u)
      && r.piece==='n' && u.captured==='n' && same(v,alt) && prefix(p,c,5) && a.piece==='p'
      && attacks(alt,a.from) && h?.captured==='p' && h.to===a.to && h.from===s.to && s.piece==='r'){
      return minor('rook-chase-before-liquidation',
        `${moveText(p,5)} 순으로 나이트를 교환한 뒤에야 ${a.from} 폰을 공격합니다. 먼저 ${alt.san}로 공격하면 ${moveText(b.slice(1),4)} 순으로 룩이 그 폰을 잡을 수 있습니다.`,4,5);
    }
    if(check(m) && m.piece==='b' && r.piece==='p' && f.captured==='r' && v?.captured && prefix(p,c,5)
      && s.captured==='q' && s.from===alt.to && attacks(alt,s.to) && a.captured && a.to===f.from){
      return minor('rook-instead-of-queen',
        `${m.san}에 ${r.san}로 막으면 ${f.san}로 룩은 잡습니다. 하지만 ${alt.san}로 퀸을 공격하면 ${a.san}에 ${s.san}로 더 큰 이득을 볼 기회였습니다.`,2,3);
    }
  }
  if(low>0 && top-high<=125 && m.piece==='p' && quiet(m) && developed(alt)
    && same(r,a) && same(f,alt) && prefix(p,c,4) && same(u,t) && castle(v)
    && s.piece==='n' && developed(s) && h?.piece==='n' && h.to===m.to){
    return minor('development-order-blocks-knight',
      `${m.san}로 나이트가 나올 ${m.to} 칸을 막았습니다. ${r.san}에 ${f.san}로 전개는 가능하지만, ${moveText(b,5)} 순으로 두면 두 나이트까지 전개할 수 있습니다.`,2,5);
  }
  if(low>240 && top>450){
    if(alt.captured==='p' && check(alt) && takes(alt,a) && s.promotion && check(s) && same(alt,f)
      && same(s,g) && !check(g) && m.piece==='k' && r.piece==='k' && same(f,c[2])){
      return minor('promote-with-tempo',
        `${moveText(p,7)} 순으로도 승격합니다. ${moveText(b,3)}처럼 먼저 체크를 걸면 상대 왕이 피하기 전에 체크와 함께 승격할 수 있었습니다.`,6,3);
    }
    if(m.piece==='p' && quiet(m) && previous.piece==='q' && attacks(m,previous.to) && check(r)
      && r.from===previous.to && prefix(p,c,3) && f.piece==='k' && alt.piece==='q' && developed(s) && s.piece==='b'
      && same(s,g) && a.piece==='q' && quiet(a)){
      return minor('queen-escapes-with-check',
        `${m.san}로 퀸을 공격했지만 ${r.san}로 체크를 받아 ${f.san}처럼 왕을 옮기게 됩니다. ${moveText(b,3)} 순으로 두면 더 일찍 비숍을 전개할 수 있습니다.`,2,3);
    }
    if(check(previous) && m.piece==='k' && alt.piece==='k' && same(r,c[1]) && r.piece==='r'
      && check(a) && passedOn(m.before,s.to,m.color) && s.piece==='k'
      && g && u?.piece==='r' && w?.captured==='p' && w.to[0]===s.to[0] && Math.abs(+w.to[1]-Number(s.to[1]))===1){
      return minor('escape-away-from-passer',
        `${m.san} 뒤 ${moveText(p.slice(1),5)} 순으로 통과폰을 잃을 수 있습니다. ${moveText(b,3)} 순으로 피하면 왕이 ${w.to} 폰 곁에서 승격 칸을 지킵니다.`,5,3);
    }
  }
  if(top<-250 && high<-350 && m.piece==='p' && check(m) && r.piece==='k' && c[1].piece==='k'
    && alt.piece==='k' && a.piece==='p' && check(a) && quiet(s) && s.piece==='k'
    && new Chess(m.before).board().flat().every(x=>!x||['p','k'].includes(x.type)) && attacks(s,a.to)){
    return minor('pawn-check-activates-king',
      `${m.san}로 체크해도 ${r.san}로 상대 왕이 중앙에 들어옵니다. ${moveText(b,3)} 순으로 두면 내 왕이 ${a.to} 폰을 공격할 수 있었습니다.`,1,3);
  }
  if(top<-200 && high<-300 && m.piece==='b' && m.captured==='n' && m.to===previous.to
    && castle(alt) && r.piece==='p' && f.piece==='b' && attacks(r,f.from) && prefix(p,c,4)
    && a.from===previous.to && a.piece==='n' && t?.captured==='b' && t.to===m.from){
    return minor('trade-and-lose-tempo',
      `${m.san}로 나이트를 잡아도 ${r.san}로 다른 비숍이 공격받아 ${f.san}처럼 물러납니다. ${moveText(b,4)}에서는 비숍을 내주지만 캐슬링으로 왕을 먼저 피합니다.`,2,4);
  }
  return null;
}
function passedOn(fen,to,color){
  const board=new Chess(fen),square=to[0]+(Number(to[1])+(color==='w'?-1:1));
  const piece=board.get(square);
  return piece?.type==='p' && piece.color===color && passed({to:square,after:fen,piece:'p',color});
}

function tacticalCost(p,b,c,ctx){
  const {key,previous,low,high,top}=ctx;
  const [m,r,f,u,v,w]=p,[alt,a,s,t,h]=b;
  if(key!=='inaccuracy')return compareExchangeCost(p,b,c,ctx);
  // A queen retreat can concede a second tempo, or can counterattack
  // the piece that just gained one. Check both attacks geometrically.
  if(m.piece==='q' && quiet(m) && !check(previous) && high<0 && developed(r) && attacks(r,m.to)
    && f.from===m.to && prefix(p,c,2) && quiet(f) && alt.to===previous.to && alt.captured==='q' && takes(alt,a)){
    return mistake('retreat-into-development',
      `${m.san}에는 ${r.san}로 상대가 기물을 전개하면서 퀸을 공격합니다. ${f.san}처럼 퀸을 다시 움직이는 대신 처음에 ${alt.san} ${a.san}로 퀸을 교환할 수 있었습니다.`,2,2);
  }
  if(m.piece==='q' && quiet(m) && previous.piece==='n' && quiet(alt)
    && attacks(m,previous.to) && attacks(alt,previous.to) && a.from===previous.to && same(a,r)
    && attacks(r,m.to) && f.from===m.to && c[2].from===m.to && developed(s) && same(r,c[1])
    && alt.piece==='p' && high<0){
    return mistake('queen-chased-by-retreating-knight',
      `${m.san}로 나이트를 공격해도 ${r.san}로 피하면서 퀸을 공격해 ${f.san}처럼 퀸을 다시 움직이게 됩니다. ${alt.san}로 쫓으면 ${a.san}에 ${s.san}로 전개할 수 있습니다.`,2,3);
  }
  if(check(previous) && previous.piece==='b' && developed(m) && alt.piece==='p' && quiet(alt)
    && attacks(alt,previous.to) && a.from===previous.to && r.piece==='p' && f.piece==='n'
    && prefix(p,c,3) && attacks(r,f.from) && f.from!==m.to && low<0 && top>=0){
    return mistake('block-check-and-lose-tempo',
      `${m.san}로 체크를 막으면 ${r.san}로 다른 나이트가 공격받아 ${f.san}처럼 물러납니다. ${alt.san}로 막으면 오히려 ${previous.to} 비숍을 공격합니다.`,2,2);
  }
  if(m.piece==='n' && developed(m) && alt.piece==='p' && quiet(alt) && same(s,m)
    && attacks(alt,a.from) && a.piece==='n' && r.from===a.from && r.captured==='p' && r.to===alt.from
    && c[1].to===alt.from && c[1].captured==='p' && takes(r,f) && takes(f,u) && low<0 && top>0){
    return mistake('advance-before-developing-knight',
      `${m.san}에는 ${moveText(p.slice(1),3)} 순으로 나이트를 교환하면서 ${alt.from} 폰을 잃습니다. ${alt.san}로 폰을 전진시켜 나이트를 쫓고 ${a.san} 뒤 ${s.san}로 전개할 수 있었습니다.`,3,3);
  }
  if(m.captured==='n' && alt.piece==='b' && developed(alt) && attacks(alt,m.to) && takes(m,r)
    && r.piece==='q' && f.piece==='p' && attacks(f,r.to) && same(r,c[1]) && prefix(p,c,3)
    && a.from===m.to && check(a) && takes(a,s) && s.piece==='q' && m.from===a.to && top>100 && high<100){
    return mistake('trade-without-developing',
      `${m.san} ${r.san}로 나이트를 교환하면 상대 퀸이 나와 ${f.san}로 폰을 밀어 공격합니다. ${moveText(b,3)}처럼 비숍으로 나이트를 쫓으면 교환 뒤 비숍과 퀸이 모두 전개됩니다.`,2,3);
  }
  if(quiet(m) && m.piece==='n' && alt.from===m.from && quiet(alt) && r.piece==='b' && attacks(r,m.to)
    && f.from===m.to && f.to===m.from && same(a,u) && same(r,t) && prefix(p,c,4) && low<-50 && s.from===alt.to && !attacks(t,s.to) && check(h)){
    return mistake('knight-driven-back',
      `${m.san}에는 ${r.san}로 나이트가 공격받아 ${f.san}로 제자리로 돌아옵니다. ${moveText(b,3)} 순으로 두면 같은 ${t.san}에 나이트가 공격받지 않아 ${h.san}로 체크할 수 있습니다.`,3,5);
  }
  if(m.piece==='p' && quiet(m) && alt.piece==='b' && developed(alt) && castle(s)
    && check(r) && f.piece==='b' && u?.captured==='p' && same(u,c[1]) && high<-100){
    return mistake('check-before-castling',
      `${m.san} 뒤 ${moveText(p.slice(1),3)} 순으로 체크를 막는 동안 ${u.to} 폰이 잡힙니다. ${moveText(b,3)} 순으로 두면 왕부터 안전하게 옮길 수 있었습니다.`,3,3);
  }
  if(m.piece==='k' && quiet(m) && check(previous) && alt.piece==='k' && quiet(alt) && r.piece==='n'
    && same(r,a) && check(r) && f.piece==='k' && u?.from===r.to && w?.from===u.to && w.captured==='b'
    && prefix(p,c,6) && attacks(s,u.to) && !attacks(f,u.to)){
    return mistake('escape-guards-knight-entry',
      `${moveText(p,4)} 순으로 나이트가 들어오면 ${v.san} 뒤 ${w.san}로 비숍이 잡힙니다. ${moveText(b,3)} 순으로 피했다면 왕이 나이트의 진입로인 ${u.to} 칸을 지킵니다.`,5,3);
  }
  return null;
}

// Use the balance *after* the exchange, including a recapture or a
// forcing intermediate move. A reduced advantage is not a reversal.
function compareExchangeCost(p,b,c,{key,low,high,top,previous}){
  const [m,r,f,u,v,w,g]=p,[alt,a,s,t,h]=b;
  if(key==='blunder'){
    if(low>=100 && top>=350){
      if(check(previous) && m.piece==='k' && r.captured==='p' && u?.captured==='p'
        && w?.captured==='r' && w.piece==='b'
        && prefix(p,c,6) && alt.piece==='q' && s.captured==='q' && takes(s,t)){
        return mistake('interpose-and-exchange-queens',
          `${m.san} 뒤 ${moveText(p.slice(1),5)} 순으로 폰 두 개와 룩을 내줘 우세가 줄어듭니다. ${moveText(b,4)}처럼 퀸으로 체크를 막고 교환할 수 있었습니다.`,5,4);
      }
      if(m.piece==='b' && alt.piece==='n' && m.to===alt.to && quiet(r) && r.piece==='p' && attacks(r,f.from)
        && f.piece==='n' && prefix(p,c,3) && s.piece==='b' && s.captured==='p'){
        return mistake('choose-the-other-minor-piece',
          `${m.san} 뒤 ${r.san}로 나이트가 공격받아 ${f.san}로 피하면 우세가 줄어듭니다. 같은 칸에 나이트를 두는 ${alt.san}에는 ${a.san} 뒤 비숍으로 ${target(s)} 잡을 수 있습니다.`,2,3);
      }
    }
    if(m.piece==='q' && quiet(m) && r.piece==='p' && f.piece==='p' && attacks(r,f.from) && prefix(p,c,3)
      && c[5]?.captured==='p' && c[5].to===f.to && c[5].piece==='r' && alt.captured==='p'
      && takes(alt,a) && a.piece==='q' && s.piece==='r' && attacks(s,a.to) && low>=-100 && top>100){
      return mistake('queen-retreat-costs-pawn',
        `${m.san} 뒤 ${moveText(c.slice(1),5)} 순으로 폰을 잃으며 우세를 놓칩니다. ${moveText(b,3)}처럼 중앙 폰을 교환한 뒤 룩으로 퀸을 공격할 수 있었습니다.`,5,3,true);
    }
    if(Math.abs(top)<50 && low>=-350 && high<-150 && m.piece==='b' && alt.from===m.from
      && quiet(m) && quiet(alt) && prefix(p,c,3) && r.piece==='q' && f.piece==='k' && u?.from===r.to
      && u.captured==='p' && castle(s) && f.from===s.from){
      return mistake('develop-and-castle',
        `${m.san} 뒤 ${moveText(p.slice(1),3)} 순으로 왕을 옮기면 캐슬링 권리와 폰을 잃습니다. ${moveText(b,3)}처럼 비숍을 전개하고 캐슬링할 수 있었습니다.`,3,3);
    }
  }
  if(key!=='mistake')return null;
  if(m.piece==='b' && m.captured==='p' && takes(m,r) && r.piece==='n' && recapturable(r) && new Chess(r.after).attackers(r.to,r.color).some(sq=>new Chess(r.after).get(sq)?.type==='q')
    && f.piece==='q' && prefix(p,c,5) && u?.piece==='r' && takes(u,v) && takes(v,w)
    && low<-300 && high<-250 && top>-200 && alt.piece==='r' && !alt.captured){
    return blunder('knight-protected-after-pickup',
      `${m.san}에는 ${r.san}로 비숍을 잃고, 그 나이트는 상대 퀸이 지킵니다. ${moveText(p.slice(2),4)} 순으로 룩을 교환해도 손해가 남습니다. ${alt.san}로 룩을 옮겼다면 비숍을 지킬 수 있었습니다.`,5,1);
  }
  if(top>350 && low>250 && !check(m) && r.captured==='p' && check(r) && f.piece==='k'
    && castle(alt) && check(alt) && prefix(p,c,4) && u.from===r.to && quiet(u)){
    return minor('castle-before-knight-check',
      `${m.san} 뒤 ${r.san}로 폰을 내주고 체크를 받아도 ${f.san} 뒤에는 여전히 우세합니다. ${moveText(b,3)}처럼 먼저 체크하며 캐슬링할 수 있었습니다.`,2,3);
  }
  if(Math.abs(top)<=100 && low>=-100 && high<=100){
    if(m.piece==='n' && m.captured==='b' && r.piece==='q' && takes(m,r) && same(r,c[1])
      && developed(alt) && alt.piece==='b' && r.from===a.from && attacks(alt,r.from) && a.piece==='q'){
      return minor('develop-before-minor-exchange',
        `${m.san} ${r.san}로 비숍과 나이트를 교환하면 형세가 대등해집니다. 먼저 ${alt.san}로 비숍을 전개하며 ${r.from} 퀸을 공격하는 편이 나았습니다.`,1,2);
    }
    if(quiet(m) && m.piece==='p' && takes(m,r) && r.piece==='p' && f.piece==='p' && attacks(f,u?.from||r.to)
      && u?.piece==='n' && v?.piece==='p' && attacks(v,f.to) && prefix(p,c,5) && developed(alt)){
      return minor('pawn-for-knight-tempi',
        `${m.san}에 ${r.san}로 폰을 내주지만 ${moveText(p.slice(2),3)} 순으로 나이트를 쫓고 전진한 폰을 지킵니다. ${alt.san}로 먼저 전개하면 폰을 내주지 않아도 됩니다.`,4,1);
    }
  }
  if(top<-120 && high<-250 && low>-600){
    if(check(m) && m.piece==='b' && r.piece==='p' && attacks(r,m.to) && prefix(p,c,3) && f.from===m.to
      && quiet(f) && alt.piece==='q' && h?.captured==='p' && h.from!==m.from && h.piece==='b' && h.to===previous.to){
      return minor('bishop-check-delays-recovery',
        `${m.san}로 체크해도 ${r.san}로 비숍이 공격받아 ${f.san}로 물러납니다. ${moveText(b,5)} 순으로 비숍이 ${target(h)} 잡는 쪽이 더 나았습니다.`,2,5);
    }
    if(m.piece==='q' && m.captured==='p' && r.piece==='r' && attacks(r,m.to) && f.from===m.to
      && prefix(p,c,3) && takes(f,c[3]) && takes(c[3],c[4]) && check(c[3]) && !alt.captured
      && alt.from===m.from && a.piece==='q' && !a.captured){
      return minor('pawn-pickup-then-queen-trade',
        `${m.san}로 폰을 얻지만 ${r.san}로 퀸이 공격받습니다. ${moveText(c.slice(2),3)} 순으로 퀸을 교환해도 열세가 남습니다. ${alt.san}로 퀸을 먼저 옮기는 편이 나았습니다.`,4,2,true);
    }
  }
  return null;
}
