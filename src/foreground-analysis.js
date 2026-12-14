import { reviewMove } from './review.js';

// One foreground lease includes the parent evaluation and move comparison.
// A branch can therefore receive a grade before the original review reaches it.
export async function analyzeForeground(worker, { chess, parent, before, cached, move,
  options, parentOptions=options, comparisonOptions=options, overviewOptions=options, overview=false,
  configKey, force=false, isCached=()=>false, signal } = {}) {
  const check = () => signal?.throwIfAborted();
  const evaluate = async (position,settings) => {
    check();
    await worker.reset?.();
    check();
    const result=await worker.analyze(position,settings);
    check();
    return {...result,requestedDepth:options.depth,configKey,...(overview?{overview:true}:{})};
  };
  check();
  if(move && parent && !isCached(before,-1))before=await evaluate(parent,parentOptions);
  let result=!force && isCached(cached,0) ? {...cached} : await evaluate(chess,options);
  check();
  if(move && parent && isCached(before,-1)) {
    result=await reviewMove(worker,parent,before,result,move,before.overview?overviewOptions:comparisonOptions);
    check();
  }
  return {before,result};
}
