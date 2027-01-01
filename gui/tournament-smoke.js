// Real page, native scheduler, engines and disk. Smoke.swift redirects all writes.
;(async () => {
  const checks = []
  const assert = (ok, what) => {
    if (!ok) throw Error(what)
    checks.push(what)
  }
  const wait = async (test, seconds=15) => {
    const until = performance.now()+seconds*1000
    while (!test()) {
      if (error || performance.now()>until) throw Error(error || 'Timeout: '+test)
      await new Promise(resolve => setTimeout(resolve,40))
    }
  }
  let current, history, error, playing
  const receive = window.receive
  window.receive = data => {
    const t = data.tournament
    if (t) {
      if (t.error || t.problem) error = t.error || t.problem
      if (t.history) history = t.history
      if (t.event) { current=t.event; playing=t.playing }
    }
    try { receive(data) } catch (e) { error = e.message+' '+e.stack }
  }
  const preview = name => post({op:'preview',name})
  const tab = name => document.querySelector('[data-view="'+name+'"]').click()
  const set = (id,value) => {
    el(id).value = value
    el(id).dispatchEvent(new Event('input',{bubbles:true}))
  }
  const reload = async () => {
    history = null
    post({op:'interrupt'})
    post({op:'tournament',action:'sync'})
    await wait(()=>history)
  }
  try {
    const cues=[]
    playCue=cue=>cues.push(cue)
    el('tournament').click()
    await wait(()=>el('runTournament'))
    assert(el('totalGames').textContent==='10 engines · 18 rounds · 90 games','default field')
    assert(BOTS.slice(0,9).map(p=>p.id).sort().join(',')==='325,422,498,514,580,591,604,614,626','top nine by rating')
    preview('tournament-setup')
    el('addPlayer').click()
    set('search','bot_449')
    el('choices').firstElementChild.click()
    assert(el('entrants').children.length===11,'add participant')
    el('defaultField').click()
    document.querySelector('[data-tune="0"]').click()
    el('hash').value=16
    modal.querySelector('.primary').click()
    if (!fullTournament) {
      while (el('entrants').children.length>4) document.querySelector('[data-remove="4"]').click()
      set('parallel',2)
    }
    set('startTime',fullTournament?3:0.4)
    set('incrementTime',fullTournament?0.05:0.005)
    el('runTournament').click()
    await wait(()=>current)
    assert(current.config.players[0].hash===16 && current.config.k===32,'persisted parameters')
    assert(playing.length===current.config.workers && playing.length>1,'multiple games in flight')
    assert(document.querySelectorAll('.pairings .recent').length===playing.length,'live pairings')
    assert(el('play').hidden && !Object.keys(jobs).length,'no spectator searches')
    await wait(()=>current.games.length >= (fullTournament?5:1),60)
    el('pauseEvent').click()
    await wait(()=>current.status==='paused')
    const saved = current.games.slice()
    assert(!playing.length,'paused')
    await reload()
    assert(current.status==='paused' && current.games.length===saved.length,'paused after reopening')
    el('pauseEvent').click()
    await wait(()=>current.status==='running' && current.games.length>saved.length,45)
    await reload()
    assert(current.status==='running' && playing.length,'interruption recovery')
    preview('tournament-live')
    await wait(()=>current.status==='completed',780)
    assert(current.games.length===(fullTournament?90:12) && new Set(current.games.map(g=>g.index)).size===current.total,
      'complete double round-robin')
    assert(saved.every(g=>current.games[g.index].finished===g.finished),'preserved completed games')
    assert(current.standings.every(r=>r.games===current.rounds && r.points===r.wins+r.draws/2),'scores')
    assert(current.games.some(g=>g.plies>5),'engine games')
    assert(!current.games.some(g=>g.reason.includes('forfeit') || g.reason.includes('illegal')),'legal play')
    preview('tournament-results')
    el('switchMatrix').click()
    assert(rootRows().length===current.config.players.length && document.querySelector('.self'),'matrix')
    tab('rankings')
    assert(document.querySelector('.elo-chart polyline').getAttribute('points').split(' ').length===current.rounds+1,'rating history')
    preview('tournament-rankings')
    tab('games')
    set('search','meridian')
    assert(document.querySelectorAll('.game-link').length===current.rounds,'game search')
    set('result',current.games.find(g=>[g.w,g.b].includes('meridian')).result)
    assert(document.querySelector('.game-link'),'result filter')
    set('result','')
    preview('tournament-games')
    const row = Array.from(document.querySelectorAll('.game-link')).find(tr=>current.games[tr.dataset.game].plies>2)
    const record = current.games[row.dataset.game]
    row.click()
    await wait(()=>replay)
    assert(game.latest===record.plies && game.cursor===0 && game.result[0]===record.result,'replay')
    assert(!cues.length,'silent tournament and replay load')
    el('pause').click()
    await wait(()=>game.cursor>0)
    el('pause').click()
    assert(cues.length===game.cursor,'one sound per replay move')
    el('flip').click()
    el('navigation').lastElementChild.click()
    assert(game.cursor===game.latest && flipped && !replay.timer,'playback, navigation and flip')
    preview('tournament-replay')
    el('export').click()
    const pgn = el('notation').value
    assert(pgn===replay.pgn && new Match(0,readGame(pgn)).frame.fen===game.frame.fen,'PGN export')
    modal.close()
    el('archiveBack').click()
    tab('tournaments')
    const previous = current
    el('repeatEvent').click()
    await wait(()=>current.id===2)
    assert(current.config.players.every(p=>p.elo===previous.standings.find(r=>r.id===p.id).elo)
      && current.config.players[0].hash===16,'repeat and carry ratings')
    el('cancelEvent').click()
    el('confirm').click()
    await wait(()=>current.status==='cancelled')
    await reload()
    assert(history.length===2 && history[0].games.length===previous.total && history[1].status==='cancelled','append-only history')
    el('returnBoard').click()
    assert(state==='setup' && !replay && !game.latest && !el('play').hidden,'restored original board')
    post({op:'tested',ok:true,result:checks.join(', ')})
  } catch (e) {
    post({op:'tested',ok:false,result:e.message+' '+e.stack+' after '+checks.join(', ')+' '+el('notice').textContent})
  }

  function rootRows() { return document.querySelectorAll('#arena tbody tr') }
})()
