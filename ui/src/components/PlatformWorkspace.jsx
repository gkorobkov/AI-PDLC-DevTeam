import React, { useEffect, useRef, useState } from 'react';
import { APP_ICONS, getSectionIcon } from '../icons';
import EmojiIcon from './EmojiIcon';

const paths = { workflow: '/api/runs', tools: '/api/tools/query', knowledge: '/api/knowledge/ask' };
const terminal = new Set(['completed', 'failed', 'interrupted']);

async function request(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${response.status}`);
  return data;
}

export default function PlatformWorkspace({ locale, initialPrompt = '' }) {
  const ru = locale === 'ru';
  const [scenario, setScenario] = useState('workflow');
  const [prompt, setPrompt] = useState(initialPrompt);
  const [run, setRun] = useState(null);
  const [artifacts, setArtifacts] = useState([]);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState(false);
  const generation = useRef(0);
  const runId = run?.run_id;
  const running = runId && !terminal.has(run.status);

  useEffect(() => () => { generation.current += 1; }, []);

  useEffect(() => {
    if (!running) return undefined;
    let cancelled = false;
    let timer;
    const poll = async () => {
      try {
        const [current, output] = await Promise.all([request(`/api/runs/${runId}`), request(`/api/runs/${runId}/artifacts`)]);
        if (cancelled) return;
        setError('');
        setRun(current);
        setArtifacts(output);
        if (!terminal.has(current.status)) timer = setTimeout(poll, 1200);
      } catch (failure) {
        if (!cancelled) {
          setError(failure.message);
          timer = setTimeout(poll, 4000);
        }
      }
    };
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [runId, running]);

  const start = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const token = ++generation.current;
    try {
      const created = await request(paths[scenario], { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
      if (token !== generation.current) return;
      setArtifacts([]);
      setRun(created);
    } catch (failure) { if (token === generation.current) setError(failure.message); }
    finally { if (token === generation.current) setBusy(false); }
  };

  const loadHistory = async () => {
    try {
      setError('');
      setHistory(await request('/api/runs'));
    } catch (failure) { setError(failure.message); }
  };
  const selectRun = async (id) => {
    const token = ++generation.current;
    try {
      setError('');
      const [selected, output] = await Promise.all([request(`/api/runs/${id}`), request(`/api/runs/${id}/artifacts`)]);
      if (token === generation.current) { setRun(selected); setArtifacts(output); }
    } catch (failure) { if (token === generation.current) setError(failure.message); }
  };

  return (
    <details className="platform-workspace stage-card">
      <summary>{ru ? 'Серверные AI-сценарии и история запусков' : 'Backend AI scenarios and run history'}</summary>
      <div className="platform-workspace-body">
        <form onSubmit={start} className="platform-form">
          <label>{ru ? 'Сценарий' : 'Scenario'}
            <select value={scenario} onChange={(event) => setScenario(event.target.value)} disabled={busy || Boolean(running)}>
              <option value="workflow">Multi-Agent PDLC</option>
              <option value="tools">Agent with Tools</option>
              <option value="knowledge">RAG Knowledge Agent</option>
            </select>
          </label>
          <label>{ru ? 'Бизнес-идея или вопрос' : 'Business idea or question'}
            <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} required maxLength={12000} rows={4} />
          </label>
          {initialPrompt && <button className="btn btn-secondary" type="button" onClick={() => setPrompt(initialPrompt)}>{ru ? 'Взять бизнес-идею из текущего этапа' : 'Use business idea from current stage'}</button>}
          <label className="platform-approval"><input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} />
            {ru ? 'Разрешаю генерацию черновиков. Код и решения требуют проверки человеком.' : 'Generate drafts only. Code and decisions require human review.'}
          </label>
          <div className="platform-actions">
            <button className="btn btn-primary" type="submit" disabled={!approved || !prompt.trim() || busy || Boolean(running)}>{ru ? 'Запустить сценарий' : 'Start scenario'}</button>
            <button className="btn btn-secondary" type="button" onClick={loadHistory}>{ru ? 'Обновить историю' : 'Refresh history'}</button>
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
        {run && <section className="platform-results" aria-label={ru ? 'Результаты запуска' : 'Run results'}>
          <p role="status"><strong>{run.mode?.toUpperCase()}</strong> · {run.status} · {run.current_step || run.kind || scenario}</p>
          <p className="muted">run_id: {run.run_id}</p>
          {run.error && <p role="alert">{run.error}</p>}
          {artifacts.map((artifact) => <article key={artifact.agent_id}>
            <h3 className="icon-label"><EmojiIcon icon={getSectionIcon(artifact.agent_id) || (artifact.agent_id === 'knowledge-agent' ? APP_ICONS.knowledgeBase : '')} />{artifact.agent_id}</h3>
            {artifact.content.summary && <p>{artifact.content.summary}</p>}
            {artifact.content.details && <ul>{artifact.content.details.map((detail, i) => <li key={i}>{detail}</li>)}</ul>}
            {artifact.content.answer && <p className="platform-answer">{artifact.content.answer}</p>}
            {artifact.content.sources && <p>{ru ? 'Источники' : 'Sources'}: {artifact.content.sources.join(', ')}</p>}
            {artifact.content.tool_calls && <pre>{JSON.stringify(artifact.content.tool_calls, null, 2)}</pre>}
            {artifact.content.files?.map((file) => <div key={file.path}><strong>{file.path}</strong><pre><code>{file.content}</code></pre></div>)}
          </article>)}
        </section>}
        {history.length > 0 && <section aria-label={ru ? 'История запусков' : 'Run history'}><ul>{history.map((item) => <li key={item.run_id}>
          <button className="btn btn-secondary" type="button" onClick={() => selectRun(item.run_id)}>{item.created_at} · {item.kind} · {item.mode.toUpperCase()} · {item.status}</button>
        </li>)}</ul></section>}
      </div>
    </details>
  );
}
