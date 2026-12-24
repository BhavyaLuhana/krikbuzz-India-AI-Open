import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import './community.css';

const API = '/api/matches/demo';
const KEY = 'krikbuzz.session';
const BUCKETS = ['0-5', '6-10', '11+'];
const targetKey = t => t ? t.innings + ':' + t.over : '';
const initials = name => (name || 'Fan').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
let session = readSession();

function readSession() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY));
    const claims = JSON.parse(atob(value.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return value.user?.id && claims.exp * 1000 > Date.now() ? value : null;
  } catch { return null; }
}
function saveSession(value) {
  session = value;
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch { /* In-memory session remains available. */ }
  window.dispatchEvent(new Event('kb:session'));
}
function useSession() {
  const [value, setValue] = useState(session);
  useEffect(() => {
    const update = () => setValue(session);
    const sync = e => { if (e.key === KEY || e.key === null) { session = readSession(); update(); } };
    window.addEventListener('kb:session', update);
    window.addEventListener('storage', sync);
    update();
    return () => { window.removeEventListener('kb:session', update); window.removeEventListener('storage', sync); };
  }, []);
  return value;
}
const login = () => window.dispatchEvent(new Event('kb:login'));

async function request(url, { token, body, signal } = {}) {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token && session?.token === token) saveSession(null);
    throw Object.assign(new Error(data?.error || 'Request failed. Please try again.'), { status: response.status });
  }
  return data;
}

