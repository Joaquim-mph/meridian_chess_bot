// Runs in a private JavaScriptCore context on the engine queue. No DOM, board
// rendering or WebKit timers. Only the native host can start workers or write files.
function schedule(ids) {
  const ring = ids.slice()
  if (ring.length % 2) ring.push(null)
  const first = [], rounds = ring.length - 1
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < ring.length / 2; i++) {
      let w = ring[i], b = ring[rounds - i]
      if (!w || !b) continue
      if (i === 0 ? r % 2 : i % 2) [w,b] = [b,w]
      first.push({round:r + 1, w, b})
    }
    ring.splice(1, 0, ring.pop())
  }
  return first.concat(first.map(({round,w,b}) => ({round:round + rounds, w:b, b:w})))
    .map((pair,index) => ({...pair, index}))
}

// Replay the completed subset from the frozen starting ratings. A late result
// can precede an earlier finisher, so provisional changes may be revised.
function score(event) {
  const table = {}
  for (const p of event.config.players) {
    table[p.id] = {id:p.id, initial:p.elo, elo:p.elo, wins:0, draws:0, losses:0, points:0,
      games:0, matrix:{}}
  }
  event.games.sort((a,b) => a.index - b.index)
  for (const g of event.games) {
    const white = table[g.w], black = table[g.b]
    const actual = {'1-0':1, '0-1':0, '1/2-1/2':0.5}[g.result]
    const expected = 1 / (1 + 10 ** ((black.elo - white.elo) / 400))
    const delta = event.config.k * (actual - expected)
    g.before = {w:white.elo, b:black.elo}
    g.change = delta
    function record(row, opponent, side, points, change) {
      row.elo += change
      row.games++
      row.points += points
      row[points === 1 ? 'wins' : points === 0 ? 'losses' : 'draws']++
      row.matrix[opponent] ??= {}
      row.matrix[opponent][side] = points
    }
    record(white, g.b, 'w', actual, delta)
    record(black, g.w, 'b', 1 - actual, -delta)
  }
  for (const row of Object.values(table)) {
    row.change = row.elo - row.initial
    row.winPercent = row.games ? 100 * row.wins / row.games : 0
  }
  event.standings = Object.values(table).sort((a,b) =>
    b.points - a.points || b.wins - a.wins || a.id.localeCompare(b.id))
}

function configuration(input, catalog, ratings, hardware) {
  function integer(n, min, max) {
    if (!Number.isInteger(n) || n < min || n > max) throw Error('Invalid tournament setting.')
    return n
  }
  const {base, inc, k, parallel, players} = input
  integer(base, 100, 43200000)
  integer(inc, 0, 600000)
  integer(k, 1, 256)
  integer(parallel, 0, 16)
  integer(players.length, 2, 32)
  if (new Set(players.map(p => p.id)).size !== players.length) throw Error('Duplicate engine.')
  return {base, inc, k, parallel, workers:Math.min(parallel || hardware.auto, hardware.limit, Math.floor(players.length/2)),
    players:players.map(p => {
      const engine = catalog.get(p.id)
      if (!engine) throw Error('Engine unavailable.')
      const settings = p.id === 'meridian' ?
        {ms:integer(p.ms,0,600000), depth:integer(p.depth,0,100), hash:integer(p.hash,1,512), threads:1} :
        {scale:integer(p.scale,1,200)}
      return {id:p.id, name:engine.name, version:engine.version, elo:ratings.get(p.id) ?? 1500, ...settings}
    })}
}

function summary(event) {
  const {schedule, games, ...info} = event
  return {...info, total:schedule.length, rounds:schedule[schedule.length-1].round,
    games:games.map(({pgn, clocks, stats, ...game}) => game)}
}

class Tournament {
  constructor(host, engines, hardware) {
    this.host = host
    this.catalog = new Map(engines.map(p => [p.id,p]))
    this.hardware = hardware
    this.history = []
    this.ratings = new Map()
    this.active = new Map()
    this.current = null
    this.problem = ''
  }

