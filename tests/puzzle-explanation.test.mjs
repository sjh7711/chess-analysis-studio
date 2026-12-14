import test from 'node:test';
import assert from 'node:assert/strict';
import { explainPuzzleSolution, explainPuzzleStep } from '../online/puzzle-explanation.js';

test('a puzzle explanation connects the fork, legal defenses, and the engine alternative',()=>{
  const fen='1r3k1r/pNqnppb1/6pn/2p3Np/7P/2P2Q2/PP3PP1/R1B1K2R w KQ - 3 16';
  const solution=['g5e6','f8g8','e6c7'];
  assert.equal(explainPuzzleSolution({status:'active',fen,solution}),null);
  const alternative=['b7d8','c7e5','c1e3','b8d8','e1c1','f8e8'];
  const explanation=explainPuzzleSolution({status:'finished',fen,solution,alternative});
  assert.equal(explanation.first,'Ne6+');
  assert.deepEqual(explanation.moves.map(move=>move.san),['Ne6+','Kg8','Nxc7']);
  assert.match(explanation.summary,/f8의 왕을 체크하는 동시에 c7의 퀸/);
  assert.match(explanation.response,/Kg8.*어느 응수에도 Nxc7로 c7의 퀸/);
  assert.match(explanation.outcome,/9점/);
  assert.match(explanation.alternative.text,/Nd8.*Qe5\+.*Rxd8.*3점 손해/);
  assert.match(explainPuzzleStep(explanation.moves,3),/Nxc7.*퀸을 잡습니다/);
});

test('a one-move finish explains the verified checkmate',()=>{
  const game={status:'finished',fen:'7k/6pp/8/8/8/8/6PP/4R1K1 w - - 0 1',solution:['e1e8']};
  const explanation=explainPuzzleSolution(game);
  assert.equal(explanation.first,'Re8#');
  assert.match(explanation.summary,/체크메이트/);
  assert.match(explanation.summary,/g7·h7.*e8의 룩.*g8/);
  assert.doesNotMatch(explanation.summary,/기물 점수/);
});

test('a forced mate in two accounts for both king evasion and a pawn block',()=>{
  const game={status:'finished',fen:'5Q2/pbp3np/1p1pq1pk/1P6/P6P/6K1/8/8 w - - 0 33',solution:['f8f4','g6g5','f4g5']};
  const explanation=explainPuzzleSolution(game);
  assert.match(explanation.summary,/어느 응수에도 2수 안에 체크메이트/);
  assert.match(explanation.response,/g5.*Qxg5#.*다른 합법 응수/);
  assert.match(explanation.outcome,/2수 안에 강제 메이트.*Qxg5#/);
});

test('a quiet push explains the rook check and shows the complete promotion exchange',()=>{
  const game={status:'finished',fen:'8/7k/R6p/3p4/5r2/2P1p2P/P5P1/6K1 b - - 0 40',solution:['e3e2','a6e6','f4f1'],
    continuation:['g1h2','e2e1q','e6e1','f1e1','g2g4','e1e2']};
  const explanation=explainPuzzleSolution(game);
  assert.match(explanation.response,/e2의 폰을 겨냥.*Rf1\+로 먼저 체크/);
  assert.deepEqual(explanation.extension.slice(-3).map(move=>move.san),['e1=Q','Rxe1','Rxe1']);
  assert.match(explanation.outcome,/퀸으로 승격.*f1의 룩.*4점/);
});

test('a capture that is immediately recaptured is explained as an even exchange',()=>{
  const game={status:'finished',fen:'3r2k1/8/8/3q4/8/8/8/3Q2K1 w - - 0 1',solution:['d1d5']};
  const explanation=explainPuzzleSolution(game);
  assert.match(explanation.outcome,/Rxd5.*기물 점수 차이는 그대로/);
  assert.doesNotMatch(explanation.outcome,/9점/);
});