export function Account() {
  const current = useSession();
  const dialog = useRef(null);
  const focus = useRef(null);
  const heading = useId();
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const show = useCallback(() => {
    if (dialog.current?.open) return;
    focus.current = document.activeElement;
    setSignup(false); setError(''); setPassword('');
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    window.addEventListener('kb:login', show);
    return () => window.removeEventListener('kb:login', show);
  }, [show]);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      saveSession(await request('/api/auth/' + (signup ? 'signup' : 'login'), {
        body: { email: email.trim(), password, ...(signup ? { name: name.trim() } : {}) },
      }));
      dialog.current?.close();
    } catch (failure) { setError(failure.status === 401 ? 'Email or password is incorrect.' : failure.message); }
    finally { setBusy(false); }
  }
  return <div className="kb-account">
    {current ? <div className="kb-account-user"><span className="kb-account-avatar">{initials(current.user.name)}</span><span className="kb-account-name" title={current.user.name}>{current.user.name}</span><button className="kb-account-out" onClick={() => saveSession(null)}>Sign out</button></div> : <button className="kb-account-trigger" onClick={show}>◎ Sign in</button>}
    <dialog ref={dialog} className="kb-dialog" aria-labelledby={heading} onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => {
      setPassword('');
      if (focus.current?.isConnected) focus.current.focus();
      else document.querySelector('.kb-account button')?.focus();
    }}>
      <div className="kb-dialog-header"><strong>krik<span>buzz.</span></strong><button type="button" aria-label="Close account dialog" disabled={busy} onClick={() => dialog.current.close()}>×</button></div>
      <div className="kb-dialog-body"><h2 id={heading}>{signup ? 'Join the match.' : 'Welcome back.'}</h2><p>Make predictions, earn points and talk cricket with other fans.</p>
        <form className="kb-auth-form" onSubmit={submit}>
          {signup && <label>Display name<input required maxLength={80} autoComplete="nickname" value={name} onChange={e => setName(e.target.value)}/></label>}
          <label>Email<input type="email" required maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}/></label>
          <label>Password<input type="password" required minLength={8} maxLength={128} autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)}/></label>
          {error && <p className="kb-error" role="alert">{error}</p>}
          <button className="kb-primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</button>
        </form>
        <div className="kb-auth-switch">{signup ? 'Already a member?' : 'New to Krikbuzz?'} <button className="kb-link" disabled={busy} onClick={() => { setSignup(!signup); setError(''); }}>{signup ? 'Sign in' : 'Create an account'}</button></div>
      </div>
    </dialog>
  </div>;
}
function ended(score) {
  return score && (score.legalBalls >= 30 || score.wickets >= 10 || (score.target != null && score.runs >= score.target));
}
function guestTarget(snapshot) {
  const score = snapshot?.score;
  if (!score) return null;
  if (Object.hasOwn(snapshot, 'predictionTarget')) return snapshot.predictionTarget;
  if (Object.hasOwn(score, 'predictionTarget')) return score.predictionTarget;
  const ball = snapshot.recent?.at(-1);
  const currentOver = Math.floor(score.legalBalls / 6);
  const started = score.legalBalls % 6 !== 0 || (ball?.innings === score.innings && ball.over === currentOver);
  const over = currentOver + Number(started);
  return ended(score) || over >= 5 ? { innings: score.innings + 1, over: 0 } : { innings: score.innings, over };
}
function useResource(load, deps, merge) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [revision, setRevision] = useState(0);
  const version = useRef(0);
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  const update = useCallback(data => {
    version.current++;
    setState(old => ({ ...old, data: typeof data === 'function' ? data(old.data) : data }));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const start = version.current;
    setState(old => ({ ...old, loading: true, error: '' }));
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState(old => ({ ...old, data: start === version.current ? data : merge ? merge(data, old.data) : old.data, loading: false, error: '' }));
    }).catch(error => {
      if (!controller.signal.aborted) setState(old => ({ ...old, loading: false, error: error.message }));
    });
    return () => controller.abort();
  }, [...deps, revision]);
  return { ...state, refresh, update };
}
function Notice({ resource }) {
  if (resource.error) return <p className="kb-error kb-notice" role="alert">{resource.error} <button className="kb-link" onClick={resource.refresh}>Retry</button></p>;
  if (resource.loading && !resource.data) return <p className="kb-notice" role="status">Loading…</p>;
  return null;
}
function bucketLabel(bucket) { return Number.isInteger(bucket) ? BUCKETS[bucket] ?? String(bucket) : String(bucket); }
function Prediction({ resource, current, status, target, score, submitPick }) {
  const key = targetKey(target);
  const [choice, setChoice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const selection = choice?.key === key ? choice.bucket : null;
  const records = current ? resource.data?.predictions ?? [] : [];
  const existing = records.find(record => targetKey(record) === key) ??
    (submitted?.key === key && submitted.token === current?.token ? submitted : null);
  const recent = [...records].sort((a, b) => b.innings - a.innings || b.over - a.over).slice(0, 3);
  const available = target && status === 'live' && !resource.loading && !resource.error;
  async function submit(e) {
    e.preventDefault();
    if (!current) { login(); return; }
    if (!available || selection === null || existing || busy) return;
    setBusy(true); setError(null);
    try {
      await submitPick({ ...target, bucket: selection }, current.token);
      setSubmitted({ key, token: current.token, bucket: selection });
    } catch (failure) {
      setError({ key, text: failure.status === 409 ? 'This over has locked or you already entered. Picks refreshed.' : failure.message });
    } finally { setBusy(false); }
  }
  return <section className="kb-card kb-predict" aria-label="Over predictions">
    <div className="kb-predict-top"><span className="kb-mini-icon" aria-hidden="true">↗</span><div><span className="kb-kicker">PREDICT &amp; PLAY</span><h2>Call the next over.</h2></div><span className="kb-points-tag">+10 pts</span></div>
    <div className="kb-predict-body"><div className="kb-target-line"><strong>{target ? (score && target.innings > score.innings ? 'Next innings · ' : '') + 'Over ' + (target.over + 1) : 'Next over'}</strong><span className={'kb-target-tag' + (available ? ' kb-open' : '')}>{resource.loading ? 'CHECKING' : available ? 'PICKS OPEN' : target ? 'SYNCING' : 'CLOSED'}</span></div>
      <p>{target ? 'How many runs, including extras? Pick before the over starts.' : resource.loading ? 'Finding the next available over.' : 'New picks open when the next innings begins.'}</p>
      <Notice resource={resource}/>
      {target && <form onSubmit={submit}>
        <fieldset className="kb-buckets" disabled={!available || busy || !!existing}><legend className="kb-sr">Choose run range</legend>
          {BUCKETS.map(bucket => <label key={bucket} className={(existing ? bucketLabel(existing.bucket) : selection) === bucket ? 'kb-bucket kb-selected' : 'kb-bucket'}><input type="radio" name="kb-run-bucket" value={bucket} checked={(existing ? bucketLabel(existing.bucket) : selection) === bucket} onChange={() => setChoice({ key, bucket })}/><strong>{bucket}</strong><small>runs</small></label>)}
        </fieldset>
        <button className="kb-primary kb-pick-button" disabled={busy || !!existing || (current && (!available || selection === null))}>{existing ? '✓ Pick locked' : busy ? 'Locking pick…' : current ? 'Lock my pick' : 'Sign in to predict'}<span aria-hidden="true">→</span></button>
      </form>}
      {error?.key === key && <p className="kb-error kb-notice" role="alert">{error.text}</p>}
      <div className="kb-scoring"><span><b>10</b> Right range</span><span><b>3</b> One away</span><span><b>0</b> Other</span></div>
      {recent.length > 0 && <div className="kb-pick-history"><h3>Your recent picks</h3>{recent.map(record => <div key={targetKey(record)}><span>Inn {((record.innings - 1) % 2) + 1} · Over {record.over + 1} · {bucketLabel(record.bucket)}</span><strong>{record.voided ? 'Voided' : record.points == null ? 'Pending' : '+' + record.points + ' pts'}</strong></div>)}</div>}
    </div>
  </section>;
}
function Leaderboard({ resource, current }) {
  const entries = resource.data ?? [];
  const rank = entries.findIndex(entry => entry.userId === current?.user.id);
  const me = rank >= 0 ? entries[rank] : null;
  return <section className="kb-card kb-board" aria-label="Leaderboard">
    <header className="kb-section-head"><div><span className="kb-kicker">FAN PREDICTIONS</span><h2>Match leaderboard</h2></div><span className="kb-trophy" aria-hidden="true">♜</span></header>
    <p className="kb-board-caption">Fans earn points after each completed over. Rankings reset each match.</p>
    {current && <div className="kb-my-score"><div><small>YOUR POINTS</small><strong>{me?.points ?? 0}<span> pts</span></strong></div><div><small>YOUR RANK</small><strong>{rank < 0 ? '—' : '#' + (rank + 1)}</strong></div></div>}
    <Notice resource={resource}/>
    {entries.length ? <ol className="kb-ranking" aria-label="Ranked fans">{entries.map((entry, index) => <li key={entry.userId} className={entry.userId === current?.user.id ? 'kb-rank-me' : ''}>
      <span className={'kb-rank kb-rank-' + (index + 1)}>{String(index + 1).padStart(2, '0')}</span><span className="kb-avatar" aria-hidden="true">{initials(entry.name)}</span><div className="kb-rank-name"><strong>{entry.name}{entry.userId === current?.user.id && <small> (you)</small>}</strong><small>{entry.correct} exact {entry.correct === 1 ? 'pick' : 'picks'}</small></div><strong className="kb-rank-points">{entry.points}<small> pts</small></strong>
    </li>)}</ol> : !resource.loading && !resource.error && <p className="kb-notice">The standings will appear after predictions settle.</p>}
  </section>;
}

const ASK_SUGGESTIONS = [
  'Who is currently batting?',
  'Who is on strike?',
  'How many runs has each batter scored?',
  'Who is bowling this over?',
  'What were the last six deliveries?',
  'Who has hit the most sixes?',
  'Who is the top scorer?',
  'What is the current score?',
];

function Ask({ seq }) {
  const inputId = useId();
  const suggestionsId = useId();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function ask(value) {
    if (!value.trim() || busy) return;
    setQuestion(value); setBusy(true); setError(''); setAnswer(null);
    try { setAnswer(await request(API + '/ask', { body: { question: value.trim() } })); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <div className="kb-tab-content kb-ask">
    <div className="kb-ask-intro"><span className="kb-ask-mark" aria-hidden="true">✦</span><div><h3>Ask the match</h3><p>Get answers based on recorded match deliveries.</p></div></div>
    <h4 className="kb-kicker kb-suggestion-heading" id={suggestionsId}>Suggested questions</h4>
    <div className="kb-suggestions" role="group" aria-labelledby={suggestionsId}>
      {ASK_SUGGESTIONS.map(value => (
        <button type="button" key={value} aria-disabled={busy} onClick={() => ask(value)}>
          {value}<span aria-hidden="true">↗</span>
        </button>
      ))}
    </div>
    <form className="kb-compose" onSubmit={e => { e.preventDefault(); ask(question); }}>
      <label className="kb-sr" htmlFor={inputId}>Ask a question</label>
      <input id={inputId} placeholder="Ask about this match…" value={question} maxLength={240} onChange={e => setQuestion(e.target.value)}/>
      <button className="kb-send" aria-label="Ask question" aria-disabled={busy} disabled={!busy && !question.trim()}>↑</button>
    </form>
    <div className="kb-sr" role="status">{busy ? 'Checking match data…' : answer ? 'Match answer. ' + answer.answer : ''}</div>
    {busy && <p className="kb-notice" aria-hidden="true">Checking match data…</p>}
    {answer && <article className="kb-answer">
      <div className="kb-kicker">✦ MATCH ANSWER</div>
      <p>{answer.answer}</p>
      <div className="kb-evidence">Through delivery #{answer.seq}{seq > answer.seq && ' · Earlier snapshot'}</div>
      {answer.evidence?.length > 0 && <details>
        <summary>{answer.evidence.length} supporting {answer.evidence.length === 1 ? 'delivery' : 'deliveries'}</summary>
        <div className="kb-deliveries">{answer.evidence.map(number => <span key={number}>#{number}</span>)}</div>
      </details>}
    </article>}
    {error && <p className="kb-error kb-notice" role="alert">{error}</p>}
  </div>;
}
function mergeMessages(before, incoming) {
  const map = new Map((before ?? []).map(message => [message.id, message]));
  for (const message of incoming ?? []) map.set(message.id, message);
  return [...map.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).slice(-100);
}
function Chat({ resource, current, active }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef(null);
  const draftRevision = useRef(0);
  const sending = useRef(false);
  const messages = resource.data ?? [];
  useEffect(() => {
    if (active && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [active, messages.at(-1)?.id]);
  async function send(e) {
    e.preventDefault();
    if (!current) { login(); return; }
    if (!draft.trim() || sending.current) return;
    const submittedDraft = draft.trim();
    const submittedRevision = draftRevision.current;
    sending.current = true;
    setBusy(true); setError('');
    try {
      const message = await request(API + '/chat', { body: { text: submittedDraft }, token: current.token });
      resource.update(previous => mergeMessages(previous, [message]));
      if (draftRevision.current === submittedRevision) setDraft('');
    } catch (failure) {
      setError(({ 422: 'This message was blocked. Please rephrase it.', 429: 'You are sending messages too quickly. Try again shortly.', 503: 'Chat moderation is unavailable. Please try again.' })[failure.status] ?? failure.message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return <div className="kb-tab-content"><div className="kb-chat-caption"><span className="kb-chat-dot"/> Match discussion <small>Keep it friendly.</small></div>
    <div className="kb-chat-list" ref={list} role="log" aria-label="Match messages" aria-live="polite"><Notice resource={resource}/>
      {messages.length ? messages.map(message => <article className="kb-message" key={message.id}><span className="kb-avatar" aria-hidden="true">{initials(message.name)}</span><div><div className="kb-message-meta"><strong>{message.name}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div><p>{message.text}</p></div></article>) : !resource.loading && !resource.error && <p className="kb-notice">Start the conversation. What do you think of the match?</p>}
    </div>
    <form className="kb-compose" onSubmit={send}><label htmlFor="kb-chat-input" className="kb-sr">Chat message</label><input id="kb-chat-input" placeholder="Share your thoughts…" maxLength={500} value={draft} onChange={e => { draftRevision.current++; setDraft(e.target.value); }}/><button className="kb-send" aria-label={current ? 'Send message' : 'Sign in to chat'} disabled={busy || (current && !draft.trim())}>↑</button></form>
    {!current && <p className="kb-chat-login"><button className="kb-link" onClick={login}>Sign in</button> to join the conversation.</p>}
    {error && <p className="kb-error kb-notice" role="alert">{error}</p>}
  </div>;
}
export function Community({ score, seq, status }) {
  const current = useSession();
  const [tab, setTab] = useState('ask');
  const askTab = useRef(null);
  const chatTab = useRef(null);
  const id = useId();
  const [settlement, setSettlement] = useState(0);
  const live = status === 'live';
  const legal = score?.legalBalls ?? 0;
  // An illegal first delivery locks the over even while the score stays at x.0.
  const phase = score ? score.innings + ':' + Math.floor(legal / 6) + ':' +
    (ended(score) ? 'end' : legal % 6 === 0 ? 'boundary:' + seq : 'started') : '';
  const token = current?.token;
  const prediction = useResource(async signal => {
    if (token) return { ...(await request(API + '/predictions', { token, signal })), token };
    const matches = await request('/api/matches', { signal });
    return { target: guestTarget(matches.find(match => match.id === 'demo')), predictions: [], token: undefined };
  }, [token, phase, live, settlement]);
  const leaderboard = useResource(signal => request(API + '/leaderboard', { signal }), [live, Math.ceil((score?.innings ?? 1) / 2)]);
  const chat = useResource(signal => request(API + '/chat', { signal }).then(data => mergeMessages([], data)), [live], mergeMessages);
  useEffect(() => {
    const onFrame = event => {
      const frame = event.detail;
      if (frame?.type === 'leaderboard' && Array.isArray(frame.entries)) {
        leaderboard.update(frame.entries);
        setSettlement(value => value + 1);
      }
      if (frame?.type === 'chat' && frame.message) chat.update(previous => mergeMessages(previous, [frame.message]));
    };
    window.addEventListener('krikbuzz', onFrame);
    return () => window.removeEventListener('krikbuzz', onFrame);
  }, [leaderboard.update, chat.update]);
  const data = prediction.data?.token === token ? prediction.data : null;
  const target = data?.target ?? null;
  async function submitPick(payload, authToken) {
    try { await request(API + '/predictions', { body: payload, token: authToken }); }
    finally { prediction.refresh(); }
  }
  const changeTab = (next, focus = false) => {
    setTab(next);
    if (focus) (next === 'ask' ? askTab : chatTab).current?.focus();
  };
  return <aside className="kb-community" aria-label="Match community">
    <div className="kb-community-heading"><div><span className="kb-kicker">THE FAN ZONE</span><h2>Match community<span>.</span></h2></div><span className="kb-community-symbol" aria-hidden="true">✳</span></div>
    <Prediction resource={{ ...prediction, data }} current={current} status={status} target={target} score={score} submitPick={submitPick}/>
    <Leaderboard resource={leaderboard} current={current}/>
    <section className="kb-card kb-conversation" aria-label="Match questions and chat">
      <div className="kb-tabs" role="tablist" aria-label="Community conversation" onKeyDown={e => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          changeTab(e.key === 'Home' ? 'ask' : e.key === 'End' ? 'chat' : tab === 'ask' ? 'chat' : 'ask', true);
        }
      }}>
        <button ref={askTab} id={id + '-ask-tab'} role="tab" aria-controls={id + '-ask-panel'} aria-selected={tab === 'ask'} tabIndex={tab === 'ask' ? 0 : -1} onClick={() => changeTab('ask')}><span aria-hidden="true">✦</span> Ask Krikbuzz</button>
        <button ref={chatTab} id={id + '-chat-tab'} role="tab" aria-controls={id + '-chat-panel'} aria-selected={tab === 'chat'} tabIndex={tab === 'chat' ? 0 : -1} onClick={() => changeTab('chat')}><span aria-hidden="true">▤</span> Fan chat</button>
      </div>
      <div role="tabpanel" id={id + '-ask-panel'} aria-labelledby={id + '-ask-tab'} hidden={tab !== 'ask'}><Ask seq={seq}/></div>
      <div role="tabpanel" id={id + '-chat-panel'} aria-labelledby={id + '-chat-tab'} hidden={tab !== 'chat'}><Chat resource={chat} current={current} active={tab === 'chat'}/></div>
    </section>
  </aside>;
}


