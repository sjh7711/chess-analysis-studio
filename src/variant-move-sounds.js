import { gameVariant, variantAt } from './game-variants.js';

export function variantMoveCue(state){
  if(gameVariant(state)!=='janggi'||!state.moves?.length)return;
  const position=variantAt(state);
  const outcome=position.outcome();
  if(outcome?.reason==='외통')return '외통';
  if(position.isCheck())return '장군';
  if(!outcome&&position.bikjang())return '빅장';
}
