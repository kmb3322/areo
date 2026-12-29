import { sfx } from './sfx.js';

const N = 256;
function surface(size = N) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function crop(ctx, source, mirror = false) {
  const w = source.videoWidth ?? source.naturalWidth ?? source.width;
  const h = source.videoHeight ?? source.naturalHeight ?? source.height;
  const side = Math.min(w, h), size = ctx.canvas.width;
  if (!side) throw new Error('사진이 준비되지 않았습니다');
  ctx.save();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  if (mirror) { ctx.translate(size, 0); ctx.scale(-1, 1); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  ctx.restore();
}

async function square(source, size) {
  const ctx = surface(size);
  const url = source instanceof Blob ? URL.createObjectURL(source) : null;
  try {
    if (url || typeof source === 'string') {
      const img = new Image();
      img.src = url || source;
      source = img;
    }
    if (source instanceof HTMLImageElement && (!source.complete || !source.naturalWidth)) await source.decode();
    crop(ctx, source);
    return ctx.canvas;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

export async function compressSquareImage(source, { size = N, maxBytes = 24000 } = {}) {
  const canvas = await square(source, size);
  let mime = 'image/webp';
  // The extra low qualities handle high-entropy images on JPEG-only browsers.
  for (const quality of [.64, .54, .44, .36, .28, .18, .08, .01]) {
    let dataUrl = canvas.toDataURL(mime, quality);
    if (mime === 'image/webp' && !dataUrl.startsWith('data:image/webp;')) {
      mime = 'image/jpeg';
      dataUrl = canvas.toDataURL(mime, quality);
    }
    if (!dataUrl.startsWith('data:' + mime + ';base64,')) break;
    const bytes = atob(dataUrl.split(',')[1]).length;
    if (bytes <= maxBytes) return { dataUrl, bytes, width: size, height: size, mime };
  }
  throw new Error('사진 용량을 줄일 수 없습니다');
}

const lenses = {
  normal: ['일반 카메라', '화면을 보면서\n사진을 찍어 보세요.'],
  distort: ['왜곡 카메라', '화면을 손가락으로 문질러\n재미있게 왜곡해 보세요.'],
  graffiti: ['낙서 카메라', '펜과 스탬프로 사진에\n자유롭게 낙서해 보세요.'],
  color: ['컬러 카메라', '흑백 화면에서 원하는 색을\n터치하면 색이 살아납니다.'],
  colorswap: ['컬러패드', '화면을 터치할 때마다\n사진의 색이 바뀝니다.'],
  mirror: ['거울 카메라', '거울 모양을 고르고\n화면을 돌려 보세요.'],
  mischief: ['장난 카메라', '효과를 바꿔 보세요.\n소품을 끌어서 얼굴에\n맞춰 보세요.'],
  emoter: ['표정 카메라', '얼굴을 화면 중앙에 맞추고\n원하는 표정을 골라 보세요.'],
  merge: ['얼굴 합치기', '두 사람의 얼굴을 찍어\n하나로 합쳐 보세요.'],
  resemblance: ['닮은꼴 카메라', '두 얼굴을 나란히 맞추고\n얼마나 닮았는지 확인해 보세요!'],
  frame: ['프레임 카메라', '마음에 드는 프레임을 골라\n사진을 찍어 보세요.'],
};
const lensOrder = Object.keys(lenses);
const previewLenses = ['normal', 'frame', 'mirror'];
const selectGuide = "11가지 렌즈 중에서 골라\n사진을 찍어 보세요!\n\n'시작'을 터치하세요.";
const colors = ['#eb2639', '#ff841d', '#ffd829', '#36ba46', '#2074ff', '#ff56b4', '#191827', '#ffffff'];
const names = ['빨강', '주황', '노랑', '초록', '파랑', '분홍', '검정', '하양'];
const stamps = ['♥', '★', '♪', '반짝이', '말풍선', '냥이'];
const pixels = [
  ['0110110','1111111','1111111','0111110','0011100','0001000'],
  ['0001000','0011100','1111111','0111110','0011100','0110110','0100010'],
  ['0011111','0010001','0010001','0010011','0110011','1100000'],
  ['0010001','0010000','0111000','1111100','0111010','0010111','0010010'],
  ['0111110','1000001','1011101','1000001','0111110','0011000','0010000'],
  ['1000001','1100011','1111111','1011101','1110111','0111110'],
];
function stamp(c, index, x, y, color, scale = 4) {
  c.fillStyle = color;
  pixels[index].forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '1') c.fillRect(Math.round(x) + (i - 3) * scale, Math.round(y) + (j - 3) * scale, scale, scale);
    }
  });
}

function oval(c, x, y, w, h, color) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  c.fill();
}
function shape(c, path, color, stroke, width = 2) {
  const p = new Path2D(path);
  if (color) { c.fillStyle = color; c.fill(p); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(p); }
}

// Half of the sprite, mirrored around the same axis as the lens effects.
// The two ears have different markings so the mirror is easy to spot.
const kitten = [
  '...kk.......',
  '..kaakk.....',
  '..kaaakkkkkk',
  '..kapaaaaaww',
  '..kappaaawww',
  '..kappawwwww',
  '.kaaaawwwwww',
  '.kaaawwwwwww',
  'kwwwwwwwwwww',
  'kwwwwwkkwwww',
  'kwwwwwWkwwww',
  'kwwwwwkkwwww',
  'kwwwwwkkwwww',
  'kwwpppwwwwwk',
  'kswpppwwkwwk',
  '.kswwwwwwkkp',
  '.ksswwwwwkpp',
  '..kksswwwwkk',
  '....kkssssss',
  '.....rkkkkkk',
  '....krrrrryk',
  '...kwwkkkkyy',
  '..kwwwwwwwkk',
];
const fur = { k: '#222844', w: '#fffdf5', s: '#cce4f1', p: '#ff8099', W: '#fff', r: colors[0], y: colors[2] };

