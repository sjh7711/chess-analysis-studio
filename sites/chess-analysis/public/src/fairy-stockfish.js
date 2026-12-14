export const FAIRY_STOCKFISH_ASSETS='/engine/fairy-stockfish/';

let scriptPromise;

export function loadFairyStockfish(){
  if(!scriptPromise){
    scriptPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=FAIRY_STOCKFISH_ASSETS+'stockfish.js';
      const timer=setTimeout(fail,20000);
      function fail(){
        clearTimeout(timer);
        script.remove();
        reject(new Error('Fairy-Stockfish를 불러오지 못했습니다.'));
      }
      script.onload=()=>{
        clearTimeout(timer);
        if(typeof globalThis.Stockfish==='function')resolve(globalThis.Stockfish);
        else fail();
      };
      script.onerror=fail;
      document.head.append(script);
    }).catch(error=>{
      scriptPromise=null;
      throw error;
    });
  }
  return scriptPromise;
}

export async function createFairyWorker(signal){
  if(!globalThis.crossOriginIsolated||typeof globalThis.SharedArrayBuffer!=='function'){
    throw new Error('이 브라우저 환경에서는 Setup Chess 분석 엔진을 실행할 수 없습니다.');
  }
  const open=await loadFairyStockfish();
  signal.throwIfAborted();
  const worker={
    postMessage:command=>engine.postMessage(command),
    terminate:()=>engine.terminate(),
  };
  const engine=await open({
    locateFile:name=>new URL(FAIRY_STOCKFISH_ASSETS+name,location.origin).href,
    onAbort:message=>worker.onerror?.({message}),
  });
  if(signal.aborted){engine.terminate();signal.throwIfAborted();}
  engine.addMessageListener(data=>worker.onmessage?.({data}));
  return worker;
}
