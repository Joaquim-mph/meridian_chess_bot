// Tournament views only consume snapshots. A game is fetched on demand for replay.
const tournaments = (() => {
  const root = el('arena')
  const send = (action,fields={}) => post({op:'tournament',action,...fields})
  const running = e => e && ['running','paused'].includes(e.status)
  const eventById = id => events.find(e => e.id === Number(id))
  const active = () => running(events.at(-1)) ? events.at(-1) : null
  const entrant = (e,id) => e.config.players.find(p => p.id === id)
  const name = p => escapeText(p.name)
  const version = p => `<code title="${escapeText(p.version)}">${escapeText(p.version.slice(0,8))}</code>`
  const date = iso => new Date(iso).toLocaleDateString(undefined,{day:'numeric', month:'short', year:'numeric'})
  const time = ms => ms < 1000 ? Math.round(ms)+' ms' : ms < 60000 ? Math.round(ms/1000)+'s' :
    (ms >= 3600000 ? Math.floor(ms/3600000)+'h ' : '') + Math.floor(ms/60000)%60+'m '+Math.floor(ms/1000)%60+'s'
  const points = n => Number.isInteger(n) ? n : (Math.floor(n) || '')+'½'
  const elo = n => Math.round(n)
  function change(n) {
    const value = Math.round(n)
    return `<span class="${value>0?'gain':value<0?'loss':'quiet'}">${value>0?'+':''}${value}</span>`
  }
  const gameCount = () => events.reduce((n,e) => n+e.games.length,0)
  const control = c => c.base/1000+' + '+c.inc/1000+' s'
  const scheduleText = n => n+' engines · '+(n-1+n%2)*2+' rounds · '+n*(n-1)+' games'
  const seat = p => ({...defaults(p.id),ms:0})
  const standard = () => ({base:60000, inc:100, k:32, parallel:0, players:[MERIDIAN,...BOTS.slice(0,9)].map(seat)})
  let events = [], selected, hardware, error = '', problem = '', playing = [], pending = false
  let view = 'tournaments', draft, matrix = false, focus = 'meridian', page = 0
  let filters = {search:'',event:'',engine:'',result:''}
  let scroll = 0, updated = 0

  function receive(data) {
    if (data.error) {
      pending = false
      error = data.error
      message(error)
      return draw()
    }
    if (data.game) {
      if (!root.hidden) openReplay(eventById(data.id), data.game)
      return
    }
    error = ''
    if (data.history) {
      hardware = data.hardware
      events = data.history
      selected = events.at(-1)?.id
    }
    if (data.event) {
      const e = data.event
      if (events.at(-1)?.id === e.id) events.pop()
      else { selected = e.id; matrix = false; draft = null }
      events.push(e)
      updated = performance.now()
      playing = data.playing
      problem = data.problem
      pending = false
      if (data.history && e.status === 'running') return open()
      if (!root.hidden && view === 'games' && el('archiveResults')) return drawGames()
    }
    if (!selected && !draft) draft = standard()
    draw()
  }

  function showBoard(show) {
    if (show) root.replaceChildren()
    root.hidden = show
    el('play').hidden = !show
    el('boardNav').hidden = !show
    el('tournamentNav').hidden = show
  }

  function open() {
    pause()
    cancel()
    showBoard(false)
    if (!hardware) send('sync')
    draw()
  }

  el('tournament').onclick = open
  el('returnBoard').onclick = () => {
    if (pending) return
    if (active()?.status === 'running') {
      return confirmAction('Pause tournament?', 'Returning to the board pauses tournament searches.', 'Pause and return',()=>{
        if (active()) send('pause',{id:active().id})
        showBoard(true)
        turn()
      })
    }
    showBoard(true)
    turn()
  }
  for (const button of document.querySelectorAll('[data-view]')) {
    button.onclick = () => { view = button.dataset.view; draw(); window.scrollTo(0,0) }
  }

  function draw() {
    if (root.hidden) return
    for (const b of document.querySelectorAll('[data-view]'))
      b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false')
    if (!hardware) {
      root.innerHTML = `<div class="empty">${escapeText(error || 'Loading tournaments…')}</div>`
      return
    }
    if (view === 'games') return archive()
    if (view === 'rankings') return rankings()
    if (draft) setupTournament()
    else results(eventById(selected))
  }

  function start(config) {
    if (pending || active()) return
    pending = true
    send('start',{config})
  }

  function setupTournament() {
    const c = draft
    root.innerHTML = `<div class="row arena-title"><h1>New tournament</h1>
      ${events.length?'<button id="historyBack">'+icon('back')+'History</button>':''}</div>
      <div class="arena-layout setup-layout">
        <form class="panel" id="tournamentForm">
          <h2>${icon('trophy')}Double round-robin</h2>
          <p id="totalGames"></p>
          <div class="field-pair">
            ${input('startTime','Time per side (s)',c.base/1000,0.1,43200,0.001)}
            ${input('incrementTime','Increment (s)',c.inc/1000,0,600,0.001)}
            ${input('kFactor','Elo K-factor',c.k,1,256)}
            <label>Parallel games<select id="parallel"></select></label>
          </div>
          <p>${hardware.cores} cores · ${hardware.gib} GiB memory<br>One search thread per engine. Each pair plays both colors with the same clock.</p>
          <button class="primary" id="runTournament">${icon('play')}Start tournament</button>
        </form>
        <section class="panel">
          <div class="row"><h2>${icon('engine')}Participants</h2><div class="actions">
            <button id="defaultField" title="Restore the default field">${icon('restart')}Reset</button>
            <button id="addPlayer" class="secondary">${icon('plus')}Add engine</button>
          </div></div>
          <div id="entrants"></div>
        </section>
      </div>`
    if (el('historyBack')) el('historyBack').onclick = () => {draft=null; draw()}
    const form = el('tournamentForm')
    form.oninput = () => {
      c.base = Math.round(el('startTime').valueAsNumber * 1000)
      c.inc = Math.round(el('incrementTime').valueAsNumber * 1000)
      c.k = el('kFactor').valueAsNumber
      c.parallel = Number(el('parallel').value)
    }
    form.onsubmit = ev => { ev.preventDefault(); form.oninput(); start(c) }
    el('defaultField').onclick = () => { c.players = standard().players; drawPlayers() }
    el('addPlayer').onclick = addPlayer
    drawPlayers()
  }

  function drawPlayers() {
    const n = draft.players.length, count = Math.min(hardware.limit, Math.floor(n / 2))
    el('totalGames').textContent = scheduleText(n)
    draft.parallel = Math.min(count, draft.parallel)
    el('parallel').innerHTML = Array.from({length:count+1}, (_,i) =>
      `<option value="${i}">${i || 'Auto · '+Math.min(count,hardware.auto)}</option>`).join('')
    el('parallel').value = draft.parallel
    el('addPlayer').disabled = n >= 32
    el('entrants').innerHTML = draft.players.map((p,i) => {
      const engine = byId.get(p.id)
      return `<div class="entrant">
        <span class="engine-name ellipsis" title="${escapeText(engine.author)}">${name(engine)}</span>
        ${version(engine)}
        <button data-tune="${i}" class="square" title="Settings for ${name(engine)}">${icon('settings')}</button>
        <button data-remove="${i}" class="square" title="Remove ${name(engine)}" ${n===2?'disabled':''}>${icon('close',16)}</button>
      </div>`
    }).join('')
    el('entrants').onclick = ev => {
      const b = ev.target.closest('button')
      if (!b) return
      if (b.dataset.remove != null) {
        draft.players.splice(Number(b.dataset.remove),1)
        drawPlayers()
      } else tuneEngine(draft.players[b.dataset.tune], 'Engine parameters', () => modal.close(), true)
    }
  }

  function addPlayer() {
    dialog('Add engine', '<input type="search" id="search" placeholder="Name, author or bot ID" aria-label="Search engines"><div id="choices"></div>')
    const available = catalog.slice(1).filter(p => !draft.players.some(other => other.id === p.id))
    function filter() {
      const q = el('search').value.trim().toLowerCase().replace(/^#/, '')
      el('choices').innerHTML = available.filter(p => [p.name,p.author,'bot_'+p.id].join(' ').toLowerCase().includes(q))
        .map(p => `<button data-id="${p.id}">${icon('engine')}<span><div class="ellipsis">${name(p)}</div>
          <small class="ellipsis">${escapeText(p.author)}</small>${playerNotes[p.id]?'<small class="note">'+playerNotes[p.id]+'</small>':''}
          </span><em>${p.id==='meridian'?'':'#'+p.id}</em></button>`).join('') || '<p>No matching engines</p>'
    }
    el('search').oninput = filter
    el('choices').onclick = ev => {
      const b = ev.target.closest('button')
      if (!b) return
      draft.players.push(seat(byId.get(b.dataset.id)))
      modal.close()
      drawPlayers()
    }
    filter()
    el('search').focus()
  }


  function eventOptions() {
    return events.slice().reverse().map(e =>
      `<option value="${e.id}">#${e.id} · ${date(e.date)} · ${e.status}</option>`).join('')
  }

  function table(headings,rows) {
    return `<div class="table-wrap"><table><thead><tr>${headings.map(h=>'<th>'+h+'</th>').join('')}</tr></thead>
      <tbody>${rows.join('')}</tbody></table></div>`
  }

  function standings(rows, cumulative) {
    const head = ['#','Engine',...(cumulative?['Elo','Δ Elo']:['Pts','Start','Elo','Δ Elo']),
      'Games','W','D','L','Win %',...(cumulative?['Pts']:[])]
    return table(head,rows.map((r,i) => `<tr class="${cumulative && r.id===focus?'highlight':''}">
      <td>${i+1}</td><td><button data-focus="${r.id}" title="View rating history">${name(r.engine)}</button></td>
      ${cumulative?'':`<td><strong>${points(r.points)}</strong></td><td>${elo(r.initial)}</td>`}
      <td><strong>${elo(r.elo)}</strong></td><td>${change(r.change)}</td>
      <td>${r.games}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
      <td>${r.games?(r.wins*100/r.games).toFixed(1)+'%':'–'}</td>
      ${cumulative?'<td>'+points(r.points)+'</td>':''}</tr>`))
  }

  function crosstable(rows) {
    const head = ['#','Engine',...rows.map((r,i)=>`<span title="${name(r.engine)}">${i+1}</span>`),'Pts']
    return table(head, rows.map((r,i) => {
      const cells = rows.map(o => {
        if (r === o) return '<td class="self">×</td>'
        const pair = r.matrix[o.id]
        return `<td title="${name(r.engine)} vs ${name(o.engine)}">${sides.map(c => {
          const score = pair?.[c]
          return score == null ? '·' : `<span class="${score===1?'gain':score===0?'loss':''}">${points(score)}</span>`
        }).join(' ')}</td>`
      })
      return `<tr><td>${i+1}</td><td>${name(r.engine)}</td>${cells.join('')}<td>${points(r.points)}</td></tr>`
    }))
  }

  // Keep the elapsed time moving even during the first batch of long games.
  function progressTime() {
    const label = el('progressTime'), e = active()
    if (!label || e?.status !== 'running') return
    const n = e.games.length, since = performance.now()-updated
    const estimate = e.elapsed*(e.total-n)/Math.max(e.config.workers,n)-since
    const eta = n && estimate>0 ? ' · ~'+time(estimate)+' left' : ''
    label.textContent = time(e.elapsed+since)+' elapsed'+eta
  }
  setInterval(progressTime,1000)

  function results(e) {
    const c = e.config, live = running(e), n = e.games.length
    const pairs = live ? playing : []
    const latest = e.games.slice().sort((a,b)=>b.finished.localeCompare(a.finished)).slice(0,Math.max(4,8-pairs.length))
    const rows = e.standings.map(r=>({...r,engine:entrant(e,r.id)}))
    const otherEvent = active() && !live
    const actions = live ?
      `<button id="cancelEvent">Cancel</button><button id="pauseEvent" class="secondary">
        ${e.status==='paused'?icon('play')+'Resume':icon('pause')+'Pause'}</button>` :
      otherEvent ? `<button class="secondary" data-event="${active().id}">Current tournament</button>` :
        `<button id="repeatEvent" class="primary">${icon('restart')}Repeat</button>`
    root.innerHTML = `<div class="row arena-title"><h1>Tournaments</h1>
      <div class="actions"><select id="eventPicker" aria-label="Tournament history">${eventOptions()}</select>
      ${!active()?'<button class="secondary" id="newEvent">'+icon('plus')+'New</button>':''}</div></div>
      <section class="panel overview">
        <div class="row"><h2><span class="dot ${e.status}"></span>Tournament #${e.id} · ${e.status}</h2>
          <div class="actions"><button id="eventSettings" title="Configuration and versions">${icon('settings')}Settings</button>${actions}</div></div>
        <p>${scheduleText(c.players.length)} · ${control(c)} · ${c.workers} parallel · K ${c.k}</p>
        ${problem && live?'<p class="problem">'+escapeText(problem)+'</p>':''}
        <div class="progress-info"><strong>${n} / ${e.total} complete</strong>
          <span ${e.status==='running'?'id="progressTime"':''}>${time(e.elapsed)} elapsed</span></div>
        <progress max="${e.total}" value="${n}"></progress>
      </section>
      <div class="arena-layout">
        <section class="panel">
          <div class="row"><h2>${matrix?'Results matrix':live?'Provisional standings':'Standings'}</h2>
          <button id="switchMatrix" class="secondary">${matrix?'Standings':'Matrix'}</button></div>
          ${matrix?crosstable(rows):standings(rows,false)}
          <p>${matrix?'Results by opponent number, White then Black.': 'Ranked by points, then wins. Select an engine for its Elo history.'}</p>
        </section>
        <section class="panel">
          ${pairs.length?`<h2>In play · ${pairs.length}</h2><div class="pairings">${pairs.map(g=>
            `<div class="recent"><small>R${g.round}</small><span class="ellipsis">${name(entrant(e,g.w))}</span>
              <small>vs</small><span class="ellipsis">${name(entrant(e,g.b))}</span></div>`).join('')}</div>`:''}
          <div class="row"><h2>Completed games</h2><button id="allGames">View all ${icon('next',15)}</button></div>
          ${latest.map(g=>`<button class="recent" data-game="${g.index}" data-id="${e.id}" title="${escapeText(g.reason)}">
            <small>R${g.round}</small><span class="ellipsis">${name(entrant(e,g.w))}</span>
            <b>${g.result==='1/2-1/2'?'½–½':g.result}</b><span class="ellipsis">${name(entrant(e,g.b))}</span></button>`).join('')
            ||'<div class="empty">No results yet</div>'}
        </section>
      </div>`
    progressTime()
    el('eventPicker').value = e.id
    el('eventPicker').onchange = ev => selectEvent(ev.target.value)
    el('eventSettings').onclick = () => settings(e)
    el('switchMatrix').onclick = () => { matrix=!matrix; draw() }
    el('allGames').onclick = () => {
      filters = {search:'',event:String(e.id),engine:'',result:''}
      page = 0
      view = 'games'
      draw()
    }
    if (live) {
      el('pauseEvent').onclick = () => send(e.status === 'paused'?'resume':'pause',{id:e.id})
      el('cancelEvent').onclick = () => confirmAction('Cancel tournament?',
        'Unfinished games will stop. Completed games and their ratings will be kept.',
        'End tournament',()=>send('cancel',{id:e.id}))
    } else if (!otherEvent) {
      el('repeatEvent').onclick = () => start(c)
      el('newEvent').onclick = () => { draft=standard(); draw() }
    }
  }

  function settings(e) {
    const c = e.config
    dialog('Tournament #'+e.id,`
      <p>${new Date(e.date).toLocaleString()}<br>Double round-robin · ${control(c)} · K ${c.k}<br>
      ${c.workers} parallel games${c.parallel?'':' (auto)'} · ${e.hardware.cores} cores</p>
      ${c.players.map(p=>`<div class="build-info"><div class="row"><strong>${name(p)}</strong>${version(p)}</div>
        ${p.id==='meridian'?`${p.threads} thread · ${p.hash} MiB · ${p.ms?p.ms+' ms':'Game clock'} · ${p.depth?'Depth '+p.depth:'Auto depth'}`:
          'Bot #'+p.id+' · Reported clock '+p.scale+'%'}</div>`).join('')}
      ${active()?'':'<p>Repeat uses the current builds of these engines.</p><footer><button class="secondary" id="editCopy">Edit a copy</button></footer>'}`)
    if (el('editCopy')) el('editCopy').onclick = () => {
      draft = JSON.parse(JSON.stringify(c))
      modal.close()
      draw()
    }
  }

  function selectEvent(id) {
    selected = Number(id)
    view = 'tournaments'
    draft = null
    matrix = false
    draw()
    window.scrollTo(0,0)
  }


  function rankings() {
    const totals = new Map()
    for (const e of events) for (const row of e.standings) {
      let total = totals.get(row.id)
      if (!total) {
        total = {id:row.id, wins:0,draws:0,losses:0,points:0,games:0}
        totals.set(row.id,total)
      }
      for (const field of ['wins','draws','losses','points','games']) total[field] += row[field]
      total.elo = row.elo
      total.change = row.elo - 1500
      total.engine = entrant(e,row.id)
    }
    if (!totals.size) {
      root.innerHTML = '<h1>Rankings</h1><div class="empty">Start a tournament to track Elo and results.</div>'
      return
    }
    const rows = [...totals.values()].sort((a,b)=>b.elo-a.elo || a.engine.name.localeCompare(b.engine.name))
    if (!totals.has(focus)) focus = rows[0].id
    const selectedEngine = totals.get(focus)
    const values = [1500], history = []
    for (const e of events) {
      const row = e.standings.find(r=>r.id===focus)
      if (!row) continue
      for (const g of e.games) {
        if (g.w===focus) values.push(g.before.w + g.change)
        if (g.b===focus) values.push(g.before.b - g.change)
      }
      history.unshift(`<tr><td><button data-event="${e.id}">#${e.id}</button></td>
        <td>${date(e.date)}</td><td>${version(entrant(e,focus))}</td>
        <td>${control(e.config)}</td><td>${row.games?e.standings.indexOf(row)+1:'–'}</td>
        <td>${row.wins} / ${row.draws} / ${row.losses}</td><td>${points(row.points)} / ${row.games}</td>
        <td>${elo(row.elo)}</td><td>${change(row.change)}</td></tr>`)
    }
    root.innerHTML = `<div class="row arena-title"><h1>Rankings</h1><span class="quiet">${totals.size} engines · ${gameCount()} games</span></div>
      <div class="arena-layout ranking-layout">
        <section class="panel"><h2>${icon('trophy')}All-time standings</h2>
          ${standings(rows,true)}
          <p>Δ Elo since the initial 1500. Win % counts wins only.</p>
        </section>
        <section class="panel progression">
          <div class="row"><h2>${icon('chart')}${name(selectedEngine.engine)}</h2>${version(selectedEngine.engine)}</div>
          <div class="rating"><strong>${elo(selectedEngine.elo)}</strong> Elo · ${change(selectedEngine.change)}</div>
          ${chart(values)}
          <div class="row quiet"><span>Start · 1500</span><span>${values.length-1} games</span></div>
        </section>
      </div>
      <section class="panel version-history"><h2>${name(selectedEngine.engine)} · Tournament history</h2>
        ${table(['Event','Date','Version','Clock','Place','W / D / L','Points','Elo','Δ Elo'],history)}</section>`
  }

  function chart(values) {
    let low = 1490, high = 1510
    for (const v of values) { low = Math.min(low,Math.floor(v)); high = Math.max(high,Math.ceil(v)) }
    const y = v => 14 + 152*(high-v)/(high-low)
    const x = i => 4 + 310*i/Math.max(values.length-1,1)
    const line = values.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ')
    return `<svg class="elo-chart" viewBox="0 0 364 180" role="img" aria-label="Elo after each game in schedule order">
      ${[high,low].map(n=>`<path d="M4 ${y(n)}h310"/><text x="323" y="${y(n)+4}">${n}</text>`).join('')}
      <path d="M4 ${y(1500)}h310" stroke-dasharray="4 4"/>
      <polyline points="${line}"/><circle cx="${x(values.length-1)}" cy="${y(values.at(-1))}" r="4"/></svg>`
  }

  function archive() {
    const engines = new Map()
    for (const e of events) for (const p of e.config.players) engines.set(p.id,p)
    root.innerHTML = `<div class="row arena-title"><h1>Games</h1><span class="quiet" id="archiveCount"></span></div>
      <section class="panel">
        <div class="filters">
          <input type="search" id="search" placeholder="Engine, version or termination" aria-label="Search games">
          <select id="event" aria-label="Tournament"><option value="">All tournaments</option>${eventOptions()}</select>
          <select id="engine" aria-label="Engine"><option value="">All engines</option>
            ${[...engines.values()].map(p=>`<option value="${p.id}">${name(p)}</option>`).join('')}</select>
          <select id="result" aria-label="Result"><option value="">All results</option>
            <option value="1-0">White wins</option><option value="0-1">Black wins</option>
            <option value="1/2-1/2">Draws</option></select>
        </div>
        <div id="archiveResults"></div>
      </section>`
    for (const key of Object.keys(filters)) {
      const field = el(key)
      field.value = filters[key]
      field.oninput = () => {filters[key]=field.value; page=0; drawGames()}
    }
    drawGames()
  }

  function drawGames() {
    const matches = [], query = filters.search.toLowerCase().trim(), size=30
    for (const e of events.slice().reverse()) {
      if (filters.event && e.id!==Number(filters.event)) continue
      for (const g of e.games.slice().reverse()) {
        if (filters.result && g.result!==filters.result) continue
        if (filters.engine && ![g.w,g.b].includes(filters.engine)) continue
        const w = entrant(e,g.w), b = entrant(e,g.b)
        if (query && ![w.name,b.name,w.id,b.id,w.version,b.version,g.reason,'#'+e.id].join(' ').toLowerCase().includes(query)) continue
        matches.push({e,g,w,b})
      }
    }
    el('archiveCount').textContent = matches.length+' of '+gameCount()+' games'
    const pages = Math.ceil(matches.length/size)
    page = Math.min(page,Math.max(0,pages-1))
    const rows = matches.slice(page*size,(page+1)*size).map(({e,g,w,b}) =>
      `<tr class="game-link" data-id="${e.id}" data-game="${g.index}">
        <td><button title="Replay game">${icon('play',14)}#${e.id} · R${g.round}</button></td>
        <td title="${w.version}">${name(w)}</td><td title="${b.version}">${name(b)}</td><td><strong>${g.result}</strong></td>
        <td>${Math.ceil(g.plies/2)}</td><td>${time(g.duration)}</td><td>${escapeText(g.reason)}</td>
        <td>${date(g.finished)}</td></tr>`)
    el('archiveResults').innerHTML = (rows.length ?
      table(['Replay','White','Black','Result','Moves','Time','Termination','Date'],rows) :
      '<div class="empty">No matching games</div>') + (pages>1 ? `<div class="pager">
        <button data-page="-1" ${page===0?'disabled':''}>${icon('back')}Previous</button>
        ${page+1} / ${pages}
        <button data-page="1" ${page+1===pages?'disabled':''}>Next${icon('next')}</button></div>`:'')
  }

  root.onclick = ev => {
    const target = ev.target.closest('[data-game],[data-focus],[data-event],[data-page]')
    if (!target) return
    const d = target.dataset
    if (d.game != null) send('game',{id:Number(d.id), index:Number(d.game)})
    if (d.focus != null) { focus=d.focus; view='rankings'; draw() }
    if (d.event != null) selectEvent(d.event)
    if (d.page) { page+=Number(d.page); drawGames(); window.scrollTo(0,0) }
  }


  function openReplay(e,g) {
    let match
    try {
      match = new Match(e.config.base, readGame(g.pgn))
      if (match.latest !== g.plies) throw Error()
    } catch { return message('Could not read the archived game.') }
    for (let i=1; i<=match.latest; i++) {
      const frame = match.frames[i]
      frame.clocks = {...match.frames[i-1].clocks, [frame.move.color]:g.clocks[i-1]}
    }
    match.clocks = {...(g.finalClocks || match.frame.clocks)}
    match.result = [g.result, g.reason]
    match.cursor = 0
    replay = {game,state,minutes,flipped,manualFlip,pgn:g.pgn,w:entrant(e,g.w),b:entrant(e,g.b)}
    scroll = window.scrollY
    state = 'replay'
    game = match
    minutes = e.config.base/60000
    flipped = false
    for (const id of ['options','analysis','tournament','import','restart']) el(id).hidden = true
    el('archiveBack').hidden = el('replayStats').hidden = false
    el('replayStats').innerHTML = `<div class="row"><h2>${icon('trophy')}#${e.id} · Round ${g.round}</h2>
      <strong>${g.result}</strong></div>
      <p>${escapeText(g.reason)} · ${time(g.duration)}</p>${sides.map(c => {
        const s=g.stats[c]
        return `<div class="row"><span class="ellipsis" title="${replay[c].version}">${name(replay[c])}</span>
          <span>${(s.ms/1000).toFixed(2)}s · ${elo(g.before[c])} ${change(c==='w'?g.change:-g.change)}</span></div>
          ${s.nodes!=null?`<p>${s.nodes.toLocaleString()} nodes · Max depth ${s.maxDepth}</p>`:''}`
      }).join('')}`
    showBoard(true)
    turn()
    window.scrollTo(0,0)
  }

  function stopPlayback() {
    if (!replay?.timer) return
    clearInterval(replay.timer)
    replay.timer = null
    paintHistory()
  }

  function playback() {
    if (replay.timer) return stopPlayback()
    if (game.cursor === game.latest) game.cursor = 0
    replay.timer = setInterval(() => {
      game.cursor++
      playMoveSound(game.frame.move)
      if (game.cursor === game.latest) stopPlayback()
      render()
    },800)
    render()
  }

  el('archiveBack').onclick = () => {
    stopPlayback()
    ;({game,state,minutes,flipped,manualFlip}=replay)
    replay = null
    for (const id of ['options','analysis','tournament','import','restart']) el(id).hidden = false
    el('pause').disabled = false
    el('archiveBack').hidden = el('replayStats').hidden = true
    showBoard(false)
    draw()
    window.scrollTo(0,scroll)
  }
  return {receive,playback,stopPlayback}
})()
post({op:'tournament',action:'sync'})

