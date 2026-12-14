import { Chess, classifyMove } from '../../src/chess-core.js';
import { explainMove } from '../../src/insight.js';

// The previous position, the opponent's move with its expected reply,
// the two candidates and the fresh analysis of the actual reply are
// separate records. Scores use the White perspective.
export function sample([fen,prior,opponent,main,second,actual,child,,,childDepth=16,depth=16,playedDepth=depth,previousDepth=depth]){
  const configKey='tactics';
  function line(source,multipv=1){
    const [value,...pv]=source.split(' ');
    const score=value.startsWith('#')?{type:'mate',value:Number(value.slice(1)),winner:value[1]==='-'?'b':'w'}:{type:'cp',value:Number(value)};
    return {score,depth,pv,multipv};
  }
  function result(source){
    const l=line(source);
    return {score:l.score,depth,configKey,bestmove:l.pv[0],multipvComplete:true,lines:[l]};
  }
  const previous=result(prior),before=result(main),after=result(child);
  previous.depth=previous.lines[0].depth=previousDepth;
  after.depth=after.lines[0].depth=childDepth;
  before.lines.push(line(second,2));
  const board=new Chess(fen);
  function play(root,next,source){
    const {pv,score}=line(source),uci=pv[0];
    next.moveReview={version:1,configKey,fen:board.fen(),uci,depth,beforeDepth:depth,
      beforeScore:root.score,beforeBestmove:root.bestmove,pv,score,
      source:uci===root.bestmove?'best':root.lines[1]?.pv[0]===uci?'candidate':'search'};
    return board.move(uci);
  }
  const previousMove=play(previous,before,opponent),move=play(before,after,actual||second);
  before.moveReview.depth=before.moveReview.beforeDepth=previousDepth;
  after.moveReview.depth=playedDepth;
  const game={startFen:fen,moves:[previousMove,move]};
  const ctx={game,index:2,moves:game.moves,moveIndex:1,previous,previousMove,before,after};
  return {ctx,previous,before,after,move,grade:()=>classifyMove(before,after,move,ctx),explain:()=>explainMove(move,before,after,ctx)};
}
