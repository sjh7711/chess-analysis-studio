const SIDE={w:'초',b:'한'};
const OPPONENT={w:'b',b:'w'};
const PIECE={k:'궁',a:'사',r:'차',c:'포',n:'마',e:'상',p:'졸'};
const MAX_TACTIC_PLIES=4;

function name(type,color){
  return type==='p'&&color==='b'?'병':PIECE[type];
}

function finalConsonant(word){
  return (word.charCodeAt(word.length-1)-0xac00)%28;
}

function object(word){
  return word+(finalConsonant(word)?'을':'를');
}

function instrument(word){
  const consonant=finalConsonant(word);
  return word+(consonant&&consonant!==8?'으로':'로');
}

function actor(color){
  return color==='w'?'초가':'한이';
}

function coordinate(square){
  return [square.charCodeAt(0)-97,Number(square.slice(1))-1];
}

function cannonScreen(board,from,to){
  const [x,y]=coordinate(from), [endX,endY]=coordinate(to);
  const dx=Math.sign(endX-x), dy=Math.sign(endY-y);
  const distance=Math.max(Math.abs(endX-x),Math.abs(endY-y));
  for(let step=1;step<distance;step++){
    const f=x+dx*step, r=y+dy*step;
    const screen=board[board.length-1-r][f];
    if(screen)return `${String.fromCharCode(97+f)}${r+1}의 ${object(name(screen.type,screen.color))}`;
  }
  return '';
}

function captureTarget(move){
  return `${move.to}의 ${object(name(move.captured,OPPONENT[move.color]))}`;
}

function capture(move,before){
  const target=captureTarget(move);
  if(move.piece==='c'){
    const screen=cannonScreen(before.board(),move.from,move.to);
    if(screen)return `${screen} 발판으로 삼아 포로 ${target} 잡습니다.`;
  }
  return `${target} 잡습니다.`;
}

function titleFor(move){
  if(!move.from)return `${SIDE[move.color]}의 ${move.uci==='bikjang'?'빅장 수락':'한 수 쉼'}`;
  return `${SIDE[move.color]} ${name(move.piece,move.color)} ${move.from} → ${move.to}`;
}

function resultText(outcome,after){
  if(outcome.result==='1/2-1/2')return '무승부로 끝납니다.';
  const winner=actor(outcome.result==='1-0'?'w':'b');
  if(outcome.reason.includes('점수 판정')){
    const {w,b}=after.points();
    return `기물 점수 초 ${w}점, 한 ${b}점으로 ${winner} 이깁니다.`;
  }
  return `${winner} 이깁니다.`;
}

function finished(move,before,after,outcome){
  const result=resultText(outcome,after);
  if(outcome.reason.startsWith('외통')){
    const captureText=move.captured?capture(move,before)+' ':'';
    return captureText+`상대가 장군을 피할 수 없는 외통입니다. ${result}`;
  }
  if(outcome.reason.startsWith('3회 반복'))return `같은 기물 배치와 차례가 세 번 나와 ${result}`;
  if(outcome.reason.startsWith('연속 한 수 쉼'))return `양쪽이 연달아 한 수씩 쉬어 ${result}`;
  if(outcome.reason.startsWith('빅장')){
    return !move.from
      ?`마주 본 두 궁의 빅장을 받아들여 ${result}`
      :`두 궁이 마주 보는 상태가 이어져 ${result}`;
  }
  return describeMove(move,before,after)+' '+result;
}

function describeMove(move,before,after){
  if(!move.from)return '기물 배치를 유지한 채 차례를 넘깁니다.';
  const piece=name(move.piece,move.color);
  if(before.isCheck()){
    const action=move.captured?capture(move,before):`${object(piece)} ${move.to} 칸으로 옮깁니다.`;
    const escape=before.moves().length===1?'장군을 피하는 유일한 수입니다.':'장군을 피합니다.';
    return `${action} ${escape}${after.isCheck()?' 동시에 상대에게 장군을 겁니다.':''}`;
  }
  if(after.isCheck()){
    const action=move.captured?capture(move,before)+' ':'';
    const forced=after.moves().length===1?' 상대의 합법적인 응수는 한 수뿐입니다.':'';
    return action+`상대 궁에 장군을 겁니다.${forced}`;
  }
  if(!before.bikjang()&&after.bikjang()){
    const rule=after.configuration().ruleSet==='points'?'기물 점수로 승패를 가릅니다':'무승부가 됩니다';
    return `두 궁이 같은 세로줄에서 마주 봅니다. 상대가 빅장을 풀지 않으면 ${rule}.`;
  }
  if(before.bikjang()&&!after.bikjang()){
    const action=move.piece==='k'?'궁을 옮겨':'두 궁 사이를 막아';
    return `${action} 빅장을 풉니다.`;
  }
  if(move.captured){
    const opponent=OPPONENT[move.color];
    const gained=before.points()[opponent]-after.points()[opponent];
    return capture(move,before)+(gained>=5?` 상대 기물 점수가 ${gained}점 줄어듭니다.`:'');
  }
  const [file,rank]=coordinate(move.from), [nextFile,nextRank]=coordinate(move.to);
  if(move.piece==='c'){
    const screen=cannonScreen(before.board(),move.from,move.to);
    if(screen)return `${screen} 발판으로 삼아 포를 ${move.to} 칸으로 옮깁니다.`;
  }
  if((move.piece==='n'||move.piece==='e')&&rank===(move.color==='w'?0:9)){
    return `뒷줄의 ${object(piece)} ${move.to} 칸으로 전개합니다.`;
  }
  if(move.piece!=='n'&&move.piece!=='e'&&file!==nextFile&&rank!==nextRank){
    const palace=move.piece==='p'?'상대 궁성':'궁성';
    return `${palace}의 대각선을 따라 ${object(piece)} 움직입니다.`;
  }
  if(move.piece==='r'&&file!==nextFile&&after.board().every(row=>row[nextFile]?.type!=='p')){
    return `졸과 병이 없는 ${move.to[0]}열에 차를 놓습니다.`;
  }
  if(move.piece==='p'&&rank!==nextRank)return `${object(piece)} 한 칸 전진시킵니다.`;
  if(move.piece==='p')return `${object(piece)} 옆 칸으로 옮깁니다.`;
  if(move.piece==='k'||move.piece==='a')return `궁성 안에서 ${object(piece)} ${move.to} 칸으로 옮깁니다.`;
  return `${object(piece)} ${move.to} 칸으로 옮깁니다.`;
}

