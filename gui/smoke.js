// Run with real WebKit DOM and engine processes, without opening a window.
;(async () => {
  const checks=[]
  function assert(condition,description) {
    if (!condition) throw Error(description)
    checks.push(description)
  }
  async function wait(predicate,description) {
    const deadline=performance.now()+6000
    while (!predicate() && performance.now()<deadline) await new Promise(resolve=>setTimeout(resolve,40))
    if (!predicate()) throw Error(description+' '+el('notice').textContent)
    checks.push(description)
  }
  try {
    // Render the actual playback path without sending test moves to speakers.
    for (const cue of ['move','capture','castle','check','mate']) {
      moveAudio=new OfflineAudioContext(1,12000,48000)
      playCue(cue)
      const samples=(await moveAudio.startRendering()).getChannelData(0)
      assert(samples.some(x=>Math.abs(x)>.1) && samples.every(x=>Math.abs(x)<1),cue+' audio')
    }
    const cues=[]
    playCue=cue=>cues.push(cue)
    assert(document.querySelectorAll('.cell').length===64,'64 cells')
    await wait(()=>el('depth').textContent.includes('Depth') && el('pv').textContent.includes('1.'),'UCI info')
    customTime()
    el('base').value=7
    el('bonus').value=0.1
    modal.querySelector('button.primary').click()
    assert(game.clocks.w===420000 && increment===0.1,'custom clock')
    tune('b')
    el('depthCap').value=8
    modal.querySelector('button.primary').click()
    assert(seats.b.depth===8,'search settings')
    el('swap').click()
    assert(flipped && human('b') && !human('w'),'human at bottom')
    el('swap').click()
    pick('b')
    assert(el('choices').children.length===BOTS.length+2,'player catalog')
    el('search').value='bot_614'
    el('search').oninput()
    assert(el('choices').firstElementChild.dataset.id==='614','bot search')
    el('search').value='human'
    el('search').oninput()
    modal.querySelector('[data-id="human"]').click()
    const click=s=>document.querySelector('[data-sq="'+s+'"]').click()
    click('e2')
    assert(document.querySelectorAll('.target').length===2,'legal targets')
    assert(!cues.length,'silent setup and selection')
    click('e4')
    assert(state==='running' && game.latest===1 && document.querySelectorAll('.last').length===2,'click move')
    assert(game.clocks.w===420100,'increment')
    // Synthetic pointers have no OS capture. Exercise hit testing, the
    // overlay, and the real release handler with coordinates from layout.
    const squares=el('board')
    const pointer=s=>{
      const target=document.querySelector('[data-sq="'+s+'"]'), r=target.getBoundingClientRect()
      return {target,clientX:r.left+r.width/2,clientY:r.top+r.height/2,
        pointerId:42,button:0,isPrimary:true,preventDefault(){}}
    }
    squares.setPointerCapture=()=>{}
    squares.onpointerdown(pointer('e7'))
    delete squares.setPointerCapture
    squares.onpointermove(pointer('e5'))
    assert(!!el('ghost') && !!document.querySelector('.drop'),'drag feedback')
    squares.onpointerup(pointer('e5'))
    assert(!el('ghost') && game.frame.move.san==='e5','drop')
    assert(cues.join()==='move,move','one sound per click or drag move')

    el('pause').click()
    el('sound').click()
    navigate(1)
    assert(game.position.turn()==='b' && game.cursor===1,'history')
    el('flip').click()
    assert(el('board').firstElementChild.dataset.sq==='h1','flip')
    assert(cues.length===2,'muted navigation')
    el('sound').click()
    navigate(2)
    navigate(2)
    assert(cues.length===3,'sound only on history change')
    resume()
    play('Nf3')
    const pgn=game.pgn('Test W','Test B')
    assert(new Match(10000,readGame(pgn)).frame.fen===game.frame.fen,'PGN round trip')
    assert(cues.length===4,'silent PGN reconstruction')
    navigate(1)
    resume()
    el('confirm').click()
    play('c5')
    assert(game.latest===2 && game.frame.move.san==='c5','history branch')
    transfer(false)
    assert(el('notation').value.includes('[TimeControl "420+0.1"]'),'PGN time control')
    modal.querySelector('.formats button:last-child').click()
    assert(el('notation').value===game.frame.fen,'FEN export')
    modal.close()
    const fromBlack=new Match(10000,readGame(game.frames[1].fen))
    fromBlack.push('c5',0)
    const blackPgn=fromBlack.pgn('A','B')
    assert(new Match(10000,readGame(blackPgn)).frame.fen===game.frame.fen,'PGN starting with Black')
    transfer(true)
    el('notation').value='8/8/8/8/8/8/8/8 w - - 0 1'
    el('apply').click()
    assert(modal.open && !!modal.querySelector('.problem').textContent && game.latest===2,'reject bad FEN')
    el('notation').value='8/k1P5/2K5/8/8/8/8/8 w - - 0 1'
    el('apply').click()
    resume()
    click('c7')
    click('c8')
    assert(modal.querySelectorAll('.promote button').length===4,'promotion picker')
    modal.querySelector('[title="rook"]').click()
    assert(game.chess.get('c8').type==='r','underpromotion')
    reset()
    for (const m of ['e4','d5','Bb5+']) play(m)
    assert(cues.at(-1)==='check','check sound')
    reset()
    for (const m of ['f3','e5','g4','Qh4#']) play(m)
    assert(state==='over' && game.result[0]==='0-1' && !!document.querySelector('.check'),'checkmate')
    assert(cues.at(-1)==='mate','checkmate sound')
    reset()
    for (const m of 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'.split(' ')) play(m)
    assert(game.result?.[1]==='Draw by repetition','repetition draw')
    reset()
    for (const m of 'e4 Nf6 Nf3 Ng8 Ng1 Nf6 Nf3 Ng8 Ng1'.split(' ')) play(m)
    assert(game.result?.[1]==='Draw by repetition','repetition after a double push')
    reset()
    for (const m of 'e4 a6 e5 d5 exd6'.split(' ')) play(m)
    assert(!game.chess.get('d5') && game.frame.move.captured==='p','en passant capture')
    assert(cues.at(-1)==='capture','en passant sound')
    el('restart').click()
    el('confirm').click()
    assert(game.latest===0 && state==='running' && game.frame.fen===initialFen,'restart')
    reset()
    resume()
    game.clocks.w=1
    mark-=100
    tick()
    assert(game.result?.[1]==='Black wins on time','timeout')
    reset()
    seats.b=defaults('meridian')
    play('d4')
    const beforeReply=cues.length
    const old=jobs.b.id
    pause()
    resume()
    window.receive({slot:'b',id:old,line:'error obsolete search'})
    assert(state==='running' && jobs.b.id!==old,'discard superseded result')
    await wait(()=>game.latest===2,'Meridian plays Black')
    assert(cues.length===beforeReply+1,'one sound for accepted engine reply')
    reset()
    seats.w=defaults('190')
    resume()
    await wait(()=>state==='paused','bot failure contained')
    assert(game.latest===0 &&
      el('notice').textContent.includes('PentagonHexagonOctagonGameGone'),'exception reported')
    reset()
    seats.w=defaults('614')
    seats.b=defaults('514')
    setTime(1,0)
    seats.w.scale=seats.b.scale=3
    resume()
    await wait(()=>game.latest>=4,'two C# bots')
    pause()
    const n=game.latest, t=game.clocks[game.chess.turn()]
    await new Promise(r=>setTimeout(r,300))
    assert(game.latest===n && t===game.clocks[game.chess.turn()],'frozen clock and position')
    resume()
    await wait(()=>game.latest>n,'resume')
    reset()
    assert(game.latest===0 && state==='setup','reset')
    seats.w=defaults('human')
    seats.b=defaults('human')
    setTime(5,0)
    flipped=false
    el('notice').hidden=true
    for (const m of 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O'.split(' ')) play(m)
    assert(cues.at(-1)==='castle','castling sound')
    seats.b=defaults('meridian')
    render()
    select('d2')
    await wait(()=>parseInt(el('depth').textContent.split(' ')[1])>=11,'analysis after castling')
    post({op:'preview'})
    post({op:'tested',ok:true,result:checks.join(', ')})
  } catch(e) {
    post({op:'tested',ok:false,result:e.message+' '+e.stack+' after '+checks.join(', ')})
  }
})()
