import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMatch } from './useMatch.jsx';
import { Community, Account } from './Community.jsx';
import './styles.css';

const teams = {
  'Mumbai Waves': { short: 'MW', city: 'Mumbai', name: 'Waves', color: '#6edbc8', dark: '#123c48' },
  'Delhi Falcons': { short: 'DF', city: 'Delhi', name: 'Falcons', color: '#f5ad79', dark: '#572b35' },
};
const statusText = { live: 'Live', connecting: 'Connecting', syncing: 'Catching up', offline: 'Offline', reconnecting: 'Reconnecting', error: 'Unavailable' };

function Crest({ name, size = 54 }) {
  const team = teams[name] ?? teams['Mumbai Waves'];
  const waves = team.short === 'MW';
  return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="kb-crest">
    <path d="M32 3 57 12v22c0 13-10 21-25 27C17 55 7 47 7 34V12Z" fill={team.dark} stroke={team.color} strokeWidth="2" />
    <path d="M32 8 52 15v19c0 10-8 17-20 23C20 51 12 44 12 34V15Z" fill="none" stroke={team.color} opacity=".35" />
    {waves ? <>
      <path d="M15 32c7-1 10-12 18-12 7 0 10 6 11 10-5-5-10-5-14 1 8-3 13 2 19 2-6 8-14 10-22 6-4-2-8-5-12-7Z" fill={team.color}/>
      <path d="M17 43c6-2 10 4 15 4s10-5 16-5" fill="none" stroke={team.color} strokeWidth="2" strokeLinecap="round"/>
    </> : <>
      <path d="M14 19 32 29 50 19 45 34 35 38 32 47 29 38 19 34Z" fill={team.color}/>
      <path d="m25 28 7 5 7-5-7 13Z" fill="#fff4df"/>
      <path d="m18 24 9 8m19-8-9 8" stroke={team.dark} strokeWidth="2"/>
    </>}
  </svg>;
}

function Brand() {
  return <div className="kb-brand"><span className="kb-brand-icon" aria-hidden="true"><svg viewBox="0 0 32 32" width="30" height="30"><path d="M7 18 18 7l6 6-11 11z" fill="currentColor"/><path d="m19 6 3-3 7 7-3 3M7 26l-2 2" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"/><circle cx="24" cy="25" r="3" fill="#c9fa69"/></svg></span>krik<span>buzz</span><span className="kb-brand-dot">.</span></div>;
}
const scoreText = score => score ? score.runs + '/' + score.wickets : '—';
const formatRate = rate => Number.isFinite(rate) ? rate.toFixed(2) : '—';
const gameNumber = innings => Math.ceil(innings / 2);
const inningNumber = innings => (innings - 1) % 2 + 1;
const overs = balls => Math.floor(balls / 6) + '.' + balls % 6;

function classify(ball) {
  if (ball.wicket) return 'wicket';
  if (ball.batRuns === 4 || ball.batRuns === 6) return 'boundary';
  if (ball.extras) return 'extra';
  return 'ordinary';
}
const extraLabels = { wide: 'wide', 'no-ball': 'no-ball', bye: 'bye', 'leg-bye': 'leg-bye' };
function chip(ball) {
  if (ball.wicket) return 'W';
  const label = { wide: 'Wd', 'no-ball': 'Nb', bye: 'B', 'leg-bye': 'Lb' }[ball.extraType];
  if (label) return (ball.batRuns + ball.extras) + label;
  return ball.batRuns + ball.extras === 0 ? '•' : String(ball.batRuns + ball.extras);
}
function description(ball) {
  const total = ball.batRuns + ball.extras;
  if (ball.wicket) return 'Wicket' + (total ? ' · ' + total + (total === 1 ? ' run' : ' runs') : '');
  if (ball.extras) return total + (total === 1 ? ' run' : ' runs') + ' · ' + (extraLabels[ball.extraType] ?? 'extras');
  if (ball.batRuns === 6) return 'Six runs';
  if (ball.batRuns === 4) return 'Four runs';
  if (!total) return 'Dot ball';
  return total + (total === 1 ? ' run' : ' runs');
}
function ballPosition(ball) {
  const before = ball.score.legalBalls - (ball.legal ? 1 : 0);
  return ball.over + '.' + (before % 6 + 1);
}

