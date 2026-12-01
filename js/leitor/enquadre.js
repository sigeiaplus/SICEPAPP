/* ============================================================
   SICEP+ · Enquadramento da foto = enquadramento da prévia

   Problema: a prévia mostra 1x, mas a foto de alta resolução (ImageCapture.takePhoto) sai de um
   modo do sensor/lente com campo de visão MAIS ABERTO (parecido com 0.5x) e o cartão fica pequeno
   demais para ler. O navegador não informa essa diferença.

   Solução: comparar a foto com um quadro da prévia tirado no instante do disparo e descobrir
   qual recorte central da foto (tamanho e pequeno deslocamento) é o que se parece com a prévia.
   Se for um recorte menor que a foto inteira, a foto é recortada nele, mantendo a resolução alta.
   Quando foto e prévia já têm o mesmo enquadramento, nada é alterado.

   Função pura (sem canvas): quem chama fornece as amostras em tons de cinza.
   ============================================================ */

export const ESCALAS = [1, 0.9, 0.8, 0.7, 0.6, 0.55, 0.5, 0.45, 0.4];
export const DESLOCAMENTOS = [-0.04, 0, 0.04];   // fração do recorte (paralaxe entre lentes)

/** RGBA → tons de cinza normalizados (média 0, desvio 1). Imagem sem textura vira zeros. */
export function cinzaNormalizado(rgba, n) {
  const g = new Float32Array(n);
  let soma = 0;
  for (let i = 0; i < n; i += 1) {
    const v = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    g[i] = v; soma += v;
  }
  const media = soma / n;
  let q = 0;
  for (let i = 0; i < n; i += 1) { g[i] -= media; q += g[i] * g[i]; }
  const desvio = Math.sqrt(q / n);
  if (desvio < 1e-3) return g.fill(0);
  for (let i = 0; i < n; i += 1) g[i] /= desvio;
  return g;
}

const erro = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) { const d = a[i] - b[i]; s += d * d; }
  return s / a.length;
};

/** Erro quadrático médio entre duas grades normalizadas (0 = iguais; ~2 = sem relação). */
export const erroEntreGrades = erro;

/**
 * @param {Float32Array} previa  prévia normalizada (n amostras)
 * @param {(escala:number, dx:number, dy:number) => Float32Array} amostrarFoto
 *        devolve o recorte central da foto nessa escala/deslocamento, normalizado, com n amostras
 * @returns {{recortar: boolean, escala: number, dx: number, dy: number, erroMelhor: number, erroInteira: number}}
 */
export function escolherEnquadre(previa, amostrarFoto) {
  const erroInteira = erro(previa, amostrarFoto(1, 0, 0));
  let melhor = { escala: 1, dx: 0, dy: 0, e: erroInteira };
  ESCALAS.forEach((escala) => {
    if (escala === 1) return;
    DESLOCAMENTOS.forEach((dx) => DESLOCAMENTOS.forEach((dy) => {
      const e = erro(previa, amostrarFoto(escala, dx, dy));
      if (e < melhor.e) melhor = { escala, dx, dy, e };
    }));
  });
  // Só recorta com ganho claro: foto e prévia sem textura (parede lisa) não decidem nada.
  // O limite absoluto evita "achar" um recorte em cena sem correspondência real.
  const recortar = melhor.escala <= 0.92 && melhor.e < erroInteira * 0.85 && erroInteira > 0.05 && melhor.e < 0.12;
  return { recortar, escala: recortar ? melhor.escala : 1, dx: recortar ? melhor.dx : 0, dy: recortar ? melhor.dy : 0, erroMelhor: melhor.e, erroInteira };
}

/**
 * Retângulo (em pixels da foto) do recorte escolhido: centrado, com a proporção da prévia,
 * deslocado dx/dy (fração do recorte) e sempre dentro da foto.
 */
export function retanguloDoRecorte(largFoto, altFoto, razaoPrevia, escala, dx = 0, dy = 0) {
  let baseW = largFoto;
  let baseH = baseW / razaoPrevia;
  if (baseH > altFoto) { baseH = altFoto; baseW = baseH * razaoPrevia; }
  const w = Math.max(1, Math.round(baseW * escala));
  const h = Math.max(1, Math.round(baseH * escala));
  let x = Math.round((largFoto - w) / 2 + dx * w);
  let y = Math.round((altFoto - h) / 2 + dy * h);
  x = Math.min(Math.max(0, x), largFoto - w);
  y = Math.min(Math.max(0, y), altFoto - h);
  return { x, y, w, h };
}
