import test from 'node:test';
import assert from 'node:assert/strict';
import {uciMove} from '../src/chess-core.js';
import {createInsightLine} from '../src/insight.js';
import {sample} from './fixtures/line-review.mjs';

const cases={
  'recapture-or-check-first':[
    'r3kbnr/pp3p1p/2p1p1p1/2n4b/B3P3/1PN1BP2/P1P3PP/R2K2NR w kq - 0 11',
    '47 g2g4 h5g4 f3g4 b7b5 g1f3 b5a4 e3d4 e6e5 d4e5 f7f6 e5d4 c5e6',
    '-99 e3c5 f8c5 g2g4 h5g4 f3g4 e8c8 d1e1 b7b5 c3b5 c6b5 a4b5 g8f6',
    '-104 f8c5 g2g4 e8c8 d1e1 h5g4 f3g4 b7b5 c3b5 c6b5 a4b5 g8f6 b5d3',
    '-87 a8d8 d1e1 f8c5 g2g4 h5g4 f3g4 c5b4 g1e2 b7b5 a2a3 b4e7 c3b5',
    '-104 f8c5 g2g4 e8c8 d1e1 h5g4 f3g4 b7b5 c3b5 c6b5 a4b5 g8f6 b5d3',
    '-125 g2g4 e8c8 d1e1 h5g4 f3g4 b7b5 c3b5 c6b5 a4b5 g8f6 b5d3 f6g4',
    'good',/캐슬링.*체크/,16,16,16,14
  ],
  'bishop-trade-allows-countercheck':[
    'r3k2r/pp3p1p/2p1pnp1/7b/Bb2P3/1PN2P2/P1P1N1PP/R3K2R w kq - 4 14',
    '-65 a2a3 b4c3 e2c3 b7b5 c3b5 c6b5 a4b5 e8e7 e4e5 f6d5 c2c4 d5f4',
    '-65 a2a3 b4c3 e2c3 b7b5 c3b5 c6b5 a4b5 e8e7 e4e5 f6d5 c2c4 d5f4',
    '-65 b4c3 e2c3 b7b5 c3b5 c6b5 a4b5 e8e7 e4e5 f6d5 c2c4 d5c3 g2g4',
    '-42 b4e7 g2g4 h5g4 f3g4 f6g4 b3b4 e7h4 e1d2 h4g5 d2e1 a8d8 e1f1',
    '-65 b4c3 e2c3 b7b5 c3b5 c6b5 a4b5 e8e7 e4e5 f6d5 c2c4 d5c3 g2g4',
    '-68 e2c3 b7b5 c3b5 c6b5 a4b5 e8e7 e4e5 f6d5 c2c4 d5c3 g2g4 h8d8',
    'good',/나이트.*체크/,16,16,16,16
  ],
  'take-pawn-before-minor-exchanges':[
    'r1bqk1nr/pppp2pp/5p2/3Pp3/1bBnP3/2N5/PPP2PPP/R1BQK1NR w KQkq - 3 6',
    '187 a2a3 b4d6 c1e3 a7a6 e3d4 e5d4 d1d4 b7b5 c4b3 g8e7 e1c1 e8g8',
    '19 d5d6 b7b5 c4g8 h8g8 g1e2 d4e2 e1e2 c8b7 c3b5 b4d6 d1d3 f6f5',
    '25 b7b5 c4g8 h8g8 c1e3 b4c3 b2c3 d4e6 d1h5 e8f8 g1e2 c8b7 e2g3',
    '43 b4d6 g1e2 d4e6 e1g1 g8e7 e2g3 g7g6 c3d5 e8g8 c1h6 f8f7 a2a4',
    '43 b4d6 g1e2 d4e6 e1g1 g8e7 e2g3 g7g6 c3d5 e8g8 c1h6 f8f7 a2a4',
    '52 g1e2 d4e2 d1e2 d8e7 c3d5 e7f8 e1g1 g8e7 f1d1 e8d8 a2a4 e7d5',
    'best',/폰.*비숍.*나이트/,16,16,16,16
  ],
  'choice-of-recapturing-piece':[
    'r3kb1r/ppp2p2/q6p/3pNb2/3P4/P1N1P3/1P3PPP/1R1QK2R w Kkq - 1 15',
    '340 d1f3 f5e6 c3d5 e8c8 d5f4 f8d6 f3e2 a6a5 b2b4 a5a3 f4e6 f7e6',
    '62 e3e4 d5e4 d1h5 a6e6 b1c1 c7c6 f2f4 f8g7 g2g4 f5g6 h5h4 f7f5',
    '80 f5e4 d1g4 a6e6 g4e6 f7e6 b1c1 c7c6 c3e4 d5e4 e1e2 f8g7',
    '84 d5e4 d1h5 a6e6 b1c1 c7c6 f2f4 e4f3 e1g1 f8g7 h5f3 g7e5 d4e5',
    '80 f5e4 d1g4 a6e6 g4e6 f7e6 b1c1 c7c6 c3e4 d5e4 e1e2 f8g7',
    '84 d1g4 a6e6 c3e4 d5e4 g4e6 f7e6 e1e2 h8g8 g2g3 e8c8 e2e3 f8g7',
    'good',/비숍.*나이트/,16,15,15,16
  ],
  'knight-check-enables-promotion-capture':[
    '2r5/P4kp1/7p/K4P2/2P5/2n5/5P2/8 w - - 1 45',
    '-707 c4c5 c3d5 a5b5 h6h5 c5c6 c8e8 b5a6 d5c7 a6b7 e8e7 f5f6 f7f6',
    '-714 a5b6 c3a4 b6b7 c8e8 a7a8b e8a8 b7a8 h6h5 a8b8 h5h4 b8c7 a4c5',
    '-681 c3a4 b6a5 c8a8 a5a6 h6h5 a6b7 a8e8 f5f6 g7g6 f2f4 e8f8 a7a8q',
    '-681 c8f8 b6a6 c3a4 a6b5 f8a8 b5a6 h6h5 a6b7 a8e8 f5f6 g7g6 f2f4',
    '-673 c3e4 f5f6 e4c5 f2f4 g7f6 f4f5 h6h5 b6b5 h5h4 b5b6',
    '-732 f2f3 e4c5 a7a8q c5d7 b6a7 c8a8 a7a8 d7b6 a8b7 b6c4 b7c6 c4e5',
    'best',/승격.*체크/,16,16,16,16
  ],
  'evade-and-fork-pawn':[
    '2K5/P4kp1/2n4p/5P2/8/8/5P2/8 w - - 1 50',
    '882 a7a8q c6e5 a8d5 f7f6 d5e6 f6g5 e6e5 g5h5 e5g7 h5h4 g7g3 h4h5',
    '882 a7a8q c6e5 a8d5 f7f6 d5e6 f6g5 e6e5 g5h5 e5g7 h5h4 g7g3 h4h5',
    '890 c6e7 c8d7 e7f5 a8e8 f7f6 f2f4 f5d4 e8e5 f6g6 e5d4 g6f5 d4e5',
    '961 f7f6 a8c6 f6e5 c6c4 h6h5 c8d7 h5h4 c4h4 e5d5 h4g4 d5c5 g4g7',
    '890 c6e7 c8d7 e7f5 a8e8 f7f6 f2f4 f5d4 e8e5 f6g6 e5d4 g6f5 d4e5',
    '812 c8d7 e7f5 a8a6 g7g6 a6e6 f7g7 e6e5 g7f7 e5c3 f5g7 c3c4 f7f6',
    'excellent',/동시에.*폰/,14,16,16,16
  ],
  'pawn-capture-queen-pursuit':[
    'Q1K5/4nkp1/7p/5P2/8/8/5P2/8 w - - 1 51',
    '812 c8d7 e7f5 a8a6 g7g6 a6e6 f7g7 e6e5 g7f7 e5c3 f5g7 c3c4 f7f6',
    '812 c8d7 e7f5 a8a6 g7g6 a6e6 f7g7 e6e5 g7f7 e5c3 f5g7 c3c4 f7f6',
    '899 e7f5 a8e8 f7f6 f2f4 f5d4 e8e5 f6g6 e5d4 g6f5 d4e5 f5g4 f4f5',
    '951 f7f6 a8a1 f6g5 a1g7 g5f4 g7g3 f4e4 g3e3 e4d5 e3e7',
    '899 e7f5 a8e8 f7f6 f2f4 f5d4 e8e5 f6g6 e5d4 g6f5 d4e5 f5g4 f4f5',
    '1003 a8e8 f7f6 f2f4 f5d4 e8e5 f6g6 e5d4 g6f5 d4e5 f5g4 f4f5 h6h5',
    'excellent',/폰.*퀸/,16,16,16,14
  ],
  'exchange-or-chase-queen':[
    'r1b1kbnr/pppp1ppp/2n2q2/4P3/8/2N2N2/PPP1PPPP/R1BQKB1R b KQkq - 0 4',
    '84 c6e5 c3d5 e5f3 g2f3 f6d8 c1f4 d7d6 d1d4 g8e7 e2e4 e7g6 f4g3',
    '84 c6e5 c3d5 e5f3 g2f3 f6d8 c1f4 d7d6 d1d4 g8e7 e2e4 e7g6 f4g3',
    '88 c3d5 e5f3 g2f3 f6d8 c1f4 d7d6 d1d4 g8e7 e1c1 e7d5 d4d5 c7c6',
    '74 f3e5 f6e5 f2f4 e5e6 e2e4 b7b6 f4f5 e6e5 d1f3 f8d6 g2g3 c8b7',
    '74 f3e5 f6e5 f2f4 e5e6 e2e4 b7b6 f4f5 e6e5 d1f3 f8d6 g2g3 c8b7',
    '83 f6e5 f2f4 e5e6 e2e4 b7b6 f4f5 e6e5 d1f3 f8d6 g2g3 c8b7 c1f4',
    'good',/나이트.*퀸/,16,16,16,16
  ],
  'queen-trade-enables-castle':[
    '3rkr2/p6p/2pbp1p1/1q2PpN1/b7/2P1p3/PP2Q1PP/R3K2R b KQ - 1 22',
    '-720 b5e5 e2c4 e5d5 c4d5 e6d5 e1g1 e8d7 b2b3 a4b5 f1e1 e3e2',
    '-720 b5e5 e2c4 e5d5 c4d5 e6d5 e1g1 e8d7 b2b3 a4b5 f1e1 e3e2',
    '-742 e2c4 e5d5 c4d5 e6d5 c3c4 d5c4 e1g1 d8d7 f1e1 d7e7 g5h7 e7h7',
    '-846 g5f3 e5e4 b2b3 a4b5 c3c4 d6b4 e1f1 b5a6 a2a3 b4a5 e2b2 d8d7',
    '-742 e2c4 e5d5 c4d5 e6d5 c3c4 d5c4 e1g1 d8d7 f1e1 d7e7 g5h7 e7h7',
    '-788 e5d5 c4d5 e6d5 e1g1 f8f7 g5f7 e8f7 g2g4 f5f4 a1e1 a4b5 e1e3',
    'excellent',/퀸.*캐슬링/,16,16,16,16
  ],
  'remove-rook-before-promotion':[
    '8/rR5p/3kp1p1/8/R1Pb4/4p3/4KpPP/8 w - - 0 47',
    '697 a4a7 h7h6 a7a6 d6e5 b7d7 g6g5 a6a5 e5e4',
    '694 b7a7 d4a7 a4a7 h7h5 a7a1 d6c7 e2e3 c7c8 e3e2 f2f1r e2f1 e6e5',
    '662 h7h6 a7f7 d6c5 a4a6 e6e5 a6g6 c5b4 g6c6',
    '663 h7h5 c4c5 d4c5 a7a6 d6e5 a6a5 e5d6 a4a1 c5d4 a1d1 e6e5',
    '645 d4a7 a4a7 f2f1q e2f1 h7h5 a7a1 e6e5 f1e2 g6g5 e2e3 h5h4 e3f2',
    '689 a4a7 d6e5 a7a5 e5f4 a5a1 f4e4 a1d1 g6g5 c4c5 g5g4 c5c6 g4g3',
    'best',/룩.*새 기물/,16,16,16,16
  ],
  'pursuit-before-promotion':[
    '8/8/8/6k1/2Np4/4r2p/PPBK4/8 b - - 1 44',
    '-561 e3e6 c2h7 h3h2 h7g8 e6c6 g8d5 c6c4 d5c4 h2h1q d2d3 g5f4 d3c2',
    '-422 e3e8 c2a4 e8e6 a4d7 h3h2 d7e6 h2h1q a2a4 h1g2 d2d3 g5f4 d3d4',
    '-421 c4d6 h3h2 c2e4 e8e6 b2b4 e6d6 b4b5 g5f4 e4h1',
    '-466 c2a4 e8e6 a4d7 h3h2 d7e6 h2h1q a2a4 g5f4 e6f7 h1h2 d2d3 h2h7',
    '-466 c2a4 e8e6 a4d7 h3h2 d7e6 h2h1q a2a4 g5f4 e6f7 h1h2 d2d3 h2h7',
    '-447 e8e6 a4d7 h3h2 d7e6 h2h1q a2a4 h1c6 e6g8 g5f6 d2d3 c6g2 g8h7',
    'best',/룩.*승격.*나이트/,16,15,15,16
  ],
  'chase-queen-before-regrouping':[
    'r3k2r/ppp2p1p/2nqpnp1/3p4/3P1Pb1/1NP2N2/PP2BPPP/R2Q1RK1 w kq - 5 11',
    '17 b3c5 b7b6 c5d3 g4f3 e2f3 e8g8 a1c1 c6e7 d3e5 c7c5 c3c4 a8c8',
    '13 d1d2 g4f3 e2f3 e8g8 b3c5 b7b6 c5d3 c6e7 d3e5 a8d8 f1e1 c7c5',
    '4 e8g8 b3c5 b7b6 c5d3 c6e7 f1e1 c7c5 d3e5 c5c4 e5g4 f6g4 b2b3',
    '4 b7b6 b3c1 c6e7 c1d3 e8g8 d3e5 c7c5 f1e1 c5c4 e5g4 f6g4 b2b3',
    '21 f6e4 d2e3 c6e7 f3g5 e4g5 e2g4 h7h5 g4d1 g5e4 b3c5 e4c5 d4c5',
    '24 d2e3 c6e7 e2b5 c7c6 f3e5 c6b5 e5g4 h7h5 g4e5 e4f6 f2f3 f6d7',
    'best',/퀸.*캐슬링/,16,16,16,16
  ],
  'knight-escape-creates-passer':[
    '6k1/2p3pp/8/1b1P4/3P1P2/1N4PK/3r4/8 b - - 3 37',
    '-663 b5d7 f4f5 d7f5 h3h4 d2d3 h4g5 d3b3 g5f5 b3g3 f5e6 g3a3 e6e7',
    '-612 d2d3 b3c5 d3d4 h3g2 d4d2 g2f3 d2d5 c5e6 b5d7 e6c7 d5d6 f3e3',
    '-599 b3c5 d3c3 c5e6 b5d7 f4f5 d7e6 d5e6 g8f8 h3g4 c3b3 f5f6',
    '-633 b3a5 d3a3 a5c6 b5c4 d5d6 c7d6 h3h4 g8f8 c6d8 a3b3 f4f5',
    '-599 b3c5 d3c3 c5e6 b5d7 f4f5 d7e6 d5e6 g8f8 h3g4 c3b3 f5f6',
    '-605 d3c3 h3g2 b5c4 g2f2 c4d5 f2e1 c3c5 d4c5 d5e6 e1e2',
    'excellent',/룩.*통과폰/,16,16,16,16
  ],
  'queen-defence-delays-castling':[
    'rnb2k1r/pp1p2p1/1b4B1/4pP2/1P5q/2N2N2/P4PPP/R1BQK2R b KQ - 2 11',
    '#-1 h4f2',
    '1066 h4b4 e1g1 b4e7 c3d5 b6c5 c1g5 e7d6 d1b3 b8c6 f1d1',
    '1089 e1g1 b8c6 d1d5 c6d8 c3e4 b4a5 d5b3 d7d5 c1a3 a5a3 b3a3 f8g8',
    '708 d1c2 b8c6 e1g1 d7d6 a1b1 b4c4 c1a3 c6d4 a3d6 f8g8 f3d4 e5d4',
    '730 d1d2 b8c6 a1b1 b4c4 c1a3 f8g8 d2d5 c4d5 c3d5 b6a5 e1f1 b7b6',
    '658 b8c6 a1b1 b4c4 c1a3 f8g8 d2d5 c4d5 c3d5 b6d8 e1g1 b7b6 d5e3',
    'good',/나이트.*캐슬링/,16,16,16,16
  ],
  'develop-and-guard-rook':[
    'r1b1k1r1/pp5p/3p1p2/q1p1p1p1/1b1PPP1Q/1P1P1N2/P2B2PP/RN1K3R w q - 0 14',
    '662 h4h5 e8d8 h5f7 c8g4 f7g8 d8c7 g8g7 c7b6',
    '632 h4h7 g8f8 h7g6 f8f7 f4g5 a5a6 g5f6 a6d3 d4e5 c8e6 g6g8 e8d7',
    '594 g8f8 f4e5 d6e5 h7h5 e8d8 d4d5 c8d7 f3e1 b4d2 b1d2 a5c3 a1c1',
    '677 c8e6 d4d5 e6d5 e4d5 e8c8 h7e4 b4d2 f3d2 c8b8',
    '677 c8e6 d4d5 e6d5 e4d5 e8c8 h7e4 b4d2 f3d2 c8b8',
    '684 d4d5 e6f7 f4e5 d6e5 h7f5 e8e7 h1f1 b4d2 f3d2 f7h5 d1c2',
    'best',/룩.*비숍.*캐슬링/,16,16,16,16
  ],
  'vacate-square-for-rook':[
    '3b1rk1/6pp/2p2n2/8/2KQ4/6q1/PPPP4/RN6 w - - 0 19',
    '-642 a2a4 f6e8 a1a3 g3b8 c4d3 e8d6 d4c5 b8b2 c5d6 b2b1 d6e6 g8h8',
    '-625 b1c3 d8e7 d4e3 g3g4 d2d4 f6d5 e3e4 g4c8 a2a4 e7f6 c4d3 d5c3',
    '-614 d8e7 b2b4 f8d8 d4e3 g3d6 a2a3 f6d5 e3e4 d5b4 a1h1 g7g6 h1e1',
    '-598 g3c7 c4b3 c7b8 d4b4 d8a5 b4b8 f8b8 b3c4 b8b2 a2a4 h7h5 a1f1',
    '-614 d8e7 b2b4 f8d8 d4e3 g3d6 a2a3 f6d5 e3e4 d5b4 a1h1 g7g6 h1e1',
    '-621 b2b4 f8d8 d4e3 g3d6 a2a3 f6d5 e3e4 d5b4 a1h1 h7h6 h1h6 g7h6',
    'excellent',/비숍.*룩.*퀸/,16,16,16,16
  ],
  'knight-threat-deflects-rook':[
    '8/6pk/7n/8/P1K4p/5R2/1PPP4/8 w - - 2 32',
    '696 a4a5 h6g4 c4b5 g4f6 f3h3 f6d5 h3h4 h7g6 a5a6 d5c7 b5c4 c7a6',
    '696 a4a5 h6g4 c4b5 g4f6 f3h3 f6d5 h3h4 h7g6 a5a6 d5c7 b5c4 c7a6',
    '749 h6g4 c4b5 g4f6 a5a6 f6e8 a6a7 e8d6 b5c5 d6e4 c5c6 e4d2 f3h3',
    '788 h6g8 f3e3 g8f6 a5a6 f6d7 c4b5 d7f6 c2c4 g7g5 a6a7 g5g4 e3e1',
    '749 h6g4 c4b5 g4f6 a5a6 f6e8 a6a7 e8d6 b5c5 d6e4 c5c6 e4d2 f3h3',
    '757 f3h3 g4e5 c4b5 e5f7 h3h4 h7g6 a5a6 f7d6 b5c5 d6c8 h4a4 c8a7',
    'excellent',/왕.*룩.*체크/,16,16,16,16
  ],
  'king-recapture-and-castle':[
    '2kr1bnr/Npp1q1pp/p1bp1p2/4p3/8/1P3N2/PBPQPPPP/R3KB1R b KQ - 1 10',
    '630 c8d7 a7c6 d7c6 e2e4 g7g6 f1e2 c6d7 b3b4 f6f5 e4f5 g6f5 f3e5',
    '630 c8d7 a7c6 d7c6 e2e4 g7g6 f1e2 c6d7 b3b4 f6f5 e4f5 g6f5 f3e5',
    '640 a7c6 d7c6 e1c1 c6b6 e2e4 b6a7 d2e1 c7c6 c2c4 g7g6 c1b1 f6f5',
    '507 d2b4 c6f3 g2f3 d6d5 f1h3 f6f5 h3f5 d7e8 b4b7 e7b4 b7b4 f8b4',
    '640 a7c6 d7c6 e1c1 c6b6 e2e4 b6a7 d2e1 c7c6 c2c4 g7g6 c1b1 f6f5',
    '629 d7c6 e2e4 c6d7 e1c1 g7g6 c1b1 d7c8 d2e1 c8b8 f3d2 f8h6',
    'excellent',/비숍.*나이트.*캐슬링/,16,16,16,16
  ],
  'bishop-misses-defensive-exchange':[
    'r3k2r/ppp2p1p/2n1bq1B/4p1NQ/1b6/2pB4/PPP2PPP/R4RK1 w kq - 4 14',
    '484 h6g7 e6g4 g7h8 f6f4 g5h3 g4h5 h3f4 e5f4 f1e1 e8f8 h8c3 b4c3',
    '341 b2c3 b4c3 g5e6 f6e6 d3f5 e6c4 a1d1 h8g8 d1d7 c6e7 f1d1 c3d4',
    '410 b4f8 h6f8 e8f8 f2f4 e5f4 g5h7 h8h7 h5h7 e6d5 h7f5 f6f5 d3f5',
    '443 b4c3 g5e4 f6g6 h5h4 f7f5 e4c3 h8g8 g2g3 a8d8 h6e3 d8d3 c2d3',
    '443 b4c3 g5e4 f6g6 h5h4 f7f5 e4c3 h8g8 g2g3 a8d8 h6e3 d8d3 c2d3',
    '540 h6g7 e6g4 g7h8 f6f4 g5h3 f4h2 g1h2 g4h5 a1b1 e8e7 h8g7 h5g6',
    'good',/비숍.*룩/,16,16,16,16
  ],
  'development-vacates-pawn':[
    'rnbqkb1r/ppp2ppp/5n2/3p4/3P4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 5',
    '29 c1g5 c7c6 e2e3 h7h6 g5h4 c8f5 d1f3 f5g6 h4f6 d8f6 f3f6 g7f6',
    '18 g1f3 f8e7 c1f4 e8g8 e2e3 f6h5 f4e5 f7f6 e5g3 c7c6 f1d3 b8d7',
    '18 f8e7 c1f4 f6h5 f4e5 b8c6 e5g3 e8g8 e2e3 c8g4 a2a3 c6a5 f1e2',
    '18 c7c6 c1f4 f8d6 f4d6 d8d6 e2e3 e8g8 d1c2 c8e6 f1d3 g7g6 e1g1',
    '17 c8f5 d1b3 b8c6 c1g5 c6a5 b3a4 c7c6 g5f6 g7f6 e2e3 f8e7 f3h4',
    '20 d1b3 b8c6 e2e4 f6e4 b3b7 f5d7 b7b3 f8b4 f1d3 a8b8 b3c2 b4a5',
    'good',/비숍.*폰/,16,16,16,16
  ],
  'rook-escapes-knight-fork':[
    '1r4k1/5ppp/2R5/4nN2/1p2P3/1K6/6PP/8 w - - 1 26',
    '-62 c6c5 e5d3 c5c7 h7h6 f5d6 b8a8 b3c4 d3e5 c4b4 a8a2 g2g3 a2h2',
    '-94 c6a6 g7g6 f5e3 e5d3 a6c6 b8a8 e3c2 a8d8 c6c4 g8g7 g2g3',
    '-92 g7g6 f5d6 g8f8 a6a5 f8e7 d6f5 e7f6 f5e3 h7h5 h2h4 b8e8 e3d5',
    '-80 e5d3 a6a5 g7g6 f5d6 b8d8 d6c4 d8c8 e4e5 c8d8 c4e3 g8g7 a5d5',
    '-80 e5d3 a6a5 g7g6 f5d6 b8d8 d6c4 d8c8 e4e5 c8d8 c4e3 g8g7 a5d5',
    '-85 a6a5 g7g6 f5d6 b8d8 d6c4 g8f8 a5d5 d8d5 e4d5 f8e7 c4e3 e7d6',
    'good',/왕.*룩.*나이트/,16,16,16,15
  ],
  'pawn-grab-leaves-knight-fork':[
    'r1bqk1nr/ppp2ppp/8/P2N4/2n5/P7/2P1PPPP/R1BQKBNR w KQkq - 1 8',
    '685 c1f4 c4d6 d1d4 c8e6 d4g7 e6d5 g7h8 f7f6 h8h7 c7c6 h7h5 e8e7',
    '669 e2e4 c7c6 f1c4 c6d5 d1d5 d8d5 c4d5 g8f6 g1e2 c8g4 f2f3 f6d5',
    '663 c7c6 f1c4 c6d5 c4b5 c8d7 b5d7 d8d7 g1e2 a8d8 e1g1 g8f6 e4e5',
    '690 c4a5 c1b2 g8e7 d5e3 c8e6 d1d8 a8d8 f2f3 e7c6 h2h4 a5c4 f1c4',
    '690 c4a5 c1b2 g8e7 d5e3 c8e6 d1d8 a8d8 f2f3 e7c6 h2h4 a5c4 f1c4',
    '828 c1f4 g8f6 d5c7 e8e7 d1d8 h8d8 c7a8 f6e4 f4c7 d8d5 f2f3 e4c3',
    'good',/퀸.*룩.*반격/,16,16,16,16
  ],
  'knight-first-then-rook':[
    '2r1k1nr/ppp2pp1/4q3/n2N3p/4P3/P3BN2/2PQ1PPP/R4RK1 b k - 3 14',
    '737 a5c4 d2b4 c4e3 d5e3 a7a5 b4a4 e6c6 a4c6 b7c6 f1b1 g8f6 e4e5',
    '1022 e6e4 d2a5 b7b6 a5a6 e4d5 a6c8 d5d8 c8b7 g8e7 f1e1 e8g8',
    '1091 d2a5 b7b6 a5a6 e4d5 a6c8 d5d8 c8a6 g8f6 a1d1 d8a8',
    '994 a1e1 a5c4 d2d1 c4e3 e1e3 e4e3 d5e3 g8e7 d1a1 e8g8 f1d1 c8d8',
    '1091 d2a5 b7b6 a5a6 e4d5 a6c8 d5d8 c8a6 g8f6 a1d1 d8a8',
    '1010 b7b6 a5a6 e4d5 a6c8 d5d8 c8b7 g8e7 f1d1 d8c8 b7c8 e7c8 e3f4',
    'excellent',/나이트.*룩/,15,16,16,16
  ],
  'force-rook-trade-before-recapture':[
    'B4rk1/p4ppp/3p1n2/q7/8/3Q4/NPP2PPP/2KRR3 w - - 1 18',
    '913 a8d5 f8c8 d3a3 a5a3 b2a3 g7g6 a2b4 f6d5 d1d5 g8g7 d5d3',
    '642 a2c3 f8a8 d3d6 a8c8 c1b1 h7h6 f2f3 c8c3 d6d8 a5d8 d1d8 g8h7',
    '732 f8a8 d3b5 a5b6 e1e2 g8f8 d1d3 b6b5 c3b5 a8c8 b5d6 c8d8',
    '814 a5g5 c1b1 f8a8 c3e4 f6e4 d3e4 a8b8 e4a4 h7h6 b2b3 g5g2',
    '898 a5a1 c1d2 a1b2 d1b1 b2b1 e1b1 f8a8 d2c1 h7h6 d3b5 a8c8 c3d5',
    '782 c1d2 a1b2 d1b1 b2b1 e1b1 f8a8 c3d5 f6g4 d5e7 g8f8 d3h7 f8e7',
    'excellent',/퀸.*룩.*비숍/,14,15,15,14
  ],
  'bishop-retreat-concedes-pawn':[
    '2rb1qrk/3b1p1p/p2ppp2/1p6/2P1PP2/1PN1QN2/P5PP/3RR1K1 w - - 0 21',
    '-38 e3a7 d7c6 a7a6 f8g7 e1e2 f6f5 f3d4 c6a8 c3b5 a8e4 a6c8 d8f6',
    '-38 e3a7 d7c6 a7a6 f8g7 e1e2 f6f5 f3d4 c6a8 c3b5 a8e4 a6c8 d8f6',
    '-33 d8a5 a7d7 a5c3 e1e2 b5c4 f4f5 e6e5 e2c2 c4b3 a2b3 c3b4 c2c8',
    '-24 c8c7 a7a6 b5c4 b3c4 f6f5 d1d3 d7c6 g2g3 f5e4 c3e4 c6b7',
    '-40 d8c7 a7a6 b5c4 b3c4 f8h6 g1h1 h6f4 a6b7 c7a5 b7d7 a5c3 e1e2',
    '-54 g1h1 f8g7 e1g1 b5c4 b3c4 g7h6 a7a6 h6f4 c3b5',
    'good',/비숍.*폰/,15,16,16,15
  ],
  'escape-and-take-two-pawns':[
    '1rb1k1nr/p1p1q1pp/5p2/3P4/Q4B2/2P5/P3BPPP/R3K1NR b KQk - 4 14',
    '663 e7d7 a4d1 g8e7 g1f3 d7d5 e1g1 d5d1 f1d1 c8g4 d1e1 e8g8 e2c4',
    '686 c8d7 a4c2 e7a3 f4c1 a3a5 g1f3 g8e7 e1g1 d7a4 c2d2 e7d5 f3d4',
    '686 a4c2 e7a3 f4c1 a3a4 c2a4 d7a4 c3c4 e8d8 c1d2 g8e7 g1f3',
    '633 a4d1 e7e4 f4e3 d7a4 e2f3 e4e3 f2e3 a4d1 a1d1 g8h6 g1e2 h6f5',
    '642 a4a7 b8b6 a7c7 b6b2 f4c1 b2e2 g1e2 d7g4 c7e7 g8e7 c1e3',
    '623 b8b2 f4c1 b2c2 c1e3 g8h6 e2h5 g7g6 h5f3',
    'best',/퀸.*룩.*폰/,16,16,16,16
  ],
};

