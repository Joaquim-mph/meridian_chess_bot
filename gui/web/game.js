// The game object retains repetition history. Frames are immutable snapshots
// for browsing, engine requests and restoring the clocks when branching.
const initialFen = new Chess().fen()
const other = side => side === 'w' ? 'b' : 'w'
const colorName = side => side === 'w' ? 'White' : 'Black'
const coord = m => m.from + m.to + (m.promotion || '')
function asMove(text) {
  return {from:text.slice(0,2), to:text.slice(2,4), promotion:text.slice(4)}
}

function checkPosition(fen) {
  const fail = () => { throw Error('Invalid FEN. Check the kings, pawns, turn and castling rights.') }
  const temp = new Chess()
  if (!temp.validate_fen(fen).valid || !/ \d{1,6} \d{1,6}$/.test(fen)) fail()
  const [layout,turn,rights,ep] = fen.split(' ')
  if ((layout.match(/K/g)||[]).length !== 1 || (layout.match(/k/g)||[]).length !== 1 ||
      /[pP]/.test(layout.split('/')[0] + layout.split('/')[7])) fail()
  temp.load(fen)
  const piece = s => { const p = temp.get(s); return p && p.color+p.type }
  for (const side of ['w','b']) {
    const home = side==='w' ? '1':'8'
    const men = temp.board().flat().filter(p => p && p.color===side)
    if (men.length>16 || men.filter(p => p.type==='p').length>8) fail()
    for (const [flag,file] of [['K','h'],['Q','a']]) {
      if (rights.includes(side==='w' ? flag : flag.toLowerCase()) &&
          (piece(file+home)!==side+'r' || piece('e'+home)!==side+'k')) fail()
    }
  }
  if (ep!=='-' && (piece(ep) || piece(ep[0]+(turn==='w'?'5':'4'))!==other(turn)+'p')) fail()
  const reverse = new Chess([layout, other(turn),rights,'-',0,1].join(' '))
  if (reverse.in_check()) fail()
  return temp.fen()
}

function readGame(text) {
  text = text.trim().replace(/\r\n?/g,'\n')
  if (!text || text.length>120000) throw Error('Enter one PGN game or FEN position.')
  if (/^[prnbqkPRNBQK1-8]+\//.test(text)) {
    return {start:checkPosition(text.replace(/\s+/g,' ')),moves:[],headers:{}}
  }
  const headers = Object.create(null)
  const body = text.replace(/^\s*\[(\w+)\s+"(.*)"\]\s*$/gm, (_,key,value) => {
    if (key==='Event' && key in headers) throw Error('Import one game at a time.')
    headers[key]=value
    return ''
  }).trim()
  const start = checkPosition(headers.FEN || initialFen)
  const temp = new Chess()
  const prefix = start===initialFen ? '' : '[SetUp "1"]\n[FEN "'+start+'"]\n\n'
  if (body && !temp.load_pgn(prefix+body,{sloppy:true})) throw Error('Illegal or unrecognized move in PGN.')
  if (!body && !headers.FEN) throw Error('No moves found in PGN.')
  const moves = temp.history({verbose:true})
  if (moves.length>1600) throw Error('This game exceeds 1,600 plies.')
  const result = body.match(/(1-0|0-1|1\/2-1\/2|\*)$/)
  if (result) headers.Result=result[1]
  return {start,moves,headers}
}

function snapshot(chess,clocks,move) {
  const fen=chess.fen()
  const key=fen.split(' ').slice(0,4)
  // A double push changes the repetition key only when the other side
  // actually has a legal en passant capture (including pins).
  if (key[3]!=='-' && !chess.moves({verbose:true}).some(m=>m.flags.includes('e'))) key[3]='-'
  return {fen,move,clocks:{...clocks},key:key.join(' ')}
}

function terminal(match) {
  const chess=match.chess
  if (chess.in_checkmate()) {
    const winner = other(chess.turn())
    return [winner==='w'?'1-0':'0-1',colorName(winner)+' wins by checkmate']
  }
  if (chess.in_stalemate()) return ['1/2-1/2','Draw by stalemate']
  if (chess.insufficient_material()) return ['1/2-1/2','Draw by insufficient material']
  if (Number(chess.fen().split(' ')[4])>=100) return ['1/2-1/2','Draw by fifty-move rule']
  if (match.frames.filter(f=>f.key===match.frame.key).length>=3) return ['1/2-1/2','Draw by repetition']
  return null
}

class Match {
  constructor(base, {start=initialFen,moves=[],headers={}}={}) {
    this.chess=new Chess(start)
    this.headers=headers
    this.clocks={w:base,b:base}
    this.frames=[snapshot(this.chess,this.clocks)]
    this.cursor=0
    for (const m of moves) this.push(m,0)
    this.result=terminal(this)
    this.importResult=headers.Result
  }
  get latest() { return this.frames.length-1 }
  get frame() { return this.frames[this.cursor] }
  get position() { return this.cursor===this.latest ? this.chess : new Chess(this.frame.fen) }
  moves() { return this.frames.slice(1,this.cursor+1).map(f=>coord(f.move)).join(' ') }
  push(move,inc) {
    const played=this.chess.move(move)
    if (!played) throw Error('Illegal move')
    this.clocks[played.color]+=inc
    this.frames.push(snapshot(this.chess,this.clocks,played))
    this.cursor++
    this.importResult=null
  }
  truncate() {
    if (this.cursor===this.latest) return
    this.frames.length=this.cursor+1
    this.clocks={...this.frame.clocks}
    this.chess=new Chess(this.frames[0].fen)
    for (const f of this.frames.slice(1)) this.chess.move(f.move)
    this.result=terminal(this)
    this.importResult=null
  }
  pgn(white,black,control='?') {
    const result=this.result?.[0] || this.importResult || '*'
    const headers={Event:'Meridian',Site:'Local',Date:new Date().toISOString().slice(0,10).replaceAll('-','.'),
      Round:'-',White:white,Black:black,TimeControl:control,...this.headers,Result:result}
    if (this.frames[0].fen!==initialFen) {
      headers.SetUp='1'
      headers.FEN=this.frames[0].fen
    }
    const tags=Object.entries(headers).map(([k,v])=>'['+k+' "'+v.replace(/["\n]/g,"'")+'"]').join('\n')
    const words=[]
    for (let i=1;i<this.frames.length;i++) {
      const m=this.frames[i].move, n=this.frames[i-1].fen.split(' ')[5]
      if (m.color==='w' || i===1) words.push(n+(m.color==='w'?'.':'...'))
      words.push(m.san)
    }
    return tags+'\n\n'+[...words,result].join(' ')
  }
}

function parseInfo(line,fen) {
  const parts=line.match(/^info depth (\d+).*? score (cp|mate) (-?\d+).*? pv (.+)$/)
  if (!parts) return null
  const [,depth,kind,raw,variation]=parts
  const score=Number(raw)*(fen.split(' ')[1]==='w'?1:-1)
  const display=kind==='mate' ? (score<0?'−':'')+'M'+Math.abs(score)
      : (score>0?'+':'')+(score/100).toFixed(2)
  const temp=new Chess(fen), san=[]
  for (const move of variation.split(' ').slice(0,9)) {
    const n=temp.fen().split(' ')[5]
    const played=temp.move(asMove(move))
    if (!played) break
    if (played.color==='w') san.push(n+'.')
    else if (!san.length) san.push(n+'...')
    san.push(played.san)
  }
  return {depth, display, value:kind==='mate'?Math.sign(score)*3000:score, pv:san.join(' ')}
}
