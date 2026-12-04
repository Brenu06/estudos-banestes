import { useEffect, useRef, useState } from 'react';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, useLoad, useToast } from '../components/ui.jsx';
import Markdown from '../components/Markdown.jsx';
import { useTopics } from './Questoes.jsx';

const TOOLS = [
  ['explicar', 'Explicar conteúdo'],
  ['resumir', 'Resumir assunto'],
  ['mapa_mental', 'Mapa mental'],
  ['exemplos', 'Exemplos práticos'],
  ['comparar', 'Comparar conceitos'],
  ['lacunas', 'Identificar lacunas'],
  ['recomendar', 'Recomendar reforço'],
];

export default function Assistente() {
  const { cid, api, info } = useConcurso();
  const toast = useToast();
  const { data: msgs, loading, setData, reload } = useLoad(() => api.get('/ai/messages'), [cid]);
  const syl = useTopics();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState({ action: 'explicar', disciplineId: '', topicId: '', extra: '' });
  const [toolOut, setToolOut] = useState(null);
  const end = useRef();
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs]);

  const send = async (e) => {
    e?.preventDefault();
    if (!text.trim()) return;
    const msg = text;
    setText('');
    setData((m) => [...(m || []), { id: 'tmp', role: 'user', content: msg }]);
    setBusy(true);
    try {
      await api.post('/ai/chat', { message: msg });
      reload();
    } catch (err) {
      toast(err.message, 'error');
      reload();
    } finally {
      setBusy(false);
    }
  };
  const runTool = async () => {
    setBusy(true);
    setToolOut(null);
    try {
      const r = await api.post('/ai/tool', { action: tool.action, topicId: tool.topicId || null, extra: tool.extra });
      setToolOut(r.text);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const topics = syl.data?.find((d) => d.id === Number(tool.disciplineId))?.topics || [];
  const needsTopic = !['lacunas', 'recomendar'].includes(tool.action);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Assistente de estudos (IA)</h1>
          <p className="muted">Professor particular especializado no edital de {info.concurso.nome}. Ele indica fonte e versão ao tratar de leis e normas, e não inventa dados normativos. Confira sempre a redação vigente.</p>
        </div>
      </div>
      {!info.ai.configured && (
        <div className="alert warn">
          <strong>Integração com IA não configurada.</strong> Defina a variável de ambiente <code>ANTHROPIC_API_KEY</code> no servidor e reinicie a aplicação (instruções no README). O restante da plataforma funciona normalmente sem ela.
        </div>
      )}
      <div className="grid g3">
        <Card title="Ferramentas">
          <div className="stack" style={{ gap: 10 }}>
            <label className="field"><span>Ação</span><select value={tool.action} onChange={(e) => setTool({ ...tool, action: e.target.value })}>{TOOLS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            {needsTopic && (
              <>
                <label className="field"><span>Disciplina</span><select value={tool.disciplineId} onChange={(e) => setTool({ ...tool, disciplineId: e.target.value, topicId: '' })}><option value="">—</option>{info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
                <label className="field"><span>Conteúdo do edital</span><select value={tool.topicId} onChange={(e) => setTool({ ...tool, topicId: e.target.value })}><option value="">—</option>{topics.map((t) => <option key={t.id} value={t.id}>{'— '.repeat(t.depth)}{t.title.slice(0, 70)}</option>)}</select></label>
                <label className="field"><span>{tool.action === 'comparar' ? 'Conceitos a comparar' : 'Ou descreva o tema'}</span><input value={tool.extra} onChange={(e) => setTool({ ...tool, extra: e.target.value })} placeholder={tool.action === 'comparar' ? 'Ex.: juros nominais × efetivos' : ''} /></label>
              </>
            )}
            <button className="primary" disabled={busy || !info.ai.configured || (needsTopic && !tool.topicId && !tool.extra)} onClick={runTool}>{busy ? 'Processando…' : 'Executar'}</button>
            <small className="muted">Questões inéditas: use a aba “Questões” de cada conteúdo. Flashcards: página Flashcards › Gerar com IA. Questões erradas: botão “Explicar com IA”.</small>
          </div>
        </Card>
        <Card title="Conversa" className="span2" actions={<button className="small ghost" onClick={async () => { if (confirm('Apagar a conversa?')) { await api.del('/ai/messages'); reload(); } }}>Limpar</button>}>
          {toolOut && (
            <div className="card mb" style={{ background: 'var(--surface-2)' }}>
              <div className="row between"><strong>Resultado</strong><button className="small ghost" onClick={() => setToolOut(null)}>✕</button></div>
              <Markdown text={toolOut} />
            </div>
          )}
          <div className="chat" style={{ maxHeight: 520, overflowY: 'auto' }}>
            {loading && !msgs ? <Spinner /> : msgs?.length ? msgs.map((m) => (
              <div key={m.id} className={`bubble ${m.role}`}>{m.role === 'assistant' ? <Markdown text={m.content} /> : m.content}</div>
            )) : <p className="muted">Pergunte qualquer coisa sobre o conteúdo do edital. Ex.: “Explique a diferença entre CDB e LCI”, “Monte um plano de revisão para Banco de Dados”.</p>}
            {busy && <div className="bubble assistant"><small>Pensando…</small></div>}
            <div ref={end} />
          </div>
          <form className="row mt" onSubmit={send}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} placeholder="Digite sua pergunta… (Enter envia, Shift+Enter quebra linha)" style={{ minHeight: 60, flex: 1 }} disabled={!info.ai.configured} />
            <button className="primary" disabled={busy || !text.trim() || !info.ai.configured}>Enviar</button>
          </form>
        </Card>
      </div>
    </div>
  );
}