function drawDemoFrame(ctx, size, now) {
  ctx.save();
  ctx.scale(size / N, size / N);
  function block(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  const sky = ['#49bce9', '#63d0ef', '#82e0f5', '#a1edf9', '#baf6fa', '#dafcff'];
  sky.forEach((color, i) => block(0, i * 40, N, 40, color));
  for (let y = 0; y < 240; y += 4) block(0, y, N, 1, '#ffffff32');
  for (let i = 0; i < 3; i++) {
    const x = ((Math.floor(now / 160) + i * 28) % 84 - 20) * 4;
    const y = [68, 24, 100][i];
    block(x, y, 76, 8, '#fff');
    block(x + 8, y - 8, 56, 8, '#fff');
    block(x + 20, y - 16, 24, 8, '#fff');
    block(x + 4, y + 8, 68, 4, '#c5f4ff');
  }
  const bob = Math.round(Math.sin(now / 540)) * 2;
  stamp(ctx, 1, 28, 122 + bob, colors[2], 4);
  stamp(ctx, 0, 222, 50 - bob, colors[0], 4);
  stamp(ctx, 1, 216, 192 + bob, colors[4], 3);
  stamp(ctx, 3, 34, 184 - bob, '#fff', 4);
  stamp(ctx, 3, 128, 30 + bob, '#fff', 3);

  const blink = now % 3600 > 3460;
  for (const side of [-1, 1]) {
    kitten.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        let pixel = row[x];
        if (pixel === '.') continue;
        if (blink && y >= 9 && y <= 12 && (x === 6 || x === 7)) pixel = y === 11 ? 'k' : 'w';
        const color = pixel === 'a' ? colors[side < 0 ? 1 : 4] : fur[pixel];
        block(side < 0 ? 44 + x * 7 : 205 - x * 7, 48 + y * 7 + bob, 7, 7, color);
      }
    });
    for (const dy of [-6, 8]) block(116 + side * 78, 149 + dy + bob, 24, 4, fur.k);
  }
  // Swatches double as large touch targets for the selective color lens.
  block(0, 208, N, 48, '#fff');
  block(0, 208, N, 4, '#6bc6d9');
  for (let i = 0; i < 6; i++) {
    const x = 10 + i * 40;
    block(x, 220, 36, 28, colors[i]);
    block(x, 244, 36, 4, '#16235433');
    block(x + 4, 224, 8, 4, '#ffffff99');
  }
  ctx.restore();
}

function prop(c, { index, x, y }) {
  c.save();
  c.translate(x, y);
  const ink = '#24192d';
  if (index === 0) {
    shape(c, 'M-53 -6Q-34 2 -20 -9Q-9 -16 0 -6Q9 -16 20 -9Q34 2 53 -6Q48 14 31 9Q21 20 0 9Q-21 20 -31 9Q-48 14 -53 -6', ink);
  } else if (index === 1) {
    shape(c, 'M-64 -14H64V-7H58Q56 20 32 18Q10 20 6 -5H-6Q-10 20 -32 18Q-56 20 -58 -7H-64Z', ink);
    shape(c, 'M-47 6L-34 -8M-37 7L-24 -7M19 6L32 -8M29 7L42 -7', null, '#85ecff', 4);
  } else if (index === 2) {
    oval(c, 0, 0, 26, 18, '#db4777');
    oval(c, 0, -2, 24, 16, '#ff99ba');
    for (const dx of [-9, 9]) oval(c, dx, -1, 4, 8, '#9d254a');
  } else if (index === 3) {
    for (const dx of [-34, 34]) stamp(c, 0, dx, 0, '#ff175c', 6);
  } else if (index === 4) {
    shape(c, 'M-38 17L-50 -22L-21 -3L0 -33L21 -3L50 -22L38 17Z', '#ffdd39', '#af6017', 3);
    for (const dx of [-27, 0, 27]) oval(c, dx, 6, 5, 6, dx ? '#19bae7' : '#ee2856');
  } else if (index === 5) {
    catEars(c, -138);
    shape(c, 'M-7 -3H7L0 5Z', '#ff759d');
    shape(c, 'M-33 -6L-76 -15M-33 0H-77M-33 6L-76 16M33 -6L76 -15M33 0H77M33 6L76 16', null, ink, 3);
  }
  c.restore();
}

function catEars(c, top) {
  c.save();
  c.translate(0, top);
  for (let i = 0; i < 2; i++) {
    shape(c, 'M-100 76Q-110 -12 -92 0L-28 47Z', '#34253e', 'white', 4);
    shape(c, 'M-89 56L-92 16L-52 44Z', '#ff97be');
    c.scale(-1, 1);
  }
  c.restore();
}

function frame(c, mode) {
  if (mode === 0) {
    shape(c, 'M37 79C-12 39 73 4 128 4S268 39 219 79Z', '#ef2035', '#99112a', 3);
    oval(c, 128, 43, 30, 27, 'white');
    shape(c, 'M110 55L115 29L128 44L141 29L146 55', null, '#ef2035', 7);
    oval(c, 128, 79, 94, 13, '#b81426');
    oval(c, 128, 75, 92, 11, '#ff3845');
    prop(c, { index: 0, x: 128, y: 160 });
  } else if (mode === 1) {
    for (const x of [25, 231]) for (const y of [25, 95, 161, 231]) {
      c.save();
      c.translate(x, y);
      for (let i = 0; i < 12; i++) {
        c.rotate(Math.PI / 6);
        oval(c, 0, 16, 5, 10, i % 2 ? '#ffd629' : '#ffad13');
      }
      oval(c, 0, 0, 12, 12, '#743812');
      c.restore();
    }
  } else if (mode === 2) {
    c.strokeStyle = '#fffdf5'; c.lineWidth = 22; c.strokeRect(0, 0, N, N);
    c.fillStyle = '#fffdf5'; c.fillRect(0, 220, N, 36);
    c.font = 'bold 16px monospace'; c.fillStyle = '#343240'; c.fillText('DSi CAMERA', 17, 243);
    colors.slice(0, 6).forEach((v, i) => { c.fillStyle = v; c.fillRect(184 + i * 9, 232, 9, 11); });
  } else if (mode === 4) {
    c.strokeStyle = '#334361'; c.lineWidth = 10; c.strokeRect(0, 0, N, N);
    c.fillStyle = '#fffef5'; c.fillRect(5, 5, 246, 24); c.fillRect(5, 215, 246, 36);
    c.fillStyle = '#2685de'; c.fillRect(5, 5, 108, 24);
    c.font = 'bold 15px monospace'; c.fillStyle = 'white'; c.fillText('PictoChat', 16, 22);
    for (let y = 226; y < 251; y += 12) { c.fillStyle = '#9ac5ef'; c.fillRect(5, y, 246, 1); }
    stamp(c, 5, 220, 233, '#223449');
  } else if (mode === 3) {
    c.save();
    c.translate(128, 0);
    catEars(c, 9);
    c.restore();
  } else {
    c.strokeStyle = '#ff67ae';
    c.lineWidth = 16; c.strokeRect(0, 0, N, N);
    for (let i = 0; i < 20; i++) {
      const v = 15 + (i % 5) * 45;
      const x = [v, 240, N - v, 16][Math.floor(i / 5)];
      const y = [16, v, 240, N - v][Math.floor(i / 5)];
      stamp(c, 0, x, y, '#fff', 5);
      stamp(c, 0, x, y, '#f92677', 4);
    }
  }
}

