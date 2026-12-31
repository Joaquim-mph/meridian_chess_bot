// Optional Node 22+ check against real tournament records. Run from Meridian.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { Chess } from './vendor/chess.js'

const rules = readFileSync('gui/web/game.js', 'utf8')
const { Match, readGame } = runInNewContext(rules + '\n;({Match, readGame})', { Chess })
const samples = []

function sample(dir, count) {
  const files = readdirSync(dir, {recursive:true}).filter(f=>f.endsWith('.txt')).sort()
  for (let i=0; i<count; i++) samples.push(join(dir, files[Math.floor(i*files.length/count)]))
}
for (let i=1; i<=64; i++) sample('../Swiss/Games/Round_'+i, 1)
for (const stage of readdirSync('../Knockout').filter(s=>s.startsWith('Knockout'))) {
  sample(join('../Knockout',stage,'Games'), 10)
}

let plies = 0
for (const path of samples) {
  const original = new Match(60000,readGame(readFileSync(path,'utf8')))
  const exported = original.pgn('White','Black')
  const replay = new Match(60000,readGame(exported))
  if (replay.frame.fen!==original.frame.fen || replay.moves()!==original.moves()) {
    throw Error('PGN round trip failed for '+path)
  }
  plies += original.latest
}
console.log('PGN round trips passed for',samples.length,'games and',plies,'plies')
