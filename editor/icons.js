/* Small line icons share one stroke and follow the color of the control. */
(() => {
  const paths = {
    menu: 'M3 6h18M3 12h18M3 18h18',
    search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    x: 'm6 6 12 12M18 6 6 18',
    'chevron-down': 'm6 9 6 6 6-6',
    'chevron-right': 'm9 6 6 6-6 6',
    'chevron-left': 'm15 6-6 6 6 6',
    undo: 'M3 10h11a6 6 0 0 1 0 12M3 10l5-5M3 10l5 5',
    redo: 'M21 10H10a6 6 0 0 0 0 12m11-12-5-5m5 5-5 5',
    'folder-open': 'M3 17V6a1 1 0 0 1 1-1h6l2 2h7a1 1 0 0 1 1 1v2M3 19l3-8h16l-3 8z',
    export: 'M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5',
    upload: 'M12 16V3m-4 4 4-4 4 4M4 15v5h16v-5',
    drive: 'M4 15l2-9h12l2 9M4 15h16v4H4zM15 17h2',
    clapper: 'M3 10h18v10H3zM3 10 2 6l17-4 1 4zM7 5l3 3m4-5 3 3',
    sliders: 'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h9m4 0h3m-9-15v6m-5 0v6m7 0v6',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    image: 'M3 4h18v16H3zM3 16l6-6 4 4 3-3 5 5M16 8h.01',
    box: 'm3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
    keyboard: 'M2 5h20v14H2zM5 9h1m2 0h1m2 0h1m2 0h1m2 0h1M5 12h1m2 0h1m2 0h1m2 0h1m2 0h1M8 16h8',
    play: 'm8 4 12 8-12 8z',
    pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
    prev: 'M5 5v14m13-14L7 12l11 7z',
    next: 'M19 5v14M6 5l11 7-11 7z',
    loop: 'M3 11V9a4 4 0 0 1 4-4h12m-3-3 3 3-3 3M21 13v2a4 4 0 0 1-4 4H5m3 3-3-3 3-3',
    monitor: 'M3 4h18v13H3zM8 21h8m-4-4v4',
    frames: 'M3 5h18v14H3zM7 5v14m10-14v14M3 9h4m-4 6h4m10-6h4m-4 6h4',
    copy: 'M8 8h13v13H8zM16 8V3H3v13h5',
    trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
    layers: 'm2 8 10-5 10 5-10 5zM3 12l9 5 9-5M3 16l9 5 9-5',
    code: 'm7 7-5 5 5 5m10-10 5 5-5 5m-4-14-2 18',
    stack: 'M3 5h18v4H3zM3 12h18m-18 6h18',
    walk: 'M13 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4m-5 7 2-4 4-1 2 5 4 2m-7-6-2 7 5 6m-5-6-5 6',
    spark: 'm12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
    check: 'm4 12 5 5L20 6',
    landscape: 'm2 19 7-12 6 9 3-5 4 8zM15 6h.01',
    gridlines: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18m6-18v18',
    mirror: 'M12 2v3m0 3v3m0 3v3m0 3v2M2 17l6-10v10zm20 0L16 7v10z',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0m-9-5v6l4 2',
    dots: 'M4 12h.01m8 0h.01m8 0h.01',
    music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3',
    cursor: 'm4 3 14 10-7 1-3 7z',
    target: 'M12 2v4m0 12v4M2 12h4m12 0h4M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0',
    volume: 'M3 9h4l5-5v16l-5-5H3zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
    muted: 'M3 9h4l5-5v16l-5-5H3zm13 0 6 6m0-6-6 6',
    alert: 'm12 3 10 17H2zM12 8v5m0 3v.1',
    branch: 'M6 3v14a3 3 0 1 0 0 1M6 14l10-5V5',
  };
  window.StudioIcon = (name, size = 18) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [k, v] of Object.entries({
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: ['play', 'pause'].includes(name) ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': 1.7,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': true,
      class: 'icon',
    }))
      svg.setAttribute(k, v);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name] || paths.layers);
    svg.append(path);
    return svg;
  };
  for (const slot of document.querySelectorAll('[data-icon]'))
    slot.replaceWith(StudioIcon(slot.dataset.icon, slot.dataset.size));
})();