function hue(r, g, b) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  return (360 + 60 * (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d)) % 360;
}

const gameboy = [[16, 45, 34], [48, 98, 48], [139, 172, 15], [190, 215, 52]];
const pop = [[36, 17, 91], [242, 29, 114], [0, 224, 227], [255, 232, 60]];
function recolor(data, mode, chosen) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], l = .299 * r + .587 * g + .114 * b;
    if (mode === -1) {
      const d = Math.abs(hue(r, g, b) - chosen);
      if (chosen === null || Math.min(d, 360 - d) > 22) data[i] = data[i + 1] = data[i + 2] = l;
    } else if (mode === 0) {
      data[i] = 255 - r; data[i + 1] = 255 - g; data[i + 2] = 255 - b;
    } else if (mode === 1) {
      data[i] = l * 1.24; data[i + 1] = l * 1.05; data[i + 2] = l * .78;
    } else if (mode < 4) {
      data.set((mode === 2 ? gameboy : pop)[l >> 6], i);
    } else if (mode === 4) {
      data[i] = Math.abs(g - r) * 3; data[i + 1] = Math.abs(b - g) * 3; data[i + 2] = Math.abs(r - b) * 4;
    } else {
      data[i] = b; data[i + 1] = r; data[i + 2] = g;
    }
  }
}

// Store inverse displacements so the same warp follows successive live frames.
function warp(field, cx, cy, radius, dx, dy, zoom = 0, tilt = 0) {
  for (let y = Math.max(0, cy - radius); y <= Math.min(255, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(255, cx + radius); x++) {
      const u = x - cx, v = y - cy, f = 1 - (u * u + v * v) / (radius * radius);
      if (f <= 0) continue;
      const i = (y * N + x) * 2;
      field[i] -= (dx + u * zoom) * f * f;
      field[i + 1] -= (dy + v * zoom + u * tilt) * f * f;
    }
  }
}
function expression(field, mode) {
  field.fill(0);
  for (const sign of [-1, 1]) {
    const x = 128 + sign * 32;
    // Lift or lower the mouth corners and angle each eyebrow independently.
    warp(field, x, 171, 43, sign * 6, [-18, 8, 17][mode]);
    warp(field, x, 108, 38, 0, [4, 3, -3][mode], 0, sign * [0, -.85, .7][mode]);
  }
}
const bound = n => Math.min(255, Math.max(0, Math.round(n)));
function remap(source, dest, field) {
  const input = new Uint32Array(source.data.buffer), output = new Uint32Array(dest.data.buffer);
  for (let i = 0; i < output.length; i++) {
    const x = bound((i & 255) + field[i * 2]), y = bound((i >> 8) + field[i * 2 + 1]);
    output[i] = input[y * N + x];
  }
}
function kaleido(c, src, folds, rotation) {
  const angle = Math.PI / folds;
  c.save();
  c.translate(128, 128);
  for (let i = 0; i < folds * 2; i++) {
    c.save();
    c.rotate((i + i % 2) * angle);
    if (i % 2) c.scale(1, -1);
    c.beginPath();
    c.moveTo(-1, -1); c.lineTo(200, -1); c.lineTo(200, 200 * Math.tan(angle) + 1);
    c.clip();
    c.rotate(rotation);
    c.drawImage(src, -184, -184, 368, 368);
    c.restore();
  }
  c.restore();
}

const icons = {
  펜: '<path fill="#ed3644" d="M3 21l2-7L17 2l5 5-12 12z"/><path fill="#ffe2aa" d="M3 21l2-7 5 5z"/><path d="M14 5l5 5"/>',
  지우개: '<path fill="#fff" d="M2 14L13 3l9 8-10 10H9z"/><path fill="#54aafa" d="M7 9l6-6 9 8-6 6z"/>',
  스탬프: '<path fill="#f4344b" d="M12 21L3 12C-2 5 7 0 12 7C17 0 26 5 21 12Z"/>',
  '좌우 대칭': '<path d="M2 3h20v18H2zM12 3v18"/><path fill="#aaa" d="M3 20l8-13v13zM21 20L13 7v13z"/>',
  '삼각 거울': '<path d="M12 2L1 21h22zM6 12h12l-6 9z"/>',
  '4분할': '<path d="M3 3h18v18H3zM12 3v18M3 12h18"/>',
  웃음: '<path d="M5 11l3-4 3 4m2 0 3-4 3 4M7 14q5 8 10 0"/>',
  화남: '<path d="M5 6l5 4-5 2m14-6-5 4 5 2M7 18q5-7 10 0"/>',
  슬픔: '<path d="M5 11l5-5m4 0 5 5M7 18q5-6 10 0"/>',
};
const options = {
  mirror: ['좌우 대칭', '삼각 거울', '4분할'],
  emoter: ['웃음', '화남', '슬픔'],
};

function faceCorners(c, x, y, w, h) {
  c.beginPath();
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
    const a = x + dx * w / 2, b = y + dy * h / 2;
    c.moveTo(a - dx * 18, b);
    c.lineTo(a, b);
    c.lineTo(a, b - dy * 18);
  }
  c.strokeStyle = '#124c36';
  c.lineWidth = 5;
  c.stroke();
  c.strokeStyle = '#66ff65';
  c.lineWidth = 3;
  c.stroke();
}

function strip(c, text) {
  c.fillStyle = '#d91178';
  c.fillRect(0, 0, N, 24);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.font = 'bold 13px sans-serif';
  c.fillText(text, 128, 17);
}

// Sample the same two rectangles as the viewfinder, before painting guides.
function similarity(c) {
  function features(x) {
    const pixels = c.getImageData(x, 64, 96, 144).data;
    const hist = new Float64Array(32), rgb = [0, 0, 0];
    const grid = new Float64Array(12 * 18);
    for (let i = 0; i < pixels.length; i += 4) {
      const y = .299 * pixels[i] + .587 * pixels[i + 1] + .114 * pixels[i + 2];
      hist[Math.floor(y / 8)]++;
      for (let k = 0; k < 3; k++) rgb[k] += pixels[i + k] / (96 * 144);
      grid[Math.floor(i / (96 * 32)) * 12 + Math.floor(i / 32) % 12] += y / 64;
    }
    return { hist, rgb, grid };
  }
  function correlation(a, b) {
    const mean = v => v.reduce((sum, x) => sum + x, 0) / v.length;
    const ma = mean(a), mb = mean(b);
    let dot = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i] - ma, y = b[i] - mb;
      dot += x * y;
      aa += x * x;
      bb += y * y;
    }
    if (aa * bb < 1e-10) return aa + bb < 1e-10 && Math.abs(ma - mb) < 1 ? 1 : 0;
    return Math.max(0, dot / Math.sqrt(aa * bb));
  }
  const a = features(16), b = features(144);
  const mirrored = b.grid.map((_, i) => b.grid[i + 11 - 2 * (i % 12)]);
  const structure = Math.max(correlation(a.grid, mirrored), correlation(a.grid, b.grid));
  const tone = Math.max(0, 1 - Math.hypot(...a.rgb.map((v, i) => v - b.rgb[i])) / 220);
  return Math.round(30 * correlation(a.hist, b.hist) + 30 * tone + 40 * structure);
}