function Stadium() {
  return <svg className="kb-stadium-art" viewBox="0 0 1320 460" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="kb-sky" x2="0%" y2="100%"><stop stopColor="#071020"/><stop offset=".68" stopColor="#233b56"/><stop offset="1" stopColor="#48716e"/></linearGradient>
      <radialGradient id="kb-halo"><stop stopColor="#d7f2d5" stopOpacity=".56"/><stop offset=".38" stopColor="#91cbd0" stopOpacity=".19"/><stop offset="1" stopColor="#91cbd0" stopOpacity="0"/></radialGradient>
      <linearGradient id="kb-field" x2="15%" y2="100%"><stop stopColor="#38675c"/><stop offset="1" stopColor="#142f32"/></linearGradient>
      <pattern id="kb-crowd" width="22" height="14" patternUnits="userSpaceOnUse">
        <path d="M2 9v-3m7 5V8m6-2v-3m4 10v-3" stroke="#91aeb4" strokeWidth="2" strokeLinecap="round" opacity=".65"/>
        <circle cx="4" cy="2" r="1" fill="#efcc8c"/><circle cx="12" cy="5" r="1.25" fill="#719ca4"/><circle cx="20" cy="4" r="1" fill="#d7e5cc"/>
      </pattern>
    </defs>
    <rect width="1320" height="460" fill="url(#kb-sky)"/>
    <ellipse cx="1010" cy="110" rx="410" ry="240" fill="url(#kb-halo)"/>
    <ellipse cx="215" cy="155" rx="320" ry="190" fill="url(#kb-halo)" opacity=".65"/>
    <path d="M0 211Q200 153 384 214T763 185T1320 167V292H0Z" fill="#1c3146"/>
    <path d="M0 213Q292 158 659 231T1320 179" fill="none" stroke="#89a6af" strokeWidth="2" opacity=".45"/>
    <g stroke="#90b2bf" fill="none" opacity=".72">
      <path d="M130 245 157 84H173l30 171M146 169h41m-48 39h55M158 88l30 120m-17-120-33 120" strokeWidth="2"/>
      <path d="M1096 251 1132 47h19l37 203m-74-105h54m-62 42h70m-43-133 43 133m-29-133-41 133" strokeWidth="2.5"/>
      <path d="M779 235 792 121h10l17 114m-32-55h23" strokeWidth="1.5"/>
    </g>
    {[{x:165,y:77,w:76},{x:1141,y:40,w:102},{x:797,y:116,w:41}].map(({x,y,w}) => <g key={x} transform={'translate('+x+' '+y+')'}>
      <ellipse rx={w*2.3} ry={w*1.7} fill="url(#kb-halo)"/>
      <rect x={-w/2-3} y="-13" width={w+6} height="27" rx="2" fill="#18334a" stroke="#9bbec2"/>
      {Array.from({length: 7}, (_, col) => <g key={col} fill="#efffdc"><rect x={-w/2+col*w/7+1} y="-9" width={w/7-3} height="7" rx="1"/><rect x={-w/2+col*w/7+1} y="2" width={w/7-3} height="7" rx="1"/></g>)}
    </g>)}
    <path d="M0 209Q660 374 1320 196V390H0Z" fill="#152c3c"/>
    <path d="M0 221Q660 391 1320 208V255Q660 430 0 267Z" fill="url(#kb-crowd)"/>
    <path d="M0 268Q660 430 1320 255L1320 290Q660 445 0 305Z" fill="#294957"/>
    <path d="M0 277Q660 434 1320 264L1320 286Q660 445 0 300Z" fill="url(#kb-crowd)"/>
    <g fill="none" stroke="#7296a1" opacity=".58"><path d="M0 211Q660 384 1320 198" strokeWidth="3"/><path d="M0 263Q660 427 1320 251" strokeWidth="3"/><path d="M0 306Q660 457 1320 290" strokeWidth="4"/></g>
    <g fill="#182e3b" opacity=".8">{Array.from({length:22},(_,i) => <path key={i} d={'M'+(i*64)+' '+(218+Math.sin(i/21*Math.PI)*83)+'l12 1 25 84-17-2z'}/>)}</g>
    <ellipse cx="670" cy="448" rx="660" ry="150" fill="url(#kb-field)" stroke="#89a48b" strokeWidth="2"/>
    <g opacity=".21" fill="#a3c095"><path d="M90 400Q650 328 1230 400l65 23Q660 352 25 425Z"/><path d="M0 447Q650 369 1320 447v13H0Z"/></g>
    <path d="m710 359 95 0 63 66-181 0z" fill="#b0ac80" opacity=".75"/><path d="m711 365 98 0m-121 53h173" stroke="#f6f2d5" strokeWidth="2" opacity=".75"/>
    <g stroke="#f4e7bb" strokeWidth="1.5"><path d="M750 364v-9m4 9v-9m4 9v-9m-7 65V406m5 14v-14m5 14v-14"/></g>
    <ellipse cx="670" cy="441" rx="562" ry="105" fill="none" stroke="#d5e7c1" strokeWidth="1.2" opacity=".55"/>
  </svg>;
}
function Hero({ score, balls, status }) {
  const batting = score?.battingTeam ?? 'Mumbai Waves';
  const bowling = score?.bowlingTeam ?? 'Delhi Falcons';
  const recent = balls.filter(ball => ball.innings === score?.innings).slice(-6);
  const remaining = Math.max(0, 30 - (score?.legalBalls ?? 0));
  const needed = score?.target == null ? null : Math.max(0, score.target - score.runs);
  const chaseDone = needed === 0;
  const completed = score && (chaseDone || remaining === 0 || score.wickets >= 10);
  const required = needed != null && remaining > 0 ? needed * 6 / remaining : null;
  return <section className="kb-hero" aria-label="Current match score">
    <Stadium/><div className="kb-hero-top"><div className="kb-match-kicker"><span className="kb-live-indicator"><i className={status === 'live' ? 'pulse' : ''}/>{status === 'live' ? 'LIVE MATCH' : 'MATCH CENTRE'}</span><span className="kb-separator"/>5-over match</div><span className="kb-game-tag">{score ? 'Match ' + String(gameNumber(score.innings)).padStart(2, '0') : 'Match centre'}</span></div>
    <div className="kb-match-grid">
      <div className="kb-batting">
        <div className="kb-team-line"><Crest name={batting} size={58}/><div><div className="kb-team-role"><span className="kb-tiny-dot"/> BATTING</div><h1>{batting}</h1></div></div>
        <div className="kb-main-score"><span>{scoreText(score)}</span><div className="kb-overs-label">({score?.overs ?? '0.0'} / 5)<small>OVERS</small></div></div>
        <div className="kb-progress" role="progressbar" aria-label="Legal balls in innings" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.min(30, score?.legalBalls ?? 0)}><span style={{ width: Math.min(100, (score?.legalBalls ?? 0) / 30 * 100) + '%' }}/></div>
      </div>
      <div className="kb-versus" aria-hidden="true">VS</div>
      <div className="kb-bowling"><Crest name={bowling} size={60}/><div><div className="kb-team-role">BOWLING</div><h2>{bowling}</h2><p>{score?.target != null ? 'First innings · ' + (score.target - 1) + ' runs' : score ? 'Yet to bat · Innings 1 of 2' : 'Waiting for play'}</p></div></div>
    </div>
    <div className="kb-hero-bottom">
      <div className="kb-match-metrics"><div><small>CRR</small><strong>{formatRate(score?.runRate)}</strong></div><div><small>{score?.target == null ? 'BALLS LEFT' : 'TARGET'}</small><strong>{score ? (score.target == null ? remaining : score.target) : '—'}</strong></div>{required != null && !completed && <div><small>REQ. RR</small><strong>{formatRate(required)}</strong></div>}</div>
      <div className="kb-recent"><small>LAST {recent.length || 6} DELIVERIES</small><div className="kb-chips">{recent.length ? recent.map(ball => <span key={ball.seq} className={'kb-ball-chip ' + classify(ball)} title={description(ball)} aria-label={description(ball)}>{chip(ball)}</span>) : <span className="kb-muted">Awaiting play</span>}</div></div>
    </div>
    {score && <div className="kb-hero-note"><span className="kb-note-icon" aria-hidden="true">↳</span>{chaseDone ? batting + ' reached the target.' : completed ? (needed === 1 ? 'Match tied.' : needed !== null ? bowling + ' win by ' + (needed - 1) + ((needed - 1) === 1 ? ' run.' : ' runs.') : 'Innings complete · ' + score.runs + ' runs scored.') : needed !== null ? batting + ' need ' + needed + ' runs from ' + remaining + ' balls' : batting + ' are setting the target · ' + remaining + ' balls remaining'}</div>}
  </section>;
}

