'use strict';
// Revisar jogos de fora do app: PGN colado (partida inteira, usa a mesma análise das partidas daqui)
// e print/foto de uma posição (a IA lê o tabuleiro, você confere no editor, o Stockfish analisa)

// ---------- PGN ----------

function lerPgn(texto) {
  const tags = {};
  let t = String(texto || '').replace(/\r/g, '').replace(/^\uFEFF/, '');
  t = t.replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (_, k, v) => { tags[k] = v; return ''; });
  // Comentários ({[%clk ...]} do chess.com, por exemplo), variantes entre parênteses e números de lance
  t = t.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  for (let antes = ''; antes !== t;) { antes = t; t = t.replace(/\([^()]*\)/g, ' '); }
  t = t.replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ');
  const tokens = t.split(/\s+/).filter(x => x && !/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(x));
  if (!tokens.length) return { erro: 'Não encontrei nenhum lance. Cole o PGN completo da partida.' };

  let fen;
  if (tags.FEN) {
    if (!new Chess().validate_fen(tags.FEN).valid) return { erro: 'A posição inicial (FEN) desse PGN é inválida.' };
    fen = tags.FEN;
  }
  const g = new Chess(fen);
  for (const original of tokens) {
    const tok = original.replace(/[!?]+$/, '').replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O');
    if (!tok || /^e\.?p\.?$/i.test(tok)) continue;
    if (!g.move(tok, { sloppy: true })) {
      const n = g.history().length;
      return { erro: `Não entendi o lance ${Math.floor(n / 2) + 1}${n % 2 ? '…' : '.'} ${original}. Confira se o PGN foi copiado inteiro.` };
    }
  }
  if (!g.history().length) return { erro: 'Não encontrei nenhum lance. Cole o PGN completo da partida.' };
  return { sans: g.history(), fen, tags };
}

const nomeTag = v => (v && v !== '?' ? v : '');
// Bytes de imagem ou outro arquivo lido como texto (o seletor do Android deixa escolher qualquer arquivo)
const pareceBinario = t => /[\u0000-\u0008\u000E-\u001F\uFFFD]/.test(String(t).slice(0, 4000));
const ehImagem = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name);

function erroPgn(msg, imagem = null) {
  const box = $('#pgnErro');
  box.replaceChildren(document.createTextNode(msg));
  if (imagem) {
    const b = document.createElement('button');
    b.className = 'botao-principal';
    b.style.cssText = 'width:100%;margin-top:10px;padding:12px;font-size:1rem';
    b.textContent = 'Analisar a posição desse print';
    b.addEventListener('click', () => { abrirPosicao(); lerImagem(imagem); });
    box.appendChild(b);
  }
  box.hidden = false;
}

function abrirPgn() {
  mostrarTela('pgn');
  let salvo = store.get('pgnTexto', '');
  if (pareceBinario(salvo)) { salvo = ''; store.del('pgnTexto'); }
  $('#pgnTexto').value = salvo;
  $('#pgnErro').hidden = true;
  desenharCorPgn();
}

