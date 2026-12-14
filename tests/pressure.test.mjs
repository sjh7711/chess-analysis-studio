import test from 'node:test';
import assert from 'node:assert/strict';
import {uciMove} from '../src/chess-core.js';
import {createInsightLine} from '../src/insight.js';
import {sample} from './fixtures/line-review.mjs';

const cases={
  'pawn-push-costs-castling':[
    'r1bqkbnr/pppp2pp/5p2/3Pp3/2BnP3/2N5/PPP2PPP/R1BQK1NR b KQkq - 2 5',
    '103 a7a6 a2a4 f8b4 c1e3 d7d6 e3d4 e5d4 d1d4 g8e7 c4b3 b4c5 d4d2',
    '185 f8b4 a2a3 b4d6 g1f3 d4f3 d1f3 a7a6 c1e3 b7b5 c4b3 g8e7 h2h4',
    '187 a2a3 b4d6 c1e3 a7a6 e3d4 e5d4 d1d4 b7b5 c4b3 g8e7 e1c1 e8g8',
    '135 f2f4 b7b5 c4d3 g8h6 g1f3 d4f3 d1f3 e8g8 f4f5 h6f7 d3b5 a8b8',
    '19 d5d6 b7b5 c4g8 h8g8 g1e2 d4e2 e1e2 c8b7 c3b5 b4d6 d1d3 f6f5',
    '25 b7b5 c4g8 h8g8 c1e3 b4c3 b2c3 d4e6 d1h5 e8f8 g1e2 c8b7 e2g3',
    'blunder',/캐슬링.*캐슬링/,16,16,16,16
  ],
  'queen-trade-cannot-stop-promotion':[
    '3Q4/p6p/5p2/p3k1p1/8/P1N5/2p1KPPP/1q5r b - - 7 34',
    '-1513 b1e1 e2d3 e1d1 c3d1 c2d1q d3c4 d1d8 f2f4 g5f4 c4b5 h1b1 b5a4',
    '-490 b1b3 f2f4 g5f4 d8e7 e5f5 e7h7 f5e6 h7e4 e6f7 e4h7 f7e8 h7h8',
    '-614 f2f4 g5f4 d8e7 e5f5 e7h7 f5e6 h7e4 e6d7 e4h7 d7d8 h7d3 d8e8',
    '-762 d8a5 e5e6 c3a2 b3c4 e2e3 h1d1 f2f3 c4d3 e3f2 d1f1 f2g3 d3d6',
    '-1069 d8d5 b3d5 c3d5 c2c1q d5e3 c1b2 e2f3 e5e6 a3a4 b2b7 f3e2 b7a6',
    '-1571 b3d5 c3d5 e5d5 e2f3 c2c1q h2h3 c1a3 f3g4 a3a4 f2f4 g5f4',
    'inaccuracy',/퀸.*체크/,16,14,14,16
  ],
  'king-threat-creates-pawn-race':[
    '8/p7/8/p6p/2k1PKp1/P5P1/7P/8 w - - 1 56',
    '678 e4e5 c4c5 f4f5 h5h4 g3h4 a7a6 e5e6 c5c6 f5f6 g4g3 h2g3 c6d5',
    '678 e4e5 c4c5 f4f5 h5h4 g3h4 a7a6 e5e6 c5c6 f5f6 g4g3 h2g3 c6d5',
    '778 c4c5 f4f5 a5a4 e5e6 c5c6 f5g6 c6d5 e6e7 d5c4 e7e8q c4b3 e8f7',
    '802 c4d5 f4f5 d5c4 e5e6 c4b3 f5f4 b3c3 e6e7 c3d3 e7e8q d3d2 e8h5',
    '802 c4d5 f4f5 d5c4 e5e6 c4b3 f5f4 b3c3 e6e7 c3d3 e7e8q d3d2 e8h5',
    '716 f4f5 h5h4 g3h4 d5c5 e5e6 c5c6 f5f6 g4g3 h2g3 c6b5 e6e7 b5a4',
    'best',/통과폰.*공격/,16,14,14,16
  ],
  'queen-retreat-cedes-castling-tempo':[
    'r3kb1r/pppq1p2/7p/3ppb2/8/P1NPPN2/1P3PPP/1R1QK2R w Kkq - 0 13',
    '42 f3e5 d7e6 e5f3 e6a6 b1c1 e8c8 d3d4 h8g8 f3h4 f5d3 g2g3 c8b8',
    '42 f3e5 d7e6 e5f3 e6a6 b1c1 e8c8 d3d4 h8g8 f3h4 f5d3 g2g3 c8b8',
    '53 d7e6 e5f3 e6a6 b1c1 e8c8 d3d4 h8g8 f3h4 f5d3 g2g3 c8b8 c3e2',
    '114 d7d6 f2f4 c7c6 e1g1 f8g7 d1f3 e8g8 e3e4 d6c5 g1h1 d5e4 d3e4',
    '114 d7d6 f2f4 c7c6 e1g1 f8g7 d1f3 e8g8 e3e4 d6c5 g1h1 d5e4 d3e4',
    '137 f2f4 f8g7 e1g1 c7c6 d1f3 d6e7 e3e4 d5e4 f3g3 h8g8 d3e4 e8c8',
    'mistake',/나이트.*캐슬링/,16,16,16,16
  ],
  'pawn-instead-of-queen-trade':[
    'r3kb1r/ppp2p2/q6p/3pN3/3PN3/P7/1P3PPP/1R1QK2R b Kkq - 0 16',
    '67 d5e4 d1h5 a6e6 b1c1 f8d6 e1g1 d6e5 h5e5 e6e5 d4e5 e8c8 c1c4',
    '67 d5e4 d1h5 a6e6 b1c1 f8d6 e1g1 d6e5 h5e5 e6e5 d4e5 e8c8 c1c4',
    '96 d1g4 a6e6 g4e6 f7e6 e1g1 a8d8 b1d1 f8g7 f1e1 e8g8 e1e4 c7c5',
    '48 d1h5 a6e6 b1c1 f8d6 e1g1 d6e5 h5e5 e6e5 d4e5 e8c8 c1c4 d8d2',
    '16 b1c1 f8g7 c1c7 e8g8 d1c2 f8d8 c7c4 b7b5 c4c6 a6a5 c2c3 a5c3',
    '10 f8g7 c1c7 e8g8 d1c2 a8d8 c7c4 a6b6 c2c3 b6d6 e1g1 b7b5 c4b4',
    'inaccuracy',/퀸.*캐슬링/,15,15,15,16
  ],
  'same-pawn-after-queen-swap':[
    '4k2N/ppb5/7p/1q6/1P1rpP2/P7/6PP/2Q1K2R w K - 0 25',
    '215 c1c7 b5d3 e1f2 e4e3 f2g3 e3e2 g3f2 d4e4 c7c8 e8e7 c8b7 e7d6',
    '215 c1c7 b5d3 e1f2 e4e3 f2g3 e3e2 g3f2 d4e4 c7c8 e8e7 c8b7 e7d6',
    '217 b5d3 e1f2 d4c4 c7e5 e8d7 h1e1 c4c2 f2g1 c2g2 g1h1 d3d2 e5f5',
    '532 b5f5 e1g1 e4e3 f1e1 f5e4 c7f7 e8d8 f7f6 d8d7 f6g6 d7e7 g6g7',
    '528 b5d7 c7d7 d4d7 e1f2 d7d2 f2e3 d2g2 h1c1 e8f8 c1c7 f8g8 h8f7',
    '603 c7b8 d7d8 b8d8 d4d8 h8g6 e8f7 g6e5 f7f6 e1f2 d8d2 f2e3 d2g2',
    'inaccuracy',/룩.*폰/,16,16,16,16
  ],
  'deflection-before-promotion':[
    '8/b4r1p/4p1p1/P3k3/8/2PRp3/4KpPP/7R w - - 1 40',
    '41 h1b1 e5f4 a5a6 e6e5 d3d1 f7f6 b1b4 f4g5 b4a4 h7h5 a4a5 g5f5',
    '-2 c3c4 f7b7 d3e3 a7e3 e2e3 b7a7 e3f2 a7a5 f2f3 a5a3 f3g4 e5f6',
    '0 f7b7 d3e3 a7e3 e2e3 b7b2 h1f1 b2a2 f1f2 a2a3 e3d2 a3a2',
    '58 e5e4 d3a3 a7c5 a3a2 g6g5 a5a6 h7h5 h1d1 f7a7 a2a5',
    '85 a7d4 h1d1 d4c5 d3b3 f7f4 d1c1 f2f1r c1f1 f4c4 b3b1 c4c2 e2f3',
    '101 h1d1 d4c5 d3b3 f7f4 d1c1 e5d6 a5a6 e6e5 b3b5 d6c6 b5a5 f4f7',
    'mistake',/비숍.*승격/,15,16,16,14
  ],
  'rook-round-trip-against-passer':[
    '8/2r4p/4p1p1/P3k3/2Pb4/R3p3/4KpPP/7R w - - 3 42',
    '41 a3a4 d4c5 h1a1 c7d7 a4a2 e5e4 a5a6 d7a7 a2a5 c5b4 a5b5 f2f1r',
    '41 a3a4 d4c5 h1a1 c7d7 a4a2 e5e4 a5a6 d7a7 a2a5 c5b4 a5b5 f2f1r',
    '85 d4c5 a5a6 e5e4 h1a1 c7a7 a4a5 c5b4 a5a2 b4c5 h2h3 e6e5 a2a5',
    '88 e5e4 a5a6 d4c5 h1a1 c7a7 a4a5 c5b4 a5a2 b4c5 h2h3 h7h5 a2a5',
    '157 c7b7 a4a2 b7c7 h1c1 e5e4 a5a6 d4c5 a2a5 c5b6 a5b5 b6c5 c1b1',
    '146 a4a2 e5e4 a5a6 b7c7 h1c1 d4c5 a2a5 h7h5 c1a1 c5a7 c4c5 e6e5',
    'mistake',/룩.*통과폰/,16,16,16,15
  ],
  'bishop-exchange-concedes-checks':[
    'rnbqk1nr/ppppb2p/8/3P1pB1/4p3/5N2/PPP2PPP/RN1QKB1R w KQkq - 2 8',
    '121 g5e7 d8e7 f3d4 g8f6 b1c3 e7e5 d1d2 f6d5 c3d5 e5d5 f1e2 e8g8',
    '108 f3e5 e7b4 g5d2 b4d2 d1d2 d7d6 e5c4 d8f6 b1c3 f6h6 c4e3 e8d8',
    '105 e7b4 g5d2 b4d2 d1d2 d7d6 e5c4 b8d7 b1c3 d8f6 e1c1 g8e7 c3b5',
    '161 g8f6 b1c3 e8g8 g5h6 d7d6 h6f8 e7f8 e5c4 f8h6 f1e2 a7a6 a2a4',
    '921 e7g5 d1h5 e8e7 h5g5 e7e8 g5h5 e8e7 h5f7 e7d6 e5c4 d6c5 f7f5',
    '992 d1h5 e8e7 h5g5 e7e8 g5h5 e8e7 d5d6 e7f6 h5h4 f6e5 h4d8 b8c6',
    'mistake',/비숍.*체크/,16,16,16,16
  ],
  'queen-tempo-costs-castling':[
    'r1b1k2r/2p2ppp/p1nq1n2/1p1p4/3PpN2/1BP1P3/PP3PPP/RN1QK2R b KQkq - 3 12',
    '-69 h7h5 a2a4 a8b8 h2h4 c6e7 b1d2 c8g4 d1c1 e8g8 a4b5 a6b5 b3d1',
    '-27 c6a5 f4h5 h8g8 b1d2 c8g4 h5f6 g7f6 f2f3 e4f3 d2f3 h7h5 e1g1',
    '-34 b1d2 c8g4 d1c1 g4d7 b3d1 g7g5 f4e2 h7h5 h2h4 g5h4 e2f4 a5c4',
    '-35 f4h5 h8g8 h2h3 c8e6 b1d2 e8c8 b3c2 c8b7 e1g1 f6h5 d1h5 g7g5',
    '-91 a2a4 c8g4 d1c2 g7g5 f4e2 h7h5 h2h3 g4e2 e1e2 e8f8 b1d2 f8g7',
    '-86 c8g4 d1c2 g7g5 f4e2 g4e2 e1e2 e8g8 b1d2 f6d7 b3a2 f7f5 e2e1',
    'mistake',/퀸.*캐슬링/,16,16,16,16
  ],
  'adjacent-pawns-get-moving':[
    '3r4/p7/8/4R3/3k1P1P/2n2KP1/8/8 w - - 5 37',
    '56 g3g4 d8b8 g4g5 b8b1 g5g6 c3d5 f3g4 b1f1 g4g5 d5f4 e5f5 f4e6',
    '56 g3g4 d8b8 g4g5 b8b1 g5g6 c3d5 f3g4 b1f1 g4g5 d5f4 e5f5 f4e6',
    '65 d8a8 e5a5 a8b8 g4g5 c3d5 a5a4 d4c5 a4e4 a7a5 h4h5 a5a4 e4a4',
    '92 d8h8 h4h5 c3b1 e5e2 b1c3 e2h2 h8f8 h5h6 c3e4 h6h7 e4g5 f3g3',
    '109 c3d5 g4g5 a7a5 h4h5 d4c4 f3g4 a5a4 g5g6 a4a3 e5e4 c4b3 e4e1',
    '128 g4g5 a7a5 h4h5 d4c4 g5g6 a5a4 h5h6 a4a3 e5d5 c4d5 g6g7 a3a2',
    'mistake',/폰 두 개/,16,15,15,16
  ],
  'queen-raid-before-castling':[
    'rnbqk1nr/pp5p/3p1pp1/2p1p3/1bB1PP1Q/3P4/PPPB2PP/RN2K1NR b KQkq - 1 7',
    '143 d8e7 g1e2 c8e6 c4e6 e7e6 e1g1 b8c6 f4e5 d6e5 e2c3 e8c8 c3d5',
    '151 b8c6 g1e2 d8e7 e1g1 c8e6 c4e6 e7e6 f4e5 d6e5 e2c3 e8c8 c3d5',
    '162 c2c3 b4a5 g1f3 d8e7 e1g1 c8e6 b1a3 e8c8 h4f2 e6c4 a3c4 a5c7',
    '140 g1e2 f6f5 h4f2 b4d2 b1d2 g8f6 e1g1 d8e7 a1e1 c8d7 f4e5 d6e5',
    '83 c4g8 h8g8 h4h7 c8e6 c2c3 b4a5 h7b7 d8c7 b7c7 a5c7 g1f3 a8b8',
    '93 h8g8 c2c3 b4a5 h4h7 c8e6 h7b7 c6e7 f4e5 d6e5 b1a3 a8b8 b7a6',
    'mistake',/폰 두 개.*캐슬링/,16,16,16,16
  ],
  'retreat-keeps-bishop-pair':[
    'r1bqk1nr/pp1p1ppp/2pb4/8/3pPN2/8/PPPP1PPP/R1BQKB1R w KQkq - 2 7',
    '15 d2d3 d6c7 g2g3 g8f6 f1g2 d7d5 e1g1 d5e4 d3e4 e8g8 h2h3 h7h6',
    '14 g2g3 d6c7 f1g2 d7d5 e4d5 c7f4 g3f4 g8e7 d5c6 e7c6 e1g1',
    '20 d6f4 g3f4 d7d5 d2d3 d8h4 h1g1 g8f6 d1f3 g7g6 c1d2 c8g4 f3g3',
    '24 g8e7 d2d3 e8g8 f1g2 d6f4 c1f4 d7d5 e1g1 d5e4 d3e4 c8e6 d1h5',
    '92 d6e7 f1g2 d7d6 c2c3 d4c3 b2c3 g8f6 d1c2 e8g8 e1g1 f8e8 a2a4',
    '89 f1g2 d7d6 c2c3 d4c3 b2c3 g8f6 d2d4 e8g8 e1g1 d6d5 e4e5 f6e4',
    'inaccuracy',/비숍.*나이트/,16,16,16,16
  ],
  'remove-knight-before-pawn-falls':[
    '8/8/5R2/8/2N5/1pr5/7k/1K4R1 w - - 5 63',
    '592 g1g7 c3g3 f6h6 g3h3 h6h3 h2h3 g7b7 b3b2 c4e5',
    '529 f6f1 b3b2 g1h1 h2g3 b1b2 c3c4 h1g1 g3h2 g1g7 c4b4 b2c2 b4a4',
    '525 b3b2 g1h1 h2g3 f1g1 g3f2 b1b2 c3f3 g1g5 f2e2 g5e5 e2f2',
    '586 c3c4 g1g5 c4c2 f1f6 h2h1 f6h6 c2h2 h6b6 h2e2 g5h5 h1g1 h5b5',
    '586 c3c4 g1g5 c4c2 f1f6 h2h1 f6h6 c2h2 h6b6 h2e2 g5h5 h1g1 h5b5',
    '525 g1g5 c4c2 f1f7 h2h1 f7h7 c2h2 h7e7 h2c2 e7e1 h1h2 g5g4 c2f2',
    'best',/나이트.*통과폰/,16,16,16,16
  ],
  'king-approach-before-rook-swap':[
    '6R1/8/8/8/8/1p5r/1K3R2/7k w - - 6 67',
    '536 f2f1 h1h2 f1f2 h2h1 f2f4 h3h2 b2b3 h2h3 b3a4 h3h7 f4b4 h7a7',
    '540 g8b8 h3g3 f2f1 h1g2 b8f8 g3g6 f8f2 g2g3 f2d2 g6g5 f1g1 g3f4',
    '508 h3h2 f2h2 h1h2 b8b3 h2g2 b2c1 g2f1 b3b2 f1g1 b2c2 g1f1 c2h2',
    '552 h1g1 f2d2 h3h2 b8g8 g1h1 d2h2 h1h2 b2b3 h2h3 b3c3 h3h2 c3d3',
    '552 h1g1 f2d2 h3h2 b8g8 g1h1 d2h2 h1h2 b2b3 h2h3 b3c3 h3h2 c3d3',
    '530 f2f7 g1h1 b8b4 h3g3 f7c7 h1h2 c7c5 h2h1 b2a3 g3g8 c5h5 h1g1',
    'best',/룩.*폰/,16,16,16,16
  ],
  'rook-activation-leaves-wing-pawn':[
    '5Q1k/6pp/5n2/8/2K5/6q1/PPPP4/R7 b - - 0 23',
    '614 f6g8 f8c5 g8f6 c5c8 f6g8 a2a4 h7h5 a4a5 g3e5 c8c5 e5b2 c5h5',
    '614 f6g8 f8c5 g8f6 c5c8 f6g8 a2a4 h7h5 a4a5 g3e5 c8c5 e5b2 c5h5',
    '615 f8c5 g3g4 c4b3 g4f3 c2c3 h7h5 c5e3 f3f5 a2a4 h5h4',
    '612 a2a4 h7h5 a4a5 h5h4 a5a6 g3e5 f8c5 e5b2 c5d4 b2c2 c4b4 h8h7',
    '521 a1f1 g3e5 a2a4 e5b2 c4d3 h7h6 c2c3 b2b3 f8f4 b3e6 f4c4 e6g6',
    '579 g3e5 b2b4 h7h5 f8f5 e5e2 c4b3 g8e7 f5d3 e2d3 c2d3 g7g5 a2a4',
    'good',/옆 폰/,16,16,16,16
  ],
  'rook-creates-second-pawn-target':[
    '5Rn1/6pk/8/7p/P1K5/8/1PPP4/8 b - - 1 30',
    '605 g8e7 a4a5 e7c6 a5a6 h5h4 f8f1 g7g5 f1h1 h7g6 b2b4 g5g4 b4b5',
    '682 h5h4 a4a5 g8e7 f8f4 e7g6 f4f1 g6e5 c4b5 g7g5',
    '669 a4a5 g8f6 a5a6 f6d7 f8f1 d7b6 c4d3 g7g5 d3e2 g5g4 f1a1 g4g3',
    '619 f8f1 g7g5 a4a5 h7g6 a5a6 g8e7 c4d3 e7c6 d3e2 g5g4 e2f2 g6g5',
    '498 f8f3 g8e7 a4a5 e7c6 f3h3 c6a5 c4d3 g7g5 b2b4 a5b7 b4b5 b7d6',
    '539 g8e7 b2b4 h7h6 f3e3 e7f5 e3e1 g7g5 a4a5 f5d6 c4d3 h4h3 a5a6',
    'excellent',/룩.*폰/,16,16,16,16
  ],
  'block-check-and-countercheck':[
    '1k6/1pp5/p7/7P/8/P2PQ3/KP4P1/5q2 b - - 0 32',
    '152 f1f7 a2b1 f7f1 e3c1 f1g2 c1e1 g2g8 h5h6 g8g6 e1e3 b8a8 b1a1',
    '152 f1f7 a2b1 f7f1 e3c1 f1g2 c1e1 g2g8 h5h6 g8g6 e1e3 b8a8 b1a1',
    '126 a2a1 f7f1 a1a2 f1f7 a2b1 f7f1 e3c1 f1g2 b1a1 g2h3 h5h6 h3h5',
    '125 a2b1 f7f1 e3c1 f1g2 b1a1 g2h3 h5h6 h3h5 c1e3 h5h1 a1a2 h1d5',
    '22 b2b3 f7h5 e3f3 h5g5 f3e2 b7b6 a3a4 a6a5 a2b2 g5c5 e2f3',
    '24 f7h5 e3f3 h5h2 f3f8 b8a7 f8f2 b7b6 a3a4 h2h5 a2b2 h5e5 d3d4',
    'inaccuracy',/체크.*퀸/,16,16,16,15
  ],
  'check-develops-opponent':[
    'rn2kbnr/p2bpppp/2p5/q7/PppPP3/5N2/1P2NPPP/R1BQKB1R w KQkq - 2 8',
    '259 e2g3 c4c3 f1c4 e7e6 e1g1 g8f6 f3e5 d7c8 b2c3 b4c3 d1f3 c8a6',
    '256 f3e5 c4c3 b2c3 e7e6 e2g3 g8f6 e5c4 a5c7 d1f3 c6c5 c1f4 c7b7',
    '236 g8f6 e5c4 a5d8 e2g3 h7h5 f1d3 h5h4 g3e2 h4h3 g2g3 d7e6 d1c2',
    '250 c4c3 b2c3 e7e6 e5c4 a5d8 e2g3 b4c3 f1d3 f8b4 e1g1 g8e7 e4e5',
    '420 b4b3 e2c3 g8f6 f1c4 e7e6 e1g1 f8e7 d1b3 d7c8 c1e3 e8g8 f1d1',
    '433 c1d2 a5c7 e2f4 e7e6 d1f3 d7c8 f1c4 g8f6 e1g1 f8d6',
    'inaccuracy',/나이트.*폰/,16,15,15,16
  ],
  'retreat-enables-rook-counterplay':[
    'r1bqk2r/ppp2p1p/2n1pp2/3p4/1b1P1B2/2NB4/PPP2PPP/R2QK1NR w KQkq - 0 8',
    '522 a2a3 b4a5 f4e3 e6e5 d3b5 h8g8 g2g3 e8f8 b2b4 a5b6 b5c6 b7c6',
    '416 f4h6 c6d4 g1e2 d4e2 d1e2 c8d7 a2a3 b4e7 a1d1 f6f5 h6f4 d5d4',
    '376 c6d4 a2a3 b4d6 g1f3 d4f3 d1f3 f6f5 e1c1 c8d7 h6f4 e6e5 f4g3',
    '472 h8g8 g1e2 e6e5 e1g1 c8e6 g1h1 f6f5 d4e5 d5d4 c3b5',
    '491 e6e5 a2a3 b4e7 d3b5 h8g8 g1e2 g8g2 d1d3',
    '462 a2a3 b4e7 d3b5 h8g8 h6e3 a7a6 b5c6 b7c6 d1d2 g8g2 e1c1 c6c5',
    'excellent',/비숍.*룩/,16,16,16,16
  ],
  'check-cedes-rook-entry':[
    '8/p6R/3R4/1r3p2/1pP2k1P/8/P5K1/2r5 b - - 0 45',
    '-264 c1c2 g2g1 b5a5 d6d4 f4e3 d4d1 a5a2 h7e7 e3f3 d1f1 f3g4 e7g7',
    '-96 b5b8 h7d7 c1c4 h4h5 c4c2 g2h3 c2a2 h5h6 b8e8 d6d3 a2a6 d3d4',
    '-97 h7d7 c1c4 d6d2 a7a5 d2f2 f4e5 h4h5 b8h8 f2e2 c4e4 e2e4 e5e4',
    '-160 h7e7 b8g8 g2f2 c1c2 f2f1 c2a2 c4c5 g8g4 c5c6 a2c2 e7a7 b4b3',
    '-148 d6d4 f4e3 d4d7 c1c2 g2h3 c2a2 c4c5 b4b3 c5c6 b8b6 c6c7',
    '-137 f4e3 d4d7 c1c2 g2h3 c2a2 c4c5 a2c2 c5c6 c2c3 c6c7 b8g8 h3h2',
    'mistake',/체크.*폰/,16,16,16,16
  ],
  'each-side-can-catch-a-promotion':[
    '7r/1RP4P/8/p7/8/7K/rp6/5k2 w - - 0 66',
    '-737 b7b3 h8h7 h3g4 h7c7 g4g5 c7c3 b3b5',
    '-754 h3h4 h8h7 h4g5 h7c7 b7b3 c7c4 b3b5 b2b1q b5b1 f1e2 g5f6 e2d3',
    '-857 a2a4 h4h5 a4b4 c7c8q h8c8 b7f7 f1g1 f7g7 g1h1 g7g4',
    '-723 h8h7 h4g5 h7c7 b7b8 c7c3 b8b5 c3d3 b5f5 f1g1',
    '-271 a5a4 h4g4 f1e2 b7b8 b2b1q b8b1 a2c2 b1b8 c2c4 g4g3 h8h7 b8e8',
    '-496 h4g5 f1e2 g5f4 a4a3 b7b8 b2b1q b8b1 a2c2 b1b8 h8h7 b8e8 e2f2',
    'inaccuracy',/승격.*우세/,16,16,16,16
  ],
  'second-passer-after-rook-trade':[
    '7r/1RP4P/7K/8/p7/8/rp6/3k4 w - - 4 69',
    '10 h6g7 a2a1 g7h8 a1c1 b7b2 c1c7 b2g2 d1c1 g2a2 c7a7 h8g8 c1b1',
    '10 h6g7 a2a1 g7h8 a1c1 b7b2 c1c7 b2g2 d1c1 g2a2 c7a7 h8g8 c1b1',
    '0 a2a3 g7h8 a3c3 b7b2 c3c7 b2g2 d1c1 g2a2 c7a7 h8g8 a7a8 g8g7',
    '4 a2a1 g7h8 a1c1 b7b2 c1c7 b2g2 d1c1 g2a2 c7a7 a2a3 c1b1',
    '269 h8e8 h7h8q e8h8 g7h8 a2a1 c7c8q b2b1q c8g4 d1c1 g4f4 c1c2 f4c4',
    '251 h7h8q e8h8 g7h8 a2a1 c7c8q b2b1q b7b1 a1b1 c8g4 d1c1 g4c4 c1d1',
    'mistake',/퀸.*승격/,15,16,16,15
  ],
  'castle-before-opening-file':[
    'rn2kb1r/pp2q1pp/2p2p1n/3p1P2/B2Pp3/2P1PP1P/PP6/RNBQK2R b KQkq - 1 11',
    '-207 h6f5 a4c2 g7g6 f3e4 d5e4 d1g4 f5d6 g4g3 b8d7 b1a3 f8h6 c1d2',
    '-207 h6f5 a4c2 g7g6 f3e4 d5e4 d1g4 f5d6 g4g3 b8d7 b1a3 f8h6 c1d2',
    '-209 e1g1 f5h4 f3e4 e7e4 d1g4 e4g4 h3g4 h7h5 g4h5 h8h5 b1d2 h5g5',
    '-222 a4c2 g7g6 f3e4 d5e4 d1g4 f5d6 g4e2 f8h6 c3c4 b8a6 c1d2 d6f5',
    '-349 f3e4 e7e4 e1g1 f5e3 c1e3 e4e3 g1g2 e3g5 d1g4 g5g4 h3g4 b8d7',
    '-349 e7e4 e1g1 f5e3 c1e3 e4e3 g1g2 e3g5 g2h1 b8d7 d1e2 e8d8 e2e6',
    'inaccuracy',/캐슬링.*퀸/,16,16,16,16
  ],
  'pawn-break-allows-en-passant':[
    'r1bqk1nr/pppp1ppp/2n5/4p3/3PP3/5N2/PPPb1PPP/RN1QKB1R w KQkq - 0 5',
    '39 d1d2 e5d4 f3d4 c6d4 d2d4 d8f6 e4e5 f6b6 d4b6 a7b6 b1c3 f7f6',
    '39 d1d2 e5d4 f3d4 c6d4 d2d4 d8f6 e4e5 f6b6 d4b6 a7b6 b1c3 f7f6',
    '52 e5d4 f3d4 d8f6 d4b3 d7d6 b1c3 f6h6 f2f4 c8e6 f1b5 g8e7 b3d4',
    '82 c6d4 f3e5 d4c6 e5c6 d7c6 d2e3 g8f6 b1c3 e8g8 f1d3 d8e7',
    '87 g8f6 d4e5 f6e4 d2e3 d7d5 e5d6 e8g8 d6c7 d8d7 f1d3 e4f6 e1g1',
    '110 b1c3 d7d6 e1c1 c8g4 d4e5 c6e5 f1e2 d8e7 f3d4 g4e2 d2e2 e8c8',
    'mistake',/앙파상/,16,16,16,16
  ],
  'queen-pressure-before-pawn-break':[
    'rnbqkb1r/ppp2ppp/5n2/3p4/3P4/2N2N2/PP2PPPP/R1BQKB1R b KQkq - 3 5',
    '18 f8e7 c1f4 f6h5 f4e5 b8c6 e5g3 e8g8 e2e3 c8g4 a2a3 c6a5 f1e2',
    '17 c8f5 d1b3 b8c6 c1g5 c6a5 b3a4 c7c6 g5f6 g7f6 e2e3 f8e7 f3h4',
    '20 d1b3 b8c6 e2e4 f6e4 b3b7 f5d7 b7b3 f8b4 f1d3 a8b8 b3c2 b4a5',
    '17 c1g5 c7c6 d1b3 b8d7 e2e4 f5e4 b3b7 f8e7 g5f4 e8g8 f1a6 d8a5',
    '-87 e2e4 d5e4 f3e5 f8d6 c1g5 e8g8 f2f4 e4f3 d1f3 f5e6 f1e2 b8d7',
    '-91 d5e4 f3e5 f8d6 d1b3 e8g8 f1c4 d6e5 d4e5 f6g4 e1g1 b8c6 c1f4',
    'inaccuracy',/폰.*캐슬링/,16,16,16,16
  ],
  'trade-queen-or-remove-knight':[
    'rn1qkb1r/ppp2ppp/5n2/8/3Pp2N/8/PP3PPP/R1BQKB1R b KQkq - 1 8',
    '-479 f8b4 e1e2 b8c6 h4f5 e8g8 a2a3 b4a5 g2g4 d8d5 h1g1 g7g6 f5h6',
    '-328 b8c6 f1b5 f8b4 e1f1 e8g8 b5c6 b7c6 h4f5 d8d7 g2g4 g7g6 c1h6',
    '-338 f1b5 f8b4 e1f1 e8g8 b5c6 b7c6 a2a3 b4d6 d1c2 a8b8 h4f5 d8d7',
    '-393 c1d2 d8d4 d2c3 d4c5 f1e2 f6d5 e1g1 e8c8 d1b3 d5c3 b2c3 g7g6',
    '-537 f2f3 d8d4 d1d4 c6d4 a1b1 e8c8 c1g5 f8b4 e1f2 b4c5 b2b4 c5b6',
    '-556 d8d4 d1d4 c6d4 a1b1 e8c8 c1g5 f8b4 e1f2 b4c5 g5f6 g7f6 b2b4',
    'inaccuracy',/나이트.*캐슬링/,16,16,16,16
  ],
  'interposition-allows-castling-check':[
    'r2qkb1r/ppp2ppp/2n2n2/8/3Pp2N/5P2/PP4PP/R1BQKB1R b KQkq - 0 9',
    '-556 d8d4 d1d4 c6d4 a1b1 e8c8 c1g5 f8b4 e1f2 b4c5 g5f6 g7f6 b2b4',
    '-520 f8b4 e1f2 e8g8 h4f5 d8d7 g2g4 e4f3 h1g1 a8e8 c1e3 e8e3 f2e3',
    '-480 e1f2 d8d4 d1d4 c6d4 g2g4 d4c2 h4f5 e8c8 a1b1 b4c5 f2g3 d8d1',
    '-579 c1d2 d8d4 d2b4 d4b4 d1d2 b4d2 e1d2 e8c8 d2c2 c6d4 c2c3 e4f3',
    '-579 c1d2 d8d4 d2b4 d4b4 d1d2 b4d2 e1d2 e8c8 d2c2 c6d4 c2c3 e4f3',
    '-639 d8d4 d2b4 d4b4 d1d2 b4d2 e1d2 e8c8 d2c2 c6d4 c2c3 h8e8 a1e1',
    'mistake',/캐슬링.*체크/,16,16,16,16
  ],
  'take-pawn-with-check-instead':[
    'r3k2r/ppp2ppp/2n2n2/5N2/4p3/5P2/PP1K2PP/R4B1R b kq - 0 13',
    '-547 e8c8 d2c2 g7g6 f5h6 e4e3 a1e1 h8e8 h6f7 d8d7 f7g5 c6d4 c2b1',
    '-341 c6b4 f5g7 e8f8 g7f5 e4f3 g2f3 h8g8 f5g3 g8g5 f1c4 a8d8 d2c3',
    '-366 f5g7 e8f8 g7f5 h8g8 d2e2 g8g5 f5g3 e4f3 e2f3 a8d8 f1e2 d8d2',
    '-379 f1c4 g7g6 f5h6 h8f8 d2e2 e4f3 e2f3 e8c8 a1d1 d8d7 d1d7 f6d7',
    '-403 f3e4 f6e4 d2e3 e4f6 e3f3 e8g8 g2g4 f8e8 h2h4 b4c6 g4g5 c6e5',
    '-380 f6e4 d2e3 e4f6 e3f3 e8g8 f5e7 g8h8 a1c1 c7c6 f1c4 a8d8 h1d1',
    'good',/캐슬링.*체크/,16,15,15,16
  ],
  'knight-capture-with-queen-followup':[
    'r3k2r/p1pb1p1p/R2p1np1/3Pq3/2PpP3/N4P2/1P4PP/3QKB1R b Kkq - 2 14',
    '-1 a8b8 c4c5 d6c5 a3c4 e5e7 f1e2 e8g8 a6a7 f6e8 d1d2 d7b5 c4a5',
    '0 e8g8 a3c2 f6e4 f3e4 e5e4 e1f2 a8b8 b2b4 b8b4 f1d3 e4f4 d1f3',
    '13 d1d2 a8b8 b2b4 f6h5 a3c2 f7f5 d2d4 b8b4 d4e5 b4b1 e1d2 d6e5',
    '0 a3c2 f6e4 f3e4 e5e4 e1f2 a8b8 b2b4 b8b4 f1d3 e4f4 d1f3 f4d2',
    '-320 b2b4 f6e4 d1e2 f7f5 f3e4 f5e4 e2b2 e4e3 f1d3 f8f2 a3c2 a8e8',
    '-314 f6e4 f3e4 e5e4 d1e2 e4f4 e2d2 f8e8 e1d1 d7g4 d1c2 g4f5 f1d3',
    'mistake',/나이트.*퀸/,16,15,15,16
  ],
  'knight-escape-keeps-material':[
    'r1bqkb1r/pp3ppp/2pp1n2/8/2nNP3/2N1B3/PPP2PPP/R2QK2R w KQkq - 0 9',
    '-600 e3g5 c4b2 d1e2 b2a4 c3a4 d8a5 e2d2 a5a4 e4e5 d6e5 g5f6 g7f6',
    '-580 d1e2 c4e3 e2e3 f8e7 e1c1 e8g8 h2h3 a7a5 e4e5 f6d5 c3d5 c6d5',
    '-593 c4e3 e2e3 f8e7 e1c1 e8g8 e3g3 d8a5 h1e1 f8d8 f2f4 g8h8 e4e5',
    '-486 c4b2 a2a4 d8a5 a1a3 a5b4 a3b3 b4c4 d4b5 c6b5 c3b5 f8e7',
    '-486 c4b2 a2a4 d8a5 a1a3 a5b4 a3b3 b4c4 d4b5 c6b5 c3b5 f8e7',
    '-513 e3c1 d8b6 e4e5 d6e5 d4b3 b2a4 e2e5 c8e6 c3a4 b6b4 a4c3 f8d6',
    'excellent',/나이트.*비숍/,15,16,16,16
  ],
  'chased-bishop-stays-active':[
    'r2r2k1/1b2qppp/p2bpn2/1p2N3/1P6/P1NBP3/1B2QPPP/R4RK1 b - - 0 16',
    '-59 d6e5 f1d1 a8c8 a1c1 h7h5 h2h3 g7g5 c3a2 e5b2 c1c8 d8c8 e2b2',
    '-59 d6e5 f1d1 a8c8 a1c1 h7h5 h2h3 g7g5 c3a2 e5b2 c1c8 d8c8 e2b2',
    '-66 c3a4 e5b2 a4b2 e6e5 e3e4 h7h5 f1d1 h5h4 e2e3 a8c8 a1c1 f6g4',
    '-74 a1c1 e5h2 g1h2 e7d6 h2g1 d6d3 e2d3 d8d3 f1d1 a8d8 f2f3 d3d1',
    '-132 f2f4 e5c7 a1d1 e6e5 a3a4 e7b4 a4b5 a6b5 c3b5 a8a2 b5c7 b4b2',
    '-127 e5c7 c3d1 c7b6 a1c1 d8d7 b2f6 g7f6 f4f5 a8d8 d3e4 b7e4 e2g4',
    'mistake',/비숍.*나이트/,16,16,16,16
  ],
  'rook-exchange-before-kingside-attack':[
    'r2r2k1/1b2qppp/p3pn2/1p2b3/1P3P2/P1NBP3/1B2Q1PP/R4RK1 b - - 0 17',
    '-127 e5c7 c3d1 c7b6 a1c1 d8d7 b2f6 g7f6 f4f5 a8d8 d3e4 b7e4 e2g4',
    '-127 e5c7 c3d1 c7b6 a1c1 d8d7 b2f6 g7f6 f4f5 a8d8 d3e4 b7e4 e2g4',
    '-128 a1c1 d8d7 d3b1 a8d8 f1d1 e6e5 d1d7 d8d7 b1f5 d7d8 c3d1 g8f8',
    '-140 c3d1 c7b6 a1c1 e7d7 d3b1 a8c8 c1c8 d8c8 f1e1 d7d5 h2h3 f6e4',
    '-204 e3e4 h7h5 f1f3 d8d7 a1f1 a8d8 d3b1',
    '-203 h7h5 f1f3 f6g4 a1f1 e7h4 h2h3 c7b6 g1h1 g4f2 h1h2 f2d3 f3d3',
    'mistake',/나이트.*퀸/,16,15,15,16
  ],
  'bishop-escapes-before-rook-entry':[
    'r4qrk/1p2bp1p/p1bppp2/8/2PNP3/2N1Q3/PP3PPP/3RR1K1 b - - 8 17',
    '35 c6d7 b2b3 f8g7 g2g3 g7g5 e3d3 a8c8 a2a4 g5c5 e1e3 e7d8 c3e2',
    '46 a8c8 d4c6 c8c6 b2b3 c6c5 g2g3 b7b5 c4b5 a6b5 b3b4 c5c4 a2a3',
    '56 d4c6 c8c6 b2b3 c6c5 g2g3 h7h5 d1d3 h5h4 e1d1',
    '43 g2g3 c6d7 b2b3 f8g7 a2a4 g7g5 f2f4 g5c5 f4f5 e7d8 e1e2 b7b5',
    '-18 f2f4 c6d7 e3d3 c8c5 b2b4 c5c7 b4b5 c7c5',
    '-4 c6d7 e3d3 c8c5 a2a4 c5h5 e1e2 f8h6 g2g3 h6f4 d4f5 e6f5 c3d5',
    'mistake',/나이트.*비숍/,16,16,16,16
  ],
  'check-before-defending-pawn':[
    '2r3rk/5p1p/3Qp3/3P1p2/bPp2P2/2q2N2/P4K1P/3RR3 w - - 2 29',
    '-12 d1d4 c3b2 d4d2 b2f6 d6e5 f6g7 e5g7 h8g7 d5e6 f7e6 f3g5 c4c3',
    '-12 d1d4 c3b2 d4d2 b2f6 d6e5 f6g7 e5g7 h8g7 d5e6 f7e6 f3g5 c4c3',
    '-22 c3b2 d4d2 b2f6 d6e5 f6g7 d5e6 f7e6 d2d6 c4c3 e1c1 c3c2 d6e6',
    '0 e6d5 d6f6 g8g7 e1g1 c3b2 f3d2 c8g8 g1g7 g8g7 f6d8 g7g8 d8f6',
    '67 g8g7 d5e6 f7e6 d6e6 c8g8 e6f6 a4e8 f3g5 c3b2 e1e2 b2a1 f6e5',
    '132 d5e6 a4c6 f3g5 f7e6 d6e5 c3a3 e1e2 c8e8 d4c4 a3a7 f2e1 a7g1',
    'blunder',/체크.*승격/,16,16,16,16
  ],
  'rook-capture-permits-checks':[
    '2r4k/5prp/2bQP3/5p2/1PpR1P2/2q2N2/P4K1P/4R3 w - - 1 31',
    '138 f3g5 f7e6 e1e6 c8g8 e6e3 c3a1 d6e5 g8f8 g5e6 a1g1 f2e2 g1h2',
    '138 f3g5 f7e6 e1e6 c8g8 e6e3 c3a1 d6e5 g8f8 g5e6 a1g1 f2e2 g1h2',
    '160 f7e6 d6e5 c8e8 d4d6 c3e5 e1e5 c6e4 f2e3 c4c3 g5e4 f5e4 d6c6',
    '537 g7g5 d6e5 g5g7 d4d8 c8d8 e5c3 f7e6 e1e6 c6e4 c3f6 d8g8 f2e3',
    '537 g7g5 d6e5 g5g7 d4d8 c8d8 e5c3 f7e6 e1e6 c6e4 c3f6 d8g8 f2e3',
    '463 d6e5 g5g7 d4d8 c8d8 e5c3 f7e6 e1g1 d8g8 c3f6 c6d5 b4b5 c4c3',
    'mistake',/룩.*퀸/,16,16,16,16
  ],
  'king-shuffle-instead-of-rook-entry':[
    '8/2R2pk1/pp2rnp1/3p3p/3P3P/1B3KP1/PP3P2/8 w - - 0 34',
    '22 c7c2 g7f8 c2d2 e6d6 f3e3 f6g4 e3d3 d6f6',
    '2 c7a7 b6b5 a7b7 e6e1 b7b6 e1f1 b6a6 f6g4 b3d5 f1f2 f3e4 f2b2',
    '6 a6a5 a7b7 g7f8 a2a4 f8g7 b3a2 g7f8 b7b8 f8g7 a2b3 f6g4 b3d5',
    '13 b6b5 a7b7 e6e1 b7b6 f6g4 b3d5 e1f1 b6a6 f1f2 f3e4 f2b2 a6a7',
    '6 a6a5 a7b7 g7f8 a2a4 f8g7 b3a2 g7f8 b7b8 f8g7 a2b3 f6g4 b3d5',
    '14 a7b7 g7f8 a2a3 f8g7 a3a4 g7f8 b7b8 f8e7 b3a2 e7d7 b8b7 d7e8',
    'good',/왕.*체크/,16,16,16,16
  ],
  'pawn-clearance-for-rook-check':[
    '8/1R3p2/1p3k2/pr5p/3PK2P/1P6/P4P2/8 w - - 1 42',
    '262 b7b8 f6e7 b8a8 e7f6 f2f4 f6e7 f4f5 e7f6 a8a7 f6g7 a7c7 a5a4',
    '241 b7c7 f6e6 c7a7 b5b4 f2f3 f7f5 e4d3 e6d6 a7h7 a5a4 d3c3 a4b3',
    '281 f6e6 c7c6 e6e7 f2f3 f7f6 c6c8 e7d6 c8h8 d6e6 d4d5 e6d6 h8h5',
    '316 a5a4 b3a4 b5b2 c7b7 b2e2 e4d5 e2f2 b7b6 f6f5 a4a5 f2a2 b6b5',
    '316 a5a4 b3a4 b5b2 c7b7 b2e2 e4d5 e2f2 b7b6 f6f5 a4a5 f2a2 b6b5',
    '300 b3a4 b5b1 e4d5 b1h1 c7c6 f6e7 c6b6 h1h4 b6b7 e7f6 a4a5 h4h3',
    'best',/룩.*체크/,16,16,16,16
  ],
  'king-approach-against-promotion':[
    '8/5p2/5K2/3k1PRP/7r/8/8/8 w - - 0 56',
    '727 f6f7 h4f4 f5f6 d5d6 h5h6 f4a4 h6h7 a4a7 f7g6',
    '727 f6f7 h4f4 f5f6 d5d6 h5h6 f4a4 h6h7 a4a7 f7g6',
    '770 h4c4 f5f6 d5d4 f7g7 c4c7 f6f7 d4c3 g5g6 c7c8',
    '811 h4h2 f5f6 d5d6 f7g7 h2f2 g5g6 d6e6 h5h6 f2f5 h6h7 e6d7 g6g4',
    '782 d5e5 f5f6 e5e4 f7g7 e4f4 g7g6 f4e3 f6f7 h4f4 g6g7 e3f2 g7g8',
    '761 f5f6 e5f4 f7g6 f4e3 f6f7 h4f4 g6g7 f4c4 g5g3 e3e4',
    'best',/통과폰/,16,16,16,16
  ],
  'rook-recapture-keeps-check-option':[
    '8/6pp/5p1k/B7/5NPP/2PRnP2/6K1/4r2R w - - 3 35',
    '1125 d3e3 e1e3 a5d8 g7g5 h4g5 h6g7 d8f6 g7g8 g2g3 h7h5 h1h5 e3c3',
    '1125 d3e3 e1e3 a5d8 g7g5 h4g5 h6g7 d8f6 g7g8 g2g3 h7h5 h1h5 e3c3',
    '1083 e1h1 g2h1 g7g5 f4e6 f6f5 g4f5 h6h5',
    '1184 e1e3 a5d8 e3e2 f4e2 h6g6 h4h5 g6f7 h1a1 f7e8 d8b6 e8d7 g2f2',
    '1184 e1e3 a5d8 e3e2 f4e2 h6g6 h4h5 g6f7 h1a1 f7e8 d8b6 e8d7 g2f2',
    '1084 a5d8 g7g5 h4g5 h6g7 d8f6 g7g8 f6d4 e3e8 g2g3 e8d8 d4f6 d8e8',
    'best',/룩.*체크/,16,16,16,16
  ],
};

