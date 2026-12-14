import {sideName} from '../src/game-variants.js';

const PIECE_NAMES={k:'궁',a:'사',r:'차',c:'포',n:'마',e:'상',p:'졸병'};
const CARDINAL={ArrowUp:[0,-1],ArrowRight:[1,0],ArrowDown:[0,1],ArrowLeft:[-1,0]};
const COLS=9, ROWS=10;
const squareName=(x,y,rows)=>String.fromCharCode(97+x)+(rows-y);

function boardLines(cols,rows){
  const stroke='vector-effect="non-scaling-stroke"';
  const line=(x1,y1,x2,y2)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${stroke}/>`;
  const grid=[];
  for(let x=0;x<cols;x++)grid.push(line(x+.5,.5,x+.5,rows-.5));
  for(let y=0;y<rows;y++)grid.push(line(.5,y+.5,cols-.5,y+.5));
  for(const y of [.5,7.5])grid.push(line(3.5,y,5.5,y+2),line(5.5,y,3.5,y+2));
  return `<svg class="intersection-lines" aria-hidden="true" viewBox="0 0 ${cols} ${rows}">${grid.join('')}</svg>`;
}

export function variantPieceMarkup(piece){
  if(!piece||!['w','b'].includes(piece.color))return '';
  const glyph=piece.type==='k'?(piece.color==='w'?'楚':'漢'):({a:'士',r:'車',c:'包',n:'馬',e:'象',p:piece.color==='w'?'卒':'兵'})[piece.type];
  const sizeClass=piece.type==='k'?' king':piece.type==='p'||piece.type==='a'?' small-piece':'';
  return glyph?`<span aria-hidden="true" class="variant-piece janggi-piece side-${piece.color}${sizeClass}">${glyph}</span>`:'';
}

export function variantMoveText(move){
  if(move?.uci==='pass'||move?.san==='한 수 쉼')return '한 수 쉼';
  if(move?.uci==='bikjang'||move?.san==='빅장 수락')return '빅장 수락';
  const name=move.piece==='p'?(move.color==='w'?'졸':'병'):PIECE_NAMES[move.piece]||'기물';
  return `${name} ${move.from} → ${move.to}${move.captured?' · 잡기':''}`;
}

export function drawVariantBoard(board,{position,preview=position,flipped=false,selected=null,pending=null,canSelect=false}){
  const cols=COLS,rows=ROWS,grid=preview.board(),last=position.history({verbose:true}).at(-1);
  const destinations=new Set(selected&&canSelect?position.moves({square:selected}).map(token=>token.slice(selected.length)):[]);
  const active=document.activeElement,focused=board.contains(active)?active.dataset.square:null;
  const prior=focused||board.querySelector('[tabindex="0"]')?.dataset.square;
  const focusSquare=prior||pending?.to||last?.to||squareName(Math.floor(cols/2),Math.floor(rows/2),rows);
  const checked=position.isCheck();
  const markup=[];
  for(let row=0;row<rows;row++){
    const points=[];
    for(let col=0;col<cols;col++){
      const x=flipped?cols-1-col:col,y=flipped?rows-1-row:row,square=squareName(x,y,rows),piece=grid[y]?.[x];
      const label=piece?`${sideName('janggi',piece.color)} ${piece.type==='p'?(piece.color==='w'?'졸':'병'):PIECE_NAMES[piece.type]}`:'빈 교차점';
      const classes=['intersection',last&&(last.from===square||last.to===square)&&'last',selected===square&&'selected',destinations.has(square)&&'legal',destinations.has(square)&&piece&&'capture',pending?.to===square&&'pending',checked&&piece?.type==='k'&&piece.color===position.turn()&&'check'].filter(Boolean).join(' ');
      points.push(`<button type="button" class="${classes}" data-square="${square}" data-x="${col}" data-y="${row}" role="gridcell" aria-label="${square} ${label}" aria-selected="${selected===square||pending?.to===square}" tabindex="${square===focusSquare?0:-1}">${variantPieceMarkup(piece)}${row===rows-1?`<span class="intersection-file" aria-hidden="true">${square[0]}</span>`:''}${col===0?`<span class="intersection-rank" aria-hidden="true">${rows-y}</span>`:''}</button>`);
    }
    markup.push(`<div class="intersection-row" role="row">${points.join('')}</div>`);
  }
  board.style.setProperty('--intersection-cols',cols);
  board.style.setProperty('--intersection-rows',rows);
  board.setAttribute('aria-rowcount',rows);
  board.setAttribute('aria-colcount',cols);
  board.setAttribute('aria-readonly',String(!canSelect));
  board.innerHTML=boardLines(cols,rows)+markup.join('');
  if(focused)board.querySelector(`[data-square="${focused}"]`)?.focus({preventScroll:true});
}

export function bindVariantBoard(board,choose){
  board.addEventListener('click',event=>{const point=event.target.closest('button[data-square]');if(point)choose(point.dataset.square);});
  board.addEventListener('focusin',event=>{
    const point=event.target.closest('button[data-square]');if(!point)return;
    const prior=board.querySelector('[tabindex="0"]');if(prior&&prior!==point)prior.tabIndex=-1;
    point.tabIndex=0;
  });
  board.addEventListener('keydown',event=>{
    const offset=CARDINAL[event.key],point=event.target.closest('button[data-square]');if(!offset||!point)return;
    event.preventDefault();event.stopPropagation();
    board.querySelector(`[data-x="${Number(point.dataset.x)+offset[0]}"][data-y="${Number(point.dataset.y)+offset[1]}"]`)?.focus({preventScroll:true});
  });
}
