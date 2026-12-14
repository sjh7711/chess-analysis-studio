import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewVariantGame} from '../online/variant-review.js';

const cp = value => ({type: 'cp', value});
const line = (tokens, score = cp(0)) => ({score, moves: tokens.map(uci => ({uci}))});
const report = (lines, depth = 12) => ({depth, lines});
const janggi = moves => ({variant: 'janggi', ruleSet: 'friendly', setup: {w: 'inner', b: 'inner'}, moves});

test('reviews every recorded move with one inspection per unique position and prefers a same-position comparison', async () => {
  const game = janggi(['a4a5', 'a7a6', 'c4c5']);
  const answers = [
    report([line(['c4c5', 'c7c6'], cp(150)), line(['a4a5'], cp(0))]),
    report([line(['a7a6', 'c4c5'], cp(180))]),
    report([line(['c4c5', 'c7c6'])]),
    report([line(['c7c6'])]),
  ];
  const observed = [], streamed = [];
  const entries = await reviewVariantGame(game, {
    analyzer: {async analyze({game}) {
      observed.push(game.history().length);
      return answers[game.history().length];
    }},
    onMove: (entry, index) => streamed.push([entry.ply, index]),
  });
  assert.deepEqual(observed, [0, 1, 2, 3]);
  assert.deepEqual(streamed, [[1, 0], [2, 1], [3, 2]]);
  assert.deepEqual(entries.map(entry => entry.grade), ['mistake', 'best', 'best']);
  assert.deepEqual(entries[0].alternative.map(move => move.uci), ['c4c5', 'c7c6']);
  assert.deepEqual(entries[0].response.map(move => move.uci), ['a7a6', 'c4c5']);
  assert.ok(entries.every(({title, text}) => /[가-힣]/.test(title) && /[가-힣]/.test(text)));
});

test('compares the opponent’s evaluation from the mover’s perspective and discards claims from an illegal line', async () => {
  const game = janggi(['a4a5']);
  const after = report([line(['a7a6'], cp(180))]);
  const analyze = async before => reviewVariantGame(game, {analyzer: {async analyze({game}) {
    return game.history().length ? after : before;
  }}});
  const [loss] = await analyze(report([line(['c4c5'], cp(70))]));
  assert.equal(loss.grade, 'blunder');
  const [unsound] = await analyze(report([line(['c4c5', 'c4b4'], cp(70))]));
  assert.equal(unsound.grade, 'neutral');
  assert.deepEqual(unsound.alternative.map(move => move.uci), ['c4c5']);
});

test('identifies a unique Janggi escape and an outer mate without searching those positions', async () => {
  const check = ['a1a2', 'e7e6', 'a2d2', 'pass', 'i1i2', 'pass', 'i2f2', 'pass',
    'e4e5', 'pass', 'e5e6', 'pass', 'e6e7', 'pass', 'd2d10', 'e9d10'];
  const mate = ['a1a2', 'c7b7', 'a2d2', 'f10e10', 'i1i2', 'b8b6', 'i2f2', 'pass',
    'c4c5', 'pass', 'c5c6', 'pass', 'c6c7', 'pass', 'c7c8', 'pass', 'd2d8'];
  const observed = [];
  const analyze = moves => reviewVariantGame(janggi(moves), {
    analyzer: {async analyze({game}) {
      const ply = game.history().length;
      observed.push(ply);
      return report([line([moves[ply] ?? game.moves()[0]])]);
    }},
  });
  const escape = (await analyze(check)).at(-1);
  assert.equal(escape.grade, 'forced');
  assert.match(escape.text, /장군을 피하는 유일한 수/);
  assert.ok(!observed.includes(check.length - 1));
  observed.length = 0;
  const finish = (await analyze(mate)).at(-1);
  assert.equal(finish.grade, 'win');
  assert.match(finish.text, /외통/);
  assert.ok(!observed.includes(mate.length));
});

test('cancellation stops analysis and prevents a late result from publishing an entry', async () => {
  const controller = new AbortController(), entries = [];
  const pending = reviewVariantGame(janggi(['a4a5']), {
    analyzer: {async analyze() {
      controller.abort();
      return report([line(['a4a5'])]);
    }},
    signal: controller.signal,
    onMove: entry => entries.push(entry),
  });
  await assert.rejects(pending, {name: 'AbortError'});
  assert.deepEqual(entries, []);
});
