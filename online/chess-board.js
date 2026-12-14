import { pieceSvg } from '../src/pieces.js';

export const CHESS_PIECE_NAMES={p:'폰',n:'나이트',b:'비숍',r:'룩',q:'퀸',k:'킹'};

export function chessBoardMarkup(position,{preview=position,flipped=false,last,pendingTo,focusSquare,visible,checkedColors=position.isCheck()?[position.turn()]:[]}={}){
  const squares=[];
  for(let row=0;row<8;row++)for(let col=0;col<8;col++){
    const file=flipped?7-col:col,rank=flipped?row+1:8-row;
    const letter=String.fromCharCode(97+file),square=letter+rank,fogged=visible&&!visible.has(square);
    const piece=fogged?undefined:preview.get(square);
    const classes=['online-square'];
    if((file+rank)%2===1)classes.push('dark');
    if(fogged)classes.push('fogged');
    if(!fogged&&last&&(last.from===square||last.to===square))classes.push('last');
    if(piece?.type==='k'&&checkedColors.includes(piece.color))classes.push('check');
    if(pendingTo===square)classes.push('pending');
    const label=fogged?'가려진 칸':piece?`${piece.color==='w'?'백':'흑'} ${CHESS_PIECE_NAMES[piece.type]}`:'빈 칸';
    const tabIndex=focusSquare?` tabindex="${square===focusSquare?0:-1}"`:'';
    const fileMark=row===7?`<span class="file" aria-hidden="true">${letter}</span>`:'';
    const rankMark=col===0?`<span class="rank" aria-hidden="true">${rank}</span>`:'';
    squares.push(`<button type="button" class="${classes.join(' ')}" data-square="${square}" role="gridcell" aria-label="${square} ${label}"${tabIndex}>${piece?pieceSvg(piece.type,piece.color):''}${fileMark}${rankMark}</button>`);
  }
  return squares.join('');
}
