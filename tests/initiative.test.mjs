import test from 'node:test';
import assert from 'node:assert/strict';
import {uciMove} from '../src/chess-core.js';
import {createInsightLine} from '../src/insight.js';
import {sample} from './fixtures/line-review.mjs';

const cases={
  'development-into-centre-push':[
    'rnbqkbnr/pppp2pp/5p2/4p3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3',
    '182 f1c4 e5d4 g1e2 f8b4 c1d2 b4d2 d1d2 d8e7 e2d4 e7e4 e1d1 e4g2',
    '134 b1c3 f8b4 f1c4 b8c6 g1e2 b4c3 b2c3 g8e7 e2g3 c6a5 c4d3 d7d6',
    '117 f8b4 f1c4 e5d4 a2a3 d4c3 a3b4 d8e7 b2b3 e7e4 g1e2 g8e7 e1g1',
    '133 b8c6 d4d5 c6d4 h2h4 c7c5 f1d3 a7a6 f2f4 d7d6 f4f5 b7b5 c3e2',
    '',
    '129 g1e2 d7d6 c1e3 f6f5 e4f5 c8f5 e2g3 e5d4 g3f5 d4c3 b2c3 d8d7',
    'inaccuracy',/Bb4.*왕/,16,16,16,16
  ],
  'knight-exchange-after-tempo':[
    'rnbqk1nr/ppppppbp/6p1/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 1 3',
    '57 b1c3 f7f5 e2e4 f5e4 c3e4 g8f6 f1d3 f6e4 d3e4 e8g8',
    '45 g1f3 g8f6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 c7c5 f1e2 c8g4',
    '35 g8f6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 c7c5 a1b1 e8g8 f1e2',
    '48 d7d6 b1c3 b8c6 h2h4 e7e5 d4d5 c6d4 c1e3 d4f5 e3g5 g8e7 c3e4',
    '73 b8c6 d4d5 c6e5 f3e5 g7e5 e2e4 d7d6 f1e2 c7c6 b1c3 g8f6 c1h6',
    '82 d4d5 c6e5 f3e5 g7e5 e2e4 d7d6 f1e2 c7c6 h2h3 f7f5 e4f5 c8f5',
    'good',/비숍.*중앙/,16,16,16,16
  ],
  'rook-returns-to-block-check':[
    '2kr1b1r/ppp2p2/7p/1q2N3/1P1Pp3/P1R5/5PPP/3QK2R w K - 1 20',
    '392 e5f7 a7a5 d1e2 b5d7 f7d8 a5b4 c3b3 d7d5 e2c2 c8d8 a3b4 h8g8',
    '133 d1c1 f8g7 e5f7 g7d4 c3c7 c8b8 f7h8 e4e3 f2e3 d8e8 c7c3 d4c3',
    '119 f8g7 c3c7 c8b8 c7c5 b5a6 c1c4 a6c4 c5c4 d8c8 e1e2 c8c4 e5c4',
    '188 a7a5 e5f7 h8h7 f7d8 a5b4 a3a4 b5a4 c3g3 c8d8 e1g1 a4a2 c1f4',
    '605 d8d4 c3c7 c8d8 c7c8 d8e7 c1c7 d4d7 e5d7 b5d7 c7e5 d7e6 e5h5',
    '587 c3c7 c8d8 c7c8 d8e7 c1c7 d4d7 e5d7 e7e6 c8e8 f8e7 d7c5 b5c5',
    'mistake',/Rc8.*Nxd7/,16,15,14,16
  ],
  'repeat-knight-before-bishop':[
    'r2qkbnr/ppp1pp1p/2n3p1/3p1b2/3P1B2/2P2N2/PP1NPPPP/R2QKB1R b KQkq - 2 5',
    '53 e7e6 e2e3 a7a6 f1e2 h7h5 e1g1 f8d6 b2b4 d6f4 e3f4 g8f6 d2b3',
    '53 e7e6 e2e3 a7a6 f1e2 h7h5 e1g1 f8d6 b2b4 d6f4 e3f4 g8f6 d2b3',
    '56 e2e3 a7a6 h2h3 h7h5 f3e5 c6e5 f4e5 f7f6 e5h2 f8d6 g2g4 h5g4',
    '33 a2a4 f7f6 h2h4 f8d6 f4d6 c7d6 a4a5 a7a6 e2e3 g8e7 b2b4 h7h5',
    '35 d2b3 f7f6 f4g3 h7h5 f3h4 a7a5 e2e3 a5a4 b3d2 g8h6 f1b5 g6g5',
    '34 h7h5 e2e3 f7f6 h2h4 f8d6 f1e2 a7a5 e1g1 a5a4 b3c5 d6c5 d4c5',
    'inaccuracy',/나이트.*비숍/,16,16,16,16
  ],
  'bishop-in-pawn-fork':[
    'r1bqkbnr/pppp2pp/2n2p2/3Pp3/4P3/2N5/PPP2PPP/R1BQKBNR b KQkq - 0 4',
    '131 c6d4 c1d2 c7c6 f1d3 f8c5 c3a4 c5e7 g1e2 d4e2 d1e2 b7b5',
    '131 c6d4 c1d2 c7c6 f1d3 f8c5 c3a4 c5e7 g1e2 d4e2 d1e2 b7b5',
    '128 f1d3 a7a6 c3a4 b7b5 c2c3 d4e6 d5e6 d7e6 g1f3 b5a4 d1a4 c8d7',
    '115 c1d2 a7a6 g1f3 d4f3 d1f3 f8c5 f3g3 d8e7',
    '103 f1c4 f8c5 c3a4 b7b5 a4c5 b5c4 c2c3 d4b5 g1e2 g8e7 b2b3 e8g8',
    '103 a7a6 a2a4 f8b4 c1e3 d7d6 e3d4 e5d4 d1d4 g8e7 c4b3 b4c5 d4d2',
    'inaccuracy',/비숍과 나이트/,16,16,16,16
  ],
  'exchange-before-doubled-pawns':[
    'r1bqk1Br/pppp3p/5pp1/4p3/1b1nP3/2N5/PPP2PPP/R1BQK1NR b KQkq - 0 9',
    '-148 h8g8 c1d2 d4e6 c3d5 b4d2 d1d2 c7c6 d5e3 b7b6 g1e2 c8a6 a2a4',
    '-148 h8g8 c1d2 d4e6 c3d5 b4d2 d1d2 c7c6 d5e3 b7b6 g1e2 c8a6 a2a4',
    '-142 g1e2 d4e2 d1e2 b4c3 b2c3 d7d6 e1g1 d8e7 e2b5 e8d8 a2a4 g8e8',
    '-170 c1d2 d4e6 c3d5 b4c5 b2b4 c5f8 c2c4 c7c6 d5e3 e6f4 d1b3 d7d6',
    '-176 c1e3 b4c3 b2c3 d4c6 d1d5 c6e7 d5b3 b7b6 e1c1 d7d6 f2f4 e5f4',
    '-178 b4c3 b2c3 d4e6 d1d5 a8b8 c3c4 b7b6 g1e2 c8b7 d5d3 d7d6 e2c3',
    'inaccuracy',/겹친 폰/,16,16,16,16
  ],
  'defend-pawn-before-lift':[
    '8/1p1k4/2pr1p2/p6p/P6r/2KNR3/1P6/3R4 b - - 1 35',
    '36 d7c8 b2b3 b7b5 e3e8 c8c7 d1e1 h4h3 e1e7 c7b6 e7e3 h3e3 e8e3',
    '42 b7b6 b2b3 d7c7 d1f1 h4g4 f1f5 h5h4 d3f4 g4g3 e3g3 h4g3 f4g2',
    '33 b2b3 h4g4 e3h3 h5h4 d1h1 d6d4 h1f1 d7e7 h3f3 d4d6 d3f2 g4g3',
    '23 d1a1 d7c7 e3f3 h4e4 b2b3 h5h4 a1g1 b6b5 g1g8 b5a4',
    '11 e3g3 h4a4 d3e5 d7e6 d1d6 e6d6 e5c4 d6c5 b2b3 a4a1 g3h3 a1c1',
    '6 h4a4 d3e5 d7e6 d1d6 e6d6 e5c4 d6c5 b2b3 a4a1 g3f3 a1c1 c3b2',
    'inaccuracy',/Rxa4.*b3/,16,16,16,16
  ],
  'open-file-check-before-castling':[
    'r3k2r/ppp2ppp/5n2/5N2/1n2p3/5P2/PP1K2PP/R4B1R w kq - 1 14',
    '-366 f5g7 e8f8 g7f5 h8g8 d2e2 g8g5 f5g3 e4f3 e2f3 a8d8 f1e2 d8d2',
    '-403 f3e4 f6e4 d2e3 e4f6 e3f3 e8g8 g2g4 f8e8 h2h4 b4c6 g4g5 c6e5',
    '-380 f6e4 d2e3 e4f6 e3f3 e8g8 f5e7 g8h8 a1c1 c7c6 f1c4 a8d8 h1d1',
    '-357 e8c8 d2c3 a7a5 a1e1 b4a2 c3b3 a2b4 f1c4 f6d7 e4e5 d7c5 b3c3',
    '-301 a8d8 d2c3 b4c6 a1e1 e8g8 f1b5 c6e5 h1f1 a7a6 b5a4 d8d3 c3c2',
    '-297 d2c3 b4c6 a1e1 e8g8 f1b5 c6e5 h1f1 a7a6 f5e7 g8h8 b5c4 c7c6',
    'good',/열린.*캐슬링/,16,16,16,15
  ],
  'rook-capture-creates-passer':[
    'r1b5/pp1p4/7p/3Bk3/8/2N5/PP1K1r1P/n5R1 w - - 0 30',
    '-454 d2e3 f2h2 g1a1 d7d6 a1e1 c8f5 d5b3 d6d5 e3f3 e5d6 c3b5 d6c5',
    '-564 d2c1 f2c2 c1b1 c2c3 b2c3 e5d5 b1b2 a1c2 b2c2 d5c6 h2h4 d7d6',
    '-615 f2c2 c1b1 c2c3 b2c3 e5d5 b1b2 d7d6 g1f1 c8h3 f1f4 h3e6 f4f6',
    '-440 a1c2 g1g8 c2d4 g8e8 e5d6 c3e4 d6d5 e4f2 d7d6 c1d2 d4f5 f2g4',
    '-408 f2h2 g1e1 e5d6 d5f3 a7a6 c1b1 a1c2 e1d1 d6e5 c3d5 c2d4',
    '-432 g1e1 e5d6 d5e4 a7a5 c1b1 d6c7 e4d3 a5a4 a2a3 a8a5 b1a1 c7b8',
    'good',/통과폰/,16,16,16,15
  ],
  'pawn-grab-loses-checking-tempo':[
    '4R3/p1k1K3/8/p6P/8/8/PPP3P1/3n4 w - - 1 36',
    '814 h5h6 d1e3 h6h7 a5a4 e7f6 a4a3 b2b3 e3d5 f6f7 d5b4',
    '814 h5h6 d1e3 h6h7 a5a4 e7f6 a4a3 b2b3 e3d5 f6f7 d5b4',
    '1156 d1e3 h6h7 e3d5 e7f7 d5b4 h7h8q b4c6 h8f6 a5a4 g2g4 a7a5 g4g5',
    '1209 d1b2 h6h7 b2a4 h7h8q a4b6 h8e5 c7b7 e7f7 b7a6 g2g4 b6d7 e5e6',
    '',
    '1180 h6h7 b2c4 h7h8q c4b6 e7e6 c7b7 h8h7 b7a6',
    'inaccuracy',/승격.*늦출/,16,16,16,16
  ],
  'push-before-king-enters-check-line':[
    '3B2k1/3NK1p1/7p/8/8/5r2/8/7R w - - 3 58',
    '502 d8c7 h6h5 c7e5 g8h7 e7e6 h7h6 e5d6 f3b3 d6e7 b3b7 d7e5 h6h7',
    '486 e7e6 h6h5 d7e5 f3a3 d8e7 a3a4 e7c5 a4a6 c5d6 a6a4 e5c6',
    '479 h6h5 d8c7 h5h4 c7e5 h4h3 h1g1 g8h7 g1g7 h7h6 g7g1 f3e3 e6f7',
    '485 f3a3 d8b6 h6h5 h1h4 a3g3 d7e5 g3b3 b6c7 b3b5 c7d6 b5b6 h4c4',
    '493 g8h7 d8e7 h6h5 e7c5 f3f4 c5d6 f4a4 d6e5 h5h4 e6f5 h4h3 h1h3',
    '523 d8c7 h6h5 h1h5 h7g8 c7e5 f3e3 h5g5 g8h7 g5g7 h7h6 e6f7 e3e5',
    'inaccuracy',/Rxh5.*h3/,16,16,16,16
  ],
  'rook-forced-back-to-block':[
    '1R6/8/8/8/8/1p5r/1K3R2/6k1 w - - 12 70',
    '543 f2f7 h3h2 b2b3 h2g2 f7c7 g2g3 b3c4 g3f3 b8g8 g1f1 g8g4 f1f2',
    '530 f2f4 h3h2 b2b3 g1h1 f4d4 h2h3 b3a4 h3h7 b8b1 h1g2 b1b2 g2g3',
    '505 g1g2 b8f8 h3e3 f4f2 g2h1 f2d2 h1g1 f8g8 g1f1 g8h8 f1g1 h8f8',
    '506 h3g3 b8d8 g1g2 f4f8 g3e3 d8d4 e3g3 d4d2 g2h1 f8f6 g3g2 f6f2',
    '596 h3d3 b8g8 g1h2 f4g4 d3f3 g4h4 f3h3 h4h3 h2h3 b2b3 h3h4 b3c4',
    '723 b8g8 g1h2 f4h4 d3h3 h4h3 h2h3 b2b3 h3h2 b3c4 h2h3 c4d5 h3h2',
    'inaccuracy',/Kxh3.*Kxb3/,16,16,16,16
  ],
  'equal-recapture-vs-queen-check':[
    'r1bqkbnr/1pp2ppp/p1n5/4p3/3NP3/2P2N2/PP1P1PPP/R1BQKB1R b KQkq - 0 6',
    '-375 e5d4 c3d4 c6d4 d1a4 d4c6 f1c4 c8e6 c4e6 f7e6 a4b3 f8c5 e1g1',
    '-375 e5d4 c3d4 c6d4 d1a4 d4c6 f1c4 c8e6 c4e6 f7e6 a4b3 f8c5 e1g1',
    '-407 c3d4 c6d4 d1a4 d4c6 f1c4 c8d7 a4c2 c6a5 c4e2 c7c5 e1g1 a8c8',
    '-432 d1a4 f8c5 b2b4 c5a7 f1a6 d4c3 b4b5 b7a6 b5c6 c3d2 c1d2',
    '-504 f3d4 c6d4 c3d4 d8d4 f1e2 c8e6 d2d3 f8b4 e1f1 g8e7 a2a3 b4a5',
    '-524 c6d4 c3d4 d8d4 f1e2 f8c5 e1g1 g8e7 d1c2 c5b6 d2d3 d4d6 f1d1',
    'excellent',/나이트와 폰/,16,16,16,16
  ],
  'rook-check-wins-pawn':[
    '6r1/p2R1kBp/2p4P/1r3p2/1p6/1P6/P4P1P/3R3K b - - 2 32',
    '748 f7e8 d7a7 b5d5 d1e1 e8d8 g7f6 d8c8 a7a8 c8b7 a8g8 b7b6 f6h4',
    '#6 f7g6 d1g1 g6h5 d7d3 h5h4 g7f6 g8g5 f6g5 h4h5 g5f6 h5h6 d3h3',
    '#6 d1g1 g6h5 d7d3 h5h4 g7f6 g8g5 g1g5 a7a6 g5g1 h4h5 d3h3',
    '581 g7b2 g6h6 b2c1 h6h5 d7h7 h5g6 d1d7 f5f4 c1f4 b5d5 f4g3 g8d8',
    '590 d1d6 g6h5 d6c6 g8e8 h1g2 b5a5 g2f3 h5h4 g7d4 e8e4 d4e3 h4h3',
    '570 g6h5 d6c6 g8e8 h1g2 b5a5 g7d4 e8e4 d4e3 a5e5 g2f3 e4h4 d7g7',
    'excellent',/체크메이트/,16,16,16,16
  ],
  'king-blockades-after-pawn-check':[
    '8/5p2/4k3/7R/3PKP1P/8/8/r7 w - - 1 49',
    '435 d4d5 e6f6 h5h6 f6g7 h6c6 g7f8 h4h5 a1h1 h5h6 f8e8 e4e5 h1h5',
    '435 d4d5 e6f6 h5h6 f6g7 h6c6 g7f8 h4h5 a1h1 h5h6 f8e8 e4e5 h1h5',
    '410 e6f6 h5f5 f6e7 f5e5 e7d6 e4f5 a1h1 f5g5 f7f6 g5f6 h1h4 f6g5',
    '425 e6e7 h5h6 a1e1 e4f5 e1d1 d5d6 e7f8 h4h5 f8g7 h6f6 d1d5 f5e4',
    '529 e6d6 h5h6 d6e7 d5d6 e7d7 e4e5 a1a5 e5f6 d7d6 f4f5 a5a4 h6h8',
    '492 h5h6 d6e7 d5d6 e7d7 e4e5 a1a5 e5f6 a5a4 f4f5 d7d6 f6f7 d6e5',
    'excellent',/통과폰/,16,16,16,16
  ],
  'queen-escape-preserves-big-lead':[
    'r1b1k2r/1p1p1ppp/8/p1p5/8/1KNP4/PP1qBPPP/R6R w kq - 0 16',
    '-648 a2a4 d2g5 c3e4',
    '-1025 h1d1 a5a4 c3a4 d2b4 b3c2 b4a4 b2b3 a4h4 d1f1 e8d8 e2f3 h8e8',
    '-957 a5a4 c3a4 d2b4 b3c2 b4a4 b2b3 a4h4 d1e1 e8d8 e2f3 a8a6 a2a4',
    '-741 d2h6 e2g4 a5a4 b3c2 e8d8 d1e1 c5c4 d3c4 h6g6 g4f5 g6f5 c2d1',
    '-636 d2f4 a2a4 e8d8 d3d4 b7b5 d4c5 c8b7 g2g3 b5a4 b3a2 f4h6 e2b5',
    '-653 a2a4 e8d8 d3d4 c5d4 g2g3 f4d6 c3b5 d6d5 e2c4 d5f3 d1d3',
    'excellent',/퀸.*나이트/,15,16,16,15
  ],
  'castle-or-fork-rook':[
    'r3k2r/p2n1ppp/5q2/Q1p5/3P4/2B1P2P/PP3nP1/2K2R2 w kq - 0 19',
    '-755 c1b1 e8g8 b1a1 f6e6 a5a4 d7b6 a4c2 f2e4 f1f4 f7f5',
    '-945 d4c5 f2d3 c1c2 f6f1 c3g7 f1g2 c2d3 g2g7 d3e2 e8g8 a5b5 g7g2',
    '-1028 f2d3 c1d2 f6f1 b2b4 e8g8 a5c7 f1e1 d2d3 e1d1 d3c4 a8d8 a2a3',
    '-619 f6c6 f1f2 e8g8 f2f4 f7f6 c3d4 g8h8 a5c3 d7e5 d4e5 f6e5 f4f8',
    '-564 f6h4 a5b5 e8g8 b5d7 h4g3 d7f5 g3e3 c3d2 f2d3 c1c2 e3c5 d2c3',
    '-543 c5c6 f2d3 c1b1 d7c5 c3g7 h8g8 g7f6 h4e4 a5c7 d3b4 b1a1 b4c2',
    'good',/퀸의 길/,14,16,16,16
  ],
  'chase-knight-before-rook-backs-it':[
    '8/1R3pk1/1p1r1np1/p2p3p/3P3P/1B4P1/PP2KP2/8 b - - 3 36',
    '4 f6g4 f2f3 g4h6 b3c2 d6e6 e2f2 e6f6 f2e3 f6e6 e3d2',
    '68 f6e4 b3c2 e4f6 f2f3 d6e6 e2f2 f6e8 c2b3 e8d6 b7d7 d6c4 b3c4',
    '78 b3c2 e4f6 f2f3 g7f8 c2a4 f6g8 a4d7 g8f6 d7b5 f6g8 a2a3 g8e7',
    '46 e2e3 d6f6 b3d5 e4f2 b2b3 f2g4 e3d3 g4h2 d5g2 f6f2 g2c6 h2f1',
    '',
    '45 d6f6 a2a4 e4f2 b3d5 f2g4 e3d3 g7f8 b7c7 g4h6 d5e4 h6f5 e4f5',
    'inaccuracy',/Nxf2.*Bc2/,16,16,16,16
  ],
  'rook-check-too-late':[
    '3R4/7p/q1Pkp3/6p1/3K4/4p3/6PP/8 b - - 3 55',
    '-1069 d6c6 d4e3 a6b6 e3e2 b6d8 h2h4 g5h4 g2g4 d8a8 g4g5 a8a2 e2e1',
    '-1069 d6c6 d4e3 a6b6 e3e2 b6d8 h2h4 g5h4 g2g4 d8a8 g4g5 a8a2 e2e1',
    '-989 d4e3 a6b6 d8d4 e6e5 e3e4 b6d4 e4f5 d4d7 f5f6 d7b7 h2h4',
    '-1035 d8e8 c6d7 d4e3 d7e8 h2h3 e8d8 g2g3 a6a2 g3g4 d8c8',
    '#-9 d8h8 e3e2 h8c8 a6c8 h2h3 c8d7 d4c3 e2e1q c3c2 d7d1 c2b2 d1d2 b2b3 d2d3 b3a4 d3c2 a4a3 e1a5',
    '#-7 e3e2 h8c8 a6c8 d4e5 e2e1q e5f6 c8h8 f6g5 h8g7 g5f4 g7f6 f4g4 e1h4',
    'inaccuracy',/e1=Q.*Kxe3/,16,14,14,16
  ],
  'king-shelter-before-pawn-grab':[
    '2rb1qrk/Q2b1p1p/p2ppp2/1p6/2P1PP2/1PN2N2/P5PP/3RR1K1 b - - 1 21',
    '-33 d8a5 a7d7 a5c3 e1e2 b5c4 f4f5 e6e5 e2c2 c4b3 a2b3 c3b4 c2c8',
    '-40 d8c7 a7a6 b5c4 b3c4 f8h6 g1h1 h6f4 a6b7 c7a5 b7d7 a5c3 e1e2',
    '-54 g1h1 f8g7 e1g1 b5c4 b3c4 g7h6 a7a6 h6f4 c3b5',
    '-63 a7a6 b5c4 b3c4 f8h6 c3e2 h6h5 g1h1 h5c5 e2c1 c7b6 c1b3 c5f2',
    '',
    '-72 b5c4 b3c4 f8h6 c3e2 h6h5 g1h1 h5c5 e2c1 c8a8 c1d3 c5a3 a6b7',
    'inaccuracy',/왕과 룩/,16,15,15,16
  ],
};

