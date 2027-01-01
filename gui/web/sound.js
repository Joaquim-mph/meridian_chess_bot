// Each tap specifies its delay in seconds, relative pitch and strength.
const moveTaps = {
  move:    [[0, 1, .75]],
  capture: [[0, 1.55, .55], [.045, .84, 1]],
  castle:  [[0, .92, .8], [.115, 1.12, .7]],
  check:   [[0, 1.4, .95]],
  mate:    [[0, 1.4, .9], [.13, .72, 1]]
}

function moveBuffer(context, cue) {
  const taps=moveTaps[cue], rate=context.sampleRate
  const buffer=context.createBuffer(1,Math.ceil((taps[taps.length-1][0]+.12)*rate),rate)
  const samples=buffer.getChannelData(0)
  for (const [delay,pitch,level] of taps) {
    const start=Math.round(delay*rate)
    for (let i=0; i<.12*rate; i++) {
      const t=i/rate, phase=2*Math.PI*t
      // A brief contact click, the piece ringing and a lower board resonance.
      const click=(Math.random()-.5)*.32*Math.exp(-650*t)
      const piece=(.19*Math.sin(730*pitch*phase)+.12*Math.sin(1690*pitch*phase))*Math.exp(-125*t)
      const board=(.18*Math.sin(247*phase)+.09*Math.sin(412*phase))*Math.exp(-55*t)
      samples[start+i]+=level*Math.min(1,t*4000)*(click+piece+board)
    }
  }
  return buffer
}

let moveAudio
const moveBuffers=new Map()
function playCue(cue) {
  try {
    moveAudio ??= new AudioContext()
    if (moveAudio.state==='suspended') moveAudio.resume().catch(()=>{})
    if (!moveBuffers.has(cue)) moveBuffers.set(cue,moveBuffer(moveAudio,cue))
    const source=moveAudio.createBufferSource()
    source.buffer=moveBuffers.get(cue)
    source.connect(moveAudio.destination)
    source.start()
  } catch {
    // Audio can be unavailable. Never interrupt the game or its clocks.
  }
}

function playMoveSound(move) {
  if (el('sound').getAttribute('aria-pressed')!=='true') return
  if (move.san.endsWith('#')) return playCue('mate')
  if (move.san.startsWith('O-O')) return playCue('castle')
  if (move.san.endsWith('+')) return playCue('check')
  playCue(move.captured?'capture':'move')
}
