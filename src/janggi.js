export const JANGGI_SETUPS = Object.freeze({
  inner: '안상', outer: '바깥상', left: '왼상', right: '오른상',
});

const FILES = 9, RANKS = 10;
const PAIRS = {inner:'neen', outer:'enne', left:'enen', right:'nene'};
const PIECE_NAMES = {k:'궁', a:'사', r:'차', c:'포', n:'마', e:'상', p:'졸'};
const PIECE_POINTS = {k:0, a:3, r:13, c:7, n:5, e:3, p:2};
const ORTHOGONAL = [[0,1],[1,0],[0,-1],[-1,0]];
const OPPONENT = {w:'b',b:'w'};
const squareRE = /^[a-i](?:10|[1-9])$/;
const moveRE = /^([a-i](?:10|[1-9]))([a-i](?:10|[1-9]))$/;
const point = (file, rank) => rank * FILES + file;
const fileOf = i => i % FILES;
const rankOf = i => Math.floor(i / FILES);
const onBoard = (file, rank) => file>=0 && file<FILES && rank>=0 && rank<RANKS;
const squareOf = i => String.fromCharCode(97+fileOf(i))+(rankOf(i)+1);
const pointOf = square => point(square.charCodeAt(0)-97,Number(square.slice(1))-1);
const notation = i => String((RANKS-rankOf(i))%10)+(fileOf(i)+1);
const PALACE_DIAGONALS = [0,7].flatMap(y => [
  [point(3,y),point(4,y+1),point(5,y+2)],
  [point(5,y),point(4,y+1),point(3,y+2)],
]);
const inPalace = (i,color) => fileOf(i)>=3 && fileOf(i)<=5
  && (color==='w'?rankOf(i)<=2:rankOf(i)>=7);

// A diagonal is a real line only within one of the two palaces. A ray
// cannot turn at the center or extend beyond the corner of that palace.
const DIAGONAL_RAYS = Array.from({length:FILES*RANKS},(_,i) => {
  const rays=[];
  for(const line of PALACE_DIAGONALS){
    const at=line.indexOf(i);
    if(at<0)continue;
    if(at>0)rays.push(line.slice(0,at).reverse());
    if(at<2)rays.push(line.slice(at+1));
  }
  return rays;
});
const RAYS = DIAGONAL_RAYS.map((diagonals,i) => [
  ...ORTHOGONAL.map(([dx,dy]) => {
    const ray=[];
    for(let x=fileOf(i)+dx,y=rankOf(i)+dy;onBoard(x,y);x+=dx,y+=dy)ray.push(point(x,y));
    return ray;
  }),
  ...diagonals,
]);

function initialBoard(setup){
  const board=Array(FILES*RANKS).fill(null);
  for(const color of ['w','b']){
    const place=(x,y,type)=>{
      const i=color==='w'?point(x,y):point(FILES-1-x,RANKS-1-y);
      board[i]={type,color};
    };
    const [first,second,third,fourth]=PAIRS[setup[color]];
    ['r',first,second,'a',null,'a',third,fourth,'r'].forEach((type,x)=>{if(type)place(x,0,type);});
    place(4,1,'k');
    for(const x of [1,7])place(x,2,'c');
    for(const x of [0,2,4,6,8])place(x,3,'p');
  }
  return board;
}

