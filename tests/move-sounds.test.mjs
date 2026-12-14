import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MoveSounds, hasNewConfirmedMove } from '../src/move-sounds.js';
import { variantMoveCue } from '../src/variant-move-sounds.js';

test('only newly appended moves make live-game sounds, including a mating move and reconnect catch-up',()=>{
  const previous={id:'a',status:'active',moves:['e2e4','d7d5']};
  assert.equal(hasNewConfirmedMove(null,previous),false);
  assert.equal(hasNewConfirmedMove(previous,{...previous,revision:4}),false);
  assert.equal(hasNewConfirmedMove(previous,{...previous,moves:['e2e4']}),false);
  assert.equal(hasNewConfirmedMove(previous,{...previous,id:'b',moves:[...previous.moves,'e4d5']}),false);
  assert.equal(hasNewConfirmedMove(previous,{...previous,moves:['d2d4','d7d5','c2c4']}),false);
  assert.equal(hasNewConfirmedMove(previous,{...previous,status:'finished',moves:[...previous.moves,'e4d5']}),true);
  assert.equal(hasNewConfirmedMove(previous,{...previous,moves:[...previous.moves,'e4d5','d8d5']}),true);
});

function fixture(saved=null){
  let storage=saved,resume;
  const played=[],stopped=[],fetched=[],decoded=[];
  class AudioContext{
    state='running';currentTime=0;sampleRate=44100;destination={};
    resume(){return new Promise(resolve=>{resume=()=>{this.state='running';resolve();};});}
    async decodeAudioData(bytes){
      decoded.push(bytes);
      const wav=Buffer.from(bytes);
      assert.equal(wav.toString('ascii',0,4),'RIFF');
      assert.equal(wav.toString('ascii',8,12),'WAVE');
      assert.equal(wav.readUInt16LE(20),1);
      assert.equal(wav.readUInt16LE(22),1);
      assert.equal(wav.readUInt16LE(34),16);
      const samples=new Float32Array(wav.readUInt32LE(40)/2);
      for(let i=0;i<samples.length;i++)samples[i]=wav.readInt16LE(44+i*2)/32768;
      return {duration:samples.length/wav.readUInt32LE(24),getChannelData:()=>samples};
    }
    createBufferSource(){const source={connect(){},disconnect(){},start(){played.push(source.buffer);},stop(){stopped.push(source);}};return source;}
    createBuffer(channels,length,rate){const samples=new Float32Array(length);return {duration:length/rate,getChannelData:()=>samples};}
    createGain(){return {gain:{setValueAtTime(){}},connect(){},disconnect(){}};}
  }
  const host={AudioContext,localStorage:{getItem:()=>storage,setItem:(_,value)=>{storage=value;}},fetch:async url=>{
    fetched.push(url);
    const bytes=await readFile(new URL(url));
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  }};
  const sounds=new MoveSounds({host});
  return {sounds,host,played,stopped,fetched,decoded,get storage(){return storage;},resume:()=>resume()};
}

test('normal and capture use separate recorded WAV clips, cached once without overlapping playback',async()=>{
  const f=fixture();
  assert.equal(await f.sounds.play(),true);
  assert.equal(await f.sounds.play({captured:'p',flags:'e'}),true);
  assert.equal(f.played.length,2);
  assert.ok(f.played[0].duration<f.played[1].duration);
  assert.ok(f.played[1].duration<.4);
  assert.notDeepEqual(f.played[0].getChannelData(0),f.played[1].getChannelData(0));
  assert.equal(f.stopped.length,1);
  for(const buffer of f.played){
    const samples=buffer.getChannelData(0);
    assert.ok(samples.some(n=>n!==0));
    assert.ok(samples.every(n=>Number.isFinite(n)&&Math.abs(n)<=1));
  }
  await f.sounds.play();
  assert.equal(f.played[0],f.played[2]);
  assert.equal(f.decoded.length,2);
  assert.deepEqual(f.fetched.map(url=>new URL(url).pathname.split('/').at(-1)).sort(),['chess-capture.wav','chess-move.wav']);
});

