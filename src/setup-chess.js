import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';

export const SETUP_CHESS_BUDGET=39;
export const SETUP_CHESS_COST=Object.freeze({k:0,q:9,r:5,b:3,n:3,p:1});
export const SETUP_CHESS_PIECE_LIMIT=24;
export const SETUP_CHESS_PAWN_LIMIT=16;
const colors=['w','b'];
const opposite=color=>color==='w'?'b':'w';
const homeRows={w:[1,2,3],b:[8,7,6]};
const squaresByColor=Object.fromEntries(colors.map(color=>[color,homeRows[color].flatMap(rank=>[...'abcdefgh'].map(file=>file+rank))]));

export function createSetupChess(){
  return {turn:'w',remaining:{w:SETUP_CHESS_BUDGET,b:SETUP_CHESS_BUDGET},pieces:[],passed:[]};
}

export function setupChessBoard(placement){
  const board=new Chess();
  board.clear();
  for(const {color,piece,square} of placement.pieces)board.put({color,type:piece},square);
  return board;
}

export function setupChessInCheck(board,color){
  const [king]=board.findPiece({type:'k',color});
  return !!king&&board.isAttacked(king,opposite(color));
}

function completed(placement,board,color){
  return placement.passed?.includes(color)||
    (placement.remaining[color]===0&&board.findPiece({type:'k',color}).length>0);
}

function availableSquares(placement,board,color,piece){
  if(!Object.hasOwn(SETUP_CHESS_COST,piece)||SETUP_CHESS_COST[piece]>placement.remaining[color])return [];
  if(piece==='k'&&board.findPiece({type:'k',color}).length)return [];
  return squaresByColor[color].filter(square=>{
    if(board.get(square)||(piece==='p'&&Number(square[1])===homeRows[color][0]))return false;
    board.put({type:piece,color},square);
    try{return !setupChessInCheck(board,color);}finally{board.remove(square);}
  });
}

export function setupChessSquares(placement,piece){
  return placement.turn?availableSquares(placement,setupChessBoard(placement),placement.turn,piece):[];
}

export function placeSetupChessPiece(placement,color,piece,square){
  if(placement.turn!==color)throw new Error('상대가 기물을 배치할 차례입니다.');
  if(!Object.hasOwn(SETUP_CHESS_COST,piece)||typeof square!=='string'||!/^[a-h][1-8]$/.test(square))throw new Error('배치할 기물과 칸을 선택해 주세요.');
  const board=setupChessBoard(placement);
  if(!availableSquares(placement,board,color,piece).includes(square))throw new Error('잔여 점수와 배치 가능 칸을 확인해 주세요. 배치 후 내 왕이 체크 상태일 수 없습니다.');
  const next={
    remaining:{...placement.remaining,[color]:placement.remaining[color]-SETUP_CHESS_COST[piece]},
    pieces:[...placement.pieces,{color,piece,square}],
    passed:[...(placement.passed??[])],
    turn:null,
  };
  board.put({type:piece,color},square);
  let player=opposite(color);
  while(!colors.every(side=>completed(next,board,side))){
    if(!completed(next,board,player)){
      if(Object.keys(SETUP_CHESS_COST).some(kind=>availableSquares(next,board,player,kind).length)){
        return {...next,turn:player};
      }
      if(setupChessInCheck(board,player)||!board.findPiece({type:'k',color:player}).length){
        return {...next,setupWinner:opposite(player)};
      }
      next.passed.push(player);
    }
    player=opposite(player);
  }
  return {...next,startTurn:player};
}

export function setupChessStartFen(placement){
  const board=setupChessBoard(placement);
  return `${board.fen().split(' ')[0]} ${placement.startTurn} - - 0 1`;
}
