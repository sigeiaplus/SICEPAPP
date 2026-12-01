/* ============================================================
   SICEP+ · Tempo real (Supabase Realtime, protocolo Phoenix) — sem biblioteca externa.

   Só AVISA que algo mudou: quem recebe o aviso busca o dado pelo caminho normal (consulta
   incremental), que já tem as regras de conflito. Assim o canal nunca grava nada nem
   sobrescreve estado local.

   - Reconecta sozinho com espera crescente (1 s … 30 s).
   - Se o servidor recusar a assinatura (tabela fora da publicação, RLS), desiste e deixa
     o app na consulta periódica — nada quebra.
   - Sem WebSocket no navegador: não faz nada.
   ============================================================ */

const HEARTBEAT_MS = 25000;
const ESPERA_MAX_MS = 30000;

/**
 * `opcoes`: { url (https://x.supabase.co), apikey, tabelas: [...], aoEvento({tabela, tipo, id, linha}),
 *             aoEstado?(estado: 'conectando'|'conectado'|'fora'|'recusado'), WebSocketImpl? }
 * Devolve { parar() }.
 */
export function iniciarTempoReal(opcoes) {
  const Impl = opcoes.WebSocketImpl || globalThis.WebSocket;
  if (!Impl || !opcoes.url || !opcoes.apikey) return { parar() {} };

  const base = String(opcoes.url).replace(/\/+$/, '').replace(/^http/i, 'ws');
  const endereco = `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(opcoes.apikey)}&vsn=1.0.0`;
  const topico = 'realtime:sicep-sync';

  let socket = null;
  let ref = 0;
  let batida = null;
  let religar = null;
  let falhas = 0;
  let parado = false;
  const estado = (e) => { try { opcoes.aoEstado?.(e); } catch (x) { /* ignora */ } };
  const enviar = (msg) => { try { socket?.send(JSON.stringify({ ...msg, ref: String((ref += 1)) })); } catch (e) { /* ignora */ } };

  function limpar() { clearInterval(batida); batida = null; }

  function agendarReconexao() {
    if (parado) return;
    clearTimeout(religar);
    const espera = Math.min(ESPERA_MAX_MS, 1000 * 2 ** falhas);
    falhas += 1;
    religar = setTimeout(conectar, espera);
  }

  function conectar() {
    if (parado) return;
    estado('conectando');
    try { socket = new Impl(endereco); } catch (e) { estado('fora'); agendarReconexao(); return; }

    socket.onopen = () => {
      enviar({
        topic: topico,
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { ack: false, self: false },
            presence: { key: '' },
            postgres_changes: opcoes.tabelas.map((table) => ({ event: '*', schema: 'public', table })),
          },
          access_token: opcoes.apikey,
        },
      });
      batida = setInterval(() => enviar({ topic: 'phoenix', event: 'heartbeat', payload: {} }), HEARTBEAT_MS);
    };

    socket.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch (e) { return; }
      if (m.topic !== topico) return;

      if (m.event === 'phx_reply' && m.payload?.status === 'error') {
        // Assinatura recusada (tabela não publicada, RLS...): não insiste.
        console.warn('[SICEP+] tempo real recusado:', JSON.stringify(m.payload.response || {}).slice(0, 200));
        parado = true; limpar(); estado('recusado');
        try { socket.close(); } catch (e) { /* ignora */ }
        return;
      }
      if (m.event === 'phx_reply' && m.payload?.status === 'ok' && m.payload.response?.postgres_changes) {
        falhas = 0; estado('conectado'); return;
      }
      if (m.event === 'postgres_changes') {
        const d = m.payload?.data;
        if (!d?.table) return;
        try {
          opcoes.aoEvento({ tabela: d.table, tipo: d.type, id: d.record?.id ?? d.old_record?.id ?? null, linha: d.record || null });
        } catch (e) { console.warn('[SICEP+] aoEvento', e); }
      }
    };

    socket.onclose = () => { limpar(); if (!parado) { estado('fora'); agendarReconexao(); } };
    socket.onerror = () => { /* o onclose cuida da reconexão */ };
  }

  conectar();
  return {
    parar() {
      parado = true; limpar(); clearTimeout(religar);
      try { socket?.close(); } catch (e) { /* ignora */ }
    },
  };
}
