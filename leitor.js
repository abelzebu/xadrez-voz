'use strict';
// Leitura de prints de tabuleiro digital sem IA, direto no aparelho.
// 1) acha o tabuleiro pelas casas vazias vizinhas (dois trechos de cor lisa do mesmo tamanho lado a lado)
// 2) reduz cada casa a 32x32 e separa a peça do fundo (fundo = mediana da borda da casa)
// 3) compara com as 32 peças aprendidas num print da posição inicial do mesmo app (calibração)

const LT = 32, LM = 4, LI = LT - 2 * LM; // casa reduzida, margem ignorada (coordenadas), miolo comparado
const DESLOC = 2; // tolerância de alinhamento, em pixels da casa reduzida

const corDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const corLum = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const paraB64 = u8 => btoa(String.fromCharCode.apply(null, u8));
const deB64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));

async function imagemParaCanvas(arquivo, maxLado = 1400) {
  const bmp = await createImageBitmap(arquivo);
  const e = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * e);
  cv.height = Math.round(bmp.height * e);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  if (bmp.close) bmp.close();
  return { cv, w: cv.width, h: cv.height, data: ctx.getImageData(0, 0, cv.width, cv.height).data };
}

// Cores das casas e tamanho da casa: votação entre pares de trechos lisos vizinhos de mesmo tamanho
function acharCores(img) {
  const { w, h, data } = img;
  const minLen = Math.min(w, h) / 40;
  const votos = new Map();
  const passo = Math.max(1, Math.round(h / 500));
  for (let y = 0; y < h; y += passo) {
    const base = y * w * 4;
    const runs = [];
    let ini = 0, cor = [data[base], data[base + 1], data[base + 2]];
    for (let x = 1; x <= w; x++) {
      const i = base + x * 4;
      if (x < w && Math.abs(data[i] - cor[0]) + Math.abs(data[i + 1] - cor[1]) + Math.abs(data[i + 2] - cor[2]) < 30) continue;
      if (x - ini >= 3) runs.push({ ini, fim: x, cor });
      if (x < w) { ini = x; cor = [data[i], data[i + 1], data[i + 2]]; }
    }
    for (let k = 0; k + 1 < runs.length; k++) {
      const a = runs[k], b = runs[k + 1];
      if (b.ini - a.fim > 3) continue;
      const la = a.fim - a.ini, lb = b.fim - b.ini;
      if (la < minLen || lb < minLen || Math.abs(la - lb) > 3 + la * 0.08) continue;
      if (corDist(a.cor, b.cor) < 25) continue;
      const [cl, es] = corLum(a.cor) >= corLum(b.cor) ? [a.cor, b.cor] : [b.cor, a.cor];
      const chave = cl.map(v => v >> 4).join() + '/' + es.map(v => v >> 4).join();
      let v = votos.get(chave);
      if (!v) votos.set(chave, v = { n: 0, cl: [0, 0, 0], es: [0, 0, 0], Ls: [] });
      v.n++;
      for (let c = 0; c < 3; c++) { v.cl[c] += cl[c]; v.es[c] += es[c]; }
      v.Ls.push(b.ini - a.ini);
    }
  }
  let melhor = null;
  for (const v of votos.values()) if (!melhor || v.n > melhor.n) melhor = v;
  if (!melhor || melhor.n < 6) return null;
  // Tamanho da casa com fração: a média perto da mediana (arredondar para pixel inteiro desloca a grade 8x)
  melhor.Ls.sort((p, q) => p - q);
  const med = melhor.Ls[melhor.Ls.length >> 1];
  const perto = melhor.Ls.filter(v => Math.abs(v - med) <= 2);
  return {
    clara: melhor.cl.map(s => s / melhor.n), escura: melhor.es.map(s => s / melhor.n),
    L: perto.reduce((s, v) => s + v, 0) / perto.length,
  };
}

// Posição do tabuleiro: janela 8x8 casas com mais pixels da cor das casas
function acharTabuleiro(img, cores) {
  const { w, h, data } = img;
  if (cores.L * 8 > Math.min(w, h) * 1.03) return null;
  const S = Math.min(Math.round(cores.L * 8), w, h);
  const mask = new Uint8Array(w * h);
  const [c1, c2] = [cores.clara, cores.escura];
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.hypot(r - c1[0], g - c1[1], b - c1[2]) < 40 || Math.hypot(r - c2[0], g - c2[1], b - c2[2]) < 40) mask[p] = 1;
  }
  const janela = (cont, n) => {
    let s = 0;
    for (let k = 0; k < S; k++) s += cont[k];
    let best = s, pos = 0;
    for (let k = S; k < n; k++) { s += cont[k] - cont[k - S]; if (s > best) { best = s; pos = k - S + 1; } }
    return pos;
  };
  const colunas = (y0, y1) => { const c = new Float64Array(w); for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) c[x] += mask[y * w + x]; return c; };
  const linhas = (x0, x1) => { const c = new Float64Array(h); for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) c[y] += mask[y * w + x]; return c; };
  let x0 = janela(colunas(0, h), w);
  let y0 = janela(linhas(x0, x0 + S), h);
  x0 = janela(colunas(y0, y0 + S), w);
  y0 = janela(linhas(x0, x0 + S), h);
  return { x0, y0, S };
}

