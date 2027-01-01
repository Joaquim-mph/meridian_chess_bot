// Original, two-tone Staunton silhouettes. Inner contours are inverted for Black.
function pieceSVG(code) {
  const white = code[0] === 'w', ink = '#171c21', fill = white ? '#fffefa' : '#222830'
  const line = white ? ink : '#eeeede', k = code[1]
  const etch = d => `<path d="${d}" fill="none" stroke="${line}" stroke-width="1.9"/>`
  const dot = (x,y,r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`
  const base = '<path d="M15 48 Q12 50 11 55 Q11 57 14 57 H50 Q53 57 53 55 Q52 50 49 48 Z"/>'
             + etch('M16 49H48')
  let body
  if (k === 'p') {
    body = '<path d="M15 55 Q14 43 25 36 C19 31 20 23 26 20 A8.5 8.5 0 1 1 38 20 C44 23 45 31 39 36 Q50 43 49 55Z"/>'
      + etch('M20 50H44')
  } else if (k === 'r') {
    body = '<path d="M13 10H21V17H28V10H36V17H43V10H51V23L45 29V43L49 48H15L19 43V29L13 23Z"/>'
      + etch('M16 23H48M20 29H44M20 42H44') + base
  } else if (k === 'b') {
    body = '<path d="M22 38Q10 28 22 17L32 8L42 17Q54 28 42 38L45 45Q39 49 32 48Q25 49 19 45Z"/>'
      + dot(32,8,3.7) + etch('M32 18V30M26 24H38M22 36Q32 33 42 36M22 41Q32 38 42 41')
      + '<path d="M32 46C23 53 17 44 8 54L11 57C18 54 24 60 32 54C40 60 46 54 53 57L56 54C47 44 41 53 32 46Z"/>'
  } else if (k === 'n') {
    body = '<path d="M14 53C16 43 32 40 31 26L25 32L19 35L13 41Q8 41 7 34L14 23L18 16L17 9L25 12L31 6L32 12C50 13 55 32 52 53Z"/>'
      + etch('M33 16C45 19 47 34 46 44M31 26L33 22M11 35L13 33M18 25L21 22M20 49H49')
  } else if (k === 'q') {
    body = '<path d="M10 23L22 32L19 14L28 29L32 9L36 29L45 14L42 32L54 23L47 39L45 44L49 49H15L19 44L17 39Z"/>'
      + etch('M18 38Q32 33 46 38M20 43Q32 39 44 43') + base
      + [[9,22],[19,14],[32,9],[45,14],[55,22]].map(([x,y])=>dot(x,y,3.4)).join('')
  } else if (k === 'k') {
    body = '<path d="M32 5V17M26.5 10H37.5" stroke-width="3.6"/><path d="M32 33C12 11 52 11 32 33Z"/>'
      + '<path d="M17 40C0 25 16 13 27 26L32 33L37 26C48 13 64 25 47 40L46 50Q32 56 18 50Z"/>'
      + etch('M18 39Q32 33 46 39M19 44Q32 39 45 44M32 32L26 25M32 32L38 25')
      + '<path d="M17 49Q32 43 47 49L49 55Q32 60 15 55Z"/>' + etch('M18 50Q32 45 46 50')
  }
  return `<svg viewBox="0 0 64 64" class="piece" aria-hidden="true"><g fill="${fill}" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`
}

const glyphs = {
  trophy:'M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H3v2a5 5 0 0 0 5 5M17 5h4v2a5 5 0 0 1-5 5M12 14v4l-4 3h8l-4-3',
  logo: 'M5 21h14M6 18c0-4 6-4 6-10l-4 4-2 1-3-2 4-7 4-2v3c7 0 9 6 8 13H6ZM8 7h.01',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  speaker:'M3 9h4l5-4v14l-5-4H3zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  muted:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  flip:'M3 8h18l-4-4M21 16H3l4 4',
  restart:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  plus:'M12 5v14M5 12h14',close:'M6 6l12 12M18 6 6 18',
  settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 5h4v4H8zM13 15h4v4h-4z',
  chevron:'m6 9 6 6 6-6', back:'m14 6-6 6 6 6', next:'m10 6 6 6-6 6',
  first:'M5 5v14m12-13-6 6 6 6', last:'M19 5v14M7 6l6 6-6 6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  play:'M7 4v16l12-8Z', pause:'M8 5v14M16 5v14',
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2q0-5 8-5t8 5v2',
  engine:'M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  chart:'M3 17l6-7 4 4 8-10M15 4h6v6M3 21h18',
  list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  search:'M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15 15l6 6',
  copy:'M9 9h11v12H9zM15 6V3H4v12h2', check:'m5 12 5 5L20 7',
  folder:'M3 5h7l3 3h8v12H3z', swap:'M8 20V4L4 8M16 4v16l4-4',
  custom:'M12 4v4M12 16v4M4 12h4M16 12h4M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6',
  bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
}
const icon = (name,size=18) => `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="${name==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="${name==='pause'?3:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[name]}"/></svg>`