function desenharCorPgn() {
  const cor = config.pgnCor || 'w';
  document.querySelectorAll('#pgnCor button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cor === cor)));
}

function analisarPgn() {
  const texto = $('#pgnTexto').value;
  if (pareceBinario(texto)) {
    $('#pgnTexto').value = ''; store.del('pgnTexto');
    erroPgn('Isso não é um PGN. O PGN é um texto com os lances, tipo "1. e4 e5 2. Cf3…". Copie pelo botão de compartilhar da partida no app e cole aqui.');
    return;
  }
  store.set('pgnTexto', texto);
  const r = lerPgn(texto);
  if (r.erro) { erroPgn(r.erro); return; }
  $('#pgnErro').hidden = true;
  const cor = config.pgnCor || 'w';
  const brancas = nomeTag(r.tags.White), pretas = nomeTag(r.tags.Black);
  const nomeOutro = (cor === 'w' ? pretas : brancas) || 'Adversário';
  const res = r.tags.Result && r.tags.Result !== '*' ? ' · ' + r.tags.Result.replace('1/2-1/2', '½-½') : '';
  abrirAnalise({
    sans: r.sans, fen: r.fen, cor, importada: true, nomeOutro,
    info: `${brancas || 'Brancas'} × ${pretas || 'Pretas'}${res}`,
  });
}

$('#abrirPgn').addEventListener('click', abrirPgn);
$('#pgnVoltar').addEventListener('click', irParaInicio);
$('#pgnAnalisar').addEventListener('click', analisarPgn);
$('#pgnCor').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  config.pgnCor = b.dataset.cor; salvarConfig(); desenharCorPgn();
});
$('#pgnArquivoBotao').addEventListener('click', () => $('#pgnArquivo').click());
$('#pgnArquivo').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (ehImagem(f)) {
    erroPgn('Esse arquivo é uma imagem. A partida inteira precisa do PGN (o texto com os lances). Um print serve para analisar a posição que aparece nele:', f);
    return;
  }
  const texto = await f.text();
  if (pareceBinario(texto)) { erroPgn('Esse arquivo não é um PGN. Escolha um arquivo .pgn ou cole o texto da partida.'); return; }
  $('#pgnTexto').value = texto;
  analisarPgn();
});

// ---------- Posição: editor ----------

const POS_INICIAL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const posicao = {
  casas: {}, vez: 'w', virar: false, ferramenta: 'mao', origem: null,
  id: 0, linhas: [], sel: 0, prof: 0, fenAnalisada: null, calculando: false, lendo: false, duvidas: [],
  historico: [], ep: '-', ultimo: null,
};

function casasDe(placement) {
  const casas = {};
  placement.split('/').forEach((linha, i) => {
    let f = 0;
    for (const ch of linha) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      if (f < 8) casas[COLUNAS[f] + (8 - i)] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase();
      f++;
    }
  });
  return casas;
}

function placementDe(casas) {
  const linhas = [];
  for (let r = 8; r >= 1; r--) {
    let s = '', vazio = 0;
    for (const f of COLUNAS) {
      const p = casas[f + r];
      if (!p) { vazio++; continue; }
      if (vazio) { s += vazio; vazio = 0; }
      s += p[0] === 'w' ? p[1] : p[1].toLowerCase();
    }
    linhas.push(s + (vazio || ''));
  }
  return linhas.join('/');
}

// Roque: vale se rei e torre estão nas casas de origem (não dá para saber se já se mexeram)
function fenDoEditor() {
  const c = posicao.casas;
  let roque = '';
  if (c.e1 === 'wK') { if (c.h1 === 'wR') roque += 'K'; if (c.a1 === 'wR') roque += 'Q'; }
  if (c.e8 === 'bK') { if (c.h8 === 'bR') roque += 'k'; if (c.a8 === 'bR') roque += 'q'; }
  return `${placementDe(c)} ${posicao.vez} ${roque || '-'} ${posicao.ep || '-'} 0 1`;
}

function problemaDaPosicao(fen) {
  const pecas = Object.entries(posicao.casas);
  for (const [p, nome] of [['wK', 'branco'], ['bK', 'preto']]) {
    const n = pecas.filter(([, x]) => x === p).length;
    if (!n) return `Falta o rei ${nome}.`;
    if (n > 1) return `Tem mais de um rei ${nome}.`;
  }
  if (pecas.some(([sq, p]) => p[1] === 'P' && (sq[1] === '1' || sq[1] === '8'))) return 'Tem peão na primeira ou na última fileira.';
  const v = new Chess().validate_fen(fen);
  if (!v.valid) return 'Posição inválida: ' + v.error;
  const outra = fen.replace(/ [wb] /, posicao.vez === 'w' ? ' b ' : ' w ');
  if (new Chess(outra).in_check()) {
    return `O rei ${posicao.vez === 'w' ? 'preto' : 'branco'} está em xeque, então não pode ser a vez das ${posicao.vez === 'w' ? 'brancas' : 'pretas'}. Confira de quem é a vez.`;
  }
  return null;
}