for(const [kind,data] of Object.entries(cases)){
  test('initiative and compensation: '+kind,()=>{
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


test('a check sequence confirmed at different depths must agree through the capture',()=>{
  const kind='rook-returns-to-block-check';
  for(const change of [
    x=>x.after.lines[0].pv.length=6,
    x=>x.after.moveReview.pv.length=7,
    x=>x.after.moveReview.depth--,
    x=>x.after.configKey='different',
    x=>x.after.lines[0].pv[1]='c8b8',
    x=>x.before.lines[0].pv.length=3
  ]){
    const x=sample(cases[kind]);
    assert.equal(x.grade().evidence.kind,kind);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});
test('independent reply, root identity and legal lines are required for a development comparison',()=>{
  const kind='development-into-centre-push';
  for(const change of [
    x=>x.after.moveReview.fen=x.move.after,
    x=>x.before.lines[0].pv.length=4,
    x=>x.before.lines[1].pv[1]='d4e5',
    x=>x.after.lines[0].pv[0]='b1b5',
    x=>x.after.multipvComplete=false,
    x=>x.after.moveReview.depth--,
    x=>x.previous.configKey='stale',
    x=>x.after.score.value=x.before.score.value
  ]){
    const x=sample(cases[kind]);
    assert.equal(x.grade().evidence.kind,kind);
    change(x);
    assert.notEqual(x.grade().evidence?.kind,kind);
  }
});
test('the teaching line for a missed faster finish includes the mate itself',()=>{
  const x=sample(cases['rook-check-wins-pawn']),insight=x.explain();
  const line=createInsightLine({...x.ctx,insight},'alternative');
  assert.match(line.steps.at(-1).san,/#$/);
  x.before.lines[0].pv.pop();
  assert.notEqual(x.grade().evidence?.kind,'rook-check-wins-pawn');
});