  restore(ids) {
    for (const id of ids) {
      const event = JSON.parse(this.host.read(id))
      if (event.id !== id || event.format !== 1 || this.current) throw Error('Invalid tournament history.')
      if (['running','paused'].includes(event.status)) this.current = event
      else if (['completed','cancelled'].includes(event.status)) this.archive(event)
      else throw Error('Unknown tournament status.')
    }
    if (this.current?.status === 'running') this.resume()
    else if (this.current) this.problem = this.current.problem || ''
  }

  archive(event) {
    for (const row of event.standings) this.ratings.set(row.id, row.elo)
    this.history.push(summary(event))
    this.current = null
  }

  publish(data) {
    this.host.publish(JSON.stringify(data))
  }

  progress() {
    const e = this.current
    return {event:summary(e), playing:e.status === 'running' ? Array.from(this.active.values(), r => r.pair) : [],
      problem:this.problem}
  }

  command(request) {
    const {action, id} = request
    const e = this.current
    if (action === 'sync') {
      this.publish({history:this.history, hardware:this.hardware, ...(e && this.progress())})
    } else if (action === 'game') {
      const source = e?.id === id ? e : JSON.parse(this.host.read(id))
      const game = source.games.find(g => g.index === request.index)
      if (!game) throw Error('Game unavailable.')
      this.publish({game, id})
    } else if (action === 'start' && !e) {
      const config = configuration(request.config, this.catalog, this.ratings, this.hardware)
      this.current = {format:1, id:(this.history.at(-1)?.id ?? 0) + 1, date:new Date().toISOString(),
        config, hardware:this.hardware, schedule:schedule(config.players.map(p => p.id)),
        status:'running', games:[], elapsed:0}
      score(this.current)
      this.resume()
    } else if (e && id === e.id) {
      if (action === 'cancel') {
        this.stop()
        this.active.clear()
        e.status = 'cancelled'
        this.commit()
      } else if (action === 'pause' && e.status === 'running') {
        this.pause()
      } else if (action === 'resume' && e.status === 'paused') {
        this.resume()
      }
    }
  }

  resume() {
    const e = this.current
    if (e.config.players.some(p => this.catalog.get(p.id)?.version !== p.version)) {
      return this.pause('Engine versions changed. Restore the previous build or cancel and repeat with the new versions.')
    }
    this.problem = ''
    e.status = 'running'
    this.since = this.host.now()
    for (const runner of this.active.values()) runner.start()
    this.commit()
  }

  stop() {
    for (const runner of this.active.values()) runner.stop()
    if (this.since != null) this.current.elapsed += this.host.now() - this.since
    this.since = null
  }

  pause(reason = '') {
    this.stop()
    this.problem = reason
    this.current.status = 'paused'
    this.commit()
  }

  commit() {
    const e = this.current
    if (this.since != null) {
      const now = this.host.now()
      e.elapsed += now - this.since
      this.since = now
    }
    if (e.games.length === e.schedule.length) e.status = 'completed'
    const done = ['completed','cancelled'].includes(e.status)
    e.problem = done ? '' : this.problem
    if (done) e.finished = new Date().toISOString()
    const error = this.host.write(e.id, JSON.stringify(e))
    if (error) {
      this.stop()
      e.status = 'paused'
      this.problem = 'Could not save results. Free disk space and resume to retry. ' + error
    } else if (done) {
      this.since = null
      this.problem = ''
      this.publish(this.progress())
      this.archive(e)
      return
    } else if (e.status === 'running') {
      this.fill()
    }
    this.publish(this.progress())
  }

  fill() {
    const e = this.current
    const completed = new Set(e.games.map(g => g.index))
    const busy = new Set()
    for (const {pair} of this.active.values()) { busy.add(pair.w); busy.add(pair.b) }
    // Allow adjacent rounds to overlap, but never schedule an engine twice at once.
    for (const pair of e.schedule) {
      if (this.active.size >= Math.min(e.config.workers, this.hardware.limit)) break
      if (completed.has(pair.index) || busy.has(pair.w) || busy.has(pair.b)) continue
      busy.add(pair.w)
      busy.add(pair.b)
      const runner = new HeadlessGame(this, pair)
      this.active.set(pair.index, runner)
      runner.start()
    }
  }