function* destinations(board,from) {
  const {type,color}=board[from];
  const x=fileOf(from),y=rankOf(from);
  const open=to=>board[to]?.color!==color;
  const forward=color==='w'?1:-1;
  if(type==='r'||type==='c'){
    for(const ray of RAYS[from]){
      let screen=false;
      for(const to of ray){
        const target=board[to];
        if(type==='c'&&!screen){
          if(!target)continue;
          if(target.type==='c')break;
          screen=true;
          continue;
        }
        if(open(to)&&(type!=='c'||target?.type!=='c'))yield to;
        if(target)break;
      }
    }
  }else if(type==='n'||type==='e'){
    const length=type==='n'?1:2;
    for(const [dx,dy] of ORTHOGONAL){
      const legX=x+dx,legY=y+dy;
      if(!onBoard(legX,legY)||board[point(legX,legY)])continue;
      for(const sign of [-1,1]){
        const diagX=dx+dy*sign,diagY=dy+dx*sign;
        const nextX=legX+diagX,nextY=legY+diagY;
        const endX=legX+diagX*length,endY=legY+diagY*length;
        if(!onBoard(endX,endY)||length===2&&board[point(nextX,nextY)])continue;
        const to=point(endX,endY);
        if(open(to))yield to;
      }
    }
  }else if(type==='k'||type==='a'){
    for(const [dx,dy] of ORTHOGONAL){
      const nx=x+dx,ny=y+dy;
      if(!onBoard(nx,ny))continue;
      const to=point(nx,ny);
      if(inPalace(to,color)&&open(to))yield to;
    }
    for(const [to] of DIAGONAL_RAYS[from])if(inPalace(to,color)&&open(to))yield to;
  }else if(type==='p'){
    for(const [dx,dy] of [[-1,0],[1,0],[0,forward]]){
      if(!onBoard(x+dx,y+dy))continue;
      const to=point(x+dx,y+dy);
      if(open(to))yield to;
    }
    if(inPalace(from,OPPONENT[color])){
      for(const [to] of DIAGONAL_RAYS[from]){
        if(rankOf(to)===y+forward&&open(to))yield to;
      }
    }
  }
}

function check(board,color){
  const king=board.findIndex(piece=>piece?.type==='k'&&piece.color===color);
  for(let from=0;from<board.length;from++){
    if(board[from]?.color!==OPPONENT[color])continue;
    for(const to of destinations(board,from))if(to===king)return true;
  }
  return false;
}

function* legalDestinations(board,from,color){
  if(board[from]?.color!==color)return;
  const moving=board[from];
  for(const to of destinations(board,from)){
    const target=board[to];
    if(target?.type==='k')continue;
    board[from]=null;
    board[to]=moving;
    const safe=!check(board,color);
    board[from]=moving;
    board[to]=target;
    if(safe)yield to;
  }
}

function facingKings(board){
  const first=board.findIndex(piece=>piece?.type==='k'&&piece.color==='w');
  const second=board.findIndex(piece=>piece?.type==='k'&&piece.color==='b');
  if(fileOf(first)!==fileOf(second))return false;
  for(let i=first+FILES;i<second;i+=FILES)if(board[i])return false;
  return true;
}

function rowFen(row){
  let result='',empty=0;
  for(const piece of row){
    if(!piece){empty++;continue;}
    if(empty)result+=String(empty);
    empty=0;
    result+=piece.color==='w'?piece.type.toUpperCase():piece.type;
  }
  return result+(empty?String(empty):'');
}

// Rules: 대한장기협회 기물 행마법 (business/business3.php) and 대국 규칙
// (business/business5.php). Digital adjudication is explicit rather than
// applying either association's in-person tournament procedures verbatim.
export class Janggi {
  #board;
  #turn='w';
  #records=[];
  #positions=new Map();
  #ruleSet;
  #setup;
  #outcome=null;
  #lastPass=false;

  constructor({ruleSet='friendly',setup={}}={}){
    if(!['friendly','points'].includes(ruleSet))throw new Error('알 수 없는 장기 규칙입니다.');
    const {w='inner',b='inner'}=setup;
    if(!Object.hasOwn(JANGGI_SETUPS,w)||!Object.hasOwn(JANGGI_SETUPS,b))throw new Error('알 수 없는 장기 상차림입니다.');
    this.#ruleSet=ruleSet;
    this.#setup={w,b};
    this.#board=initialBoard(this.#setup);
    this.#positions.set(this.fen(),1);
  }

