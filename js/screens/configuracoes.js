import * as store from '../store.js';
import * as nuvem from '../nuvem.js';
import { el, esc, icon, toast, syncChip } from '../ui.js';
import { abrirPainelFila } from './fila-painel.js';

/* Configurações: dados da conta (só leitura), modo de envio e sessão.
   Puxar dados da nuvem é sempre automático; aqui se escolhe só quando ENVIAR. */

const MODOS = [
  {
    id: 'segundo_plano',
    rotulo: 'Segundo plano',
    ajuda: 'Envia sozinho quando você sai do app (minimiza ou troca de aplicativo). Com o app aberto, nada é enviado.',
  },
  {
    id: 'manual',
    rotulo: 'Manual',
    ajuda: 'Só envia quando você tocar em “Sincronizar agora”. É o modo mais previsível.',
  },
  {
    id: 'primeiro_plano',
    rotulo: 'Primeiro plano',
    ajuda: 'Envia sozinho com o app aberto: ao abrir, ao salvar e quando a internet volta.',
  },
];

const anoAtual = () => new Date().getFullYear();

function dadosDaConta() {
  const sessao = store.sessao();
  const vinculadas = store.turmasDoProfessor(sessao.professor_id);
  // Turma "ativa" = do ano letivo corrente. Se nenhuma turma informa o ano, mostra todas as vinculadas.
  const doAno = vinculadas.filter((t) => Number(t.ano) === anoAtual());
  const temAno = vinculadas.some((t) => t.ano != null && t.ano !== '');
  const turmas = (temAno ? doAno : vinculadas)
    .slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true }));

  const ids = new Set(turmas.map((t) => t.id));
  const nomes = new Set();
  turmas.forEach((t) => {
    store.disciplinasDaTurma(t.id, sessao.professor_id).forEach((x) => nomes.add(x.disciplina.nome));
  });
  return {
    nome: sessao.nome,
    escola: sessao.escola,
    disciplinas: [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    turmas,
    qtdTurmas: ids.size,
  };
}

function linha(rotulo, valorHTML, extra = '') {
  return `<div><span class="k">${esc(rotulo)}</span><span class="v" ${extra}>${valorHTML}</span></div>`;
}