function responseText(response,mover){
  const reply=response[0];
  if(!reply||reply.color===mover)return '';
  const mate=response.slice(0,MAX_TACTIC_PLIES).find(move=>move.san.endsWith('#'));
  if(mate&&mate.color!==mover){
    return `예상 수순에서는 ${actor(mate.color)} ${mate.to}에서 외통을 만듭니다.`;
  }
  const piece=name(reply.piece,reply.color);
  if(reply.captured){
    const recapture=response[1];
    const recap=recapture?.color===mover&&recapture.to===reply.to&&recapture.captured===reply.piece
      ? ` ${mover==='w'?'초는':'한은'} 같은 칸에서 ${object(piece)} 되잡을 수 있습니다.`
      : '';
    return `이 수 뒤에는 ${actor(reply.color)} ${reply.from}의 ${instrument(piece)} ${captureTarget(reply)} 잡을 수 있습니다.${recap}`;
  }
  if(reply.san.endsWith('+')){
    return `이 수 뒤에는 ${actor(reply.color)} ${reply.from}의 ${object(piece)} ${reply.to} 칸으로 옮겨 장군을 걸 수 있습니다.`;
  }
  const capture=response.slice(1,MAX_TACTIC_PLIES).find(move=>move.color!==mover&&move.captured&&move.captured!=='p');
  return capture?`예상 수순에서는 상대가 ${captureTarget(capture)} 잡습니다.`:'';
}

function alternativeText(alternative,actual){
  const better=alternative[0];
  if(!better||better.uci===actual.uci||better.color!==actual.color)return '';
  if(!better.from)return better.uci==='bikjang'
    ? '대안으로 빅장을 받아들일 수 있습니다.'
    : '대안으로 한 수 쉴 수 있습니다.';
  const piece=name(better.piece,better.color);
  const mate=alternative.slice(0,MAX_TACTIC_PLIES).find(move=>move.san.endsWith('#'));
  if(better.san.endsWith('#'))return `대안은 ${better.from}의 ${object(piece)} ${better.to} 칸으로 옮겨 외통을 만드는 수입니다.`;
  if(mate?.color===actual.color)return `대안인 ${better.from} → ${better.to}의 예상 수순은 외통으로 이어집니다.`;
  if(better.captured)return `대안으로 ${better.from}의 ${instrument(piece)} ${captureTarget(better)} 바로 잡을 수 있습니다.`;
  if(better.san.endsWith('+'))return `대안으로 ${better.from}의 ${object(piece)} ${better.to} 칸에 두어 장군을 걸 수 있습니다.`;
  const capture=alternative.slice(1,MAX_TACTIC_PLIES).find(move=>move.color===actual.color&&move.captured&&move.captured!=='p');
  if(capture)return `대안인 ${better.from} → ${better.to}의 예상 수순에서는 ${captureTarget(capture)} 잡습니다.`;
  return `대안으로 ${better.from}의 ${object(piece)} ${better.to} 칸으로 옮길 수 있습니다.`;
}

export function explainJanggiMove({before,after,move,grade,alternative=[],response=[]}){
  const title=titleFor(move);
  const outcome=after.outcome();
  if(outcome)return {title,text:finished(move,before,after,outcome)};
  const actual=describeMove(move,before,after);
  if(grade==='unavailable')return {title,text:actual+' 이 수를 비교할 엔진 수순이 부족합니다.'};
  if(grade==='inaccuracy'||grade==='mistake'||grade==='blunder'){
    const reply=responseText(response,move.color);
    const better=alternativeText(alternative,move);
    return {title,text:[reply||actual,better||(!reply?'평가가 떨어진 이유를 특정할 수순이 부족합니다.':'')].filter(Boolean).join(' ')};
  }
  return {title,text:actual};
}
