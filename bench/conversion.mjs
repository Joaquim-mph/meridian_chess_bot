// Optional Node 22+ test. White tries to convert KBN against a fixed
// defender. The GUI's independent chess.js library referees every move.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Chess } from '../gui/vendor/chess.js'

const [attacker = 'build/meridian', defender = 'build/v3', nodes = '8000'] = process.argv.slice(2)
const positions = []
for (const bishop of ['1NB5', '1N1B4']) {
  for (const king of ['k7', '7k', '4k3']) positions.push(`${king}/8/8/8/8/2K5/${bishop}/8 w - - 0 1`)
  positions.push(`8/8/8/4k3/8/2K5/${bishop}/8 w - - 0 1`)
}
for (const king of ['k7', '7k']) {
  for (const bishop of ['3B4', '4B3']) positions.push(`8/8/8/8/2N5/3K4/${bishop}/${king} w - - 0 1`)
}

function player(path) {
  const proc = spawn(path, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  return {
    send: text => proc.stdin.write(text + '\n'),
    async pick(fen, moves) {
      this.send(`position fen ${fen} moves ${moves.join(' ')}\ngo nodes ${nodes}`)
      for (;;) {
        const { value, done } = await lines.next()
        if (done || value.includes('invalid')) throw Error(`${path} failed after ${moves.join(' ')}`)
        if (value.startsWith('bestmove ')) return value.split(' ')[1]
      }
    }
  }
}

const players = [player(attacker), player(defender)]
try {
  let wins = 0
  for (const fen of positions) {
    const board = new Chess(fen)
    const moves = []
    for (const p of players) p.send('ucinewgame')
    while (moves.length < 100 && !board.game_over()) {
      const m = await players[moves.length % 2].pick(fen, moves)
      if (!board.move({ from: m.slice(0, 2), to: m.slice(2, 4) })) throw Error(`Illegal move ${m} in ${board.fen()}`)
      moves.push(m)
    }
    const won = board.in_checkmate() && board.turn() === 'b'
    if (won) ++wins
    console.log(fen, won ? `mate at ply ${moves.length}` : 'draw')
  }
  console.log(attacker, 'vs', defender, wins, '/', positions.length)
} finally {
  for (const p of players) p.send('quit')
}