function featuresCasa(d) {
  // Fundo: faixa um pouco para dentro da borda (a borda em si mistura a casa vizinha ou o fundo do app)
  const anel = [[], [], []];
  for (let y = 2; y < LT - 2; y++) for (let x = 2; x < LT - 2; x++) {
    if (x >= 4 && x < LT - 4 && y >= 4 && y < LT - 4) continue;
    const i = (y * LT + x) * 4;
    anel[0].push(d[i]); anel[1].push(d[i + 1]); anel[2].push(d[i + 2]);
  }
  const fundo = anel.map(a => a.sort((p, q) => p - q)[a.length >> 1]);
  const m = new Uint8Array(LT * LT), l = new Uint8Array(LT * LT);
  let soma = 0;
  for (let k = 0; k < LT * LT; k++) {
    const i = k * 4;
    const dd = Math.hypot(d[i] - fundo[0], d[i + 1] - fundo[1], d[i + 2] - fundo[2]);
    m[k] = Math.round(Math.max(0, Math.min(1, (dd - 20) / 25)) * 255);
    l[k] = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    const x = k % LT, y = (k / LT) | 0;
    if (x >= LM && x < LT - LM && y >= LM && y < LT - LM) soma += m[k];
  }
  return { fundo, m, l, fg: soma / (LI * LI * 255) };
}

function lerCasas(img, box) {
  const peq = document.createElement('canvas');
  peq.width = peq.height = LT;
  const ctx = peq.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const L = box.S / 8, grade = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    ctx.clearRect(0, 0, LT, LT);
    ctx.drawImage(img.cv, box.x0 + j * L, box.y0 + i * L, L, L, 0, 0, LT, LT);
    grade.push(featuresCasa(ctx.getImageData(0, 0, LT, LT).data));
  }
  return grade; // índice i*8+j, i = linha da imagem de cima para baixo
}

// Distância entre uma casa lida e uma peça aprendida, aceitando um pequeno desalinhamento
function distancia(q, t) {
  let melhor = Infinity;
  for (let dy = -DESLOC; dy <= DESLOC; dy++) for (let dx = -DESLOC; dx <= DESLOC; dx++) {
    let s = 0;
    for (let y = LM; y < LT - LM; y++) {
      const rq = (y + dy) * LT + dx, rt = y * LT;
      for (let x = LM; x < LT - LM; x++) {
        const mq = q.m[rq + x], mt = t.m[rt + x];
        s += Math.abs(mq - mt) + 2 * Math.abs(mq * q.l[rq + x] - mt * t.l[rt + x]) / 255;
      }
    }
    if (s < melhor) melhor = s;
  }
  return melhor / (LI * LI * 255);
}

const casaDaGrade = (i, j, brancasEmbaixo) => (brancasEmbaixo ? COLUNAS[j] + (8 - i) : COLUNAS[7 - j] + (i + 1));

function lumDaPeca(grade, idx) {
  let a = 0, b = 0;
  for (const n of idx) {
    const c = grade[n];
    for (let y = LM; y < LT - LM; y++) for (let x = LM; x < LT - LM; x++) { const k = y * LT + x; a += c.m[k] * c.l[k]; b += c.m[k]; }
  }
  return b ? a / b : 0;
}

async function calibrarLeitor(arquivo) {
  const img = await imagemParaCanvas(arquivo);
  const cores = acharCores(img);
  const box = cores && acharTabuleiro(img, cores);
  if (!box) throw new Error('Não achei o tabuleiro nesse print. Use um print da tela do jogo com o tabuleiro inteiro aparecendo.');
  const g = lerCasas(img, box);
  const fgLinha = i => g.slice(i * 8, i * 8 + 8).reduce((s, c) => s + c.fg, 0) / 8;
  if (Math.min(...[0, 1, 6, 7].map(fgLinha)) < 0.1 || Math.max(...[2, 3, 4, 5].map(fgLinha)) > 0.06) {
    throw new Error('Esse print não parece estar na posição inicial. Abra uma partida nova, antes do primeiro lance, e tire o print de novo.');
  }
  const linha = i => [0, 1, 2, 3, 4, 5, 6, 7].map(j => i * 8 + j);
  const brancasEmbaixo = lumDaPeca(g, [...linha(6), ...linha(7)]) > lumDaPeca(g, [...linha(0), ...linha(1)]);
  const inicial = casasDe(POS_INICIAL);
  const ex = [];
  for (const i of [0, 1, 6, 7]) for (let j = 0; j < 8; j++) {
    const c = g[i * 8 + j];
    ex.push({ p: inicial[casaDaGrade(i, j, brancasEmbaixo)], m: paraB64(c.m), l: paraB64(c.l) });
  }
  const vazioMax = Math.max(...[2, 3, 4, 5].flatMap(i => linha(i).map(n => g[n].fg)));
  const pecaMin = Math.min(...[0, 1, 6, 7].flatMap(i => linha(i).map(n => g[n].fg)));
  const cal = { v: 1, clara: cores.clara, escura: cores.escura, limiar: (vazioMax + pecaMin) / 2, ex, quando: Date.now() };
  store.set('leitor', cal);
  leitorCache = null;
  return cal;
}