  reply(message) {
    if (this.current?.status !== 'running') return
    const [index, side] = message.slot.split('/')
    this.active.get(Number(index))?.receive(side, message)
  }
}

class HeadlessGame {
  constructor(tournament, pair) {
    this.tournament = tournament
    this.host = tournament.host
    this.pair = pair
    this.event = tournament.current
    this.config = this.event.config
    this.match = new Match(this.config.base)
    this.stats = {w:{ms:0}, b:{ms:0}}
    this.duration = 0
  }

  player(side) { return this.config.players.find(p => p.id === this.pair[side]) }
  slot(side) { return this.pair.index + '/' + side }

  start() {
    this.ready = 0
    for (const c of ['w','b']) {
      const p = this.player(c)
      this.host.engine({op:'prepare', slot:this.slot(c), engine:p.id, hash:p.hash || 1, threads:1})
    }
  }

  stop() {
    for (const c of ['w','b']) this.host.engine({op:'stop', slot:this.slot(c)})
    if (this.since != null) this.duration += this.host.now() - this.since
    this.since = null
  }

  search() {
    const m = this.match, c = m.chess.turn(), p = this.player(c), left = m.clocks[c]
    this.host.engine({op:'go', slot:this.slot(c), fen:initialFen, moves:m.moves(),
      ms:Math.max(0, Math.min(p.ms || 0, Math.floor(left - 12))), depth:p.depth || 0,
      own:Math.ceil(left * (p.scale || 100) / 100), other:Math.ceil(m.clocks[other(c)]),
      initial:this.config.base, inc:this.config.inc, timeout:Math.ceil(left)})
  }

  receive(c, {line, elapsed, nodes, depth, searchMs}) {
    if (this.ready < 2) {
      if (line !== 'ready') return this.tournament.pause(this.player(c).name + ' failed to start. ' + line)
      if (++this.ready === 2) {
        this.since = this.host.now()
        this.search()
      }
      return
    }
    const m = this.match, s = this.stats[c]
    const loss = c === 'w' ? '0-1' : '1-0'
    s.ms += elapsed
    if (nodes != null) {
      s.nodes = (s.nodes || 0) + nodes
      s.searchMs = (s.searchMs || 0) + searchMs
      s.maxDepth = Math.max(s.maxDepth || 0, depth)
    }
    m.clocks[c] = Math.max(0, m.clocks[c] - elapsed)
    if (line === 'timeout' || !m.clocks[c]) {
      if (!m.chess.board().flat().some(p => p && p.color !== c && p.type !== 'k'))
        return this.finish('1/2-1/2', 'Draw on time · bare king')
      return this.finish(loss, colorName(other(c)) + ' wins on time')
    }
    if (line.startsWith('error')) return this.finish(loss, colorName(c) + ' forfeits · ' + line.slice(6))
    const answer = line.split(' ')[1]
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(answer)) return this.finish(loss, colorName(c) + ' illegal move')
    try { m.push(asMove(answer), this.config.inc) }
    catch { return this.finish(loss, colorName(c) + ' illegal move') }
    const result = terminal(m)
    if (result) return this.finish(...result)
    if (m.latest >= 1600) return this.finish('1/2-1/2', 'Draw by move limit')
    this.search()
  }

  finish(result, reason) {
    this.stop()
    const m = this.match, pair = this.pair, e = this.event, finished = new Date().toISOString()
    m.result = [result,reason]
    m.headers = {Event:'Meridian tournament #' + e.id, Date:finished.slice(0,10).replaceAll('-','.'),
      Round:String(pair.round), GameId:e.id + '.' + (pair.index+1), Termination:reason,
      WhiteVersion:this.player('w').version, BlackVersion:this.player('b').version}
    const pgn = m.pgn(this.player('w').name, this.player('b').name, this.config.base/1000 + '+' + this.config.inc/1000)
    e.games.push({...pair, finished, duration:this.duration, result, reason, plies:m.latest,
      pgn, stats:this.stats, finalClocks:m.clocks,
      clocks:m.frames.slice(1).map(f => Math.round(f.clocks[f.move.color]))})
    this.tournament.active.delete(pair.index)
    score(e)
    this.tournament.commit()
  }
}
