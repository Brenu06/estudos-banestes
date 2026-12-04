import { useState } from 'react';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, Tabs, useLoad, useToast } from '../components/ui.jsx';
import { ProvaEstrutura, CronogramaCertame } from '../components/Edital.jsx';
import { fmtDate, todayISO } from '../util.js';

function Tree({ nodes, depth = 0 }) {
  return nodes.map((n, i) => (
    <div key={i}>
      <div style={{ paddingLeft: depth * 20, fontWeight: depth === 0 ? 600 : 400, fontSize: '0.9rem', padding: '2px 0 2px ' + depth * 20 + 'px' }}>
        {n.code && <small className="muted">{n.code} </small>}{n.title}
      </div>
      {n.children?.length > 0 && <Tree nodes={n.children} depth={depth + 1} />}
    </div>
  ));
}

export default function Edital() {
  const { cid, api, info, reloadInfo } = useConcurso();
  const toast = useToast();
  const { data: syl, loading, reload } = useLoad(() => api.get('/syllabus'), [cid]);
  const { data: oficial } = useLoad(() => api.get('/syllabus/oficial'), [cid]);
  const [mode, setMode] = useState('disciplina');
  const [disc, setDisc] = useState(info.disciplines[0]?.id);
  const [text, setText] = useState('');
  const [splitCommas, setSplitCommas] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  const doPreview = async () => {
    setBusy(true);
    try {
      const r = await api.post('/syllabus/preview', { text, splitCommas, mode: mode === 'completo' ? 'completo' : undefined });
      setPreview(mode === 'completo' ? r : { items: [{ disciplineId: Number(disc), discipline: info.disciplines.find((d) => d.id === Number(disc)).name, tree: r.tree, count: r.count }], missing: [] });
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (items) => {
    const replacing = items.filter((it) => syl?.find((d) => d.id === it.disciplineId)?.topics.length);
    if (replacing.length && !confirm(`Isto substituirá o conteúdo já cadastrado de: ${replacing.map((r) => r.discipline).join(', ')}. O progresso vinculado aos tópicos antigos será perdido. Continuar?`)) return;
    try {
      const r = await api.post('/syllabus/import', { items });
      toast(`${r.imported} tópicos cadastrados`);
      setPreview(null);
      setText('');
      reload();
      reloadInfo();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const importJSON = async (file) => {
    try {
      const json = JSON.parse(await file.text());
      const items = (Array.isArray(json) ? json : json.edital || []).map((x) => {
        const d = info.disciplines.find((dd) => dd.name === x.discipline);
        if (!d) throw new Error(`Disciplina não encontrada neste concurso: ${x.discipline}`);
        return { disciplineId: d.id, discipline: d.name, tree: x.topics };
      });
      await doImport(items);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const restore = async (d) => {
    const alvo = d ? `“${d.name}”` : 'todas as disciplinas';
    if (!confirm(`Recarregar o texto oficial do edital em ${alvo}? Edições manuais nessas disciplinas e o progresso vinculado aos tópicos atuais serão substituídos.`)) return;
    try {
      const r = await api.post('/syllabus/restore', { disciplineIds: d ? [d.id] : [] });
      toast(`${r.imported} tópicos oficiais carregados`);
      reload();
      reloadInfo();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const c = info.concurso;
  const offCount = (name) => oficial?.disciplinas.find((x) => x.discipline === name)?.count;

  const exportJSON = async () => {
    const data = await api.get('/syllabus/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `edital-${cid}.json`;
    a.click();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Edital</h1>
          <p className="muted">{info.concurso.nomeCompleto} · {info.concurso.bancaNome}</p>
        </div>
        <div className="row">
          <label className="btn">Importar JSON<input type="file" accept="application/json" hidden onChange={(e) => e.target.files[0] && importJSON(e.target.files[0])} /></label>
          <button onClick={exportJSON}>Exportar JSON</button>
        </div>
      </div>

      <div className="grid g2">
        <Card title="Dados oficiais">
          <dl className="kv">
            <dt>Edital</dt><dd>{c.edital}</dd>
            <dt>Órgão</dt><dd>{c.orgao}</dd>
            <dt>Cargo</dt><dd>{c.cargo} · {c.nivel}</dd>
            <dt>Banca</dt><dd>{c.bancaNome}</dd>
            <dt>Prova objetiva</dt><dd>{fmtDate(c.dataProvaPadrao)} ({c.turnoProva}) · {c.cidadesProva.join(', ')}</dd>
            <dt>Vagas</dt><dd>{c.vagas}</dd>
            <dt>Remuneração</dt><dd>{c.remuneracao}</dd>
          </dl>
        </Card>
        <Card title="Estrutura da prova">
          <ProvaEstrutura prova={c.prova} />
        </Card>
      </div>

      <Card title="Cronograma do certame (Anexo V)">
        <CronogramaCertame concurso={c} hoje={todayISO()} />
      </Card>

      <Card title="Conteúdo programático (Anexo IV)" actions={oficial?.fonte && <button className="small" onClick={() => restore(null)}>Recarregar texto oficial</button>}>
        {oficial?.fonte && <p className="muted" style={{ marginTop: 0 }}>Carregado do texto oficial: {oficial.fonte}. A hierarquia (assunto › subtópico) segue a pontuação do edital, sem acréscimos nem resumos.</p>}
        {loading && !syl ? <Spinner /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Disciplina</th><th>Itens cadastrados</th><th>Subtópicos (unidades de estudo)</th><th></th></tr></thead>
              <tbody>
                {syl.map((d) => {
                  const off = offCount(d.name);
                  return (
                    <tr key={d.id}>
                      <td>{d.name}</td>
                      <td>{d.topics.length || <span className="badge red">pendente</span>}{off != null && d.topics.length !== off && <small className="muted"> (oficial: {off})</small>}</td>
                      <td>{d.topics.filter((t) => t.leaf).length}</td>
                      <td>{off != null && <button className="small ghost" onClick={() => restore(d)}>Restaurar oficial</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <details className="mt" open={!oficial?.fonte}>
          <summary style={{ cursor: 'pointer' }}><strong>Atualizar manualmente</strong> (retificação do edital, importação ou exportação)</summary>
          <div className="alert info mt">
            Cole o texto <strong>oficial</strong> do conteúdo programático. O sistema preserva o texto original de cada item e organiza a hierarquia
            (numeração “1, 1.1, 1.1.1”, marcadores, ou frases com “Assunto: subtópico; subtópico”). Revise a pré-visualização antes de confirmar.
          </div>
      <div className="grid g2 mt">
        <Card title="Cadastrar conteúdo">
          <Tabs tabs={[['disciplina', 'Por disciplina'], ['completo', 'Texto completo do edital']]} value={mode} onChange={(m) => { setMode(m); setPreview(null); }} />
          {mode === 'disciplina' ? (
            <label className="field mb"><span>Disciplina</span>
              <select value={disc} onChange={(e) => setDisc(e.target.value)}>{info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </label>
          ) : (
            <p className="muted" style={{ fontSize: '0.85rem' }}>Cole o trecho do edital com todas as disciplinas deste cargo; cada disciplina é localizada pelo nome (ex.: “LÍNGUA PORTUGUESA: …”).</p>
          )}
          <label className="field"><span>Texto do conteúdo programático</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 260 }} placeholder="Ex.: 1 Compreensão e interpretação de textos. 2 Tipologia textual. 3 Ortografia oficial. …" />
          </label>
          <label className="check mt"><input type="checkbox" checked={splitCommas} onChange={(e) => setSplitCommas(e.target.checked)} /> Dividir subtópicos também por vírgulas (quando o edital lista itens separados por vírgula após “:”)</label>
          <div className="row mt"><button className="primary" disabled={!text.trim() || busy} onClick={doPreview}>Pré-visualizar</button></div>
        </Card>

        <Card title="Pré-visualização">
          {!preview ? <p className="muted">A estrutura identificada aparecerá aqui.</p> : (
            <div className="stack">
              {preview.missing?.length > 0 && <div className="alert warn">Disciplinas não localizadas no texto: {preview.missing.join(', ')}.</div>}
              {preview.items.map((it) => (
                <div key={it.disciplineId}>
                  <strong>{it.discipline}</strong> <span className="badge">{it.count} itens</span>
                  <div style={{ maxHeight: 360, overflow: 'auto', marginTop: 6 }}><Tree nodes={it.tree} /></div>
                </div>
              ))}
              <div className="row"><button className="primary" onClick={() => doImport(preview.items)}>Confirmar e cadastrar</button><button onClick={() => setPreview(null)}>Descartar</button></div>
            </div>
          )}
        </Card>
      </div>
        </details>
      </Card>
    </div>
  );
}
