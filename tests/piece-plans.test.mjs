import test from 'node:test';
import assert from 'node:assert/strict';
import {uciMove} from '../src/chess-core.js';
import {createInsightLine} from '../src/insight.js';
import {sample} from './fixtures/line-review.mjs';

const cases={
  'rook-fork-pawn-or-minor':[
    '7N/ppkr4/8/8/1P3P2/P3p3/6PP/4K2R w K - 0 31',
    '653 e1e2 d7d2 e2e3 d2g2 f4f5 c7d7 h2h4 d7e7 e3f4 g2g8 h1e1 e7f6',
    '637 f4f5 d7d5 f5f6 a7a5 e1e2 a5b4 a3b4 c7d7 e2e3 d5f5 g2g4 f5f6',
    '635 d7d2 e1g1 c7d6 f5f6 e3e2 f1e1 d6e6 f6f7 e6e7 g1f2 e7f8 h2h4',
    '643 d7d5 f5f6 d5f5 f6f7 c7d6 h1f1 f5f1 e1f1 d6e7 f1e2 e7f8 h2h4',
    '653 d7d8 e1e2 d8f8 e2e3 f8f5 h2h4 a7a5 h8g6 b7b6 g2g4 f5f7 h1c1',
    '662 e1e2 d8h8 e2e3 h8h4 h1d1 h4c4 h2h3 c4c3 e3f4 c3a3 h3h4 a3a4',
    'best',/나이트.*통과폰/,16,16,16,16
  ],
  'promotion-costs-rook':[
    '3r3N/ppk5/8/5P2/1P6/P3p3/6PP/4K2R w K - 1 32',
    '662 e1e2 d8h8 e2e3 h8h4 h1d1 h4c4 h2h3 c4c3 e3f4 c3a3 h3h4 a3a4',
    '649 h8g6 d8d5 e1g1 c7d6 f1e1 d5f5 e1e3 b7b6 h2h4',
    '661 d8d5 e1g1 e3e2 f1e1 d5f5 e1e2 f5f6 g6h4 c7c6 h4f3 c6b5 e2e1',
    '676 d8d2 e1g1 d2d5 f1e1 d5f5 e1e3 f5f6 g6h4 c7b6 h4f3 b6b5 e3e1',
    '790 d8e8 f5f6 e8e6 f6f7 e6c6 f7f8q c6c1 e1e2 c1h1 f8e7 c7c6 e7e8',
    '868 f5f6 e8e6 f6f7 e6f6 f7f8q f6f8 g6f8 c7d6 e1e2 a7a5 e2e3 b7b6',
    'excellent',/승격.*룩.*Rxf5/,16,15,15,16
  ],
  'enemy-passer-before-our-pawn':[
    '4r3/ppk5/6N1/5P2/1P6/P7/4p1PP/5RK1 w - - 0 34',
    '753 f1e1 a7a5 b4a5 b7b5 g1f2 e8a8 g6f4 a8a5 g2g3 a5a3',
    '753 f1e1 a7a5 b4a5 b7b5 g1f2 e8a8 g6f4 a8a5 g2g3 a5a3',
    '759 c7d6 g1f2 a7a5 b4a5 e8a8 g2g4 a8a5 e1e2 a5a3 g6h4 a3a4',
    '798 c7d7 h2h4 a7a5 b4a5 e8e3 h4h5 e3b3 e1e2 b3a3 f5f6 a3a1 g1f2',
    '963 b7b6 f5f6 e8d8 f6f7 c7c6 e1e2 c6b5 h2h4 a7a5 h4h5 a5b4 a3b4',
    '961 f5f6 e8d8 f6f7 a7a5 e1e2 c7d6 g1f2 d6c6 b4a5 c6b5 a5a6 b5a6',
    'excellent',/통과폰.*승격/,16,16,16,16
  ],
  'queen-catches-passer':[
    '8/6p1/4K1Q1/8/5k1p/6n1/8/8 w - - 0 59',
    '521 g6f7 f4e3 f7g7 g3e4 g7h6 e3e2 h6h4 e4f2 h4h2 e2e3 h2g3 e3e2',
    '520 g6g7 g3e4 g7e5 f4f3 e5f5 f3e3 f5h3 e3e2 h3g4 e2e3 g4h4 e4f2',
    '534 g3e4 g7f8 f4e3 e6e5 e4d2 f8h6 e3e2',
    '543 h4h3 g7h6 f4g4 e6e5 h3h2 h6h2 g4f3 h2a2 g3e2 a2b3 f3f2 e5d5',
    '543 h4h3 g7h6 f4g4 e6e5 h3h2 h6h2 g4f3 h2a2 g3e2 a2b3 f3f2 e5d5',
    '548 g7h6 f4f3 h6h3 f3f4 h3h8',
    'good',/퀸.*폰/,15,15,15,16
  ],
  'rook-leaves-passer':[
    '8/2R4p/4p1p1/2k5/2P5/4p3/4KpPP/8 b - - 2 49',
    '801 c5d6 c7h7 d6e5 h7f7 e5e4 c4c5 e6e5 c5c6 e4d4 f7d7 d4c3 c6c7',
    '805 c5d4 c7h7 g6g5 h7f7 e6e5 c4c5 g5g4 c5c6 d4d5 e2e3 g4g3 h2g3',
    '811 c7h7 g6g5 h7f7 e6e5 c4c5 e5e4 c5c6 d4c3 c6c7 c3d4 c7c8r d4d5',
    '763 c7d7 d4c4 d7d1 e6e5 e2e3 f2f1q d1f1 c4d5 f1f7 h7h5 f7f2 h5h4',
    '746 c4c5 d4d5 c5c6 g6g5 c7f7 g5g4 c6c7 g4g3 h2g3 d5d6 c7c8r f2f1r',
    '767 e6e5 c7f7 d4c5 e2e3 c5d5 f7f2 d5e6 f2f8',
    'good',/룩.*통과폰.*Rxh7/,14,16,16,16
  ],
  'deflect-pawn-without-check':[
    '6rR/6P1/1kp4P/1p1p1p2/1p1P1P2/8/P7/6K1 w - - 0 39',
    '1375 h8g8 b4b3 a2b3 c6c5 h6h7 c5d4 h7h8q b6c7',
    '1375 h8g8 b4b3 a2b3 c6c5 h6h7 c5d4 h7h8q b6c7',
    '2108 c6c5 d4c5 b6b7 h6h7 b4b3 a2b3 d5d4 h7h8q b7c7 g8a8 c7c6 h8c8',
    '2158 b4b3 a2b3 b6a6 g8b8 a6a7 g7g8q c6c5 h6h7 b5b4 b8a8 a7b7 h7h8q',
    '2158 b4b3 a2b3 b6a6 g8b8 a6a7 g7g8q c6c5 h6h7 b5b4 b8a8 a7b7 h7h8q',
    '1884 g8b8 b6a6 a2b3 a6a5 g7g8q a5b4 h6h7 c6c5 d4c5 b4c5 h7h8q c5b4',
    'best',/체크.*Ka6.*승격/,16,16,16,16
  ],
  'push-allows-doubled-pawns':[
    'r1bqk2r/ppp2ppp/2n2n2/3pp3/3P1N2/2PBP3/PP3PPP/RN1QK2R w KQkq - 0 8',
    '-6 f4h5 e8g8 h5f6 d8f6 e1g1 e5e4 d3e2 f6g6 g1h1 c8e6 b1d2 f7f5',
    '-15 f4e2 a7a6 e1g1 e5e4 d3c2 c6e7 c3c4 c7c6 b1c3 e7f5 e2g3 f5g3',
    '-15 e5e4 d3b5 e8g8 b5c6 b7c6 b1d2 a8b8 b2b3 d8d6 c3c4 c6c5 d4c5',
    '-8 h7h5 h2h3 c8d7 b1d2 d8e7 d3b5 e8c8 b5c6 d7c6 d4e5 f6d7 d2f3',
    '-15 e5e4 d3b5 e8g8 b5c6 b7c6 b1d2 a8b8 b2b3 d8d6 c3c4 c6c5 d4c5',
    '-6 d3c2 e8g8 e1g1 c6e7 c3c4 c7c6 b1c3 e7f5 c4d5 c6d5 c2b3 f5h4',
    'good',/비숍.*폰이 겹/,16,16,16,16
  ],
  'rook-removes-passer-first':[
    '6k1/2p3pp/8/1bNP4/3r1P2/6PK/8/8 w - - 0 39',
    '-637 h3h2 d4d5 c5e6 b5c4 e6c7 d5d7 c7e8 c4b3 f4f5 b3d5 g3g4',
    '-688 c5e6 b5d7 f4f5 d7e6 d5e6 h7h5 g3g4 h5g4 h3g3 g8f8 g3h4 f8e8',
    '-702 b5d7 f4f5 d7e6 d5e6 g8f8 h3h2 d4d2 h2g1',
    '-626 d4d5 e6c7 b5f1 h3g4 d5d7 c7a8 d7d6 g4f3 d6c6 f3e3 f1h3 e3d2',
    '-626 d4d5 e6c7 b5f1 h3g4 d5d7 c7a8 d7d6 g4f3 d6c6 f3e3 f1h3 e3d2',
    '-661 h3h4 b5d7 e6c7 d5c5 c7a8 h7h5 f4f5 d7f5 g3g4 f5g4 h4g3 h5h4',
    'best',/통과폰.*나이트/,16,16,16,16
  ],
  'pawn-run-allows-rook-entry':[
    '3r4/p7/8/4R3/3k1P1P/5KP1/n7/8 b - - 4 36',
    '42 d8a8 e5a5 a2c1 g3g4 c1b3 a5a2 d4d5 g4g5 a7a5 f3g4 a5a4 h4h5',
    '56 a2c3 g3g4 d8b8 g4g5 b8b1 e5a5 c3d5 a5a4 d4d3 h4h5 b1f1 f3g4',
    '56 g3g4 d8b8 g4g5 b8b1 g5g6 c3d5 f3g4 b1f1 g4g5 d5f4 e5f5 f4e6',
    '55 h4h5 c3b1 e5e2 d4d3 e2e3 d3c4 g3g4 b1d2 f3e2 d2b3 h5h6 b3d4',
    '56 g3g4 d8b8 g4g5 b8b1 g5g6 c3d5 f3g4 b1f1 g4g5 d5f4 e5f5 f4e6',
    '65 d8a8 e5a5 a8b8 g4g5 c3d5 a5a4 d4c5 a4e4 a7a5 h4h5 a5a4 e4a4',
    'good',/통과폰.*침투/,15,16,16,16
  ],
  'rook-converts-pin-to-capture':[
    '2k4r/pp3ppp/2p5/3rP3/8/3N2P1/PP2b2P/R3K1R1 w Q - 0 22',
    '341 e1e2 h8d8 a1d1 c6c5 g1e1 c5c4 d3f2 d5e5 e2f3 d8d1 e1e5',
    '341 e1e2 h8d8 a1d1 c6c5 g1e1 c5c4 d3f2 d5e5 e2f3 d8d1 e1e5',
    '349 h8d8 a1d1 c6c5 b2b3 b7b5 d3f4 d5e5 e2f3 d8d1 g1d1 c8c7 h2h4',
    '381 c6c5 a1c1 h8e8 g1d1 b7b5 b2b3 c8c7 e2f1 c7b6 d3f4 d5e5',
    '415 h8e8 a1f1 f7f6 f1f3 f6e5 f3e3 e8d8 g1d1 d5a5 a2a3 a5d5 d3f2',
    '418 g1f1 f7f6 f1f3 f6e5 d3f2 e5e4 f3e3 d5b5 b2b3 b5h5 h2h4 h5f5',
    'excellent',/룩.*fxe5/,16,16,16,16
  ],
  'rook-checks-stop-passer':[
    '8/8/R7/4N3/2r2k2/1p4r1/8/1K2R3 w - - 2 60',
    '587 e5c4 g3g7 c4e3 g7b7 e1g1 f4f3 a6f6 f3e2 g1g2 e2e1',
    '587 e5c4 g3g7 c4e3 g7b7 e1g1 f4f3 a6f6 f3e2 g1g2 e2e1',
    '587 g3g2 a6a7 f4g3 a7g7 g3f2 g7g2 f2e1 c4e3 b3b2 e3c2 e1f1 g2g7',
    '608 g3c3 a6f6 f4g5 f6f7 b3b2 b1b2 c3d3 e1g1 g5h6 c4e3 d3e3 f7f6',
    '608 g3c3 a6f6 f4g5 f6f7 b3b2 b1b2 c3d3 e1g1 g5h6 c4e3 d3e3 f7f6',
    '579 a6f6 f4g3 e1e3 c3e3 c4e3 g3h4 f6g6 h4h5 g6c6 h5g5 c6c5 g5f4',
    'good',/Rf6.*Kxb2.*룩/,16,16,16,16
  ],
  'trade-before-castling':[
    'r3k1r1/ppp2pBp/4b2P/4p3/8/2NB4/P1Pn1PKP/R4R2 w q - 3 22',
    '651 d3h7 a8d8 h7g8 d8d4 f2f3 d2f1 a1f1 d4c4 g7e5 c4h4 f1e1 h4h5',
    '550 f1e1 e8c8 e1e5 d8d4 d3f5 e6f5 e5f5 d4g4 g2h1 g4g6 a1d1 g8e8',
    '540 f7f6 e1e3 e8c8 d3h7 g8h8 h7g6',
    '601 e8c8 e1e5 d8d3 c2d3 e6d7 e5e3 b7b5 f2f3 b5b4 c3e2',
    '697 e5e4 c3e4 d2e4 d3e4 e8c8 e4h7 g8h8 e1e6 f7e6 h7e4 h8h6 g7h6',
    '685 c3e4 e6d5 g2g3 d2e4 e1e4 d5e4 d3e4 f7f6 g3f3 e8f7 a1g1',
    'excellent',/나이트.*캐슬링.*비숍/,16,15,15,16
  ],
  'pawn-push-answers-check':[
    '2b1k2r/r4ppp/8/1pR5/p4N2/K2P4/P3BPPP/3R4 b k - 0 23',
    '585 b5b4 a3b4 e8e7 d3d4 c8d7 b4c3 h8b8 f4d3',
    '607 e8g8 d1b1 a7e7 e2f3 e7d7 f3e4 d7d4 b1b4 d4b4 a3b4 c8e6 f4e6',
    '612 f4d5 c8b7 d5b4 b7g2 d1d2 a7e7 d3d4 g7g6 e2b5 e7b7 b5c6',
    '603 d1b1 c8d7 d3d4 a7a8 b1b4 a8c8 e2b5 c8c5 d4c5 d7b5 b4b5',
    '604 d3d4 b5b4 a3b4 c8e6 f4e6 f7e6 b4c3 f8b8 e2c4 g8f8 c4e6 a7b7',
    '616 c8d7 f4d3 b5b4 d3b4 a7b7 d1c1 f8e8 e2c4 g8f8 d4d5 b7b6 c5c7',
    'best',/체크.*폰/,16,16,16,16
  ],
  'wing-push-allows-bishop-raid':[
    '2r1k1nr/pppq1ppp/8/n2N4/4P3/P4N2/2P2PPP/R1BQK2R w KQk - 2 12',
    '747 e1g1 g8e7 f1e1 c8d8 d1d2 e8g8 d2a5 e7d5 e4d5 c7c6 d5d6 d7d6',
    '747 e1g1 g8e7 f1e1 c8d8 d1d2 e8g8 d2a5 e7d5 e4d5 c7c6 d5d6 d7d6',
    '704 c7c6 d5e3 d7d1 f1d1 c8d8 c1d2 b7b6 d2a5 b6a5 e4e5 g8e7 d1d8',
    '711 g8e7 f1e1 c8d8 c1g5 a5c6 d1b1 e8g8 d5e7 c6e7 g5h4 h7h6 h4g3',
    '774 h7h5 c1b2 c7c6 b2g7 c6d5 g7h8 g8e7 e4d5 a5c4 f1e1 f7f6 h8f6',
    '800 d1e1 g8e7 c1b2 e8g8 e1c3 f7f6 f1d1 e7d5 c3a5 d7g4 a5d5 g8h7',
    'good',/비숍.*룩.*퀸/,16,16,16,16
  ],
  'pawn-clears-king-route':[
    '8/p1k2p2/1p3R1p/3p4/3N4/8/P5KP/4R3 w - - 0 28',
    '#4 e1e7 c7d8 d4c6 d8c8 f6f7 d5d4 e7e8',
    '1359 d4c6 b6b5 c6a5 a7a6 e1e7 c7d8 a5c6 d8c8 f6f7 b5b4',
    '1193 c7b7 e1e7 b7a6 c6b8 a6a5 f6f1 d5d4 b8c6 a5a6 e7a7 a6b5 c6d4',
    '1204 b6b5 e1e7 c7b6 c6e5 b6c5 f6c6 c5d4 e5f3 d4d3 c6c1 f7f6 c1d1',
    '1204 b6b5 e1e7 c7b6 c6e5 b6c5 f6c6 c5d4 e5f3 d4d3 c6c1 f7f6 c1d1',
    '1371 e1e7 c7b6 c6d4 b6c5 d4b3 c5b4 f6f4 b4a3 e7a7 a3b2 f4f2 b2c3',
    'best',/b6.*왕.*Re7/,14,14,14,16
  ],
  'countercheck-before-blockade':[
    '3r3k/6rp/2b1Pp2/5p2/1Pp2P2/2Q5/P4K1P/4R3 w - - 0 35',
    '724 c3f6 d8d2 e1e2 d2d1 f6f8 g7g8 e6e7 c6e8 b4b5 c4c3 f8f6 g8g7',
    '702 e6e7 d8g8 c3f6 c6e8 f2e3 h7h6 e1g1 h8h7 g1g7 g8g7 e3d4 g7g1',
    '691 d8a8 c3f6 a8a2 f2e3 a2a7 e3d4 c6e8 e1g1 a7d7 d4c3 e8g6 f6f8',
    '743 d8g8 c3f6 c6e8 f2e3 e8f7 e1g1 f7g6 e3d4 g8e8 b4b5 c4c3 d4c3',
    '691 d8a8 c3f6 a8a2 f2e3 a2a7 e3d4 c6e8 e1g1 a7d7 d4c3 e8g6 f6f8',
    '694 c3f6 a8a2 f2e3 a2g2 e3d4 c6e8 f6f8 g7g8 f8f5 g2h2 f5f6 g8g7',
    'excellent',/체크.*통과폰/,16,16,16,16
  ],
  'rook-protects-flank':[
    '8/1R3pk1/1p6/p2r2pp/3Pn2P/4K1P1/PP3P2/8 w - - 0 39',
    '248 e3e4 d5b5 b2b3 g5h4 g3h4 g7f6 b7a7 f6g6 f2f3 g6f6 a7c7 a5a4',
    '248 e3e4 d5b5 b2b3 g5h4 g3h4 g7f6 b7a7 f6g6 f2f3 g6f6 a7c7 a5a4',
    '260 d5b5 b2b3 g5h4 g3h4 b5b4 b7c7 b6b5 c7c3 a5a4 e4e5 a4b3 a2b3',
    '411 d5d6 h4g5 d6e6 e4d3 e6e1 b7b6 e1d1 d3e4 d1e1 e4f5 e1g1 d4d5',
    '260 d5b5 b2b3 g5h4 g3h4 b5b4 b7c7 b6b5 c7c3 a5a4 e4e5 a4b3 a2b3',
    '281 h4g5 b5b2 f2f4 g7g6 a2a4 b2b4 e4e5 b4b3 d4d5 b3g3 b7b6 g6g7',
    'excellent',/폰.*룩.*Rxb6/,16,16,16,16
  ],
  'pawn-anchors-king-and-check':[
    '8/4kp2/1pR5/1r5p/P2PK2P/8/P4P2/8 b - - 0 44',
    '261 b5b2 a2a3 b2f2 c6b6 f2h2 e4e5 h2h4 a4a5 h4h3 b6b7 e7f8 a3a4',
    '261 b5b2 a2a3 b2f2 c6b6 f2h2 e4e5 h2h4 a4a5 h4h3 b6b7 e7f8 a3a4',
    '274 a2a3 b2b3 f2f3 f7f5 e4e5 b3e3 e5f4 e3d3 c6c4 e7f6 c4b4 f6e7',
    '272 f2f4 b2e2 e4f5 e2a2 c6b6 a2a4 b6b7 e7f8 d4d5 f8g7 f5e5 g7g6',
    '272 f2f4 b2e2 e4f5 e2a2 c6b6 a2a4 b6b7 e7f8 d4d5 f8g7 f5e5 g7g6',
    '200 b2a2 c6b6 a2a4 e4e5 a4a3 b6b7 e7e8 f4f5 a3h3 e5f6 h3h4 b7e7',
    'best',/Kf5.*체크/,16,16,16,16
  ],
  'rook-collects-same-pawns':[
    '8/4kp2/1pR5/7p/P2PK2P/8/Pr3P2/8 w - - 1 45',
    '274 a2a3 b2b3 f2f3 f7f5 e4e5 b3e3 e5f4 e3d3 c6c4 e7f6 c4b4 f6e7',
    '272 f2f4 b2e2 e4f5 e2a2 c6b6 a2a4 b6b7 e7f8 d4d5 f8g7 f5e5 g7g6',
    '200 b2a2 c6b6 a2a4 e4e5 a4a3 b6b7 e7e8 f4f5 a3h3 e5f6 h3h4 b7e7',
    '213 b2b4 a2a3 b4a4 c6b6 a4a3 b6b5 a3a1 b5h5 a1e1 e4d5 e1f1 h5f5',
    '200 b2a2 c6b6 a2a4 e4e5 a4a3 b6b7 e7e8 f4f5 a3h3 e5f6 h3h4 b7e7',
    '234 c6b6 a2a4 b6b5 a4a1 b5h5 a1e1 e4d5 e7f6 d5c6 e1f1 d4d5 f1f4',
    'excellent',/폰 둘.*두 폰/,16,16,16,16
  ],
};