function Feed({ balls, filter, onFilter }) {
  const visible = [...balls].reverse().filter(ball => filter === 'all' || (filter === 'boundary' && [4, 6].includes(ball.batRuns)) || (filter === 'wicket' && ball.wicket) || (filter === 'extra' && ball.extras > 0));
  return <section className="kb-panel" aria-labelledby="feed-title">
    <div className="kb-panel-heading"><div><h2 id="feed-title">Latest deliveries</h2></div><span className="kb-count">{visible.length} {visible.length === 1 ? 'delivery' : 'deliveries'}</span></div>
    <div className="kb-filter-group" aria-label="Filter deliveries">{[['all', 'All balls'], ['boundary', 'Boundaries'], ['wicket', 'Wickets'], ['extra', 'Extras']].map(([value, label]) => <button type="button" key={value} onClick={() => onFilter(value)} className={filter === value ? 'active' : ''} aria-pressed={filter === value}>{label}</button>)}</div>
    <div className="kb-feed-list">{visible.length ? visible.map((ball, index) => <React.Fragment key={ball.seq}>
      {(index === 0 || visible[index - 1].over !== ball.over) && <div className="kb-over-label"><span>OVER {ball.over + 1}</span><span className="kb-over-line"/></div>}
      <article className="kb-delivery"><div className="kb-delivery-marker"><span>{ballPosition(ball)}</span><span className={'kb-feed-chip ' + classify(ball)}>{chip(ball)}</span></div><div className="kb-delivery-copy"><h3 className={classify(ball)}>{description(ball)}</h3><p>{ball.bowler || 'Bowler'} <span>to</span> {ball.batter || 'Batter'}</p>{(ball.commentary) && <p className="kb-delivery-commentary">{ball.commentary}</p>}</div><div className="kb-delivery-score"><strong>{scoreText(ball.score)}</strong><span>{ball.score.overs} ov</span></div></article>
    </React.Fragment>) : <div className="kb-empty"><span aria-hidden="true">○</span><h3>{balls.length ? 'No matching deliveries' : 'Waiting for deliveries'}</h3><p>{balls.length ? 'Choose another filter to see more action.' : 'Ball-by-ball updates will appear here.'}</p>{filter !== 'all' && <button onClick={() => onFilter('all')}>Show all balls</button>}</div>}</div>
  </section>;
}

