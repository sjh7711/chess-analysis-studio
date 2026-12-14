import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Janggi } from '../src/janggi.js';
import { explainJanggiMove } from '../src/janggi-review.js';

function gameAt(history,config){
  const game=new Janggi(config);
  for(const uci of history)game.move(uci);
  return game;
}

function explain(history,uci,{config,grade='neutral',alternative=[],response=[]}={}){
  const before=gameAt(history,config);
  const after=gameAt(history,config);
  const move=after.move(uci);
  const alternateGame=gameAt(history,config);
  const responseGame=gameAt([...history,uci],config);
  return explainJanggiMove({before,after,move,grade,
    alternative:alternative.map(uci=>alternateGame.move(uci)),
    response:response.map(uci=>responseGame.move(uci)),
  });
}

test('quiet moves describe development and label Han soldiers correctly',()=>{
  assert.deepEqual(explain([],'b1c3',{grade:'best'}),{
    title:'초 마 b1 → c3',text:'뒷줄의 마를 c3 칸으로 전개합니다.',
  });
  assert.doesNotMatch(explain(['b1c3','pass'],'c3b1').text,/궁성/);
  assert.deepEqual(explain(['a4a5'],'a7a6'),{
    title:'한 병 a7 → a6',text:'병을 한 칸 전진시킵니다.',
  });
});

test('cannon commentary names the real screen and target',()=>{
  assert.match(explain(['c4b4','a7b7'],'b3b7').text,/b4의 졸을 발판으로 삼아 포로 b7의 병을 잡습니다/);
  assert.match(explain(['b1c3','pass','b3d3','pass','f1f2','pass'],'d3f1').text,/e2의 궁을 발판으로 삼아 포를 f1 칸으로/);
});

test('the review can identify the only escape and a real outer mate',()=>{
  const check=['a1a2','e7e6','a2d2','pass','i1i2','pass','i2f2','pass','e4e5','pass',
    'e5e6','pass','e6e7','pass','d2d10'];
  assert.match(explain(check,'e9d10',{grade:'forced'}).text,/d10의 차를 잡습니다. 장군을 피하는 유일한 수/);
  const mate=['a1a2','c7b7','a2d2','f10e10','i1i2','b8b6','i2f2','pass','c4c5','pass',
    'c5c6','pass','c6c7','pass','c7c8','pass'];
  assert.match(explain(mate,'d2d8',{grade:'win'}).text,/장군을 피할 수 없는 외통입니다. 초가 이깁니다/);
});

test('bikjang setup, resolution, draw and points endings have their own explanations',()=>{
  const facing=['e4d4','e7d7'];
  assert.match(explain(facing.slice(0,1),facing[1]).text,/상대가 빅장을 풀지 않으면 무승부/);
  assert.match(explain(facing,'e2f2').text,/궁을 옮겨 빅장을 풉니다/);
  assert.match(explain(facing,'bikjang').text,/빅장을 받아들여 무승부/);
  assert.match(explain(facing,'bikjang',{config:{ruleSet:'points'}}).text,/초 72점, 한 73.5점으로 한이 이깁니다/);
  assert.match(explain(['pass'],'pass').text,/양쪽이 연달아 한 수씩 쉬어 무승부/);
  const cycle=['a1a2','a10a9','a2a1','a9a10'];
  assert.match(explain([...cycle,...cycle.slice(0,3)],cycle[3]).text,/같은 기물 배치와 차례가 세 번/);
});

test('a weak move explanation gives the real response, recapture and alternative',()=>{
  const history=['a4a5','a7a6','c4b4','pass'];
  const {text}=explain(history,'b4b5',{grade:'mistake',response:['a6a5','b5a5'],alternative:['a5a6']});
  assert.match(text,/한이 a6의 병으로 a5의 졸을 잡을 수 있습니다/);
  assert.match(text,/같은 칸에서 병을 되잡을 수 있습니다/);
  assert.match(text,/대안으로 a5의 졸로 a6의 병을 바로 잡을 수 있습니다/);
  assert.doesNotMatch(text,/손해|잃/);
});

test('insufficient engine evidence is distinguished from a verified tactic',()=>{
  assert.match(explain([],'e4e5',{grade:'unavailable'}).text,/졸을 한 칸 전진시킵니다. 이 수를 비교할 엔진 수순이 부족/);
  assert.match(explain([],'e4e5',{grade:'inaccuracy'}).text,/평가가 떨어진 이유를 특정할 수순이 부족/);
});