function salvarEditor() {
  store.set('posEditor', { pl: placementDe(posicao.casas), vez: posicao.vez, virar: posicao.virar });
}

function statusPos(msg, erro = false) {
  const el = $('#posStatus');
  el.textContent = msg;
  el.classList.toggle('erro', erro);
}

function abrirPosicao() {
  const salvo = store.get('posEditor', null);
  posicao.casas = casasDe(salvo ? salvo.pl : POS_INICIAL);
  posicao.vez = salvo ? salvo.vez : 'w';
  posicao.virar = salvo ? salvo.virar : false;
  posicao.origem = null; posicao.fenAnalisada = null; posicao.linhas = [];
  posicao.historico = []; posicao.ep = '-'; posicao.ultimo = null;
  mostrarTela('posicao');
  posicao.duvidas = [];
  $('#posChave').value = store.get('chaveApi', '') ? '••••••••••••' : '';
  desenharEstadoCalibracao();
  const pronto = store.get('leitor', null) || store.get('chaveApi', '');
  $('#posCalBox').open = !pronto;
  statusPos(pronto ? 'Carregue um print do tabuleiro ou monte a posição tocando nas peças abaixo.'
    : 'Para ler prints, primeiro ensine o app a reconhecer as peças do seu jogo (lá embaixo). Ou monte a posição na mão.');
  desenharPosicao();
}