  turn(){return this.#turn;}
  configuration(){return {ruleSet:this.#ruleSet,setup:{...this.#setup}};}
  board(){
    return Array.from({length:RANKS},(_,i)=>{
      const start=(RANKS-1-i)*FILES;
      return this.#board.slice(start,start+FILES).map(piece=>piece&&{...piece});
    });
  }
  fen(){
    const rows=[];
    for(let y=RANKS-1;y>=0;y--)rows.push(rowFen(this.#board.slice(y*FILES,(y+1)*FILES)));
    return rows.join('/')+' '+this.#turn;
  }
  history({verbose=false}={}){
    return this.#records.map(record=>verbose?{...record}:record.san);
  }
  isCheck(){return check(this.#board,this.#turn);}
  bikjang(){return facingKings(this.#board);}
  outcome(){return this.#outcome&&{...this.#outcome};}
  points({includeHanBonus=true}={}){
    const totals={w:0,b:includeHanBonus?1.5:0};
    for(const piece of this.#board)if(piece)totals[piece.color]+=PIECE_POINTS[piece.type];
    return totals;
  }

  *#boardMoves(square){
    const pieces=square===undefined?this.#board.keys():[pointOf(square)];
    for(const from of pieces){
      for(const to of legalDestinations(this.#board,from,this.#turn)){
        yield squareOf(from)+squareOf(to);
      }
    }
  }
  moves({square}={}){
    if(this.#outcome||(square!==undefined&&(typeof square!=='string'||!squareRE.test(square))))return [];
    const moves=[...this.#boardMoves(square)];
    if(square===undefined&&!this.isCheck()){
      moves.push('pass');
      if(this.bikjang())moves.push('bikjang');
    }
    return moves;
  }
  #finish(reason){
    if(this.#ruleSet==='friendly'){
      this.#outcome={result:'1/2-1/2',reason};
    }else{
      const {w,b}=this.points();
      this.#outcome={result:w>b?'1-0':'0-1',reason:`${reason} · 점수 판정 (초 ${w} / 한 ${b})`};
    }
  }

  move(token){
    if(this.#outcome)throw new Error('이미 끝난 대국입니다.');
    if(typeof token!=='string')throw new Error('올바르지 않은 장기 수입니다.');
    const color=this.#turn, wasFacing=this.bikjang();
    if(token==='pass'||token==='bikjang'){
      if(this.isCheck()||token==='bikjang'&&!wasFacing)throw new Error('지금은 한 수 쉴 수 없습니다.');
      const record={uci:token,san:token==='pass'?'한 수 쉼':'빅장 수락',from:null,to:null,color,piece:null,captured:null};
      this.#records.push(record);
      this.#turn=OPPONENT[color];
      if(wasFacing)this.#finish('빅장');
      else if(this.#lastPass)this.#finish('연속 한 수 쉼');
      this.#lastPass=true;
      // A pass changes only the turn. Repetition counts actual placements,
      // and two consecutive passes have their own ending rule.
      return {...record};
    }
    const match=token.match(moveRE);
    if(!match)throw new Error('올바르지 않은 장기 수입니다.');
    const [,from,to]=match, source=pointOf(from), destination=pointOf(to);
    if(![...legalDestinations(this.#board,source,color)].includes(destination))throw new Error('그 위치로 이동할 수 없습니다.');
    const {type}=this.#board[source],captured=this.#board[destination]?.type??null;
    this.#board[destination]=this.#board[source];
    this.#board[source]=null;
    this.#turn=OPPONENT[color];
    this.#lastPass=false;
    const inCheck=this.isCheck(), mate=inCheck&&this.#boardMoves().next().done;
    const name=type==='p'&&color==='b'?'병':PIECE_NAMES[type];
    const record={uci:token,san:`${notation(source)}${name}${notation(destination)}${mate?'#':inCheck?'+':''}`,
      from,to,color,piece:type,captured};
    this.#records.push(record);
    if(mate)this.#outcome={result:color==='w'?'1-0':'0-1',reason:'외통'};
    else if(wasFacing&&this.bikjang())this.#finish('빅장');
    else{
      const position=this.fen(),count=(this.#positions.get(position)??0)+1;
      this.#positions.set(position,count);
      if(count>=3)this.#outcome={result:'1/2-1/2',reason:'3회 반복'};
    }
    return {...record};
  }
}

export function janggiPlayerMaterial(position){
  const includeHanBonus=position.configuration().ruleSet==='points';
  const points=position.points({includeHanBonus});
  const players={w:{points:points.w,captured:[]},b:{points:points.b,captured:[]}};
  for(const {color,captured} of position.history({verbose:true})){
    if(captured)players[color].captured.push(captured);
  }
  return players;
}