function Scorecard({ score, balls, history, retryHistory }) {
  const batting = new Map();
  const bowling = new Map();
  let extras = 0;
  for (const ball of balls) {
    const batter = batting.get(ball.batter) ?? { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0 };
    batter.runs += ball.batRuns;
    batter.balls += Number(ball.legal);
    batter.fours += Number(ball.batRuns === 4);
    batter.sixes += Number(ball.batRuns === 6);
    batting.set(ball.batter, batter);
    const bowler = bowling.get(ball.bowler) ?? { name: ball.bowler, balls: 0, runs: 0 };
    bowler.balls += Number(ball.legal);
    bowler.runs += ball.batRuns + (['wide', 'no-ball'].includes(ball.extraType) ? ball.extras : 0);
    bowling.set(ball.bowler, bowler);
    extras += ball.extras;
  }
  const last = balls.at(-1);
  const complete = score && balls.reduce((sum, ball) => sum + Number(ball.legal), 0) === score.legalBalls &&
    [...batting.values()].reduce((sum, player) => sum + player.runs, extras) === score.runs &&
    balls.filter(ball => ball.wicket).length === score.wickets;
  return <section className="kb-panel kb-scorecard" aria-labelledby="scorecard-title">
    <div className="kb-panel-heading"><div><h2 id="scorecard-title">Innings breakdown</h2></div><span className="kb-scorecard-total">{scoreText(score)}</span></div>
    {score && <div className="kb-scorecard-team"><Crest name={score.battingTeam} size={35}/><div><strong>{score.battingTeam}</strong><span>{score.overs} overs · {formatRate(score.runRate)} RR</span></div></div>}
    {!complete && <div className="kb-coverage">{history === 'loading' ? 'Loading delivery history…' : 'Player figures reflect available deliveries.'}{history === 'partial' && <button onClick={retryHistory}>Retry history</button>}</div>}
    <div className="kb-table-wrap"><table><caption>Batting</caption><thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead><tbody>{[...batting.values()].map(player => <tr key={player.name}><th scope="row">{player.name || 'Unknown'}{last?.batter === player.name && <span className="kb-player-dot" title="Most recent batter"/>}</th><td className="strong">{player.runs}</td><td>{player.balls}</td><td>{player.fours}</td><td>{player.sixes}</td></tr>)}</tbody></table>{!batting.size && <p className="kb-table-empty">No batting deliveries yet.</p>}</div>
    <div className="kb-extras-row"><span>Extras (recorded)</span><strong>{extras}</strong></div>
    <div className="kb-table-wrap kb-bowling-table"><table><caption>Bowling</caption><thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">Econ</th></tr></thead><tbody>{[...bowling.values()].map(player => <tr key={player.name}><th scope="row">{player.name || 'Unknown'}{last?.bowler === player.name && <span className="kb-player-dot" title="Most recent bowler"/>}</th><td>{overs(player.balls)}</td><td className="strong">{player.runs}</td><td>{player.balls ? (player.runs * 6 / player.balls).toFixed(2) : '—'}</td></tr>)}</tbody></table>{!bowling.size && <p className="kb-table-empty">No bowling deliveries yet.</p>}</div>
    <p className="kb-scorecard-foot">B = legal deliveries faced · Econ = runs per over</p>
  </section>;
}

