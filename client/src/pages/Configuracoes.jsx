import { useEffect, useState } from 'react';
import { api as rootApi } from '../api.js';
import { useAuth, useConcurso } from '../context.jsx';
import { Card, useToast } from '../components/ui.jsx';
import { WD_SHORT } from '../util.js';

export default function Configuracoes() {
  const { cid, api, info, reloadInfo } = useConcurso();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [s, setS] = useState(info.settings);
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ currentPassword: '', password: '' });
  const [dirty, setDirty] = useState(false);
  useEffect(() => setS(info.settings), [info.settings]);

  const upd = (patch) => { setS({ ...s, ...patch }); setDirty(true); };
  const num = (v) => (v === '' ? '' : Number(v));

  const save = async () => {
    try {
      await api.put('/settings', s);
      await reloadInfo();
      setDirty(false);
      if (confirm('Configurações salvas. Deseja regenerar o cronograma agora com os novos parâmetros? (atividades concluídas são mantidas)')) {
        try {
          const r = await api.post('/schedule/generate', {});
          toast(`Cronograma regenerado: ${r.itens} atividades${r.avisos.length ? ' – ' + r.avisos.join(' ') : ''}`, r.avisos.length ? 'error' : 'ok');
        } catch (e) {
          toast(e.message, 'error');
        }
      } else toast('Configurações salvas');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const est = s.estruturaProva || { duracaoMin: '', alternativas: 5, disciplinas: info.disciplines.map((d) => ({ disciplineId: d.id, questoes: '', peso: '' })), notaMinimaTotal: '', regras: '', fonte: '' };
  const setEst = (patch) => upd({ estruturaProva: { ...est, ...patch } });
  const estRow = (id) => est.disciplinas.find((d) => d.disciplineId === id) || { disciplineId: id, questoes: '', peso: '' };
  const setEstRow = (id, patch) => setEst({ disciplinas: info.disciplines.map((d) => (d.id === id ? { ...estRow(d.id), ...patch } : estRow(d.id))) });

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>Configurações</h1><p className="muted">Parâmetros de {info.concurso.nome}. Os dois concursos têm configurações independentes.</p></div>
        <div className="row">
          <a className="btn" href={`/api/c/${cid}/export`}>Exportar todos os dados (JSON)</a>
          <button className="primary" disabled={!dirty} onClick={save}>Salvar alterações</button>
        </div>
      </div>

      <div className="grid g2">
        <Card title="Usuário">
          <div className="stack" style={{ gap: 10 }}>
            <label className="field"><span>Nome</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="small" onClick={async () => { setUser(await rootApi.put('/auth/me', { name })); toast('Nome atualizado'); }}>Salvar nome</button>
            <hr />
            <label className="field"><span>Senha atual</span><input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" /></label>
            <label className="field"><span>Nova senha (mín. 8 caracteres)</span><input type="password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} autoComplete="new-password" /></label>
            <button className="small" disabled={!pw.password} onClick={async () => { try { await rootApi.put('/auth/me', pw); setPw({ currentPassword: '', password: '' }); toast('Senha alterada'); } catch (e) { toast(e.message, 'error'); } }}>Alterar senha</button>
          </div>
        </Card>

        <Card title="Prova e período de estudos">
          <div className="grid g2">
            <label className="field"><span>Data da prova</span><input type="date" value={s.dataProva} onChange={(e) => upd({ dataProva: e.target.value })} /></label>
            <label className="field"><span>Início do planejamento</span><input type="date" value={s.dataInicio || ''} onChange={(e) => upd({ dataInicio: e.target.value || null })} /></label>
            <label className="field"><span>Horário preferido de estudo</span><input type="time" value={s.horarioPreferido} onChange={(e) => upd({ horarioPreferido: e.target.value })} /></label>
            <label className="field"><span>Dias finais só de revisão/simulados</span><input type="number" min="0" value={s.diasFinaisRevisao} onChange={(e) => upd({ diasFinaisRevisao: num(e.target.value) })} /></label>
          </div>
          {cid === 'analista' && <small className="muted">A data padrão deste cargo veio de notícias sobre o edital de nível superior; confirme no edital oficial.</small>}
        </Card>

        <Card title="Tempo disponível por dia (minutos)">
          <div className="grid g4" style={{ gap: 8 }}>
            {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
              <label key={wd} className="field"><span>{WD_SHORT[wd]}</span><input type="number" min="0" step="10" value={s.minutosPorDia[wd]} onChange={(e) => upd({ minutosPorDia: { ...s.minutosPorDia, [wd]: num(e.target.value) } })} /></label>
            ))}
          </div>
          <h4 className="mt">Períodos de férias (carga ampliada)</h4>
          {(s.ferias || []).map((f, i) => (
            <div key={i} className="row" style={{ marginBottom: 6 }}>
              <input type="date" value={f.inicio} onChange={(e) => upd({ ferias: s.ferias.map((x, j) => (j === i ? { ...x, inicio: e.target.value } : x)) })} style={{ width: 150 }} />
              <span>a</span>
              <input type="date" value={f.fim} onChange={(e) => upd({ ferias: s.ferias.map((x, j) => (j === i ? { ...x, fim: e.target.value } : x)) })} style={{ width: 150 }} />
              <input type="number" min="0" step="10" value={f.minutos} onChange={(e) => upd({ ferias: s.ferias.map((x, j) => (j === i ? { ...x, minutos: num(e.target.value) } : x)) })} style={{ width: 90 }} aria-label="Minutos por dia" />
              <span>min/dia</span>
              <button className="small ghost danger" onClick={() => upd({ ferias: s.ferias.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <button className="small" onClick={() => upd({ ferias: [...(s.ferias || []), { inicio: '', fim: '', minutos: 240 }] })}>+ Adicionar férias</button>
          <h4 className="mt">Dias sem estudo</h4>
          <div className="row" style={{ gap: 6 }}>
            {(s.diasSemEstudo || []).map((d) => <span key={d} className="badge">{d.split('-').reverse().join('/')} <button className="small ghost" style={{ padding: 0 }} onClick={() => upd({ diasSemEstudo: s.diasSemEstudo.filter((x) => x !== d) })}>✕</button></span>)}
            <input type="date" style={{ width: 160 }} onChange={(e) => e.target.value && !s.diasSemEstudo?.includes(e.target.value) && upd({ diasSemEstudo: [...(s.diasSemEstudo || []), e.target.value].sort() })} aria-label="Adicionar dia sem estudo" />
          </div>
        </Card>

        <Card title="Distribuição das disciplinas">
          <div className="grid g2">
            <label className="field"><span>Estratégia</span><select value={s.distribuicao} onChange={(e) => upd({ distribuicao: e.target.value })}><option value="intercalada">Intercalada (várias disciplinas por dia)</option><option value="sequencial">Sequencial (uma disciplina por vez)</option></select></label>
            <label className="field"><span>Máx. de disciplinas por dia</span><input type="number" min="1" max="6" value={s.maxDisciplinasDia} onChange={(e) => upd({ maxDisciplinasDia: num(e.target.value) })} /></label>
            <label className="field"><span>Duração de referência por subtópico (min)</span><input type="number" min="15" step="5" value={s.duracaoBaseTopico} onChange={(e) => upd({ duracaoBaseTopico: num(e.target.value) })} /></label>
            <label className="field"><span>% do tempo diário para revisões</span><input type="number" min="0" max="60" value={s.percentualRevisao} onChange={(e) => upd({ percentualRevisao: num(e.target.value) })} /></label>
          </div>
          <h4 className="mt">Prioridade por disciplina (sua preferência)</h4>
          <p className="muted" style={{ fontSize: '0.82rem' }}>Multiplicador de tempo (1 = normal). Não representa peso oficial do edital – ajuste conforme sua estratégia ou com base nos pesos publicados.</p>
          {info.disciplines.map((d) => (
            <div key={d.id} className="row between" style={{ marginBottom: 4 }}>
              <small style={{ flex: 1 }}>{d.name}</small>
              <select value={s.pesosDisciplinas?.[d.id] ?? 1} onChange={(e) => upd({ pesosDisciplinas: { ...s.pesosDisciplinas, [d.id]: Number(e.target.value) } })} style={{ width: 110 }}>
                {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((v) => <option key={v} value={v}>{v}×</option>)}
              </select>
            </div>
          ))}
        </Card>

        <Card title="Revisões e simulados">
          <label className="field"><span>Intervalos da revisão espaçada (dias, separados por vírgula)</span>
            <input value={(s.intervalosRevisao || []).join(', ')} onChange={(e) => upd({ intervalosRevisao: e.target.value.split(',').map((x) => Number(x.trim())).filter((x) => x > 0) })} />
          </label>
          <div className="grid g3 mt">
            <label className="field"><span>Simulados periódicos</span><select value={s.simulados.frequencia} onChange={(e) => upd({ simulados: { ...s.simulados, frequencia: e.target.value } })}><option value="semanal">Semanal</option><option value="quinzenal">Quinzenal</option><option value="mensal">Mensal</option><option value="nenhum">Nenhum</option></select></label>
            <label className="field"><span>Dia da semana</span><select value={s.simulados.diaSemana} onChange={(e) => upd({ simulados: { ...s.simulados, diaSemana: Number(e.target.value) } })}>{WD_SHORT.map((w, i) => <option key={i} value={i}>{w}</option>)}</select></label>
            <label className="field"><span>Duração (min)</span><input type="number" min="15" value={s.simulados.minutos} onChange={(e) => upd({ simulados: { ...s.simulados, minutos: num(e.target.value) } })} /></label>
          </div>
        </Card>

        <Card title="Metas e indicadores">
          <div className="grid g3">
            <label className="field"><span>Meta de questões por dia</span><input type="number" min="0" value={s.metaQuestoesDia} onChange={(e) => upd({ metaQuestoesDia: num(e.target.value) })} /></label>
            <label className="field"><span>Meta de horas por semana</span><input type="number" min="0" value={s.metaHorasSemana} onChange={(e) => upd({ metaHorasSemana: num(e.target.value) })} /></label>
            <label className="field"><span>Mín. de questões para medir domínio</span><input type="number" min="3" value={s.minQuestoesDominio} onChange={(e) => upd({ minQuestoesDominio: num(e.target.value) })} /></label>
          </div>
        </Card>

        <Card title="Notificações">
          <div className="stack" style={{ gap: 8 }}>
            {[['revisoes', 'Lembrar revisões pendentes'], ['atrasos', 'Avisar sobre atividades atrasadas'], ['simulados', 'Lembrar simulados programados']].map(([k, l]) => (
              <label key={k} className="check"><input type="checkbox" checked={!!s.notificacoes[k]} onChange={(e) => upd({ notificacoes: { ...s.notificacoes, [k]: e.target.checked } })} /> {l}</label>
            ))}
            <button className="small" onClick={async () => { const p = await Notification?.requestPermission?.(); toast(p === 'granted' ? 'Notificações do navegador ativadas' : 'Permissão não concedida', p === 'granted' ? 'ok' : 'error'); }}>Permitir notificações no navegador</button>
            <small className="muted">Os lembretes aparecem ao abrir a plataforma (notificações do navegador, sem envio de e-mail).</small>
          </div>
        </Card>
      </div>

      <Card title="Estrutura da prova (conforme o edital)">
        <p className="muted" style={{ fontSize: '0.85rem' }}>
          Preencha com os dados <strong>oficiais</strong> do edital para habilitar o simulado completo. O sistema não presume número de questões, pesos, duração ou critérios de aprovação.
          Deixe em branco o que o edital não definir.
        </p>
        <div className="grid g4">
          <label className="field"><span>Duração da prova (min)</span><input type="number" min="0" value={est.duracaoMin} onChange={(e) => setEst({ duracaoMin: num(e.target.value) })} /></label>
          <label className="field"><span>Alternativas por questão</span><input type="number" min="2" max="5" value={est.alternativas} onChange={(e) => setEst({ alternativas: num(e.target.value) })} /></label>
          <label className="field"><span>Nota mínima total (se definida)</span><input type="number" min="0" step="0.01" value={est.notaMinimaTotal} onChange={(e) => setEst({ notaMinimaTotal: e.target.value })} /></label>
          <label className="field"><span>Fonte (item do edital)</span><input value={est.fonte || ''} onChange={(e) => setEst({ fonte: e.target.value })} placeholder="Ex.: Edital 01/2026, item 9" /></label>
        </div>
        <table className="table mt">
          <thead><tr><th>Disciplina</th><th>Nº de questões</th><th>Peso</th></tr></thead>
          <tbody>
            {info.disciplines.map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td>
                <td><input type="number" min="0" value={estRow(d.id).questoes} onChange={(e) => setEstRow(d.id, { questoes: num(e.target.value) })} style={{ width: 100 }} /></td>
                <td><input type="number" min="0" step="0.1" value={estRow(d.id).peso} onChange={(e) => setEstRow(d.id, { peso: num(e.target.value) })} style={{ width: 100 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="field mt"><span>Regras de pontuação e critérios de aprovação (texto do edital)</span><textarea value={est.regras || ''} onChange={(e) => setEst({ regras: e.target.value })} /></label>
        <div className="row mt">
          <button className="small ghost danger" onClick={() => upd({ estruturaProva: null })}>Limpar estrutura</button>
        </div>
      </Card>
      {dirty && <div className="row" style={{ position: 'sticky', bottom: 12, justifyContent: 'flex-end' }}><button className="primary" onClick={save}>Salvar alterações</button></div>}
    </div>
  );
}
