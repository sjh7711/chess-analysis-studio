import { Janggi, JANGGI_SETUPS } from './janggi.js';

const LABELS={chess:'체스','setup-chess':'Setup Chess','fog-of-war':'Fog of War',janggi:'장기',puzzle:'체스 퍼즐 대결'};
const RULES={janggi:{friendly:'친선 승부제',points:'온라인 점수제'}};
const CHESS_SIDES={w:'백',b:'흑'};
const SIDES={chess:CHESS_SIDES,'setup-chess':CHESS_SIDES,'fog-of-war':CHESS_SIDES,janggi:{w:'초',b:'한'}};
export const PUBLIC_VARIANTS=Object.freeze(Object.keys(LABELS));
export const gameVariant=state=>state?.variant??'chess';
export const isVariant=value=>typeof value==='string'&&Object.hasOwn(LABELS,value);
export const isChessVariant=variant=>variant==='chess'||variant==='setup-chess';
export const isFogOfWar=variant=>variant==='fog-of-war';
export const hasChessBoard=variant=>isChessVariant(variant)||isFogOfWar(variant);
export const variantName=value=>isVariant(value)?LABELS[value]:'';
export const sideName=(variant,side)=>isVariant(variant)?SIDES[variant]?.[side]??'':'';
export const PUZZLE_DIFFICULTIES=Object.freeze({easy:'쉬움',normal:'보통',hard:'어려움',veryHard:'매우 어려움',extreme:'익스트림'});
export const PUZZLE_RETRY_SECONDS=Object.freeze({easy:3,normal:10,hard:20,veryHard:20,extreme:20});
export const PUZZLE_TARGETS=Object.freeze([1,3,5]);
export const puzzleDifficultyName=value=>typeof value==='string'&&Object.hasOwn(PUZZLE_DIFFICULTIES,value)?PUZZLE_DIFFICULTIES[value]:'';
export const isRuleSet=(variant,value)=>typeof value==='string'&&Object.hasOwn(RULES,variant)&&Object.hasOwn(RULES[variant],value);
export const variantRuleName=(variant,value)=>isRuleSet(variant,value)?RULES[variant][value]:'';
export const variantRules=variant=>Object.hasOwn(RULES,variant)?Object.entries(RULES[variant]).map(([id,label])=>({id,label})):[];
export const defaultRuleSet=variant=>variantRules(variant)[0]?.id;
export const isJanggiSetup=value=>typeof value==='string'&&Object.hasOwn(JANGGI_SETUPS,value);
export const janggiSetupTurn=setup=>!setup?.b?'b':!setup?.w?'w':null;

export function variantAt(state){
  const variant=gameVariant(state),ruleSet=state.ruleSet??defaultRuleSet(variant);
  if(!isRuleSet(variant,ruleSet))throw new Error('지원하지 않는 경기 규칙입니다.');
  const position=new Janggi({ruleSet,setup:{w:state.setup?.w??'inner',b:state.setup?.b??'inner'}});
  for(const token of state.moves??[])position.move(token);
  return position;
}