// Brilho médio da parte da casa que é peça (separa brancas de pretas antes de comparar o formato)
function lumCasa(c) {
  let a = 0, b = 0;
  for (let y = LM; y < LT - LM; y++) for (let x = LM; x < LT - LM; x++) { const k = y * LT + x; a += c.m[k] * c.l[k]; b += c.m[k]; }
  return b ? a / b : 0;
}

let leitorCache = null;
function leitorCalibrado() {
  if (leitorCache) return leitorCache;
  const cal = store.get('leitor', null);
  if (!cal || cal.v !== 1) return null;
  const ex = cal.ex.map(e => ({ p: e.p, m: deB64(e.m), l: deB64(e.l) }));
  const media = cor => { const ls = ex.filter(e => e.p[0] === cor).map(lumCasa); return ls.reduce((s, v) => s + v, 0) / ls.length; };
  leitorCache = { ...cal, ex, corLimiar: (media('w') + media('b')) / 2 };
  return leitorCache;
}

async function lerPrintLocal(arquivo) {
  const cal = leitorCalibrado();
  const img = await imagemParaCanvas(arquivo);
  const cores = acharCores(img);
  const box = cores && acharTabuleiro(img, cores);
  if (!box) throw new Error('Não achei o tabuleiro nesse print.');
  const g = lerCasas(img, box);
  const leitura = g.map(c => {
    if (c.fg < cal.limiar) return null;
    const cor = lumCasa(c) >= cal.corLimiar ? 'w' : 'b';
    const porPeca = {};
    for (const e of cal.ex) {
      if (e.p[0] !== cor) continue;
      const x = distancia(c, e);
      if (!(x >= porPeca[e.p])) porPeca[e.p] = x;
    }
    const [[p, d], [, d2]] = Object.entries(porPeca).sort((a, b) => a[1] - b[1]);
    return { p, d, d2 };
  });

  // Orientação: brancas costumam estar mais perto do próprio lado; peão na primeira fileira desempata
  const media = cor => {
    const ls = leitura.map((x, n) => (x && x.p[0] === cor ? n >> 3 : null)).filter(v => v != null);
    return ls.length ? ls.reduce((s, v) => s + v, 0) / ls.length : null;
  };
  const mw = media('w'), mb = media('b');
  let brancasEmbaixo = mw == null || mb == null ? true : mw >= mb;
  // Peão na primeira fileira não existe: só desempata quando a média não deixa claro (uma leitura errada não vira o tabuleiro)
  if (mw == null || mb == null || Math.abs(mw - mb) < 1.5) {
    const peoes = (p, i) => leitura.slice(i * 8, i * 8 + 8).filter(x => x && x.p === p).length;
    const contraEmbaixo = peoes('wP', 0) + peoes('bP', 7), contraEmcima = peoes('wP', 7) + peoes('bP', 0);
    if (contraEmbaixo !== contraEmcima) brancasEmbaixo = contraEmbaixo < contraEmcima;
  }

  const casas = {};
  leitura.forEach((x, n) => { if (x) casas[casaDaGrade(n >> 3, n & 7, brancasEmbaixo)] = x.p; });

  // Vez: a casa de destino do último lance fica destacada com outra cor; quem jogou por último não joga agora
  const coresMovidas = new Set();
  g.forEach((c, n) => {
    if (leitura[n] && Math.min(corDist(c.fundo, cores.clara), corDist(c.fundo, cores.escura)) > 28) coresMovidas.add(leitura[n].p[0]);
  });
  const vez = coresMovidas.size === 1 ? (coresMovidas.has('w') ? 'b' : 'w') : '?';

  // Dúvida: a segunda peça mais parecida ficou quase tão perto quanto a escolhida, ou nenhuma ficou perto
  const duvidas = [];
  leitura.forEach((x, n) => { if (x && (x.d2 < x.d * 1.25 || x.d > 0.35)) duvidas.push(casaDaGrade(n >> 3, n & 7, brancasEmbaixo)); });

  const temaDiferente = corDist(cores.clara, cal.clara) > 40 || corDist(cores.escura, cal.escura) > 40;
  return {
    casas, brancasEmbaixo, vez, duvidas,
    observacao: temaDiferente ? 'As cores desse tabuleiro são diferentes das que o app aprendeu. Se errou muito, ensine de novo com um print da posição inicial neste visual.' : '',
  };
}