function repeatRanking(x){
  const {move,before,after,ctx}=x,review=after.moveReview;
  const result=structuredClone({score:before.score,depth:before.depth,lines:before.lines,
    bestmove:before.bestmove,engineBestmove:before.bestmove,multipvComplete:true});
  review.rankingReview={
    version:1,scope:'unrestricted-root',fen:move.before,afterFen:move.after,
    uci:uciMove(move),configKey:before.configKey,startFen:ctx.game.startFen,
    historyMoves:[uciMove(ctx.previousMove)],beforeDepth:before.depth,beforeScore:before.score,
    beforeBestmove:before.bestmove,playedScore:review.score,playedDepth:review.depth,
    playedPv:review.pv,playedSource:review.source,requestedDepth:before.depth,
    requestedMultipv:2,movetime:1200,searchMoves:null,status:'complete',result,
  };
  return result;
}

for(const [kind,data] of Object.entries(cases)){
  test('comparative activity: '+kind,()=>{
    const x=sample(data);
    if(kind==='remove-rook-before-promotion')repeatRanking(x);
    const insight=x.explain();
    assert.equal(insight.grade.key,data[7]);
    assert.equal(insight.grade.evidence?.kind,kind);
    assert.match(insight.summary,data[8]);
    for(const which of ['alternative','response']){
      const branch=insight.grade.evidence.branches[which];
      const core=createInsightLine({...x.ctx,insight},which);
      assert.ok(core.steps.length>=branch.end);
      assert.deepEqual(core.steps.map(uciMove),branch.pv.slice(0,core.steps.length));
      assert.equal(core.steps[0].before,which==='response'?x.move.after:x.move.before);
      const full=createInsightLine({...x.ctx,insight},which,'full');
      assert.deepEqual(full.steps.map(uciMove),branch.pv);
    }
  });
}