function desenharPosicao(animarLance = null) {
  const fen = fenDoEditor();
  const c = posicao.casas;
  const valida = !problemaDaPosicao(fen);
  const pos = valida ? new Chess(fen) : {
    get: sq => (c[sq] ? { color: c[sq][0], type: c[sq][1].toLowerCase() } : null),
    in_check: () => false, turn: () => posicao.vez,
  };
  const atual = posicao.fenAnalisada === fen;
  const linha = atual && posicao.linhas[posicao.sel];
  const seta = linha && linha.pv[0] ? { from: linha.pv[0].slice(0, 2), to: linha.pv[0].slice(2, 4) } : null;
  // Modo de lances: posição válida + ferramenta de mover → mostra só os destinos legais
  const jogando = valida && posicao.ferramenta === 'mao';
  const alvos = jogando && posicao.origem ? pos.moves({ square: posicao.origem, verbose: true }) : [];
  desenharTabuleiro($('#posTabuleiro'), {
    pos, virar: posicao.virar, selecionada: posicao.origem, seta, marcadas: posicao.duvidas,
    alvos, ultimo: posicao.ultimo, animarLance,
  });

  const h = posicao.historico;
  $('#posVoltarLance').disabled = !h.length;
  $('#posJogarMelhor').disabled = !(atual && posicao.linhas[0] && posicao.linhas[0].pv[0]);
  const lista = $('#posLances');
  lista.hidden = !h.length;
  lista.textContent = h.length ? 'Lances a partir do print: ' + h.map(x => sanPt(x.san)).join('  ') : '';

  const barra = $('#posBarra');
  barra.classList.toggle('virada', posicao.virar);
  barra.firstElementChild.style.height = `${atual && posicao.linhas[0] ? chance(posicao.linhas[0]) : 50}%`;

  document.querySelectorAll('#posPaleta button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === posicao.ferramenta)));
  document.querySelectorAll('#posVez button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vez === posicao.vez)));
  $('#posLer').disabled = posicao.lendo;
  $('#posLer').textContent = posicao.lendo ? 'Lendo a imagem…' : 'Carregar print ou foto';
  desenharResultadoPos();
}

// Análise contínua: toda mudança de posição recalcula sozinha (com uma pausa curta, para não brigar com toques seguidos)
let tAnalise = null;
function analisarDepois() {
  clearTimeout(tAnalise);
  tAnalise = setTimeout(() => {
    const problema = problemaDaPosicao(fenDoEditor());
    if (problema) { posicao.id++; posicao.calculando = false; statusPos(problema, true); desenharPosicao(); return; }
    if (posicao.fenAnalisada !== fenDoEditor()) analisarPosicao();
  }, 250);
}

// Edição (paleta, vez, girar, leitura): os lances feitos antes deixam de valer
function posicaoMudou() {
  posicao.origem = null; posicao.ultimo = null; posicao.ep = '-'; posicao.historico = [];
  salvarEditor();
  desenharPosicao();
  analisarDepois();
}

function fazerLance(m) {
  const g = new Chess(fenDoEditor());
  const feito = g.move({ from: m.from, to: m.to, promotion: m.promotion || undefined });
  if (!feito) return;
  posicao.historico.push({ casas: { ...posicao.casas }, vez: posicao.vez, ep: posicao.ep, duvidas: posicao.duvidas, ultimo: posicao.ultimo, san: feito.san });
  const [pl, vez, , ep] = g.fen().split(' ');
  Object.assign(posicao, { casas: casasDe(pl), vez, ep, origem: null, ultimo: feito });
  posicao.duvidas = posicao.duvidas.filter(s => s !== feito.from && s !== feito.to);
  salvarEditor();
  tocarLance(feito);
  desenharPosicao(feito);
  analisarDepois();
}

function voltarLance() {
  const h = posicao.historico.pop();
  if (!h) return;
  Object.assign(posicao, { casas: h.casas, vez: h.vez, ep: h.ep, duvidas: h.duvidas, ultimo: h.ultimo, origem: null });
  salvarEditor();
  desenharPosicao();
  analisarDepois();
}

function jogarMelhor() {
  const fen = fenDoEditor();
  const l = posicao.fenAnalisada === fen && posicao.linhas[0];
  if (!l || !l.pv[0]) return;
  const uci = l.pv[0];
  fazerLance({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

$('#posVoltarLance').addEventListener('click', voltarLance);
$('#posJogarMelhor').addEventListener('click', jogarMelhor);

$('#posTabuleiro').addEventListener('click', e => {
  const el = e.target.closest('.casa');
  if (!el) return;
  const sq = el.dataset.casa, c = posicao.casas, f = posicao.ferramenta;
  const conferida = (...sqs) => { posicao.duvidas = posicao.duvidas.filter(s => !sqs.includes(s)); };
  if (f === 'mao' && !problemaDaPosicao(fenDoEditor())) {
    // Posição válida: só lances legais, e a vez troca sozinha
    const g = new Chess(fenDoEditor());
    if (posicao.origem) {
      const lance = g.moves({ square: posicao.origem, verbose: true }).find(m => m.to === sq && (!m.promotion || m.promotion === 'q'));
      if (lance) return fazerLance(lance);
    }
    const p = g.get(sq);
    if (p && p.color !== g.turn() && !posicao.origem) {
      statusPos(`É a vez das ${g.turn() === 'w' ? 'brancas' : 'pretas'}. Se estiver errado, troque em "Vez das…" logo abaixo do tabuleiro.`);
    }
    posicao.origem = p && p.color === g.turn() && sq !== posicao.origem ? sq : null;
    return desenharPosicao();
  }
  if (f === 'mao') {
    // Posição ainda incompleta: mover livre, para montar
    if (posicao.origem) {
      const de = posicao.origem;
      if (de === sq) { posicao.origem = null; desenharPosicao(); return; }
      c[sq] = c[de]; delete c[de];
      conferida(de, sq);
      return posicaoMudou();
    }
    if (!c[sq]) return;
    posicao.origem = sq;
    return desenharPosicao();
  }
  conferida(sq);
  if (f === 'x') { if (!c[sq]) return; delete c[sq]; }
  else if (c[sq] === f) delete c[sq];
  else {
    if (f[1] === 'K') for (const k of Object.keys(c)) if (c[k] === f) delete c[k];
    c[sq] = f;
  }
  posicaoMudou();
});

$('#posPaleta').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  posicao.ferramenta = b.dataset.f; posicao.origem = null;
  desenharPosicao();
});
$('#posVez').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.dataset.vez === posicao.vez) return;
  posicao.vez = b.dataset.vez;
  posicaoMudou();
});
$('#posVirar').addEventListener('click', () => { posicao.virar = !posicao.virar; salvarEditor(); desenharPosicao(); });
$('#posInicial').addEventListener('click', () => { posicao.casas = casasDe(POS_INICIAL); posicao.vez = 'w'; posicao.duvidas = []; $('#posLeitura').hidden = true; posicaoMudou(); });
$('#posLimpar').addEventListener('click', () => { posicao.casas = {}; posicao.duvidas = []; $('#posLeitura').hidden = true; posicaoMudou(); });

