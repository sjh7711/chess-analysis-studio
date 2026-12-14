import { availableParallelism } from 'node:os';
import { readFile, writeFile } from 'node:fs/promises';
import { Chess, expectedPoints, parseInfo, positionCommand } from '../src/chess-core.js';
import { NodeEngineWorker } from './node-engine-worker.mjs';
import catalog from '../online/puzzle-catalog.json' with {type:'json'};

const cpuLimit = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)));
const workers = Number(process.env.PUZZLE_ANALYSIS_WORKERS ?? cpuLimit);
const limit = process.env.PUZZLE_ANALYSIS_LIMIT === undefined ? Infinity : Number(process.env.PUZZLE_ANALYSIS_LIMIT);
if (!Number.isInteger(workers) || workers < 1 || workers > cpuLimit || !(limit === Infinity || Number.isSafeInteger(limit) && limit > 0)) {
  throw Error('Invalid puzzle analysis options.');
}

function openEngine() {
  const engine = new NodeEngineWorker('stockfish-19-lite-single.js');
  function awaitOutput(token, commands, onInfo = () => {}) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error(`Stockfish did not return ${token}.`)), 30_000);
      engine.onerror = error => { clearTimeout(timeout); reject(error); };
      engine.onmessage = ({data}) => {
        if (data === token || data.startsWith(`${token} `)) {
          clearTimeout(timeout);
          resolve();
        } else onInfo(data);
      };
      for (const command of commands) engine.postMessage(command);
    });
  }
  return {
    async initialize() { await awaitOutput('uciok', ['uci']); },
    async analyze(position, multipv, nodes) {
      await awaitOutput('readyok', ['ucinewgame', `setoption name MultiPV value ${multipv}`, 'isready']);
      const depths = new Map();
      await awaitOutput('bestmove', [positionCommand(position), `go depth 18 nodes ${nodes}`], data => {
        const info = parseInfo(data, position.turn());
        if (!info) return;
        if (!depths.has(info.depth)) depths.set(info.depth, new Map());
        depths.get(info.depth).set(info.multipv, info);
      });
      for (const depth of [...depths.keys()].sort((a,b) => b-a)) {
        const lines = depths.get(depth);
        if (depth >= 9 && lines.size === multipv) return [...lines.values()].sort((a,b) => a.multipv-b.multipv);
      }
      return [];
    },
    close() { engine.terminate(); },
  };
}

function legalPrefix(position, pv, length) {
  const moves = [];
  try {
    for (const uci of pv.slice(0, length)) {
      if (position.isGameOver()) break;
      position.move(uci);
      moves.push(uci);
    }
    return moves;
  } finally {
    for (const move of moves) position.undo();
  }
}

const output = new URL('../online/puzzle-analysis.json', import.meta.url);
const idsFile = process.env.PUZZLE_ANALYSIS_IDS_FILE;
const requested = idsFile ? new Set(JSON.parse(await readFile(idsFile, 'utf8'))) : null;
const matchingRows = [...Object.values(catalog.puzzles), ...Object.values(catalog.retired ?? {})]
  .flat().filter(([id]) => !requested || requested.has(id));
if (requested && matchingRows.length !== requested.size) throw Error('Some requested puzzle IDs were not found.');
const rows = matchingRows.slice(0, limit);
const results = new Array(rows.length);
let index = 0, done = 0;
await Promise.all(Array.from({length:workers}, async () => {
  const engine = openEngine();
  try {
    await engine.initialize();
    while (index < rows.length) {
      const current = index++;
      const [id, fen, solution] = rows[current], correct = solution.split(' ');
      const chess = new Chess(fen), solver = chess.turn();
      const choices = chess.moves().length;
      const [best, runnerUp] = choices > 1 ? await engine.analyze(chess, 2, 72_000) : [];
      const distinct = best?.pv[0] === correct[0] && runnerUp &&
        expectedPoints(best.score, solver) - expectedPoints(runnerUp.score, solver) >= .08;
      const alternative = distinct ? legalPrefix(chess, runnerUp.pv, 6) : [];
      for (const uci of correct) chess.move(uci);
      const [followUp] = chess.isGameOver() ? [] : await engine.analyze(chess, 1, 24_000);
      const continuation = followUp ? legalPrefix(chess, followUp.pv, 6) : [];
      if (alternative.length || continuation.length) results[current] = [id, [alternative.join(' '), continuation.join(' ')]];
      done++;
      if (done % 300 === 0) console.log(`${done} / ${rows.length}`);
    }
  } finally { engine.close(); }
}));

if (Number.isFinite(limit)) {
  console.log(JSON.stringify({positions:done,alternatives:results.filter(row=>row?.[1][0]).length,continuations:results.filter(row=>row?.[1][1]).length}));
} else {
  const previous = requested ? JSON.parse(await readFile(output, 'utf8')) : {};
  for (const [id] of rows) delete previous[id];
  await writeFile(output, `${JSON.stringify({...previous,...Object.fromEntries(results.filter(Boolean))})}\n`);
}