function resultBanner(c) {
  const score = similarity(c);
  const rank = score >= 92 ? '도플갱어!' : score >= 80 ? '쌍둥이' : score >= 66 ? '친형제·자매' :
    score >= 52 ? '사촌' : score >= 38 ? '닮은 친구' : score >= 22 ? '아는 사이' : '완전 남남';
  strip(c, '닮은꼴');
  c.fillStyle = '#d91178';
  c.fillRect(0, 24, N, 34);
  c.fillStyle = '#fff';
  c.fillRect(3, 24, 180, 31);
  c.font = 'bold 20px sans-serif';
  c.fillText(score + '%', 219, 47);
  c.fillStyle = '#661043';
  c.font = 'bold 15px sans-serif';
  c.fillText('닮은꼴: ' + rank, 93, 45);
}

// Precompute the oval and exposure difference once for each pair.
function blendPair(a, b) {
  const pixels = canvas => canvas.getContext('2d').getImageData(0, 0, N, N).data;
  const left = pixels(a), right = pixels(b), mask = new Float32Array(N * N);
  const luma = (v, i) => .299 * v[i] + .587 * v[i + 1] + .114 * v[i + 2];
  let delta = 0, total = 0;
  for (let j = 0; j < mask.length; j++) {
    const r = Math.hypot((j % N - 128) / 90, (Math.floor(j / N) - 128) / 114);
    const w = Math.max(0, Math.min(1, (1.15 - r) / .5));
    mask[j] = w * w * (3 - 2 * w);
    delta += mask[j] * (luma(left, j * 4) - luma(right, j * 4));
    total += mask[j];
  }
  const exposure = Math.max(-45, Math.min(45, delta / total));
  return (out, ratio) => {
    const background = ratio + .85 * ratio * (1 - ratio);
    for (let j = 0; j < mask.length; j++) {
      const weight = background + (ratio - background) * mask[j];
      const correction = exposure * mask[j] * ratio * (1 - ratio) * (1 - 2 * ratio);
      const i = j * 4;
      for (let k = i; k < i + 3; k++) out[k] = right[k] + weight * (left[k] - right[k]) + correction;
      out[i + 3] = 255;
    }
  };
}

const albumKey = 'aero.dsiAlbum';
function readAlbum() {
  try {
    const items = JSON.parse(localStorage.getItem(albumKey) || '[]');
    const valid = url => /^data:image\/(jpeg|png|webp);base64,/.test(url);
    return items.filter(p => p && valid(p.dataUrl) && valid(p.thumbUrl) && lensOrder.includes(p.lens)).slice(0, 18);
  } catch { return []; }
}

function download(photo) {
  const d = new Date(photo.createdAt);
  const two = n => String(n).padStart(2, '0');
  const date = d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate());
  const time = two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
  const a = document.createElement('a');
  a.href = photo.dataUrl;
  a.download = 'DSi_Camera_' + date + '_' + time + (photo.dataUrl.startsWith('data:image/png') ? '.png' : '.jpg');
  document.body.append(a);
  a.click();
  a.remove();
}

let activeStreamOwner;