for(const [kind,data] of Object.entries(cases)){
  test('pressure and counterplay: '+kind,()=>{
    const x=sample(data),insight=x.explain();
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


test('do not infer lost castling rights or a successful alternative from truncated evidence',()=>{
  const kind='pawn-push-costs-castling';
  for(const edit of [
    x=>x.after.moveReview.pv.length=6,
    x=>x.before.lines[0].pv.length=10,
    x=>x.after.lines[0].pv.length=2,
    x=>x.before.multipvComplete=false,
    x=>x.after.configKey='other-analysis',
    x=>x.after.moveReview.depth--,
    x=>x.after.moveReview.fen=x.move.after,
  ]){
    const x=sample(cases[kind]);
    edit(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});

test('an en passant line must contain both legal pawn captures',()=>{
  const kind='pawn-break-allows-en-passant';
  const x=sample(cases[kind]),insight=x.explain();
  const line=createInsightLine({...x.ctx,insight},'response');
  assert.deepEqual(line.steps.slice(4,7).map(m=>m.san),['exd6','O-O','dxc7']);
  assert.ok(line.steps[4].flags.includes('e'));
  x.after.moveReview.pv.length=7;
  assert.notEqual(x.grade().evidence?.kind,kind);
});

test('continue through both recaptures after the two opposing promotions',()=>{
  const kind='second-passer-after-rook-trade';
  const x=sample(cases[kind]),insight=x.explain();
  const path=createInsightLine({...x.ctx,insight},'response');
  assert.deepEqual(path.steps.slice(4,8).map(m=>m.san),['c8=Q','b1=Q','Rxb1+','Rxb1']);
  assert.match(insight.summary,/상대 퀸은 남습니다/);
  x.after.lines[0].pv.length=6;
  assert.doesNotMatch(x.explain().summary,/상대 퀸은 남습니다/);
});

test('do not claim that a wing pawn is saved if the variation ends during check',()=>{
  const x=sample(cases['rook-activation-leaves-wing-pawn']);
  x.before.lines[0].pv.length=4;
  assert.notEqual(x.grade().evidence?.kind,'rook-activation-leaves-wing-pawn');
});

const checkingQueen=[
  '3Q4/p6p/5p2/p3k1p1/8/PqN5/2p1KPPP/7r w - - 8 35',
  '-614 f2f4 g5f4 d8e7 e5f5 e7h7 f5e6 h7e4 e6d7 e4h7 d7d8 h7d3 d8e8',
  '-1069 d8d5 b3d5 c3d5 c2c1q d5e3 c1b2 e2f3 e5e6 a3a4 b2b7 f3e2 b7a6',
  '-1571 b3d5 c3d5 e5d5 e2f3 c2c1q h2h3 c1a3 f3g4 a3a4 f2f4 g5f4',
  '#1 e5f4 d5e4','#1 e5f4 d5e4','#1 d5e4',null,null,16,16,16,14
];
test('changing the previous assessment cannot erase a missed capture of the checking queen',()=>{
  for(const key of ['inaccuracy','mistake']){
    const x=sample(checkingQueen);
    x.ctx.previousGrade={key,evidence:{kind:'queen-trade-cannot-stop-promotion'}};
    const insight=x.explain();
    assert.equal(insight.grade.key,'miss');
    assert.equal(insight.grade.evidence.kind,'allows-verified-short-mate');
    assert.match(insight.summary,/Qxd5.*Qe4#/);
    assert.equal(createInsightLine({...x.ctx,insight},'alternative').steps[0].san,'Qxd5');
    assert.equal(createInsightLine({...x.ctx,insight},'response').steps[0].san,'Qe4#');
  }
});
test('an unconfirmed capture or an incomplete mate proof is not enough for the queen exception',()=>{
  for(const edit of [
    x=>x.before.moveReview.pv.length=1,
    x=>x.after.lines[0].pv.length=0,
    x=>x.after.multipvComplete=false,
    x=>x.after.moveReview.pv[1]='d5e5',
  ]){
    const x=sample(checkingQueen);edit(x);
    assert.notEqual(x.grade().evidence?.kind,'allows-verified-short-mate');
  }
});