// ---------- Posição: análise ----------

function veredito(s) {
  if (s.tipo === 'mate') return `${s.valor > 0 ? 'Brancas' : 'Pretas'} têm mate em ${Math.abs(s.valor)}`;
  const a = Math.abs(s.valor), lado = s.valor > 0 ? 'Brancas' : 'Pretas';
  if (a < 35) return 'Posição equilibrada';
  if (a < 100) return `${lado} um pouco melhores`;
  if (a < 250) return `${lado} melhores`;
  return `${lado} ganhando`;
}

const jogarUci = (g, uci) => g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });

function textoLinha(fen, pv, max = 10) {
  const g = new Chess(fen);
  let num = +fen.split(' ')[5] || 1;
  const partes = [];
  for (let i = 0; i < Math.min(max, pv.length); i++) {
    const vez = g.turn();
    const m = jogarUci(g, pv[i]);
    if (!m) break;
    if (vez === 'w') partes.push(`${num}. ${sanPt(m.san)}`);
    else { partes.push(i === 0 ? `${num}… ${sanPt(m.san)}` : sanPt(m.san)); num++; }
  }
  if (pv.length > max) partes.push('…');
  return partes.join(' ');
}

function desenharResultadoPos() {
  const box = $('#posResultado');
  const fen = fenDoEditor();
  if (posicao.fenAnalisada !== fen || !posicao.linhas.length) { box.hidden = true; return; }
  box.hidden = false;
  const l1 = posicao.linhas[0];
  $('#posVeredito').textContent = veredito(l1);
  $('#posAval').textContent = textoNota(l1);
  const m = jogarUci(new Chess(fen), l1.pv[0]);
  $('#posMelhor').textContent = m
    ? `Melhor lance para as ${posicao.vez === 'w' ? 'brancas' : 'pretas'}: ${sanPt(m.san)} (${textoDoLance(m, casaEscrita).replace(/\. Xeque(-mate!|\.)$/, '')})`
    : '';
  $('#posLinhas').innerHTML = posicao.linhas.map((l, i) =>
    `<li><button data-i="${i}" aria-pressed="${i === posicao.sel}"><span class="aval-num">${textoNota(l)}</span><span class="linha-texto">${esc(textoLinha(fen, l.pv))}</span></button></li>`).join('');
  $('#posProf').textContent = `Stockfish, profundidade ${posicao.prof}${posicao.calculando ? ' · ainda calculando…' : ''}`;
}

$('#posLinhas').addEventListener('click', e => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  posicao.sel = +b.dataset.i;
  desenharPosicao();
});

