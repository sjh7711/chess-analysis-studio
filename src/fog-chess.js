import { Chess } from '../node_modules/chess.js/dist/esm/chess.js';

// chess.js 1.4.0 calls this hook for king safety, SAN and castling. Fog of
// War uses the same piece movement and castling rights with king capture.
export class FogChess extends Chess {
  _attacked(_color,_square,verbose){
    return verbose===true?[]:false;
  }

  _moveToSan(move,moves){
    const san=super._moveToSan(move,moves);
    return move.captured==='k'?san+'#':san;
  }

  movesFor(color){
    const hasKing=this.findPiece({type:'k',color}).length>0;
    if(hasKing&&this.turn()===color)return this.moves({verbose:true});
    const fields=this.fen().split(' ');
    fields[1]=color;
    fields[3]='-';
    if(!hasKing)fields[2]=fields[2].replace(color==='w'?/[KQ]/g:/[kq]/g,'')||'-';
    return new FogChess(fields.join(' '),{skipValidation:true}).moves({verbose:true});
  }

  visibleSquares(color,moves=this.movesFor(color)){
    const visible=new Set(this.board().flat().filter(piece=>piece?.color===color).map(piece=>piece.square));
    for(const move of moves){
      visible.add(move.to);
      if(move.isEnPassant())visible.add(move.to[0]+move.from[1]);
    }
    return visible;
  }
}

export function fogPlayerView(chess,color,{canMove=false,last}={}){
  const moves=chess.movesFor(color),visible=chess.visibleSquares(color,moves);
  const pieces=chess.board().flat().filter(piece=>piece&&visible.has(piece.square));
  let lastMove;
  if(last?.color===color){
    lastMove={from:last.from,to:last.to,captured:last.captured};
  }else if(last){
    const before=new FogChess(last.before).visibleSquares(color);
    lastMove={
      from:visible.has(last.from)&&before.has(last.from)?last.from:undefined,
      to:visible.has(last.to)?last.to:undefined,
      captured:last.captured,
    };
  }
  const legalMoves=canMove&&chess.turn()===color
    ?moves.map(({from,to,piece,promotion,captured,flags})=>({from,to,piece,promotion,captured,flags}))
    :[];
  return {visible:[...visible],pieces,lastMove,legalMoves};
}

// Preview a server-approved move on the visible pieces only.
export function previewFogMove(position,move,color){
  const fields=position.fen().split(' ');
  fields[1]=color;
  const right=move.flags.includes('k')?'K':move.flags.includes('q')?'Q':'-';
  fields[2]=color==='w'?right:right.toLowerCase();
  fields[3]=move.flags.includes('e')?move.to:'-';
  const preview=new FogChess(fields.join(' '),{skipValidation:true});
  preview.move(move.uci);
  return preview;
}