for(const [kind,data] of Object.entries(cases)){
  test('rook and pawn plans: '+kind,()=>{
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


test('promotion must include the rook capture and the recapture in a verified reply',()=>{
  const kind='promotion-costs-rook';
  const x=sample(cases[kind]),insight=x.explain();
  assert.deepEqual(createInsightLine({...x.ctx,insight},'response').steps.map(m=>m.san).slice(-3),
    ['f8=Q','Rxf8','Nxf8']);
  for(const change of [
    x=>x.after.lines[0].pv.length=6,
    x=>x.after.lines[0].pv[6]='g6g8',
    x=>x.before.lines[0].pv.length=4,
    x=>x.after.moveReview.pv.length=2,
    x=>x.after.moveReview.depth--,
    x=>x.after.configKey='stale',
    x=>x.after.multipvComplete=false,
    x=>x.after.moveReview.fen=x.move.after,
    x=>x.after.moveReview.rankingReview={status:'unverified',result:null}
  ]){
    const z=sample(cases[kind]);
    change(z);
    assert.notEqual(z.grade().evidence?.kind,kind);
    assert.doesNotMatch(z.explain().summary,/Nxf8.*Rxf5/);
  }
});

test('do not infer the two king captures from a truncated reply',()=>{
  const kind='rook-leaves-passer';
  const x=sample(cases[kind]);
  assert.match(x.explain().summary,/Kxc5.*Kxe3/);
  x.after.lines[0].pv.length=2;
  assert.notEqual(x.grade().evidence?.kind,kind);
});

test('quiet rook plans require the repeated unrestricted ranking to match both candidate lines',()=>{
  const x=sample([
    '8/8/5kN1/R1p5/1p5p/1Pr5/6r1/1K2R3 w - - 7 53',
    '3 g6f4 c3b3 b1a1 g2f2 f4d5 f6g5 a5a8 b3a3 a8a3',
    '0 g6h4 c3b3 b1a1 g2g3 e1f1 f6e5 h4f5 b3a3 a5a3',
    '6 c3b3 b1a1 g2g3 e1f1 f6e6 h4g6 b3a3 a5a3 b4a3',
    '9 g2f2 a5a6 f6f7 b1a1 c3b3 a6a7 f7f6 e1e8 f2h2',
    '4 g2g3 a5a6 f6g5 a6g6 g5h5 g6g3 c3g3 h4f5 g3b3',
    '3 a5a6 f6f7 e1f1 f7e8 b1a1 c3b3 h4g6 b3a3 a6a3',
  ]);
  const {move,before,after,ctx}=x,played=after.moveReview;
  const result=structuredClone({score:before.score,depth:before.depth,lines:before.lines,
    bestmove:before.bestmove,engineBestmove:before.bestmove,multipvComplete:true});
  played.rankingReview={
    version:1,scope:'unrestricted-root',fen:move.before,afterFen:move.after,
    uci:uciMove(move),configKey:before.configKey,startFen:ctx.game.startFen,
    historyMoves:[uciMove(ctx.previousMove)],beforeDepth:before.depth,beforeScore:before.score,
    beforeBestmove:before.bestmove,playedScore:played.score,playedDepth:played.depth,
    playedPv:played.pv,playedSource:played.source,requestedDepth:before.depth,
    requestedMultipv:2,movetime:1200,searchMoves:null,status:'complete',result,
  };
  const kind='rook-skips-pawn-with-check';
  assert.equal(x.grade().evidence?.kind,kind);
  assert.match(x.explain().summary,/Rxb3\+.*Ka1.*Rgg3/);
  result.lines[1].pv.pop();
  assert.notEqual(x.grade().evidence?.kind,kind);
});