async function analisarPosicao() {
  const fen = fenDoEditor();
  const problema = problemaDaPosicao(fen);
  if (problema) { statusPos(problema, true); return; }
  const id = ++posicao.id;
  Object.assign(posicao, { fenAnalisada: fen, linhas: [], sel: 0, prof: 0, origem: null });
  const g = new Chess(fen);
  if (g.game_over()) {
    posicao.calculando = false;
    statusPos(g.in_checkmate() ? `Xeque-mate. ${g.turn() === 'w' ? 'Pretas' : 'Brancas'} venceram.`
      : g.in_stalemate() ? 'Afogamento: é empate.' : 'Empate por material insuficiente.');
    desenharPosicao();
    return;
  }
  motor.iniciar();
  if (!motor.worker) { statusPos('Não consegui iniciar o motor de xadrez.', true); return; }
  motor.cancelar('linhas');
  posicao.calculando = true;
  statusPos('Calculando…');
  desenharPosicao();
  const multipv = Math.min(3, g.moves().length);
  const r = await motor.analisarLinhas(fen, { multipv, depth: 22, time: 6000 }, (linhas, prof) => {
    if (id !== posicao.id) return;
    posicao.linhas = linhas; posicao.prof = prof;
    desenharPosicao();
  });
  if (id !== posicao.id) return;
  posicao.calculando = false;
  if (r && r.linhas.length) {
    posicao.linhas = r.linhas;
    posicao.prof = Math.max(posicao.prof, ...r.linhas.map(l => l.prof));
    statusPos('Pronto. Jogue os lances no tabuleiro que eu recalculo a cada um.');
  } else statusPos('O motor não respondeu. Toque em Analisar de novo.', true);
  desenharPosicao();
}

$('#posAnalisar').addEventListener('click', analisarPosicao);

// ---------- Posição: ler print/foto com a IA ----------

const MODELO_VISAO = 'claude-opus-5-5';
const ESQUEMA_TABULEIRO = {
  type: 'object',
  additionalProperties: false,
  required: ['encontrou_tabuleiro', 'linhas_tela', 'brancas_embaixo', 'vez', 'observacao'],
  properties: {
    encontrou_tabuleiro: { type: 'boolean' },
    linhas_tela: {
      type: 'array', items: { type: 'string' },
      description: '8 strings, the board rows from the top of the image to the bottom; each exactly 8 characters, squares from left to right.',
    },
    brancas_embaixo: { type: 'boolean' },
    vez: { type: 'string', enum: ['w', 'b', '?'] },
    observacao: { type: 'string' },
  },
};
const PROMPT_TABULEIRO = `This image is a screenshot (usually from a chess app or website) or a photo of a chess board. Transcribe the position exactly as displayed.

- linhas_tela: exactly 8 strings, the rows of the board from the TOP of the image to the BOTTOM. Each string has exactly 8 characters, the squares from LEFT to RIGHT. Use K Q R B N P for white pieces, k q r b n p for black pieces and . for an empty square. Copy what is shown; do not rotate or flip anything.
- brancas_embaixo: true if White's side is at the bottom of the board as displayed. Use the coordinate labels (files a-h, ranks 1-8) when they are visible; otherwise judge from where the kings and pawns are.
- vez: whose turn it is, if the image shows it (an active or highlighted clock, a "your turn" message, or the last-move highlight: the side that did not just move is to move). Use "?" if the image does not show it.
- encontrou_tabuleiro: false if there is no chess board in the image.
- observacao: one short sentence in Brazilian Portuguese about anything you are unsure of (a hidden or cut-off square, a piece that is hard to identify). Empty string if nothing.

Check every square carefully. Tell bishops from pawns and kings from queens, and ignore arrows, highlights and move hints drawn on the board.`;

async function imagemEmBase64(arquivo) {
  const bmp = await createImageBitmap(arquivo);
  const escala = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * escala);
  cv.height = Math.round(bmp.height * escala);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  if (bmp.close) bmp.close();
  return cv.toDataURL('image/jpeg', 0.92).split(',')[1];
}

