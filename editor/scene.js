/* Paint the preview backdrop on a low-resolution canvas to match the sprites. */
(() => {
  const skies = ['#626da3', '#747bad', '#8586b8', '#9692bf', '#a59ec9', '#b8a9cc', '#c8b6d3', '#d8c2d7'];
  function random(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  window.paintMeadow = (canvas) => {
    const w = Math.max(140, Math.round(canvas.clientWidth / 2));
    const h = Math.max(80, Math.round(canvas.clientHeight / 2));
    if (canvas.width === w && canvas.height === h && canvas.dataset.painted) return;
    canvas.width = w;
    canvas.height = h;
    canvas.dataset.painted = '1';
    const g = canvas.getContext('2d');
    const rand = random(119);
    const rect = (x, y, ww, hh, c) => {
      g.fillStyle = c;
      g.fillRect(Math.floor(x), Math.floor(y), Math.ceil(ww), Math.ceil(hh));
    };
    const top = Math.floor(h * 0.8);
    const skyline = h * 0.68;
    skies.forEach((color, i) => rect(0, (i * skyline) / skies.length, w, skyline / skies.length + 1, color));
    rect(0, skyline, w, h - skyline, skies.at(-1));
    for (let i = 0; i < w / 6; i++) {
      const x = rand() * w,
        y = rand() * h * 0.44;
      rect(x, y, 1, 1, '#ded8e5');
      if (i % 13 === 0) {
        rect(x - 1, y, 3, 1, '#efe5df');
        rect(x, y - 1, 1, 3, '#efe5df');
      }
    }
    const moonX = Math.floor(w * 0.8),
      moonY = Math.max(12, h * 0.19),
      radius = Math.max(8, Math.round(h * 0.09));
    for (let dy = -radius; dy <= radius; dy++) {
      let dx = Math.floor(Math.sqrt(radius * radius - dy * dy));
      rect(moonX - dx, moonY + dy, 2 * dx + 1, 1, dy > radius * 0.55 ? '#eccec4' : '#f5e1cb');
    }
    rect(moonX - 2, moonY - 2, 3, 2, '#edd6c8');
    rect(moonX + 4, moonY + 3, 2, 2, '#edd6c8');
    const cloud = (x, y, size) => {
      const units = [
        [0, 5, 12, 2],
        [5, 3, 6, 2],
        [9, 2, 9, 4],
        [14, 0, 8, 5],
        [20, 2, 7, 4],
        [25, 4, 8, 2],
        [2, 6, 35, 1],
        [28, 8, 12, 1],
      ];
      units.forEach(([a, b, c, d], i) =>
        rect(x + a * size, y + b * size, c * size, d * size, i > 5 ? '#baabc9' : '#c9bdd5'),
      );
    };
    cloud(w * 0.025, h * 0.25, 1);
    cloud(w * 0.22, h * 0.12, 0.8);
    cloud(w * 0.54, h * 0.29, 1.15);
    cloud(w * 0.84, h * 0.34, 0.85);
    function ridge(points, color, shade) {
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[i + 1];
        const x0 = Math.floor(ax * w),
          x1 = Math.ceil(bx * w);
        for (let x = x0; x <= x1; x++) {
          const t = (x - x0) / Math.max(1, x1 - x0);
          const detail = Math.sin(x * 0.21) * 1.5 + Math.sin(x * 0.61) * 0.7;
          const y = Math.round((ay + (by - ay) * t) * h + detail);
          rect(x, y, 1, top - y + 2, color);
          if (by > ay && shade) {
            const depth = Math.max(0, (1 - t) * 10 + Math.sin(x * 0.24) * 2);
            rect(x, y, 1, depth, shade);
          }
        }
      }
    }
    ridge(
      [
        [0, 0.48],
        [0.07, 0.55],
        [0.16, 0.4],
        [0.24, 0.53],
        [0.35, 0.35],
        [0.46, 0.53],
        [0.56, 0.43],
        [0.67, 0.57],
        [0.75, 0.45],
        [0.85, 0.56],
        [0.94, 0.42],
        [1, 0.51],
      ],
      '#9c96b9',
      '#ada2c3',
    );
    ridge(
      [
        [0, 0.61],
        [0.12, 0.47],
        [0.26, 0.64],
        [0.4, 0.52],
        [0.49, 0.6],
        [0.59, 0.44],
        [0.71, 0.62],
        [0.82, 0.51],
        [0.9, 0.58],
        [1, 0.5],
      ],
      '#797f9f',
      '#8989a7',
    );
    const tree = (x, y, s, c, edge) => {
      const width = Math.max(2, Math.round(s * 0.32));
      for (let row = 0; row < s; row++) {
        const part = row / s;
        const spread = Math.round(
          width * (part < 0.4 ? part * 1.65 : part < 0.7 ? (part - 0.23) * 1.65 : (part - 0.4) * 1.65),
        );
        rect(x - spread, y + row, spread * 2 + 1, 1, c);
        if (edge && spread > 1) rect(x - spread, y + row, Math.max(1, spread * 0.65), 1, edge);
      }
      rect(x - 1, y + s, 2, 3, c);
    };
    const woods = (base, size, c, edge) => {
      for (let x = -7; x < w + 12;) {
        const y = base + Math.sin(x / (w * 0.12)) * h * 0.034 + Math.cos(x / (w * 0.067)) * h * 0.022;
        const s = Math.round((0.6 + rand() * 0.65) * size);
        rect(x - 3, y, 10, h - y, c);
        tree(x, y - s, s, c, edge);
        x += 2 + Math.floor(rand() * 4);
      }
    };
    woods(h * 0.73, h * 0.095, '#65778a');
    woods(h * 0.79, h * 0.125, '#4e6971', '#59747b');
    for (let x = 0; x < w; x++) {
      const fringe = Math.round(rand() * 2);
      rect(x, top - fringe, 1, 4 + fringe, '#8eac83');
      rect(x, top + 3, 1, 3 + Math.floor(rand() * 2), '#617f69');
    }
    rect(0, top + 7, w, h, '#384c4a');
    for (let x = -2; x < w; x += 4 + Math.floor(rand() * 5)) {
      const length = 2 + rand() * 7;
      rect(x, top + 5, length, 2, '#587461');
      rect(x + 2, top + 7, length * 0.5, 1, '#4a6356');
    }
    for (let i = 0; i < w * 1.4; i++) {
      const x = rand() * w,
        y = top + 9 + rand() * (h - top - 8);
      rect(x, y, 1 + rand() * 4, 1, rand() > 0.5 ? '#41564f' : '#314542');
    }
    for (let x = 2; x < w; x += 4 + Math.floor(rand() * 8)) {
      const y = top - 1;
      rect(x, y - 2, 1, 3, '#a9bf8f');
      rect(x + 1, y - 1, 2, 2, '#7b9b78');
      if (rand() > 0.77) {
        rect(x + 3, y - 4, 1, 4, '#78977b');
        rect(x + 2, y - 4, 3, 1, '#dfbdc2');
        rect(x + 3, y - 5, 1, 1, '#f5d3bf');
      }
    }
  };
})();