test('a later checking fork needs a legal knight move and enough of the independent reply',()=>{
  const kind='knight-threat-deflects-rook';
  for(const change of [
    x=>x.after.lines[0].pv.length=3,
    x=>x.after.lines[0].pv[1]='g4g6',
    x=>x.before.lines[1].pv.length=2,
    x=>x.after.multipvComplete=false,
    x=>x.before.configKey='changed',
    x=>x.after.moveReview.depth--,
    x=>x.after.moveReview.fen=x.move.after,
  ]){
    const x=sample(cases[kind]);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});

test('do not reuse a stale unrestricted root or merge the two rook captures',()=>{
  const kind='remove-rook-before-promotion';
  const x=sample(cases[kind]),root=repeatRanking(x);
  const review=x.explain(),line=createInsightLine({...x.ctx,insight:review},'response');
  assert.deepEqual(line.steps.map(m=>m.san).slice(0,3),['Rxa7','f1=Q+','Kxf1']);
  root.lines[1].pv.pop();
  assert.notEqual(x.grade().evidence?.kind,kind);
});

test('the pursuit needs both branches through capture of the chased rook or knight',()=>{
  const kind='pursuit-before-promotion';
  for(const change of [
    x=>x.after.lines[0].pv.length=3,
    x=>x.before.lines[0].pv.length=5,
    x=>x.after.moveReview.pv.length=4,
  ]){
    const x=sample(cases[kind]);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});

test('a transposition after a queen capture includes the identical recapture on both boards',()=>{
  const x=sample([
    'r3kb1r/ppp2p2/q6p/3pNb2/3PP3/P1N5/1P3PPP/1R1QK2R b Kkq - 0 15',
    '80 f5e4 d1g4 a6e6 g4e6 f7e6 b1c1 c7c6 c3e4 d5e4 e1e2',
    '80 f5e4 d1g4 a6e6 g4e6 f7e6 b1c1 c7c6 c3e4 d5e4 e1e2',
    '84 d1g4 a6e6 c3e4 d5e4 g4e6 f7e6 e1e2 h8g8 g2g3 e8c8',
    '76 d1h5 a6e6 b1c1 f8d6 c3b5 e4g6 h5e2 e8c8 e2e3 a7a6',
    '80 c3e4 d5e4 d1g4 a6e6 g4e6 f7e6 b1c1 f8d6 c1c4 h8g8',
    '67 d5e4 d1h5 a6e6 b1c1 f8d6 e1g1 d6e5 h5e5 e6e5 d4e5',
    null,null,16,16,16,15
  ]);
  const insight=x.explain();
  assert.equal(insight.grade.evidence?.kind,'same-exchange-by-transposition');
  for(const [which,end] of [['response',5],['alternative',6]]){
    assert.equal(insight.grade.evidence.branches[which].end,end);
    const line=createInsightLine({...x.ctx,insight},which);
    assert.equal(line.steps[end-1].san,'fxe6');
  }
});

test('countercheck comparison counts the bishop and both pawns only when the line contains the recaptures',()=>{
  const x=sample(cases['bishop-trade-allows-countercheck']);
  const insight=x.explain();
  const line=createInsightLine({...x.ctx,insight},'alternative');
  assert.deepEqual(line.steps.slice(0,5).map(s=>s.san),['Be7','g4','Bxg4','fxg4','Nxg4']);
  assert.match(insight.summary,/폰 두 개/);
  x.before.lines[1].pv.length=3;
  assert.doesNotMatch(x.explain().summary,/폰 두 개/);
});