export default function configuracoes() {
  const conta = dadosDaConta();
  const sessao = store.sessao();

  const root = el(`
    <div class="stack cfg">
      <div class="page-head">
        <span class="eyebrow">Aplicativo</span>
        <h1>Configurações</h1>
        <p>Dados da sua conta, forma de envio e sessão.</p>
      </div>

      <section class="card cfg-card">
        <div class="card-head"><h2>Conta e escola</h2><span class="badge">Somente leitura</span></div>
        <div class="kv-list">
          ${linha('Nome completo', esc(conta.nome || '—'))}
          ${linha('CPF', '<span data-cpf>—</span>')}
          ${linha('Disciplina ministrada', conta.disciplinas.length ? esc(conta.disciplinas.join(', ')) : '—')}
          ${linha('Turmas ativas', conta.turmas.length ? esc(conta.turmas.map((t) => t.nome).join(', ')) : '—')}
          ${linha('Escola', esc(conta.escola || '—'))}
        </div>
      </section>

      <section class="card cfg-card">
        <div class="card-head"><h2>Envio de dados</h2></div>
        <p class="xs muted" style="margin:0 0 10px">Os dados da nuvem são sempre atualizados sozinhos. Aqui você escolhe quando enviar o que foi corrigido neste aparelho.</p>
        <div class="cfg-modos" role="radiogroup" aria-label="Quando enviar" data-modos></div>

        <div class="cfg-envio">
          <div class="row" style="gap:10px;min-width:0">
            <span data-bolinha></span>
            <span class="small" data-estado></span>
          </div>
          <div class="row wrap" style="gap:8px">
            <button class="btn btn-outline btn-sm" type="button" data-fila>${icon('list', 14)} Ver envios</button>
            <button class="btn btn-primary btn-sm" type="button" data-sincronizar>${icon('cloud', 14)} Sincronizar agora</button>
          </div>
        </div>
      </section>

      <section class="card cfg-card">
        <div class="card-head"><h2>Sessão</h2></div>
        <div class="row wrap" style="gap:8px">
          <button class="btn btn-outline" type="button" data-recarregar ${navigator.onLine ? '' : 'hidden'}>${icon('refresh', 16)} Recarregar aplicativo</button>
          <button class="btn btn-outline" type="button" data-sair>${icon('logout', 16)} Sair da sessão</button>
        </div>
        <p class="xs muted" style="margin:10px 0 0">Resultados ainda não enviados ficam guardados neste aparelho ao sair e seguem para a nuvem quando você entrar de novo.</p>
      </section>
    </div>`);

  /* ---- CPF mascarado: buscado na hora, nunca guardado no aparelho ---- */
  const campoCpf = root.querySelector('[data-cpf]');
  nuvem.cpfMascarado(sessao.professor_id).then((cpf) => {
    campoCpf.textContent = cpf || 'Indisponível';
  });

  /* ---- Modo de envio ---- */
  const caixaModos = root.querySelector('[data-modos]');
  function pintarModos() {
    const atual = store.modoDeEnvio();
    caixaModos.innerHTML = MODOS.map((m) => `
      <label class="cfg-modo ${m.id === atual ? 'on' : ''}">
        <input type="radio" name="modo-envio" value="${m.id}" ${m.id === atual ? 'checked' : ''} />
        <span class="cfg-modo-txt">
          <strong>${esc(m.rotulo)}${m.id === 'manual' ? ' <span class="badge">padrão</span>' : ''}</strong>
          <span class="xs muted">${esc(m.ajuda)}</span>
        </span>
      </label>`).join('');
  }
  pintarModos();
  caixaModos.addEventListener('change', (e) => {
    const v = e.target?.value;
    if (!v) return;
    store.definirModoDeEnvio(v);
    pintarModos();
    toast(`Envio: ${MODOS.find((m) => m.id === v).rotulo.toLowerCase()}.`, 'ok');
  });

  /* ---- Estado, bolinha e botões ---- */
  const bolinha = root.querySelector('[data-bolinha]');
  const textoEstado = root.querySelector('[data-estado]');
  const btnSync = root.querySelector('[data-sincronizar]');
  let ocupado = false;

  function pintarEstado() {
    const estado = store.estadoSincronizacao();
    textoEstado.textContent = estado.texto;
    btnSync.disabled = ocupado || !navigator.onLine;
  }
  bolinha.innerHTML = syncChip(store.estadoSincronizacao()); // a cor é mantida por atualizarChips() em app.js
  pintarEstado();
  const parar = store.aoMudarSincronizacao(pintarEstado);
  const aoRede = () => pintarEstado();
  window.addEventListener('online', aoRede);
  window.addEventListener('offline', aoRede);

  btnSync.addEventListener('click', async () => {
    ocupado = true;
    pintarEstado();
    try {
      const antes = store.totalNaFilaDeEnvio();
      await store.sincronizarAgora();
      const depois = store.totalNaFilaDeEnvio();
      if (!antes) toast('Nada para enviar.', 'ok');
      else if (!depois) toast('Tudo enviado.', 'ok');
      else toast(`${depois} item(ns) ainda não enviado(s). Veja em “Ver envios”.`, 'err');
    } catch (e) {
      toast('Não foi possível sincronizar agora.', 'err');
    } finally {
      ocupado = false;
      pintarEstado();
    }
  });
  root.querySelector('[data-fila]').addEventListener('click', () => abrirPainelFila());

  // O roteador chama `destroy` quando a tela sai: libera os ouvintes.
  return {
    node: root,
    destroy: () => {
      parar();
      window.removeEventListener('online', aoRede);
      window.removeEventListener('offline', aoRede);
    },
  };
}
