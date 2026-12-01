/* SIGEIA AVALIAÇÕES · Geometria da moldura de enquadramento da câmera.
 *
 * A prévia preenche a tela (object-fit: cover): a imagem ocupa tudo e o excedente é recortado
 * nas laterais, como na câmera nativa. Com `ajuste: 'cover'` a moldura é calculada sobre a área
 * visível inteira; no modo 'contain' (sem cover) ela usa apenas a faixa em que a imagem aparece.
 *
 * Aqui a moldura é a maior possível dentro do espaço livre entre o que está visível no topo
 * (instrução, status, zoom) e a barra de botões, sempre centrada nesse espaço.
 */

import { FOLHA } from './geometria.js';

export const PROPORCAO_CARTAO = FOLHA.largura / FOLHA.altura;   // 1,378: largura / altura do cartão impresso (paisagem)
const MARGEM = 0.94;                         // fração do espaço livre que a moldura pode ocupar
const FOLGA = 8;                             // respiro entre a moldura e os controles (px)
const ESPACO_MINIMO = 170;                   // abaixo disso a moldura usa a imagem inteira

/**
 * Retângulo em que a moldura deve ser desenhada (centro em left/top, como no CSS).
 *
 * @param {object} p
 * @param {{left:number,top:number,width:number,height:number}} p.area  caixa do <video>
 * @param {{w:number,h:number}} p.video     quadro entregue pela câmera (videoWidth/Height)
 * @param {{left:number,top:number}|null} p.barra  barra de botões
 * @param {boolean} p.barraLateral   tela deitada: a barra fica na lateral direita
 * @param {number} p.topoPilha       bottom (px) do último aviso visível no topo
 * @param {'qr'|'cartao'} p.passo
 * @param {'contain'|'cover'} [p.ajuste]  como o vídeo é pintado na caixa ('cover' = preenche tudo)
 * @returns {{left:number, top:number, width:number, height:number}|null}
 */
export function calcularMoldura({ area, video, barra = null, barraLateral = false, topoPilha = 0, passo = 'cartao', ajuste = 'contain' }) {
  if (!area || !(area.width > 0) || !(area.height > 0)) return null;

  // 1) área realmente pintada pelo vídeo (desconta as faixas do contain)
  let x0 = area.left;
  let x1 = area.left + area.width;
  let y0 = area.top;
  let y1 = area.top + area.height;
  const vw = video && video.w;
  const vh = video && video.h;
  if (ajuste !== 'cover' && vw > 0 && vh > 0) {
    const k = Math.min(area.width / vw, area.height / vh);
    const dw = vw * k;
    const dh = vh * k;
    const cx = area.left + area.width / 2;
    const cy = area.top + area.height / 2;
    x0 = cx - dw / 2; x1 = cx + dw / 2;
    y0 = cy - dh / 2; y1 = cy + dh / 2;
  }

  // 2) onde a moldura pode ir: acima da barra de botões e abaixo do que está no topo
  const prop = passo === 'qr' ? 1 : PROPORCAO_CARTAO;
  let base = y1;
  if (barraLateral) {
    // Tela deitada: a moldura fica CENTRADA na tela (horizontalmente), e só encolhe para não
    // encostar na barra da direita. Antes ela era centrada no que sobrava, ficando à esquerda.
    const cx0 = (x0 + x1) / 2;
    if (barra && barra.left > 0) {
      const meia = Math.max(0, Math.min(cx0 - x0, barra.left - FOLGA - cx0));
      x0 = cx0 - meia; x1 = cx0 + meia;
    }
  } else if (barra && barra.top > 0) {
    base = Math.min(y1, barra.top - FOLGA);
  }
  let topo = Math.max(y0, (topoPilha || 0) + FOLGA);

  // Pouco espaço livre (tela baixa, aviso comprido…): usa a imagem inteira, porque as 4 marcas
  // do cartão precisam caber — uma moldura de 2 cm não serve para ler nada.
  if (base - topo < ESPACO_MINIMO) { topo = y0; base = y1; }
  if (!(base > topo) || !(x1 > x0)) return null;

  // 3) a maior moldura com a proporção do cartão (ou quadrada, no passo do QR)
  const largura = Math.min((x1 - x0) * MARGEM, (base - topo) * MARGEM * prop);
  if (!(largura > 40)) return null;
  const altura = largura / prop;

  // Tela deitada: o mais perto possível do centro vertical da tela, sem passar do que está no topo.
  let centroY = (topo + base) / 2;
  if (barraLateral) {
    const ideal = (area.top + area.top + area.height) / 2;
    const t = Math.min(Math.max(topo, ideal - altura / 2), base - altura);
    centroY = t + altura / 2;
  }

  return {
    left: Math.round((x0 + x1) / 2),
    top: Math.round(centroY),
    width: Math.round(largura),
    height: Math.round(altura),
  };
}