function erroDaApi(status, corpo) {
  const msg = (corpo && corpo.error && corpo.error.message) || '';
  if (status === 401) return 'Chave da API inválida. Confira a chave salva lá embaixo.';
  if (status === 403) return 'Essa chave não tem permissão para usar a API.';
  if (status === 429) return 'Limite de uso da API atingido. Espere um pouco e tente de novo.';
  if (/credit balance/i.test(msg)) return 'A conta da API está sem créditos.';
  if (status === 529 || status >= 500) return 'A API está sobrecarregada agora. Tente de novo em instantes.';
  return `Erro ${status} da API${msg ? ': ' + msg : ''}`;
}

async function pedirLeitura(chave, dados) {
  let resp;
  try {
    resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': chave,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: MODELO_VISAO,
        max_tokens: 16000,
        fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema: ESQUEMA_TABULEIRO } },
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: dados } },
            { type: 'text', text: PROMPT_TABULEIRO },
          ],
        }],
      }),
    });
  } catch {
    throw new Error('Sem conexão com a internet (ou a API não respondeu).');
  }
  const corpo = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(erroDaApi(resp.status, corpo));
  if (corpo.stop_reason === 'refusal') throw new Error('A IA não quis ler essa imagem. Monte a posição na mão.');
  if (corpo.stop_reason === 'max_tokens') throw new Error('A leitura foi cortada no meio. Tente de novo.');
  const texto = (corpo.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  try { return JSON.parse(texto); } catch { throw new Error('A resposta da IA veio num formato inesperado. Tente de novo.'); }
}

// Resposta da IA → mesmo formato do leitor local
function leituraDaIA(r) {
  if (!r.encontrou_tabuleiro) throw new Error('Não achei um tabuleiro nessa imagem.');
  const linhas = (r.linhas_tela || []).map(s => String(s).replace(/\s/g, ''));
  if (linhas.length !== 8 || linhas.some(s => s.length !== 8)) throw new Error('A leitura veio incompleta. Tente de novo ou monte a posição na mão.');
  const casas = {};
  linhas.forEach((s, i) => [...s].forEach((ch, j) => {
    if (!/[KQRBNPkqrbnp]/.test(ch)) return;
    const [f, rank] = r.brancas_embaixo ? [j, 8 - i] : [7 - j, i + 1];
    casas[COLUNAS[f] + rank] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase();
  }));
  return { casas, brancasEmbaixo: r.brancas_embaixo, vez: r.vez, duvidas: [], observacao: r.observacao };
}

function aplicarLeitura(r) {
  posicao.casas = r.casas;
  posicao.virar = !r.brancasEmbaixo;
  posicao.duvidas = r.duvidas || [];
  const vezLida = r.vez === 'w' || r.vez === 'b';
  if (vezLida) posicao.vez = r.vez;
  posicao.ferramenta = 'mao';
  posicaoMudou();

  $('#posLeituraTexto').textContent = 'Posição lida do print. Confira se as peças batem com a imagem'
    + (posicao.duvidas.length ? ', principalmente as casas marcadas em azul' : '')
    + (vezLida ? '' : ', e escolha de quem é a vez (o print não mostrava)') + '.'
    + (r.observacao ? ' ' + r.observacao : '');
  $('#posLeitura').hidden = false;
  const problema = problemaDaPosicao(fenDoEditor());
  if (problema) { statusPos(`${problema} Corrija tocando nas casas e depois toque em Analisar.`, true); return; }
  analisarPosicao();
}

// Tabuleiro lido de cabeça para baixo: gira as peças e a vista junto, para continuar igual ao print
const girarCasa = sq => COLUNAS[7 - COLUNAS.indexOf(sq[0])] + (9 - +sq[1]);
function girarPosicao() {
  const n = {};
  for (const [sq, p] of Object.entries(posicao.casas)) n[girarCasa(sq)] = p;
  posicao.casas = n;
  posicao.virar = !posicao.virar;
  posicao.duvidas = posicao.duvidas.map(girarCasa);
  posicaoMudou();
  analisarPosicao();
}
$('#posGirar').addEventListener('click', girarPosicao);