export function createDsiCamera({ root, mode = 'pictochat', toast, onAttach, onSendNow, onSave, onOpen, onClose }) {
  const modal = root;
  const standalone = mode === 'standalone';
  const spec = standalone ? 'DSi 카메라 · 저장용' : '1:1 정방형 · 256px';
  if (root) {
    root.dataset.mode = mode;
    const template = document.getElementById('dsiCameraTemplate');
    if (template && !root.querySelector('[data-dsi="Canvas"]')) root.replaceChildren(template.content.cloneNode(true));
  }
  const el = key => root?.querySelector('[data-dsi="' + key + '"]') || root?.querySelector('#dsiCam' + key);
  const bind = (key, action) => el(key)?.addEventListener('click', action);
  const canvas = el('Canvas'), video = el('Video') || document.createElement('video');
  const bar = el('Subbar'), popup = el('Popup'), hint = el('Hint');
  const preview = el('TopPreview'), guide = el('GuideBox');
  const top = preview?.getContext('2d');
  const tabs = el('Lenses');
  const ctx = canvas?.getContext('2d');
  if (!modal || !ctx) return { open() {}, openWithImage() {}, close() {}, isOpen: false };
  canvas.width = canvas.height = N;
  canvas.style.touchAction = 'none';
  video.muted = video.playsInline = true;
  const raw = surface(), ink = surface(), output = ctx.createImageData(N, N);
  let demoBuddy;
  const distortion = new Float32Array(N * N * 2), face = new Float32Array(distortion.length);
  let session = 0, raf = 0, last = 0, active = false, fullscreen = false;
  let stream, mediaEvents, still, frozen, result, facingMode = 'user';
  let screen, lens, variant, chosen, accessory, drag, tool, pen, size, mark;

  let mergeStep, mergeA, mergeB, blend, ratio, morphing, phase, firstFace;
  let mirrorAngle, pendingInput = 0;
  const isPair = () => lens === 'merge' || lens === 'resemblance';
  const blending = () => lens === 'merge' && mergeStep === 2;

  function resetFaces() {
    pendingInput++;
    mergeStep = 0;
    mergeA = mergeB = blend = firstFace = null;
    morphing = false;
    ratio = .5;
  }
  function setRatio(value) {
    ratio = Math.max(0, Math.min(1, value));
    const a = Math.round(100 * ratio);
    for (const [key, pct] of [['MergePctA', a], ['MergePctB', 100 - a]]) {
      const node = el(key);
      if (node && node.textContent !== pct + '%') node.textContent = pct + '%';
    }
  }
  function adjust(step) {
    if (!blending()) return;
    morphing = false;
    setRatio((Math.round(ratio * 10) + step) / 10);
    controls();
    render();
  }
  bind('MergeLeft', () => adjust(1));
  bind('MergeRight', () => adjust(-1));

  function drawHalf(c, image, x) {
    c.drawImage(image, 64, 0, 128, N, x, 0, 128, N);
  }
  function drawPair(t, guides) {
    if (blending()) {
      if (morphing) setRatio((1 + Math.sin(t / 850 + phase)) / 2);
      blend(output.data, ratio);
      ctx.putImageData(output, 0, 0);
      return;
    }
    if (lens === 'merge') {
      ctx.drawImage(raw.canvas, 0, 0);
      if (!guides) return;
      faceCorners(ctx, 128, 136, 146, 144);
      ctx.save();
      ctx.translate(0, fullscreen ? 0 : 38);
      strip(ctx, (mergeStep + 1) + '번째 얼굴을 찍어 주세요');
      ctx.restore();
      if (mergeA) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.fillRect(5, 145, 54, 69);
        ctx.drawImage(mergeA, 7, 147, 50, 50);
        ctx.fillStyle = '#1c4255';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('사진 1', 32, 210);
      }
    } else {
      if (variant) {
        drawHalf(ctx, firstFace || raw.canvas, 0);
        if (firstFace) drawHalf(ctx, raw.canvas, 128);
        else {
          ctx.fillStyle = '#364053';
          ctx.fillRect(128, 0, 128, N);
        }
      } else if (!still && !stream) {
        drawHalf(ctx, raw.canvas, 0);
        ctx.save();
        ctx.translate(N, 0);
        ctx.scale(-1, 1);
        ctx.filter = 'hue-rotate(135deg)';
        drawHalf(ctx, raw.canvas, 0);
        ctx.restore();
      } else ctx.drawImage(raw.canvas, 0, 0);
      if (!guides) return;
      faceCorners(ctx, 64, 136, 96, 144);
      faceCorners(ctx, 192, 136, 96, 144);
      ctx.translate(0, fullscreen ? 0 : 38);
      strip(ctx, '촬영 버튼을 눌러 결과를 확인하세요!');
    }
  }
  function takeFace(image) {
    const copy = surface();
    crop(copy, image);
    if (lens === 'merge') {
      if (!mergeA) {
        mergeA = copy.canvas;
        mergeStep = 1;
      } else {
        mergeB = copy.canvas;
        blend = blendPair(mergeA, mergeB);
        mergeStep = 2;
        setRatio(.5);
        for (const [key, photo] of [['MergeThumbA', mergeA], ['MergeThumbB', mergeB]]) {
          const thumb = el(key);
          if (thumb instanceof HTMLCanvasElement) crop(thumb.getContext('2d'), photo);
          else if (thumb) thumb.src = photo.toDataURL();
        }
      }
    } else if (!firstFace) firstFace = copy.canvas;
    else {
      raw.drawImage(copy.canvas, 0, 0);
      return false;
    }
    show('shoot');
    return true;
  }

  function stop() {
    if (activeStreamOwner === close) activeStreamOwner = null;
    pendingInput++;
    session++;
    cancelAnimationFrame(raf);
    mediaEvents?.abort();
    mediaEvents = null;
    stream?.getTracks().forEach(track => track.stop());
    stream = video.srcObject = null;
    drag = null;
  }
  function close() {
    const wasOpen = active;
    stop();
    active = false;
    resetFaces();
    items = [];
    window.removeEventListener('keydown', handleKey, true);
    window.removeEventListener('pagehide', close);
    modal.hidden = true;
    still = frozen = result = null;
    el('ReviewImg')?.removeAttribute('src');
    for (const c of [ink, raw, ctx, top]) c?.clearRect(0, 0, N, N);
    hidePopup();
    if (wasOpen) onClose?.();
  }
  function hidePopup() {
    if (popup) popup.hidden = true;
  }
  function setFullscreen(value) {
    hidePopup();
    fullscreen = value;
    modal.dataset.fullscreen = fullscreen ? '1' : '0';
    el('FullBtn')?.setAttribute('aria-pressed', String(fullscreen));
  }
  function show(next) {
    screen = modal.dataset.screen = next;
    if (next === 'select') resetFaces();
    const album = next === 'album';
    for (const [key, visible] of Object.entries({
      SelectUI: next === 'select', ShootBar: next === 'shoot', AlbumUI: album,
      SavePhoto: standalone, Attach: !standalone, SendNow: !standalone,
    })) {
      const node = el(key);
      if (node) node.hidden = !visible;
    }
    drag = null;
    setFullscreen(false);
    const shooting = screen === 'shoot', reviewing = screen === 'review';
    const mirrorTop = shooting && preview && previewLenses.includes(lens);
    if (preview) preview.hidden = !mirrorTop;
    if (guide) {
      guide.hidden = !!mirrorTop || reviewing || (album && items.length > 0);
      guide.style.whiteSpace = 'pre-line';
      guide.textContent = album ? '아직 저장된 사진이 없습니다.' :
        shooting ? lenses[lens][1] : selectGuide;
    }
    for (const key of ['Review', 'ReviewBar']) {
      const node = el(key);
      if (node) node.hidden = !reviewing;
    }
    if (hint) hint.hidden = reviewing || album || (shooting && isPair()) || !!(still || stream);
    controls();
    cancelAnimationFrame(raf);
    if (!reviewing && !album) {
      render();
      if (!still || lens === 'mirror' || lens === 'merge') raf = requestAnimationFrame(loop);
    }
  }

  function render(t = performance.now()) {
    if (!active || (screen !== 'shoot' && screen !== 'select')) return;
    if (blending()) {
      drawPair(t, false);
      return;
    }
    if (still) crop(raw, still);
    else if (stream && video.readyState >= 2 && video.videoWidth) crop(raw, video, facingMode === 'user');
    else if (mergeA || firstFace) {
      demoBuddy ??= surface();
      drawDemoFrame(demoBuddy, N, t);
      raw.save();
      raw.translate(N, 0);
      raw.scale(-1, 1);
      raw.filter = 'hue-rotate(135deg)';
      raw.drawImage(demoBuddy.canvas, 0, 0);
      raw.restore();
    } else drawDemoFrame(raw, N, t);
    const src = raw.canvas;
    ctx.save();
    if (isPair()) drawPair(t, screen === 'shoot');
    else if (lens === 'distort' || lens === 'emoter') {
      remap(raw.getImageData(0, 0, N, N), output, lens === 'distort' ? distortion : face);
      ctx.putImageData(output, 0, 0);
    } else if (lens === 'color' || lens === 'colorswap') {
      const img = raw.getImageData(0, 0, N, N);
      recolor(img.data, lens === 'color' ? -1 : variant, chosen);
      ctx.putImageData(img, 0, 0);
    } else if (lens === 'mirror' && variant === 1) {
      kaleido(ctx, src, 3, mirrorAngle ?? t / 6500);
    } else {
      ctx.drawImage(src, 0, 0);
      if (lens === 'mirror') {
        ctx.setTransform(-1, 0, 0, 1, N, 0);
        ctx.drawImage(src, 0, 0, 128, N, 0, 0, 128, N);
        if (variant === 2) {
          ctx.setTransform(1, 0, 0, -1, 0, N);
          ctx.drawImage(canvas, 0, 0, N, 128, 0, 0, N, 128);
        }
      }
      if (lens === 'frame') frame(ctx, variant);
      if (lens === 'mischief') prop(ctx, accessory);
      if (lens === 'graffiti') ctx.drawImage(ink.canvas, 0, 0);
    }
    ctx.restore();
    if (preview && !preview.hidden) top?.drawImage(canvas, 0, 0, N, N);
  }
  function loop(t) {
    if (!active || (screen !== 'shoot' && screen !== 'select')) return;
    if (modal.hidden) return close();
    if (t - last >= 32) { render(t); last = t; }
    raf = requestAnimationFrame(loop);
  }

  function button(parent, label, action, selected) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = parent === bar ? 'dsi-sub-btn' : 'dsi-btn';
    b.title = label;
    b.setAttribute('aria-label', label);
    if (icons[label]) {
      const faceIcon = options.emoter.includes(label) ? '<circle cx="12" cy="12" r="11" fill="#fff"/>' : '';
      b.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#262630" stroke-width="1.7" stroke-linejoin="round">' + faceIcon + icons[label] + '</svg>';
    } else b.textContent = label;
    if (selected !== undefined) {
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', String(selected));
    }
    b.onclick = action;
    parent.append(b);
    return b;
  }
  function palette() {
    if (!popup) return;
    if (!popup.hidden) return hidePopup();
    popup.replaceChildren();
    popup.hidden = false;
    popup.style.border = '3px solid #303440';
    popup.style.backgroundColor = '#eef0f3';
    popup.style.padding = '6px';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;gap:4px;grid-template-columns:repeat(' + (tool === '펜' ? 4 : 3) + ',1fr)';
    popup.append(grid);
    if (tool === '펜') {
      colors.forEach((color, i) => {
        const b = button(grid, names[i], () => {
          pen = i;
          for (const swatch of grid.querySelectorAll('.dsi-swatch')) {
            swatch.classList.toggle('on', swatch === b);
            swatch.setAttribute('aria-pressed', String(swatch === b));
          }
        }, pen === i);
        b.classList.add('dsi-swatch');
        b.style.background = color;
        b.style.minHeight = '28px';
        b.textContent = '';
      });
      for (const width of [3, 8]) {
        const b = button(grid, width === 3 ? '가는 펜' : '굵은 펜', () => {
          size = width;
          hidePopup();
        }, size === width);
        b.style.gridColumn = 'span 2';
      }
    } else {
      stamps.forEach((label, i) => {
        const b = button(grid, label, () => { mark = i; hidePopup(); }, mark === i);
        const icon = surface(24);
        stamp(icon, i, 10, 10, '#da2949', 3);
        b.classList.add('dsi-stamp');
        b.replaceChildren(icon.canvas);
      });
    }
    button(popup, '닫기', hidePopup).style.width = '100%';
  }
  function setProp() {
    accessory = { index: [0, 1, 5, 2, 3, 4][variant], x: 128, y: [160, 126, 150, 151, 126, 46][variant] };
  }
  const importFile = () => el('FileInput')?.click();
  let items = [], selected = 0;
  function selectPhoto(index) {
    selected = index;
    const photo = items[index], img = el('ReviewImg');
    el('Review').hidden = !photo;
    if (photo) {
      img.src = photo.dataUrl;
      el('ReviewMeta').textContent = new Date(photo.createdAt).toLocaleDateString('ko-KR') + ' · ' + lenses[photo.lens][0];
    } else {
      img.removeAttribute('src');
      el('ReviewMeta').textContent = '';
    }
    Array.from(el('AlbumStrip').children).forEach((b, i) => {
      b.classList.toggle('on', i === index);
      b.setAttribute('aria-pressed', String(i === index));
    });
    for (const key of ['AlbumEdit', 'AlbumDownload', 'AlbumDelete']) el(key).disabled = !photo;
  }
  function openAlbum(index = 0) {
    if (!standalone) return importFile();
    stop();
    frozen = result = null;
    items = readAlbum();
    show('album');
    el('TopTitle').textContent = '앨범';
    el('AlbumCount').textContent = items.length + '장';
    el('AlbumEmpty').hidden = !!items.length;
    const list = el('AlbumStrip');
    list.replaceChildren();
    items.forEach((photo, i) => {
      const b = button(list, '사진 ' + (i + 1), () => selectPhoto(i));
      b.className = 'dsi-album-thumb';
      const thumb = new Image();
      thumb.alt = lenses[photo.lens][0];
      thumb.src = photo.thumbUrl;
      b.replaceChildren(thumb);
    });
    selectPhoto(Math.max(0, Math.min(index, items.length - 1)));
  }
  bind('Album', () => openAlbum());
  bind('ReviewAlbum', () => openAlbum());
  bind('AlbumImport', importFile);
  function albumBack() {
    items = [];
    if (still) begin(still, lens, 'select');
    else live(lens, 'select');
  }
  bind('AlbumBack', albumBack);
  bind('AlbumEdit', () => {
    if (items[selected]) openWithImage(items[selected].dataUrl, 'graffiti', 'shoot');
  });
  bind('AlbumDownload', () => { if (items[selected]) download(items[selected]); });
  bind('AlbumDelete', () => {
    const photo = items[selected];
    if (!photo) return;
    try {
      localStorage.setItem(albumKey, JSON.stringify(readAlbum().filter(p => p.id !== photo.id)));
      openAlbum(selected);
    } catch { toast?.('사진을 삭제할 수 없습니다'); }
  });
  bind('SavePhoto', () => {
    if (!standalone || !result) return;
    const createdAt = Date.now();
    const thumb = surface(80);
    crop(thumb, frozen);
    const photo = {
      id: crypto.randomUUID?.() || createdAt + '-' + Math.random(),
      dataUrl: result.dataUrl, thumbUrl: thumb.canvas.toDataURL('image/jpeg', .72), lens, createdAt,
    };
    download(photo);
    const records = [photo, ...readAlbum()].slice(0, 18);
    while (records.length) {
      try {
        localStorage.setItem(albumKey, JSON.stringify(records));
        break;
      } catch { records.pop(); }
    }
    sfx.dsiStamp();
    toast?.(records.length ? '사진을 저장했습니다!' : '다운로드했지만 앨범에 저장할 공간이 없습니다');
    onSave?.(photo);
  });
  function controls() {
    const complete = screen === 'shoot' && blending();
    if (el('MergeUI')) el('MergeUI').hidden = !complete;
    el('ShutterLabel')?.replaceChildren(complete ? '완성' : '찍기');
    if (el('Flip')) el('Flip').disabled = complete;
    if (!bar) return;
    bar.replaceChildren();
    bar.hidden = screen !== 'shoot' || lens === 'normal';
    if (bar.hidden) return;
    function option(label, action, selected) {
      button(bar, label, () => {
        hidePopup();
        action();
        controls();
        render();
      }, selected);
    }
    if (lens === 'merge') {
      if (blending()) option('모핑', () => {
        phase = Math.asin(2 * ratio - 1) - performance.now() / 850;
        morphing = !morphing;
      }, morphing);
      if (mergeStep) option('다시 찍기', resetFaces);
      if (!blending()) button(bar, '앨범에서 선택', importFile);
    } else if (lens === 'resemblance') {
      ['2명 동시에', '1명씩 찍기'].forEach((label, i) => option(label, () => {
        variant = i;
        resetFaces();
      }, variant === i));
      if (variant) {
        button(bar, firstFace ? '앨범 2' : '앨범 1', importFile);
        if (firstFace) option('다시 찍기', resetFaces);
      } else button(bar, '앨범에서 선택', importFile);
    } else if (options[lens]) {
      options[lens].forEach((label, i) => option(label, () => {
        variant = i;
        if (lens === 'emoter') expression(face, variant);
      }, variant === i));
    } else if (lens === 'graffiti') {
      for (const label of ['펜', '지우개', '스탬프']) {
        button(bar, label, () => {
          if (tool === label && label !== '지우개') return palette();
          hidePopup();
          tool = label;
          controls();
        }, tool === label);
      }
      option('지우기', () => ink.clearRect(0, 0, N, N));
    } else if (lens === 'frame') {
      option('프레임 바꾸기', () => { variant = (variant + 1) % 6; });
      button(bar, '앨범 사진', importFile);
    } else if (lens === 'mischief') {
      option('효과 바꾸기', () => { variant = (variant + 1) % 6; setProp(); sfx.dsiStamp(); });
    } else {
      option('원래대로', () => { distortion.fill(0); chosen = null; variant = 0; });
    }
    const single = bar.childElementCount === 1;
    bar.style.justifyContent = single ? 'flex-end' : '';
    bar.style.gridTemplateColumns = single ? 'max-content' : 'repeat(' + bar.childElementCount + ',1fr)';
    for (const b of bar.children) b.style.flex = single ? '0 0 auto' : '1 1 0';
  }

  function switchLens(key, next = 'select', initialMode = 0) {
    lens = lensOrder.includes(key) ? key : 'normal';
    resetFaces();
    mirrorAngle = null;
    variant = initialMode;
    chosen = null;
    tool = '펜';
    pen = mark = 0;
    size = 3;
    distortion.fill(0);
    ink.clearRect(0, 0, N, N);
    if (lens === 'emoter') expression(face, variant);
    if (lens === 'mischief') setProp();
    const [name, description] = lenses[lens];
    el('LensName')?.replaceChildren(name);
    el('TopTitle')?.replaceChildren(name);
    el('LensDesc')?.replaceChildren(description);
    canvas.title = name;
    for (const tab of tabs?.querySelectorAll('[data-lens]') ?? []) {
      const selected = tab.dataset.lens === lens;
      tab.classList.toggle('on', selected);
      tab.setAttribute('aria-selected', String(selected));
    }
    show(next);
  }
  function selectLens(key) {
    if (!active || screen !== 'select') return;
    sfx.dsiLens();
    if (lens !== key) switchLens(key);
  }
  function cycle(step) {
    selectLens(lensOrder[(lensOrder.indexOf(lens) + step + lensOrder.length) % lensOrder.length]);
  }
  for (const key of lensOrder) {
    const tab = tabs?.querySelector('[data-lens="' + key + '"]');
    if (!tab) continue;
    tabs.append(tab);
    tab.addEventListener('click', () => selectLens(key));
  }
  function start() {
    if (!active || screen !== 'select') return;
    sfx.pcClick();
    show('shoot');
  }
  function quit() { sfx.pcClose(); close(); }
  function toggleFull() {
    if (screen === 'shoot') {
      setFullscreen(!fullscreen);
      render();
    }
  }
  bind('PrevLens', () => cycle(-1));
  bind('NextLens', () => cycle(1));
  bind('Start', start);
  canvas.addEventListener('click', start);
  bind('FullBtn', toggleFull);
  bind('BackToSelect', () => show('select'));
  bind('Quit', quit);


  function handleKey(e) {
    if (!active || modal.hidden || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const host = root.closest('.window');
    if (host && !host.classList.contains('active')) return;
    let action;
    if (e.key === 'Escape') {
      action = screen === 'album' ? albumBack : screen === 'review' ? retake : screen === 'shoot' ? () => show('select') : quit;
    } else if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    else if (screen === 'select' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      action = () => cycle(e.key === 'ArrowLeft' ? -1 : 1);
    } else if (screen === 'shoot' && e.key.toLowerCase() === 'y') action = toggleFull;
    else if (['select', 'shoot'].includes(screen) && [' ', 'Enter'].includes(e.key) && !e.target.closest?.('button, [role="button"]')) {
      action = screen === 'select' ? start : capture;
    }
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat || e.key.startsWith('Arrow')) action();
  }

  function pointer(e) {
    if (!active || screen !== 'shoot') return;
    const down = e.type === 'pointerdown';
    if (down ? drag || e.button !== 0 : drag?.id !== e.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const x = bound((e.clientX - rect.left) * N / rect.width);
    const y = bound((e.clientY - rect.top) * N / rect.height);
    if (down) {
      hidePopup();
      if (hint) hint.hidden = true;
      drag = { id: e.pointerId, x, y };
      canvas.setPointerCapture(e.pointerId);
    }
    const dx = x - drag.x, dy = y - drag.y;
    if (lens === 'mirror' && variant === 1) {
      mirrorAngle ??= performance.now() / 6500;
      mirrorAngle += Math.atan2(y - 128, x - 128) - Math.atan2(drag.y - 128, drag.x - 128);
    } else if (lens === 'color') chosen = hue(...raw.getImageData(x, y, 1, 1).data);
    else if (lens === 'colorswap' && down) variant = (variant + 1) % 6;
    else if (lens === 'distort') warp(distortion, drag.x, drag.y, 54, dx, dy);
    else if (lens === 'mischief') {
      accessory.x = bound(accessory.x + dx);
      accessory.y = bound(accessory.y + dy);
    } else if (lens === 'graffiti') {
      if (tool === '스탬프') {
        if (down) {
          stamp(ink, mark, x, y, colors[pen]);
          sfx.dsiStamp();
        }
      } else {
        ink.save();
        if (tool === '지우개') ink.globalCompositeOperation = 'destination-out';
        ink.lineWidth = tool === '지우개' ? 18 : size;
        ink.lineCap = 'round';
        ink.strokeStyle = colors[pen];
        if (down) oval(ink, x, y, ink.lineWidth / 2, ink.lineWidth / 2, colors[pen]);
        ink.beginPath();
        ink.moveTo(drag.x, drag.y);
        ink.lineTo(x, y);
        ink.stroke();
        ink.restore();
      }
    }
    drag.x = x;
    drag.y = y;
    render();
  }
  canvas.addEventListener('pointerdown', pointer);
  canvas.addEventListener('pointermove', pointer);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, e => { if (drag?.id === e.pointerId) drag = null; });
  }

  function begin(image, key, next, initialMode = 0) {
    stop();
    const opening = !active;
    active = true;
    window.addEventListener('pagehide', close);
    window.addEventListener('keydown', handleKey, true);
    modal.hidden = false;
    if (opening) onOpen?.();
    if (!modal.contains(document.activeElement)) {
      modal.tabIndex = -1;
      modal.focus({ preventScroll: true });
    }
    still = image;
    result = frozen = null;
    el('ReviewImg')?.removeAttribute('src');
    const side = facingMode === 'user' ? '안쪽' : '바깥쪽';
    el('SideLabel')?.replaceChildren(image ? '사진' : side + ' 카메라');
    el('Spec')?.replaceChildren(spec);
    hint?.replaceChildren('카메라 연결 중…');
    switchLens(key, next, initialMode);
  }
  function demo() {
    stop();
    el('SideLabel')?.replaceChildren('체험 모드');
    el('Spec')?.replaceChildren(spec);
    if (hint) {
      hint.hidden = screen === 'shoot' && isPair();
      hint.replaceChildren();
      if (el('NativeCapture')) button(hint, '카메라 촬영', () => el('NativeCapture')?.click()).style.pointerEvents = 'auto';
      if (el('FileInput')) button(hint, '앨범에서 열기', importFile).style.pointerEvents = 'auto';
    }
    raf = requestAnimationFrame(loop);
  }
  async function live(key, next, initialMode) {
    if (activeStreamOwner !== close) activeStreamOwner?.();
    begin(null, key, next, initialMode);
    activeStreamOwner = close;
    const id = session;
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 640 }, height: { ideal: 640 } }, audio: false,
      });
      if (id !== session) return media.getTracks().forEach(track => track.stop());
      stream = video.srcObject = media;
      mediaEvents = new AbortController();
      media.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (id === session) demo();
      }, { signal: mediaEvents.signal });
      await video.play();
      if (id === session && hint) hint.hidden = true;
    } catch {
      if (id === session) demo();
    }
  }
  function open(key = 'normal') { if (!active) return live(key, 'select'); }
  async function openWithImage(source, key = 'normal', next = 'select', initialMode = 0) {
    const id = ++pendingInput;
    try {
      const image = await square(source, standalone ? 512 : N);
      if (id === pendingInput) begin(image, key, next, initialMode);
    } catch {
      if (id === pendingInput) toast?.('사진을 열 수 없습니다');
    }
  }
  bind('Flip', () => {
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    sfx.dsiLens();
    const a = mergeA, first = firstFace;
    live(lens, 'shoot', variant);
    if (a || first) takeFace(a || first);
  });
  for (const key of ['FileInput', 'NativeCapture']) {
    const input = el(key);
    input?.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file || !active) return;
      if (screen === 'shoot' && (lens === 'merge' || (lens === 'resemblance' && variant))) {
        if (blending()) return;
        const id = ++pendingInput;
        try {
          const image = await square(file, N);
          if (id === pendingInput) capture(image);
        } catch { toast?.('사진을 열 수 없습니다'); }
      } else if (screen === 'album') openWithImage(file, 'normal', 'shoot');
      else openWithImage(file, lens, 'shoot', variant);
    });
  }
  async function capture(imported) {
    if (!active || screen !== 'shoot' || frozen) return;
    sfx.dsiShutter();
    const flash = el('Flash');
    if (flash) {
      flash.classList.remove('fire');
      void flash.offsetWidth;
      flash.classList.add('fire');
    }
    pendingInput++;
    if ((lens === 'merge' && !blending()) || (lens === 'resemblance' && variant)) {
      if (takeFace(imported || raw.canvas)) return;
    }
    if (lens === 'resemblance') {
      ctx.save();
      drawPair(performance.now(), false);
      resultBanner(ctx);
      ctx.restore();
    }
    const snapshot = surface(standalone ? 512 : N);
    if (standalone && lens === 'normal' && still) crop(snapshot, still);
    else if (standalone && lens === 'normal' && stream && video.readyState >= 2 && video.videoWidth) {
      crop(snapshot, video, facingMode === 'user');
    } else crop(snapshot, canvas);
    frozen = snapshot.canvas;
    stop();
    const id = session;
    try {
      let photo;
      if (standalone) {
        const dataUrl = frozen.toDataURL('image/jpeg', .92);
        photo = { dataUrl, bytes: atob(dataUrl.split(',')[1]).length, width: 512, height: 512, mime: 'image/jpeg' };
      } else photo = await compressSquareImage(frozen);
      if (id !== session) return;
      result = photo;
      const img = el('ReviewImg') || el('Review')?.querySelector('img');
      if (img) img.src = photo.dataUrl;
      el('ReviewMeta')?.replaceChildren(photo.width + '×' + photo.height + ' · ' + (photo.bytes / 1024).toFixed(standalone ? 1 : 2) + ' KB');
      show('review');
    } catch {
      if (id === session) {
        toast?.('사진을 저장할 수 없습니다');
        retake();
      }
    }
  }
  function retake() {
    if (still) begin(still, lens, 'shoot', variant);
    else live(lens, 'shoot', variant);
  }
  function finish(callback) {
    if (!result) return;
    const photo = result;
    close();
    callback?.(photo);
  }
  bind('Shutter', () => capture());
  bind('Retake', retake);
  bind('Decorate', () => { if (frozen) begin(frozen, 'graffiti', 'shoot'); });
  bind('Attach', () => finish(onAttach));
  bind('SendNow', () => finish(onSendNow));
  return { open, openWithImage, close, get isOpen() { return active; } };
}
