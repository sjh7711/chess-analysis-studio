import { Janggi } from './janggi.js';
import { FAIRY_STOCKFISH_ASSETS as ENGINE_ASSETS, loadFairyStockfish } from './fairy-stockfish.js';

const NET_FILE='janggi-9991472750de.nnue';
const ENGINE_NAME='Fairy-Stockfish';
const MOVE_PATTERN=/^([a-i](?:10|[1-9]))([a-i](?:10|[1-9]))$/;
const LOAD_TIMEOUT=20000;
const STOP_TIMEOUT=750;

function abortError(){
  return new DOMException('장기 분석을 취소했습니다.','AbortError');
}

function waitUnlessAborted(promise,signal){
  if(signal.aborted){
    promise.catch(()=>{});
    return Promise.reject(abortError());
  }
  return new Promise((resolve,reject)=>{
    const cancel=()=>reject(abortError());
    signal.addEventListener('abort',cancel,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));
  });
}

async function openBrowserEngine(signal){
  if(!globalThis.crossOriginIsolated||typeof globalThis.SharedArrayBuffer!=='function'){
    throw new Error('이 브라우저 환경에서는 장기 분석 엔진을 실행할 수 없습니다.');
  }
  const [stockfish,network]=await Promise.all([
    waitUnlessAborted(loadFairyStockfish(),signal),
    fetch(ENGINE_ASSETS+NET_FILE,{signal}).then(response=>{
      if(!response.ok)throw new Error('장기 평가 모델을 불러오지 못했습니다.');
      return response.arrayBuffer();
    }),
  ]);
  const engine=await waitUnlessAborted(stockfish({
    locateFile:name=>new URL(ENGINE_ASSETS+name,window.location.origin).href,
  }).then(engine=>{
    if(signal.aborted)engine.terminate();
    return engine;
  }),signal);
  try{
    engine.FS.writeFile('/'+NET_FILE,new Uint8Array(network));
    return engine;
  }catch(error){
    engine.terminate();
    throw error;
  }
}

function engineMove(game,uci){
  if(uci!=='pass'&&uci!=='bikjang')return uci;
  const color=game.turn();
  const board=game.board();
  for(let row=0;row<board.length;row++){
    const file=board[row].findIndex(piece=>piece?.type==='k'&&piece.color===color);
    if(file>=0){
      const square=String.fromCharCode(97+file)+(board.length-row);
      return square+square;
    }
  }
  throw new Error('장기판에서 궁의 위치를 찾을 수 없습니다.');
}

function prepare(game){
  const config=game.configuration();
  const history=game.history({verbose:true}).map(move=>move.uci);
  const preceding=new Janggi(config);
  const start=preceding.fen().replace(/[eE]/g,piece=>piece==='e'?'b':'B')+' - - 0 1';
  const played=[];
  for(const uci of history){
    played.push(engineMove(preceding,uci));
    preceding.move(uci);
  }
  return {
    config, history,
    variant:config.ruleSet==='points'?'janggi':'janggitraditional',
    position:'position fen '+start+(played.length?' moves '+played.join(' '):''),
    roots:[...new Set(game.moves().map(uci=>engineMove(game,uci)))],
  };
}

function parseLine(message){
  if(!message.startsWith('info ')||/\b(?:upperbound|lowerbound)\b/.test(message))return null;
  const depth=Number(message.match(/\bdepth (\d+)/)?.[1]);
  const rank=Number(message.match(/\bmultipv (\d+)/)?.[1]??1);
  const score=message.match(/\bscore (cp|mate) (-?\d+)/);
  const pv=message.match(/\bpv (.+)$/)?.[1].trim().split(/\s+/);
  if(!depth||!rank||!score||!pv?.length)return null;
  return {rank,depth,score:{type:score[1],value:Number(score[2])},pv};
}

function replayLine(config,history,line){
  const game=new Janggi(config);
  for(const uci of history)game.move(uci);
  const moves=[];
  for(const uci of line.pv){
    const parts=uci.match(MOVE_PATTERN);
    if(!parts||game.outcome())break;
    const token=parts[1]===parts[2]&&engineMove(game,'pass')===uci
      ?(game.bikjang()?'bikjang':'pass')
      :uci;
    try{moves.push(game.move(token));}
    catch{break;}
  }
  return moves.length?{depth:line.depth,score:moves.length===line.pv.length?line.score:null,moves}:null;
}

function uciCommand(engine,commands,receive,timeoutMs,signal,{searching=false}={}){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(abortError());return;}
    let timer=setTimeout(()=>finish(new Error('장기 분석 응답 시간이 초과되었습니다.')),timeoutMs);
    function finish(error,value){
      clearTimeout(timer);
      engine.removeMessageListener(message);
      signal?.removeEventListener('abort',stop);
      if(error)reject(error);
      else resolve(value);
    }
    function stop(){
      if(!searching){finish(abortError());return;}
      clearTimeout(timer);
      timer=setTimeout(()=>finish(new Error('장기 분석 엔진이 정지 요청에 응답하지 않았습니다.')),STOP_TIMEOUT);
      try{engine.postMessage('stop');}
      catch(error){finish(error);}
    }
    function message(line){
      try{
        const result=receive(line);
        if(result!==undefined)finish(signal?.aborted?abortError():null,result);
      }catch(error){finish(error);}
    }
    engine.addMessageListener(message);
    signal?.addEventListener('abort',stop,{once:true});
    try{for(const command of commands)engine.postMessage(command);}
    catch(error){finish(error);}
  });
}