async function lerImagem(arquivo) {
  const foto = $('#posFoto');
  if (foto.dataset.url) URL.revokeObjectURL(foto.dataset.url);
  foto.dataset.url = URL.createObjectURL(arquivo);
  foto.src = foto.dataset.url;
  $('#posFotoBox').hidden = false;

  if (posicao.lendo) return;
  const chave = (store.get('chaveApi', '') || '').trim();
  const calibrado = !!leitorCalibrado();
  if (!calibrado && !chave) {
    $('#posCalBox').open = true;
    $('#posCalBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
    statusPos('Primeiro ensine o app a reconhecer as peças do seu jogo (veja lá embaixo). É só uma vez.', true);
    return;
  }
  posicao.id++; posicao.calculando = false;

  // Primeiro o leitor local (grátis, na hora); a IA só entra se ele não achar o tabuleiro e houver chave
  let erroLocal = null;
  if (calibrado) {
    try {
      statusPos('Lendo o print…');
      aplicarLeitura(await lerPrintLocal(arquivo));
      return;
    } catch (e) {
      erroLocal = e;
      if (!chave) { statusPos((e.message || 'Não consegui ler o print.') + ' Se for foto de tabuleiro físico, monte a posição na mão.', true); return; }
    }
  }
  posicao.lendo = true;
  statusPos((erroLocal ? 'O leitor do app não achou o tabuleiro; tentando com a IA… ' : 'Lendo o tabuleiro com a IA… ') + 'leva uns 20 a 40 segundos.');
  desenharPosicao();
  try {
    const r = await pedirLeitura(chave, await imagemEmBase64(arquivo));
    posicao.lendo = false;
    aplicarLeitura(leituraDaIA(r));
  } catch (e) {
    posicao.lendo = false;
    statusPos(e.message || 'Não consegui ler a imagem.', true);
    desenharPosicao();
  }
}

// ---------- Ensinar o leitor (calibração) ----------

function desenharEstadoCalibracao() {
  const cal = store.get('leitor', null);
  $('#posCalEstado').textContent = cal
    ? `✓ Já aprendeu as peças (em ${new Date(cal.quando).toLocaleDateString('pt-BR')}). Se trocar o visual do tabuleiro ou das peças no app, ensine de novo.`
    : 'Ainda não aprendeu. Faça isso uma vez:';
}

$('#posCalibrar').addEventListener('click', () => $('#posCalArquivo').click());
$('#posCalArquivo').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    statusPos('Aprendendo as peças…');
    await calibrarLeitor(f);
    desenharEstadoCalibracao();
    statusPos('Pronto, aprendi as peças! Agora carregue o print da posição que você quer analisar.');
    $('#posCalBox').open = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    statusPos(err.message || 'Não consegui aprender com esse print.', true);
  }
});

$('#abrirPosicao').addEventListener('click', abrirPosicao);
$('#posVoltar').addEventListener('click', irParaInicio);
$('#posLer').addEventListener('click', () => $('#posArquivo').click());
$('#posArquivo').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) lerImagem(f);
});
$('#posChaveSalvar').addEventListener('click', () => {
  const v = $('#posChave').value.trim();
  if (!v || v.startsWith('•')) return;
  store.set('chaveApi', v);
  $('#posChave').value = '••••••••••••';
  statusPos('Chave salva neste aparelho. Agora carregue o print.');
});
$('#posChaveApagar').addEventListener('click', () => {
  store.del('chaveApi');
  $('#posChave').value = '';
  statusPos('Chave apagada deste aparelho.');
});
$('#posChave').addEventListener('focus', e => { if (e.target.value.startsWith('•')) e.target.value = ''; });
