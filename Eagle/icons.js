'use strict';
(() => {
  const shapes = {
    folder:'M3 7V5a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18',
    sort:'M3 5h10 M3 11h7 M3 17h4 M17 5v14m-4-4 4 4 4-4',
    up:'M5 11l7-7 7 7 M12 4v16',down:'M5 13l7 7 7-7 M12 20V4',
    star:'m12 2 3.15 6.45 7.1 1.03-5.14 5.01 1.21 7.05L12 18.2l-6.32 3.34 1.21-7.05-5.14-5.01 7.1-1.03Z',
    check:'M5 12l4 4 10-10',
    plus:'M5 12h14 M12 5v14',
    pen:'M4 15l12-12 5 5-12 12-6 1z M13 6l5 5 M13 21h8',
    search:'M16.5 16.5 21 21 M18 10.6a7.4 7.4 0 1 1-14.8 0 7.4 7.4 0 0 1 14.8 0',
    arrow:'M3 12h17 M13 5l7 7-7 7',
    left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
    x:'M5.5 5.5l13 13 M18.5 5.5l-13 13',
    picture:'M4.5 4h15A1.5 1.5 0 0 1 21 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-13A1.5 1.5 0 0 1 4.5 4 M3 17l5-5 3.5 3.5L16 10l5 6 M9.6 8.7a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 1 1 2.6 0',
    stack:'M5.5 9h13A1.5 1.5 0 0 1 20 10.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-9A1.5 1.5 0 0 1 5.5 9 M6 6h12 M8 3h8',
    more:'M5 12h.2 M12 12h.2 M19 12h.2',
    pick:'M3 9V4a1 1 0 0 1 1-1h5 M15 3h5a1 1 0 0 1 1 1v5 M3 15v5a1 1 0 0 0 1 1h5 M15 21h5a1 1 0 0 0 1-1v-5 M7.5 12l3 3L17 8.5',
    help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9.1 9a3 3 0 1 1 4.65 2.52c-1.05.65-1.75 1.03-1.75 2.36 M12 17.1v.12',
    minus:'M5 12h14',
    file:'M5 3a1 1 0 0 1 1-1h7l6 6v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3 M13 2v6h6',
    filter:'M3 4h18v2l-7 8v5l-4 2v-7L3 6Z',
    out:'M13 4h7v7 M20 4l-10 10 M9 5H5Q3 5 3 7v12q0 2 2 2h12q2 0 2-2v-4',
    database:'M3 14l2-9q.3-1 1.5-1h11q1.2 0 1.5 1l2 9 M6 13h12a3 3 0 0 1 3 3v1a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-1a3 3 0 0 1 3-3 M16 16.5h1',
    refresh:'M20 9a8.5 8.5 0 0 0-15-2 M20.5 4v5.5H15 M4 15a8.5 8.5 0 0 0 15 2 M3.5 20v-5.5H9',
    pin:'M7 3h10l-2 3v4l3 3v2H6v-2l3-3V6z M12 15v7',
    eagle:'M3 4l18-1-8 18-2.5-8.5z M10.5 12.5 21 3 M4 16l1 4 4-1',
    prev:'M5 5v14H3V5zM20 5 8 12l12 7z',next:'M19 5v14h2V5zM4 5l12 7-12 7z',
    play:'M6.5 4 20 12 6.5 20z', pause:'M5.5 5h4v14h-4zM14.5 5h4v14h-4z',
    mute:'M3 9h3l5-4v14l-5-4H3z M16 9l6 6 M22 9l-6 6',
    volume:'M3 9h3l5-4v14l-5-4H3z M15 8q4 4 0 8 M18 5q7 7 0 14',
    zoom:'M15.8 15.8 21 21 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M7.5 10.5h6 M10.5 7.5v6',
    loop:'M18 8l-3-3 3-3 M15 5h2a5 5 0 0 1 5 5v4q0 5-5 5h-4 M6 16l3 3-3 3 M9 19H7a5 5 0 0 1-5-5v-4q0-5 5-5h4',
    cut:'M6 4h12v16H6z M2 8v8 M22 8v8 M9 4v16 M15 4v16',
    match:'M5 17H3V4h14v2 M7 8h14v13H7z M19 19l-3-3 M16 13a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    film:'M2 5h20v14H2z M6 5v14 M18 5v14 M2 10h4 M2 14h4 M18 10h4 M18 14h4',
    save:'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5-7 5z',
    copy:'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2 M4 16q-2 0-2-2V5q0-2 2-2h10q2 0 2 2',
    link:'M14 6l2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0 M10 18l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0 M8 16l8-8',
    text:'M3 7V4h18v3 M12 4v16 M8 20h8'
  };
  function icon(key) {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    const attrs={viewBox:'0 0 24 24','aria-hidden':'true','stroke-linejoin':'round','stroke-linecap':'round',stroke:'currentColor','stroke-width':key==='more'?'3.6':'1.8',fill:['play','pause','prev','next'].includes(key)?'currentColor':'none'};
    for (const [k,v] of Object.entries(attrs)) svg.setAttribute(k,v);
    path.setAttribute('d',shapes[key]||'');
    svg.append(path);
    return svg;
  }
  function setIcon(el,key) {
    el.dataset.icon=key;
    const old=el.querySelector('svg');
    if (old) old.replaceWith(icon(key));
    else el.prepend(icon(key));
    if (el.title && !el.textContent.trim()) el.setAttribute('aria-label',el.title);
  }
  for (const el of document.querySelectorAll('[data-icon]')) setIcon(el,el.dataset.icon);
  window.jjIcons={icon,setIcon};
})();