async function configure(engine,signal){
  let variants='';
  await uciCommand(engine,['uci'],line=>{
    if(line.startsWith('option name UCI_Variant '))variants=line;
    if(line==='uciok')return true;
  },LOAD_TIMEOUT,signal);
  if(!/\bvar janggi(?: |$)/.test(variants)||!/\bvar janggitraditional(?: |$)/.test(variants)){
    throw new Error('설치된 엔진에서 장기 규칙을 지원하지 않습니다.');
  }
  await uciCommand(engine,[
    'setoption name Threads value 1',
    'setoption name Hash value 16',
    'setoption name EvalFile value /'+NET_FILE,
    'isready',
  ],line=>line==='readyok'?true:undefined,LOAD_TIMEOUT,signal);
}

async function search(engine,state,{depth,lineCount,timeMs,timeoutMs,signal}){
  const multiPV=Math.min(lineCount,state.roots.length);
  const iterations=new Map();
  const commands=[
    'setoption name UCI_Variant value '+state.variant,
    'setoption name MultiPV value '+multiPV,
    state.position,
    `go depth ${depth} movetime ${timeMs} searchmoves ${state.roots.join(' ')}`,
  ];
  const best=await uciCommand(engine,commands,message=>{
    if(message.startsWith('bestmove '))return message.split(' ')[1];
    const line=parseLine(message);
    if(!line||line.rank>multiPV)return;
    if(!iterations.has(line.depth))iterations.set(line.depth,new Map());
    iterations.get(line.depth).set(line.rank,line);
  },timeoutMs,signal,{searching:true});
  if(!state.roots.includes(best))throw new Error('이 국면에서 장기 엔진의 추천 수를 계산할 수 없습니다.');
  const depths=[...iterations.keys()].sort((a,b)=>b-a);
  const selected=depths.find(depth=>iterations.get(depth).size===multiPV)??depths[0];
  const lines=[...(iterations.get(selected)?.values()??[])]
    .sort((a,b)=>a.rank-b.rank)
    .map(line=>replayLine(state.config,state.history,line))
    .filter(Boolean);
  if(!lines.length)throw new Error('이 국면에서 재생할 수 있는 추천 수순을 찾지 못했습니다.');
  return {engine:ENGINE_NAME,depth:selected,lines};
}

export function createJanggiAnalyzer({openEngine=openBrowserEngine}={}){
  let engine=null;
  let boot=null;
  let latest=null;
  let queue=Promise.resolve();
  let closed=false;

  async function getEngine(){
    if(engine)return engine;
    const controller=new AbortController();
    boot=controller;
    const timer=setTimeout(()=>controller.abort(),LOAD_TIMEOUT);
    let opened;
    try{
      opened=await openEngine(controller.signal);
      if(closed||controller.signal.aborted)throw abortError();
      await configure(opened,controller.signal);
      if(closed||controller.signal.aborted)throw abortError();
      engine=opened;
      return engine;
    }catch(error){
      opened?.terminate();
      if(controller.signal.aborted&&!closed)throw new Error('장기 분석 엔진을 시작하는 데 시간이 초과되었습니다.');
      if(error.name==='AbortError'||/^(?:장기|이 브라우저|설치된)/.test(error.message)){
        throw error;
      }
      throw new Error('장기 분석 엔진을 불러오지 못했습니다.',{cause:error});
    }finally{
      clearTimeout(timer);
      boot=null;
    }
  }

  return {
    async analyze({game,depth=12,lineCount=3,timeMs=1500,timeoutMs=8000,signal}){
      if(closed||signal?.aborted)throw abortError();
      latest?.abort();
      const controller=new AbortController();
      latest=controller;
      const active=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
      const outcome=game.outcome();
      if(outcome)return {engine:ENGINE_NAME,depth:0,lines:[],outcome};
      const state=prepare(game);
      if(!state.roots.length)return {engine:ENGINE_NAME,depth:0,lines:[]};
      if(![depth,lineCount,timeMs,timeoutMs].every(value=>Number.isSafeInteger(value)&&value>0)){
        throw new Error('장기 분석 옵션이 올바르지 않습니다.');
      }
      const work=queue.then(async()=>{
        if(active.aborted)throw abortError();
        const current=await getEngine();
        if(active.aborted)throw abortError();
        try{
          return await search(current,state,{depth,lineCount,timeMs,timeoutMs,signal:active});
        }catch(error){
          if(error.name!=='AbortError'&&engine===current){
            engine=null;
            current.terminate();
          }
          throw error;
        }
      });
      queue=work.catch(()=>{});
      return waitUnlessAborted(work,active);
    },
    dispose(){
      closed=true;
      latest?.abort();
      boot?.abort();
      engine?.terminate();
      engine=null;
    },
  };
}
