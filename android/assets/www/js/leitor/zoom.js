/* ============================================================
   SICEP+ · Zoom da câmera: UMA geometria para prévia, foto e leitura

   Problema que este módulo resolve: o zoom era feito de duas formas independentes —
   a prévia ampliava o <video> por CSS (transform: scale) e a captura recortava o quadro
   por conta própria — e os dois recortes nunca tiveram a mesma conta. A foto saía com um
   enquadramento diferente do que o professor viu, e o OpenCV recebia essa imagem errada.

   Regra única, usada pela prévia e pela captura:

     1. O <video> preenche a tela (object-fit: cover, centralizado): a tela mostra o recorte
        central do quadro que tem a MESMA proporção da tela.
     2. O zoom é um scale(z) a partir do centro da tela: a tela passa a mostrar 1/z desse recorte.

   `regiaoVisivel` devolve esse retângulo em pixels do quadro. Prévia (CSS) e captura
   (drawImage) são, portanto, a mesma região por construção.

   Funções puras: sem DOM, sem canvas.
   ============================================================ */

/** Maior zoom oferecido na interface. */
export const ZOOM_MAX = 3;

/** Botões de zoom. */
export const NIVEIS_ZOOM = [1, 2, 3];

/** Zoom válido: número entre 1 e ZOOM_MAX (qualquer outra coisa vira 1). */
export function limitarZoom(zoom) {
  const n = Number(zoom);
  if (!Number.isFinite(n)) return 1;
  return Math.min(ZOOM_MAX, Math.max(1, n));
}

/** Valor do CSS `transform` da prévia para esse zoom ('' = sem zoom). */
export function transformeDoZoom(zoom) {
  const z = limitarZoom(zoom);
  return z > 1 ? `scale(${z})` : '';
}

/**
 * Região do quadro (em pixels do quadro) que está aparecendo na tela.
 *
 * @param {{w:number,h:number}} quadro  videoWidth/videoHeight do quadro que está na tela
 * @param {{w:number,h:number}} area    tamanho de layout do <video> (px de CSS, SEM transform)
 * @param {number} zoom                 1 = sem zoom
 * @returns {{x:number,y:number,w:number,h:number}|null}
 */
export function regiaoVisivel(quadro, area, zoom = 1) {
  if (!quadro || !(quadro.w > 0) || !(quadro.h > 0)) return null;
  if (!area || !(area.w > 0) || !(area.h > 0)) return null;
  const z = limitarZoom(zoom);
  // object-fit: cover: o quadro é ampliado até cobrir a tela inteira; o excesso é cortado.
  const escala = Math.max(area.w / quadro.w, area.h / quadro.h);
  const w = Math.min(quadro.w, area.w / escala / z);
  const h = Math.min(quadro.h, area.h / escala / z);
  return { x: (quadro.w - w) / 2, y: (quadro.h - h) / 2, w, h };
}

/**
 * A mesma região vista em OUTRO quadro da mesma câmera (por exemplo, o quadro de alta
 * resolução tirado depois da prévia). Só vale quando os dois quadros têm a mesma proporção:
 * se a proporção mudou, o sensor trocou de modo e o campo de visão pode ter mudado — aí
 * devolve null e quem chama NÃO deve reaproveitar a região.
 *
 * @returns {{x:number,y:number,w:number,h:number}|null}
 */
export function regiaoEmOutroQuadro(regiao, de, para, tolerancia = 0.01) {
  if (!regiao || !(de?.w > 0) || !(de?.h > 0) || !(para?.w > 0) || !(para?.h > 0)) return null;
  const aDe = de.w / de.h;
  const aPara = para.w / para.h;
  if (Math.abs(aDe - aPara) / aDe > tolerancia) return null;
  const kx = para.w / de.w;
  const ky = para.h / de.h;
  return { x: regiao.x * kx, y: regiao.y * ky, w: regiao.w * kx, h: regiao.h * ky };
}

/** Região em pixels inteiros, sempre dentro do quadro (usada para amostrar a imagem). */
export function arredondarRegiao(regiao, quadro) {
  let w = Math.min(quadro.w, Math.max(1, Math.round(regiao.w)));
  let h = Math.min(quadro.h, Math.max(1, Math.round(regiao.h)));
  const x = Math.min(Math.max(0, Math.round(regiao.x)), quadro.w - w);
  const y = Math.min(Math.max(0, Math.round(regiao.y)), quadro.h - h);
  w = Math.max(1, w); h = Math.max(1, h);
  return { x, y, w, h };
}
