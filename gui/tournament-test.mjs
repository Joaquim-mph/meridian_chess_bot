// Node 22+. Optionally audit a tournament JSON file with the board's PGN reader.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { Chess } from './vendor/chess.js'

const rules = readFileSync('gui/web/game.js','utf8') + '\n' + readFileSync('gui/tournament.js','utf8')
const { Match, readGame, schedule, score, Tournament } = runInNewContext(
  rules + '\n;({Match, readGame, schedule, score, Tournament})', { Chess })

function checkPairs(pairs,n) {
  assert.equal(pairs.length,n*(n-1))
  assert.equal(new Set(pairs.map(p=>p.w+'/'+p.b)).size,pairs.length)
  const rounds = 2*(n-1+n%2)
  for (let i=1; i<=rounds; i++) {
    const ids = pairs.filter(p=>p.round===i).flatMap(p=>[p.w,p.b])
    assert.equal(ids.length,n-n%2)
    assert.equal(new Set(ids).size,ids.length)
  }
  pairs.forEach(({index,w,b},i) => {
    assert.equal(index,i)
    assert.notEqual(w,b)
    if (i<pairs.length/2) {
      const second = pairs[i+pairs.length/2]
      assert.equal(second.w,b)
      assert.equal(second.b,w)
    }
  })
}

for (let n=2; n<=32; n++) checkPairs(schedule(Array.from({length:n},(_,i)=>String(i))),n)
const engines = Array.from({length:10},(_,i)=>({id:String(i),name:'Engine '+i,version:'v1',scale:100,elo:1500}))
const config = {base:1000,inc:100,parallel:0,k:32,players:engines}
const games = Array.from(schedule(engines.map(p=>p.id)),p=>({...p,result:['1-0','1/2-1/2','0-1'][p.index%3]}))
const event = {games,config}
score(event)
assert.equal(games[0].change,16)
assert.equal(games[1].change,0)
assert.equal(games[2].change,-16)
assert.equal(event.standings.reduce((s,r)=>s+r.points,0),90)
const differentK = {config:{...config,k:16},games:[{...games[0]}]}
score(differentK)
assert.equal(differentK.games[0].change,8)
const scrambled = {games:[],config}
for (const game of games.slice().reverse()) {
  scrambled.games.push({...game})
  score(scrambled)
}
assert.deepEqual(scrambled,event)

// Fake the two process handshakes, then drive clock, error and recovery paths
// through the same command and reply interface as the Swift host.
const files = new Map(), commands = []
let snapshot, failed = false
const host = {
  now:()=>0, engine:req=>commands.push(req), publish:data=>{snapshot=JSON.parse(data)},
  read:id=>files.get(id), write:(id,data)=>{ if (failed) return 'disk full'; files.set(id,data); return '' }
}
function load(roster=engines) {
  const runner = new Tournament(host,roster,{auto:4,limit:8})
  runner.restore([...files.keys()])
  return runner
}
let runner = load()
const send = (action,extra={}) => runner.command({action,id:1,...extra})
const reply = (slot,line,elapsed=10) => runner.reply({slot,line,elapsed})
const ready = index => {reply(index+'/w','ready'); reply(index+'/b','ready')}
assert.throws(()=>send('start',{config:{...config,players:[engines[0],engines[0]]}}),/Duplicate/)
send('start',{config})
assert.equal(new Set(commands.map(c=>c.engine)).size,8)
ready(1)
assert.equal(commands.at(-1).own,1000)
reply('1/w','bestmove e2e4',50)
assert.equal(commands.at(-1).other,1050)
send('pause')
assert.equal(snapshot.playing.length,0)
send('resume')
ready(1)
assert.equal(commands.at(-1).moves,'e2e4')
reply('1/b','timeout',1000)
assert.equal(snapshot.event.games[0].result,'1-0')
assert.equal(snapshot.event.games[0].change,16)
runner = load()
assert.ok(!snapshot.playing.some(pair=>pair.index===1))
ready(0)
reply('0/w','bestmove a1a8')
assert.equal(snapshot.event.games[0].result,'0-1')
assert.equal(snapshot.event.games.length,2)
runner = load([{...engines[0],version:'v2'},...engines.slice(1)])
assert.equal(snapshot.event.status,'paused')
assert.match(snapshot.problem,/versions changed/)
send('cancel')
const original = files.get(1)
send('start',{config})
assert.equal(snapshot.event.config.players[0].version,'v2')
assert.equal(snapshot.event.config.players[0].elo,1484)
failed = true
ready(0)
reply('0/w','error failed')
assert.equal(snapshot.event.status,'paused')
assert.match(snapshot.problem,/disk full/)
failed = false
send('resume',{id:2})
assert.equal(JSON.parse(files.get(2)).games.length,1)
assert.equal(files.get(1),original)
console.log('Schedule, scoring, Elo ordering, clocks, recovery, failures and version changes passed')

for (const path of process.argv.slice(2)) {
  const e = JSON.parse(readFileSync(path,'utf8'))
  const players = e.config.players
  checkPairs(e.schedule, players.length)
  assert.equal(e.status,'completed')
  assert.equal(e.games.length,e.schedule.length)
  const ratings = new Map(players.map(p=>[p.id,p.elo]))
  const near = (x,y) => assert.ok(Math.abs(x-y)<1e-8)
  let plies = 0
  for (const [index,g] of e.games.entries()) {
    const {round,w,b} = e.schedule[index]
    assert.deepEqual([g.index,g.w,g.b,g.round],[index,w,b,round])
    const parsed = new Match(0,readGame(g.pgn))
    assert.equal(parsed.latest,g.plies)
    assert.equal(parsed.importResult,g.result)
    if (parsed.result) assert.equal(parsed.result[0],g.result)
    else assert.match(g.reason,/time|illegal|forfeit|move limit/)
    assert.equal(g.clocks.length,g.plies)
    plies += g.plies
    const rw = ratings.get(w), rb = ratings.get(b)
    const expected = 10**(rw/400)/(10**(rw/400)+10**(rb/400))
    const points = g.result==='1-0'?1:g.result==='0-1'?0:0.5
    const delta = e.config.k*(points-expected)
    near(rw,g.before.w)
    near(rb,g.before.b)
    near(delta,g.change)
    ratings.set(w,rw+delta)
    ratings.set(b,rb-delta)
    assert.equal(e.standings.find(r=>r.id===w).matrix[b].w,points)
    assert.equal(e.standings.find(r=>r.id===b).matrix[w].b,1-points)
  }
  for (const row of e.standings) {
    near(row.elo,ratings.get(row.id))
    assert.equal(row.games,2*(players.length-1))
    assert.equal(row.wins+row.draws+row.losses,row.games)
    assert.equal(row.points,row.wins+row.draws/2)
  }
  assert.equal(e.standings.reduce((sum,r)=>sum+r.points,0),e.games.length)
  console.log('Verified PGNs, pairings, matrix and ratings for',e.games.length,'games,',plies,'plies')
}