function App() {
  const { score, seq, balls, status, history, retryHistory, retryConnection } = useMatch();
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('all');
  const [tab, setTab] = useState('feed');
  const [announce, setAnnounce] = useState(false);
  const [zone, setZone] = useState('coverage');
  const innings = useMemo(() => {
    const scores = new Map();
    for (const ball of balls) scores.set(ball.innings, ball.score);
    if (score) scores.set(score.innings, score);
    return [...scores].sort((a, b) => b[0] - a[0]);
  }, [balls, score]);
  const activeInnings = innings.some(([id]) => id === selected) ? selected : score?.innings;
  const viewedScore = innings.find(([id]) => id === activeInnings)?.[1] ?? null;
  const viewedBalls = useMemo(() => balls.filter(ball => ball.innings === activeInnings), [balls, activeInnings]);
  const watchingLive = activeInnings === score?.innings;
  return <div className="kb-app">
    <header className="kb-site-header"><div className="kb-header-inner"><Brand/><span className="kb-header-label"><span/> LIVE CRICKET</span><div className={'kb-network ' + status} role="status"><i/>{statusText[status]}</div><div className="kb-account"><Account/></div></div></header>
    <main className="kb-page">
      <div className="kb-page-heading"><div><div className="kb-breadcrumb"><span>CRICKET</span><span aria-hidden="true">/</span> LIVE COVERAGE</div><h2>Match centre<span>.</span></h2></div><div className="kb-format-badge"><span aria-hidden="true">◉</span> 5 OVERS <span className="kb-format-divider"/> DEMO SERIES</div></div>
      {status === 'error' && !score ? <div className="kb-connection-note kb-connection-error">
        <div role="alert"><strong>Unable to load the match.</strong> Automatic retries will continue.</div>
        <button type="button" onClick={retryConnection}>Retry</button>
      </div> : status !== 'live' && <div className="kb-connection-note" role="status">{status === 'offline' ? 'You are offline. Reconnecting when your connection returns.' : status === 'syncing' ? 'Checking for missed deliveries…' : score ? 'Restoring the live connection. Last received scores are displayed.' : 'Fetching the match and connecting to the live feed…'}</div>}
      <button type="button" className="kb-announce-toggle" aria-pressed={announce} onClick={() => setAnnounce(value => !value)}>Announce live scores</button>
      <div className="kb-sr" aria-live={announce ? 'polite' : 'off'} aria-atomic="true">
        {score && score.battingTeam + ', ' + score.runs + ' runs for ' + score.wickets + ' wickets after ' + score.legalBalls + ' legal balls.'}
      </div>
      <Hero score={score} balls={balls} status={status}/>
      <nav className="kb-mobile-zone" aria-label="Match sections">
        <button aria-pressed={zone==='coverage'} onClick={()=>setZone('coverage')}>Live coverage</button>
        <button aria-pressed={zone==='fans'} onClick={()=>setZone('fans')}>Predict · Ask · Chat</button>
      </nav>
      <div className={'kb-content-grid kb-zone-'+zone}><Community score={score} seq={seq} status={status}/><div className="kb-feed-zone"><div className="kb-section-heading"><div><h2>Match coverage</h2></div>{seq > 0 && <div className="kb-sequence"><span className={'kb-sequence-dot ' + status}/> Delivery #{seq}</div>}</div>
      <div className="kb-innings-bar"><div className="kb-innings-tabs" aria-label="Choose innings">{innings.length ? innings.map(([id, inningScore]) => <button key={id} type="button" aria-pressed={activeInnings === id} className={activeInnings === id ? 'chosen' : ''} onClick={() => { setSelected(id === score?.innings ? null : id); setFilter('all'); }}><Crest name={inningScore.battingTeam} size={30}/><span><strong>{teams[inningScore.battingTeam]?.short ?? inningScore.battingTeam} · Innings {inningNumber(id)}</strong><small>Match {gameNumber(id)} · {scoreText(inningScore)}</small></span>{id === score?.innings && <span className="kb-tab-live">{status === 'live' && <i/>}{status === 'live' ? 'LIVE' : 'CURRENT'}</span>}</button>) : <span className="kb-tabs-placeholder">Innings will appear when the match loads.</span>}</div>{!watchingLive && <button className="kb-back-live" onClick={() => { setSelected(null); setFilter('all'); }}>Back to live <span>↗</span></button>}</div>
      {history === 'partial' && <div className="kb-history-note">Some earlier deliveries could not be loaded. <button onClick={retryHistory}>Retry history</button></div>}
      <div className="kb-view-tabs" aria-label="Match coverage">
        <button type="button" className={tab === 'feed' ? 'active' : ''} aria-pressed={tab === 'feed'} onClick={() => setTab('feed')}>Ball by ball</button>
        <button type="button" className={tab === 'scorecard' ? 'active' : ''} aria-pressed={tab === 'scorecard'} onClick={() => setTab('scorecard')}>Scorecard</button>
      </div>
      {tab === 'feed' ? <Feed balls={viewedBalls} filter={filter} onFilter={setFilter}/> : <Scorecard score={viewedScore} balls={viewedBalls} history={history} retryHistory={retryHistory}/>}
      </div></div>
      <footer className="kb-footer"><Brand/><span>MW vs DF · 5-over cricket</span></footer>
    </main>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