test('muting while a recording is decoding cancels the pending sound',async()=>{
  const f=fixture();await f.sounds.prepare();
  let finish,started;
  const decoding=new Promise(resolve=>{started=resolve;});
  f.sounds.context.decodeAudioData=()=>{started();return new Promise(resolve=>{finish=resolve;});};
  const pending=f.sounds.play();await decoding;
  f.sounds.setEnabled(false);finish({duration:.24});
  assert.equal(await pending,false);
  assert.equal(f.played.length,0);
});

test('a failed recording fetch stays silent and can be retried',async()=>{
  const f=fixture(),fetch=f.host.fetch;
  f.host.fetch=async()=>({ok:false});
  assert.equal(await f.sounds.play(),false);
  assert.equal(f.played.length,0);
  f.host.fetch=fetch;
  assert.equal(await f.sounds.play(),true);
});

test('mute stops audio, persists on reload, and cancels a pending browser resume',async()=>{
  const f=fixture();await f.sounds.play();
  f.sounds.context.state='suspended';
  const pending=f.sounds.play({captured:'q'});
  f.sounds.setEnabled(false);f.resume();
  assert.equal(await pending,false);
  assert.equal(f.stopped.length,1);
  assert.equal(f.played.length,1);
  assert.equal(await fixture(f.storage).sounds.play(),false);
  f.sounds.setEnabled(true);
  assert.equal(await f.sounds.play(),true);
});

test('unsupported or blocked audio never prevents moving pieces',async()=>{
  assert.equal(await new MoveSounds({host:{}}).play(),false);
  const f=fixture();await f.sounds.prepare();
  f.sounds.context.state='suspended';f.sounds.context.resume=()=>Promise.reject(new Error('blocked'));
  assert.equal(await f.sounds.play(),false);
});

test('a special cue has a distinct audible tone and uses a local Korean voice when available',async()=>{
  const f=fixture(), spoken=[];
  assert.equal(await f.sounds.play({}, {cue:'장군'}),true);
  assert.ok(f.played[0].getChannelData(0).some(sample=>Math.abs(sample)>.1));
  let cancelled=0;
  const koreanVoice={lang:'ko-KR',localService:true};
  f.host.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
  f.host.speechSynthesis={
    getVoices:()=>[{lang:'ko-KR',localService:false},koreanVoice],
    speak:utterance=>spoken.push(utterance),
    cancel:()=>{cancelled++;},
  };
  assert.equal(await f.sounds.play({}, {cue:'장군'}),true);
  assert.equal(f.played[0],f.played[1]);
  assert.equal(spoken[0].text,'장군');
  assert.equal(spoken[0].voice,koreanVoice);
  f.sounds.setEnabled(false);
  assert.equal(cancelled,1);
  assert.equal(await f.sounds.play({}, {cue:'장군'}),false);
  assert.equal(spoken.length,1);
});

test('Janggi cues are based on the replayed position, including before a saved game ends',()=>{
  const janggi={variant:'janggi',ruleSet:'friendly',moves:['e4d4','e7d7']};
  assert.equal(variantMoveCue({...janggi,moves:['e4d4']}),undefined);
  assert.equal(variantMoveCue(janggi),'빅장');
  assert.equal(variantMoveCue({...janggi,moves:[...janggi.moves,'bikjang']}),undefined);
  const checking=['a1a2','e7e6','a2d2','pass','i1i2','pass','i2f2','pass','e4e5','pass','e5e6','pass','e6e7','pass','d2d10'];
  assert.equal(variantMoveCue({...janggi,moves:checking}),'장군');
  assert.equal(variantMoveCue({...janggi,moves:[...checking,'e9d10']}),undefined);
  const mate=['a1a2','c7b7','a2d2','f10e10','i1i2','b8b6','i2f2','pass','c4c5','pass',
    'c5c6','pass','c6c7','pass','c7c8','pass','d2d8'];
  assert.equal(variantMoveCue({...janggi,moves:mate.slice(0,-1)}),undefined);
  assert.equal(variantMoveCue({...janggi,status:'finished',reason:'외통',moves:mate}),'외통');
});
