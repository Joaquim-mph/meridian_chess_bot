const el=id=>document.getElementById(id)
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const sides=['w','b']
const names={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'}
const defaults=id=>({id,ms:750,depth:0,threads:1,hash:32,scale:100})
const seats={w:defaults('human'),b:defaults('meridian')}
const catalog=[{id:'human',name:'Human',author:'Local player'}, MERIDIAN, ...BOTS]
const byId=new Map(catalog.map(p=>[p.id,p]))
let replay=null
const player=c=>replay ? replay[c] : byId.get(seats[c].id)
const human=c=>!replay && seats[c].id==='human'
const presets=[[1,0],[3,2],[5,0],[10,0],[15,10]]
let minutes=5, increment=0, flipped=false, manualFlip=false, live=true
let state='setup', game=new Match(minutes*60000)
let selection=null, targets=[], drag=null, mark=0, noticeTimer
let seq=0, jobs={}, analysisTimer, moveTimer, watchdog, lastScore=0
const playerNotes={
  4:'Novelty bot. Quits when in check.',
  24:'Novelty bot. Waits, then returns no move.',
  143:'Adapted for eight-entry tables on Apple silicon.',
  190:'Novelty bot. Always throws an exception.',
  321:'Adapted to the published table size.',
  366:'Adapted to run its commented-out search.',
  437:'Adapted to return its own move within a time budget.',
  611:'Adapted to break ties at the search limit.',
  621:'Novelty bot. Waits about two minutes before moving.'
}
const modal=el('modal')
const native=window.webkit?.messageHandlers?.native
const post=data=>native ? native.postMessage(data) : window.dispatchNative?.(data)
const fmtTime=()=>minutes===0?'Unlimited':minutes+' + '+increment

function message(text) {
  clearTimeout(noticeTimer)
  el('notice').textContent=text
  el('notice').hidden=false
  noticeTimer=setTimeout(()=>el('notice').hidden=true,3800)
}

function seatInfo(c,id) {
  const p=player(c), avatar=human(c)?'user':'engine'
  const captures=game.frames.slice(1,game.cursor+1).filter(f=>f.move.color===c && f.move.captured)
    .map(f=>f.move.captured).sort((a,b)=>'pnbrq'.indexOf(a)-'pnbrq'.indexOf(b))
  el(id).innerHTML=`<div class="avatar ${human(c)?'':'cpu'}">${icon(avatar,21)}</div>
    <div class="identity"><span title="${escapeText(p.name)}">${escapeText(p.name)}</span></div>
    <div class="captured">${captures.map(k=>pieceSVG(other(c)+k)).join('')}</div>
    <div id="clock-${c}" class="clock"></div>`
  el(id).className='seat'+(state==='running'?' running':'')+(game.position.turn()===c && state!=='over'?' active':'')
}

function clockText(ms) {
  if (!minutes) return '∞'
  if (ms<10000) return '0:'+(Math.ceil(ms/100)/10).toFixed(1).padStart(4,'0')
  const seconds=Math.ceil(ms/1000)
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
}

function clocks() {
  const current=game.cursor===game.latest ? game.clocks : game.frame.clocks
  for (const c of sides) {
    const node=el('clock-'+c)
    node.textContent=clockText(current[c])
    node.parentElement.classList.toggle('low',minutes>0 && current[c]<10000)
  }
}
function tick() {
  if (state!=='running' || !minutes || moveTimer!=null) return
  const now=performance.now(), c=game.chess.turn()
  game.clocks[c]=Math.max(0,game.clocks[c]-(now-mark))
  mark=now
  clocks()
  if (game.clocks[c]===0) {
    if (!game.chess.board().flat().some(p=>p && p.color!==c && p.type!=='k')) {
      return end(['1/2-1/2','Draw on time · bare king'])
    }
    end([c==='w'?'0-1':'1-0',colorName(other(c))+' wins on time'])
  }
}

function setup() {
  for (const c of sides) {
    const group=el(c==='w'?'white':'black')
    group.innerHTML=`<div class="label-title"><i class="stone ${c}"></i>${colorName(c)}</div>
      <div class="player-field"><button class="choose" aria-label="Choose ${colorName(c)} player">
      ${icon(human(c)?'user':'engine')}<span class="label">${escapeText(player(c).name)}</span>${icon('chevron')}</button>
      ${human(c)?'':`<button class="setting" title="${colorName(c)} engine parameters">${icon('settings')}</button>`}</div>`
    group.querySelector('.choose').onclick=()=>pick(c)
    if (!human(c)) group.querySelector('.setting').onclick=()=>tune(c)
  }
  const custom=!presets.some(([m,s])=>m===minutes && s===increment)
  el('times').innerHTML=presets.map(([m,s])=>`<button class="${m===minutes && s===increment?'chosen':''}">${m} + ${s}</button>`).join('')
    + `<button class="${custom?'chosen':''}">${custom?fmtTime():'Custom'}</button>`
  Array.from(el('times').children).forEach((node,i)=>node.onclick=()=>{
    if (i===presets.length) return customTime()
    setTime(...presets[i])
  })
}

function paintHistory() {
  const node=el('history')
  const turns=[]
  for (let i=1;i<game.frames.length;i++) {
    const m=game.frames[i].move, n=game.frames[i-1].fen.split(' ')[5]
    if (!turns.length || m.color==='w') turns.push({n})
    turns[turns.length-1][m.color]=i
  }
  node.innerHTML=turns.map(t=>`<div class="turn"><span>${t.n}.</span>${sides.map(c=>{
    const i=t[c]
    return i ? `<button data-index="${i}" class="${i===game.cursor?'current':''}">${game.frames[i].move.san}</button>`:'<div></div>'
  }).join('')}</div>`).join('') || '<div class="empty">No moves yet</div>'
  const current=node.querySelector('.current')
  if (current) node.scrollTop=current.offsetTop-node.offsetTop-node.clientHeight/2
  else node.scrollTop=0
  const position=game.position, reviewing=game.cursor!==game.latest
  const label=colorName(position.turn())
  const checking=position.in_check()?' · Check':''
  const result=game.result && !reviewing
  let status=result?game.result[1]:reviewing?'Review · '+label+' to move':
      state==='paused'?'Paused · '+label+' to move':label+(human(position.turn())?' to move':' is thinking…')
  el('status').textContent=status+(result?'':checking)
  el('status').className=state==='running'?'':'idle'
  for (const button of el('navigation').children) {
    button.disabled=Number(button.dataset.step)<0 ? game.cursor===0 : !reviewing
  }
  el('pause').className=state==='running'?'':'primary'
  el('pause').innerHTML=state==='running'?icon('pause')+'Pause':result?icon('plus')+'New game':
      icon('play')+(reviewing?'Play from here':'Resume')
  if (replay) {
    el('pause').disabled=!game.latest
    el('pause').innerHTML=replay.timer?icon('pause')+'Pause playback':icon('play')+(reviewing?'Play moves':'Replay')
  }
}

function render() {
  el('setup').hidden=state!=='setup'
  el('game').hidden=state==='setup'
  el('new').hidden=state==='setup' || !!replay
  if (state==='setup') setup()
  else paintHistory()
  seatInfo(flipped?'w':'b','north')
  seatInfo(flipped?'b':'w','south')
  clocks()
  board()
}

function board() {
  const pos=game.position, check=pos.in_check(), last=game.frame.move
  const squares=flipped ? [...SQUARES].reverse() : SQUARES
  const playable=(state==='setup'||state==='running') && human(pos.turn())
  el('board').innerHTML=squares.map((s,i)=>{
    const p=pos.get(s), rank=Number(s[1])
    let cls='cell'+((rank+s.charCodeAt(0))%2?' light':'')
    if (last && (s===last.from || s===last.to)) cls+=' last'
    if (s===selection) cls+=' selected'
    if (targets.some(m=>m.to===s)) cls+=' target'+(p?' take':'')
    if (check && p?.type==='k' && p.color===pos.turn()) cls+=' check'
    return `<button data-sq="${s}" class="${cls}" ${playable && p?.color===pos.turn()?'data-own':''}
      aria-label="${s}${p?' '+colorName(p.color)+' '+names[p.type]:''}">
      ${i%8===0?'<small class="rank">'+rank+'</small>':''}
      ${i>=56?'<small class="file">'+s[0]+'</small>':''}
      ${p?pieceSVG(p.color+p.type):''}</button>`
  }).join('')
  el('rail').classList.toggle('inverted',flipped)
  showRail()
}
function unselect() { selection=null; targets=[] }
function select(s) {
  selection=s
  targets=game.position.moves({square:s,verbose:true})
  board()
}
function attempt(s) {
  if (!human(game.position.turn()) || !['setup','running'].includes(state)) return false
  const choices=targets.filter(m=>m.to===s)
  if (!choices.length) return false
  if (choices.length===1) play(choices[0])
  else {
    dialog('Promote pawn','<div class="row promote">'+choices.map(m=>
      `<button title="${names[m.promotion]}">${pieceSVG(m.color+m.promotion)}</button>`).join('')+'</div>')
    modal.querySelectorAll('.promote button').forEach((button,i)=>button.onclick=()=>{
      modal.close()
      play(choices[i])
    })
  }
  return true
}

function cancelDrag() {
  el('ghost')?.remove()
  document.querySelector('.dragging')?.classList.remove('dragging')
  document.querySelector('.drop')?.classList.remove('drop')
  drag=null
}
const cellAt=e=>document.elementFromPoint(e.clientX,e.clientY)?.closest('.cell')
el('board').onpointerdown=e=>{
  if (drag || e.button!==0 || !e.isPrimary) return
  const cell=e.target.closest('.cell')
  if (!cell) return
  e.preventDefault()
  const s=cell.dataset.sq
  if (attempt(s)) return
  if (!cell.hasAttribute('data-own')) { unselect(); board(); return }
  drag={s,x:e.clientX,y:e.clientY,toggle:s===selection,id:e.pointerId}
  el('board').setPointerCapture(e.pointerId)
  select(s)
}
el('board').onpointermove=e=>{
  if (!drag || e.pointerId!==drag.id) return
  if (!drag.ghost && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4) {
    const cell=document.querySelector('.selected')
    const ghost=cell.querySelector('svg').cloneNode(true)
    ghost.id='ghost'
    ghost.style.width=cell.offsetWidth+'px'
    ghost.style.height=cell.offsetHeight+'px'
    cell.classList.add('dragging')
    drag.ghost=document.body.appendChild(ghost)
  }
  if (drag.ghost) {
    drag.ghost.style.left=e.clientX+'px'
    drag.ghost.style.top=e.clientY+'px'
    document.querySelector('.drop')?.classList.remove('drop')
    const cell=cellAt(e)
    if (cell?.classList.contains('target')) cell.classList.add('drop')
  }
}
el('board').onpointerup=e=>{
  if (!drag || e.pointerId!==drag.id) return
  const {ghost,toggle}=drag, end=cellAt(e)?.dataset.sq
  cancelDrag()
  if (ghost && end) attempt(end)
  else if (toggle) { unselect(); board() }
}
el('board').onpointercancel=cancelDrag
el('board').onclick=e=>{
  if (e.detail!==0) return
  const cell=e.target.closest('.cell')
  if (cell && !attempt(cell.dataset.sq) && cell.hasAttribute('data-own')) select(cell.dataset.sq)
}

function showRail() {
  el('rail').firstElementChild.style.height=(50+45*Math.tanh(lastScore/450))+'%'
  el('rail').style.visibility=live && !replay?'visible':'hidden'
}
function stop(slot) {
  delete jobs[slot]
  post({op:'stop',slot})
}
function cancel() {
  clearTimeout(analysisTimer)
  clearTimeout(moveTimer)
  moveTimer=null
  clearTimeout(watchdog)
  for (const slot of ['w','b','analysis']) stop(slot)
  cancelDrag()
  unselect()
}
function request(slot,config) {
  const id=++seq, side=game.position.turn()
  jobs[slot]={id,fen:game.frame.fen,started:performance.now()}
  const engine=config.id
  let own=minutes?game.clocks[side]:30000
  if (engine!=='meridian') own*=config.scale/100
  const budget=minutes?Math.min(config.ms,Math.max(1,own-40)):config.ms||1000
  post({op:'go',slot,id,engine,fen:game.frames[0].fen,moves:game.moves(),ms:Math.round(budget),
    hash:config.hash,depth:config.depth,threads:config.threads,own:Math.ceil(own),
    other:minutes?Math.ceil(game.clocks[other(side)]):30000,initial:minutes*60000||30000,inc:Math.round(increment*1000)})
  if (slot!=='analysis') {
    watchdog=setTimeout(()=>{
      if (jobs[slot]?.id===id) engineError('Engine did not return a move. Change players or resume to retry.')
    },minutes ? game.clocks[side]+500 : 60000)
  }
}
function analyze() {
  clearTimeout(analysisTimer)
  stop('analysis')
  el('toggle').setAttribute('aria-checked',String(live))
  el('readout').hidden=!live
  lastScore=0
  showRail()
  if (!live) return
  el('score').textContent='—'
  el('depth').textContent=''
  el('pv').textContent='Evaluating position…'
  if (game.result && game.cursor===game.latest) {
    el('pv').textContent=game.result[1]
    el('score').textContent=game.result[0]
    return
  }
  if (state==='running' && player(game.chess.turn()).id==='meridian') return
  analysisTimer=setTimeout(()=>request('analysis',{...defaults('meridian'),ms:2200,hash:16}),100)
}
function turn() {
  render()
  if (replay) return
  analyze()
  const c=game.chess.turn()
  if (state==='running' && !human(c)) request(c,seats[c])
}
function engineError(text) {
  pause()
  message(text)
}
window.receive=data=>{
  if (data.tournament) return tournaments.receive(data.tournament)
  if (data.error) { message(data.error); return }
  if ('import' in data) { if (el('notation')) el('notation').value=data.import; return }
  const {slot,id,line}=data, job=jobs[slot]
  if (!job || job.id!==id || job.fen!==game.frame.fen) return
  if (line.startsWith('info ')) {
    if (!live) return
    const info=parseInfo(line,job.fen)
    if (!info) return
    el('score').textContent=info.display
    el('depth').textContent='Depth '+info.depth
    el('pv').textContent=info.pv
    el('pv').title=info.pv
    lastScore=info.value
    showRail()
    return
  }
  delete jobs[slot]
  if (slot==='analysis') {
    if (line.startsWith('error')) el('pv').textContent='Analysis unavailable'
    return
  }
  clearTimeout(watchdog)
  if (state!=='running' || game.chess.turn()!==slot) return
  if (line.startsWith('error')) return engineError(player(slot).name+' · '+line.slice(6))
  const answer=line.split(' ')[1]
  const move=game.chess.moves({verbose:true}).find(m=>coord(m)===answer)
  if (!move) return engineError(player(slot).name+' returned an illegal move. Game paused.')
  tick()
  if (state!=='running') return
  // Give spectators time to see very fast moves. Once a legal move is
  // received, neither player's clock pays for this display interval.
  const delay=human(other(slot)) ? 0 : 240
  moveTimer=setTimeout(()=>play(move),Math.max(0,delay-(performance.now()-job.started)))
}
function end(result) {
  cancel()
  if (modal.open) modal.close()
  game.result=result
  state='over'
  turn()
}
function play(move) {
  if (state==='running') tick()
  if (state!=='setup' && state!=='running') return
  moveTimer=null
  cancelDrag()
  unselect()
  game.push(move,Math.round(increment*1000))
  playMoveSound(game.frame.move)
  state='running'
  const result=terminal(game)
  if (result) return end(result)
  mark=performance.now()
  turn()
}
function pause() {
  tick()
  if (state!=='running') return
  state='paused'
  cancel()
  turn()
}
function resume() {
  if (game.cursor!==game.latest) {
    return confirmAction('Play from here?', 'Later moves will be removed from this game.', 'Continue',()=>{
      game.truncate()
      resume()
    })
  }
  if (game.result) return reset()
  state='running'
  mark=performance.now()
  turn()
}
function reset(start=initialFen) {
  cancel()
  game=new Match(minutes*60000,{start})
  state='setup'
  turn()
}
function navigate(index) {
  if (state==='setup') return
  if (replay) tournaments.stopPlayback()
  pause()
  const previous=game.cursor
  game.cursor=Math.min(game.latest,Math.max(0,index))
  if (game.cursor!==previous) playMoveSound(game.frames[Math.max(previous,game.cursor)].move)
  unselect()
  turn()
}

function dialog(title,content) {
  modal.innerHTML=`<div class="row heading"><h1 id="dialogTitle">${escapeText(title)}</h1>
    <button class="square" title="Close" id="close">${icon('close')}</button></div>`+content
  el('close').onclick=()=>modal.close()
  if (!modal.open) modal.showModal()
}
function confirmAction(title,description,label,action) {
  dialog(title,`<p>${escapeText(description)}</p><footer><button id="cancel">Cancel</button>
    <button class="primary" id="confirm">${escapeText(label)}</button></footer>`)
  el('cancel').onclick=()=>modal.close()
  el('confirm').onclick=()=>{modal.close(); action()}
}
function playerSettings() {
  pause()
  dialog('Players',`<p>Changing a player keeps the position and clocks.</p>
    ${sides.map(c=>`<div style="margin-top:16px"><div class="label-title"><i class="stone ${c}"></i>${colorName(c)}</div>
    <div class="player-field"><button class="choose" data-c="${c}">${icon(human(c)?'user':'engine')}
    <span class="label">${escapeText(player(c).name)}</span>${icon('chevron')}</button>
    ${human(c)?'':`<button class="setting" data-tune="${c}" title="Engine parameters">${icon('settings')}</button>`}</div></div>`).join('')}
    <footer><button id="done" class="primary">Done</button></footer>`)
  modal.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>pick(b.dataset.c))
  modal.querySelectorAll('[data-tune]').forEach(b=>b.onclick=()=>tune(b.dataset.tune))
  el('done').onclick=()=>modal.close()
}
function finishSettings() {
  unselect()
  orient()
  render()
  if (state==='setup') modal.close()
  else playerSettings()
}
function pick(c) {
  dialog(colorName(c)+' player',`<input autocomplete="off" id="search" type="search"
    placeholder="Search by engine, author or bot ID" aria-label="Search for a player"><div id="choices"></div>`)
  function filter() {
    const q=el('search').value.toLowerCase().trim().replace(/^(?:#|bot[ _])(?=\d+$)/,'')
    const matches=catalog.filter(p=>[p.name,p.id,p.author,'bot_'+p.id].join(' ').toLowerCase().includes(q))
    el('choices').innerHTML=matches.map(p=>`<button class="${p.id===seats[c].id?'picked':''}" data-id="${p.id}">
      ${icon(p.id==='human'?'user':'engine')}<span><div class="ellipsis">${escapeText(p.name)}</div>
      <small class="ellipsis">${escapeText(p.author)}</small>
      ${playerNotes[p.id]?'<small class="note">'+playerNotes[p.id]+'</small>':''}</span>
      <em>${p.id===seats[c].id?icon('check'):p.id.match(/^\d/)?'#'+p.id:''}</em></button>`).join('') || '<p>No matching players</p>'
    el('choices').scrollTop=0
  }
  el('choices').onclick=e=>{
    const b=e.target.closest('button')
    if (!b) return
    if (seats[c].id!==b.dataset.id) {
      seats[c]=defaults(b.dataset.id)
      delete game.headers[colorName(c)]
    }
    finishSettings()
  }
  filter()
  el('search').oninput=filter
  el('search').focus()
}
function input(key,label,value,min,max,step=1) {
  return `<label>${label}<input required id="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
}
function tune(c) {
  tuneEngine(seats[c],colorName(c)+' engine',finishSettings)
}
function tuneEngine(config,title,done,tournament=false) {
  const uci=config.id==='meridian'
  const fields=uci?
    input('ms','Move time (ms) · 0 uses game clock',config.ms,0,600000)+
    input('depthCap','Depth limit · 0 for automatic',config.depth,0,100)+
    '<div class="row">'+(tournament?'':input('threads','Threads',config.threads,1,16))+input('hash','Hash (MiB)',config.hash,1,512)+'</div>':
    input('scale','Reported clock (%)',config.scale,1,200)+
    '<p>Challenge bots choose their own search limits. This scales the remaining time they see. The game clock still runs at normal speed.</p>'
  dialog(title,`<h3>${escapeText(byId.get(config.id).name)}</h3>
    ${playerNotes[config.id]?'<p>'+playerNotes[config.id]+'</p>':''}<form>${fields}
    <footer><button class="primary">Apply settings</button></footer></form>`)
  modal.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    for (const field of modal.querySelectorAll('input')) config[field.id==='depthCap'?'depth':field.id]=field.valueAsNumber
    done()
  }
}
function setTime(m,s) {
  minutes=m
  increment=m?s:0
  reset(game.frames[0].fen)
}
function customTime() {
  dialog('Custom time control',`<form><div class="row">${input('base','Minutes',minutes,0,720)}
    ${input('bonus','Increment (s)',increment,0,600,0.1)}</div>
    <p>Set minutes to 0 to play without a clock.</p>
    <footer><button class="primary">Apply</button></footer></form>`)
  modal.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    setTime(el('base').valueAsNumber,el('bonus').valueAsNumber)
    modal.close()
  }
}
function transfer(read) {
  if (replay) tournaments.stopPlayback()
  pause()
  dialog(read?'Import game':'Export game',
    (read?'<p>Paste a PGN game or FEN position, or open a file. Importing replaces the current game.</p>':
    '<div class="formats"><button class="chosen">PGN</button><button>FEN</button></div>')+
    `<textarea id="notation" spellcheck="false" aria-label="Chess notation" ${read?'placeholder="PGN or FEN"':'readonly'}></textarea>
    <p class="problem" role="alert"></p>
    <footer><button id="file" class="secondary">${read?icon('folder')+'Open file':icon('upload')+'Save file'}</button>
    <button class="primary" id="apply">${read?'Import':icon('copy')+'Copy'}</button></footer>`)
  const box=el('notation')
  let format='pgn'
  function update() {
    const control=minutes ? minutes*60+'+'+increment : '-'
    box.value=format==='fen'?game.frame.fen:replay?.pgn ?? game.pgn(player('w').name,player('b').name,control)
    modal.querySelectorAll('.formats button').forEach(b=>b.classList.toggle('chosen',format===b.textContent.toLowerCase()))
  }
  if (!read) {
    modal.querySelectorAll('.formats button').forEach(b=>b.onclick=()=>{format=b.textContent.toLowerCase();update()})
    update()
  }
  el('file').onclick=()=>post(read?{op:'open'}:{op:'save',text:box.value,format})
  el('apply').onclick=()=>{
    if (read) {
      try {
        const imported=new Match(minutes*60000,readGame(box.value))
        cancel()
        game=imported
        state=game.result?'over':'paused'
        modal.close()
        turn()
      } catch (e) { modal.querySelector('.problem').textContent=e.message }
    } else {
      post({op:'copy',text:box.value})
      box.select()
      el('apply').innerHTML=icon('check')+'Copied'
    }
  }
  box.focus()
}

document.querySelectorAll('[data-icon]').forEach(b=>{
  b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon))
  if (b.title) b.setAttribute('aria-label',b.title)
})
el('new').onclick=()=>{
  pause()
  confirmAction('New game?', 'Replace this game and return to player setup.', 'New game',()=>reset())
}
function orient() {
  if (!manualFlip && state==='setup') flipped=human('b') && !human('w')
}
el('swap').onclick=()=>{ [seats.w,seats.b]=[seats.b,seats.w]; unselect(); orient(); render() }
el('start').onclick=resume
el('pause').onclick=()=>replay?tournaments.playback():state==='running'?pause():resume()
el('options').onclick=playerSettings
el('restart').onclick=()=>{
  if (state==='setup') return reset()
  pause()
  confirmAction('Restart game?', 'Reset the moves and clocks with the same starting position and players.', 'Restart',()=>{
    reset(game.frames[0].fen)
    resume()
  })
}
el('flip').onclick=()=>{ manualFlip=true;flipped=!flipped;cancelDrag();render() }
el('sound').onclick=()=>{
  const button=el('sound')
  const enabled=button.getAttribute('aria-pressed')!=='true'
  button.setAttribute('aria-pressed',String(enabled))
  button.innerHTML=icon(enabled?'speaker':'muted')
}
el('toggle').onclick=()=>{ live=!live;analyze() }
el('import').onclick=()=>transfer(true)
el('export').onclick=()=>transfer(false)
el('history').onclick=e=>{
  const button=e.target.closest('button')
  if (button) navigate(Number(button.dataset.index))
}
for (const b of el('navigation').children) b.onclick=()=>navigate(game.cursor+Number(b.dataset.step))
window.onkeydown=e=>{
  if (el('play').hidden || modal.open || e.metaKey || e.ctrlKey || e.altKey) return
  const delta={ArrowLeft:-1,ArrowRight:1,Home:-Infinity,End:Infinity}[e.key]
  if (delta) navigate(game.cursor+delta)
  else if (e.key.toLowerCase()==='f') el('flip').click()
  else if (e.key==='Escape') { cancelDrag();unselect();board() }
  else if (e.key===' ' && !e.target.closest('button')) el(state==='setup'?'start':'pause').click()
  else return
  e.preventDefault()
}
setInterval(tick,75)
turn()
