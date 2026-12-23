import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMatch } from './useMatch.jsx';
import './styles.css';

const teams = {
  'Mumbai Waves': { short: 'MW', city: 'Mumbai', name: 'Waves', color: '#6edbc8', dark: '#123c48' },
  'Delhi Falcons': { short: 'DF', city: 'Delhi', name: 'Falcons', color: '#f5ad79', dark: '#572b35' },
};
const statusText = { live: 'Live', connecting: 'Connecting', syncing: 'Catching up', offline: 'Offline', reconnecting: 'Reconnecting' };

function Crest({ name, size = 54 }) {
  const team = teams[name] ?? teams['Mumbai Waves'];
  const waves = team.short === 'MW';
  return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="crest">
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
  return <div className="brand"><span className="brand-icon" aria-hidden="true"><svg viewBox="0 0 32 32" width="30" height="30"><path d="M7 18 18 7l6 6-11 11z" fill="currentColor"/><path d="m19 6 3-3 7 7-3 3M7 26l-2 2" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"/><circle cx="24" cy="25" r="3" fill="#c9fa69"/></svg></span>krik<span>buzz</span><span className="brand-dot">.</span></div>;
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

function Hero({ score, balls, status }) {
  const batting = score?.battingTeam ?? 'Mumbai Waves';
  const bowling = score?.bowlingTeam ?? 'Delhi Falcons';
  const recent = balls.filter(ball => ball.innings === score?.innings).slice(-6);
  const remaining = Math.max(0, 30 - (score?.legalBalls ?? 0));
  const needed = score?.target == null ? null : Math.max(0, score.target - score.runs);
  const chaseDone = needed === 0;
  const completed = score && (chaseDone || remaining === 0 || score.wickets >= 10);
  const required = needed != null && remaining > 0 ? needed * 6 / remaining : null;
  return <section className="hero" aria-label="Current match score">
    <div className="hero-top"><div className="match-kicker"><span className="live-indicator"><i className={status === 'live' ? 'pulse' : ''}/>{status === 'live' ? 'LIVE MATCH' : 'MATCH CENTRE'}</span><span className="separator"/>5-over match</div><span className="game-tag">{score ? 'Match ' + String(gameNumber(score.innings)).padStart(2, '0') : 'Match centre'}</span></div>
    <div className="match-grid">
      <div className="batting">
        <div className="team-line"><Crest name={batting} size={58}/><div><div className="team-role"><span className="tiny-dot"/> BATTING</div><h1>{batting}</h1></div></div>
        <div className="main-score"><span>{scoreText(score)}</span><div className="overs-label">({score?.overs ?? '0.0'} / 5)<small>OVERS</small></div></div>
        <div className="progress" role="progressbar" aria-label="Legal balls in innings" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.min(30, score?.legalBalls ?? 0)}><span style={{ width: Math.min(100, (score?.legalBalls ?? 0) / 30 * 100) + '%' }}/></div>
      </div>
      <div className="versus" aria-hidden="true">VS</div>
      <div className="bowling"><Crest name={bowling} size={60}/><div><div className="team-role">BOWLING</div><h2>{bowling}</h2><p>{score?.target != null ? 'First innings · ' + (score.target - 1) + ' runs' : score ? 'Yet to bat · Innings 1 of 2' : 'Waiting for play'}</p></div></div>
    </div>
    <div className="hero-bottom">
      <div className="match-metrics"><div><small>CRR</small><strong>{formatRate(score?.runRate)}</strong></div><div><small>{score?.target == null ? 'BALLS LEFT' : 'TARGET'}</small><strong>{score ? (score.target == null ? remaining : score.target) : '—'}</strong></div>{required != null && !completed && <div><small>REQ. RR</small><strong>{formatRate(required)}</strong></div>}</div>
      <div className="recent"><small>LAST {recent.length || 6} DELIVERIES</small><div className="chips">{recent.length ? recent.map(ball => <span key={ball.seq} className={'ball-chip ' + classify(ball)} title={description(ball)} aria-label={description(ball)}>{chip(ball)}</span>) : <span className="muted">Awaiting play</span>}</div></div>
    </div>
    {score && <div className="hero-note"><span className="note-icon" aria-hidden="true">↳</span>{chaseDone ? batting + ' reached the target.' : completed ? (needed === 1 ? 'Match tied.' : needed !== null ? bowling + ' win by ' + (needed - 1) + ((needed - 1) === 1 ? ' run.' : ' runs.') : 'Innings complete · ' + score.runs + ' runs scored.') : needed !== null ? batting + ' need ' + needed + ' runs from ' + remaining + ' balls' : batting + ' are setting the target · ' + remaining + ' balls remaining'}</div>}
  </section>;
}

function Feed({ balls, filter, onFilter }) {
  const visible = [...balls].reverse().filter(ball => filter === 'all' || (filter === 'boundary' && [4, 6].includes(ball.batRuns)) || (filter === 'wicket' && ball.wicket) || (filter === 'extra' && ball.extras > 0));
  return <section className="panel feed-panel" aria-labelledby="feed-title">
    <div className="panel-heading"><div><div className="eyebrow">THE ACTION</div><h2 id="feed-title">Ball by ball</h2></div><span className="count">{visible.length} {visible.length === 1 ? 'delivery' : 'deliveries'}</span></div>
    <div className="filter-group" aria-label="Filter deliveries">{[['all', 'All balls'], ['boundary', 'Boundaries'], ['wicket', 'Wickets'], ['extra', 'Extras']].map(([value, label]) => <button type="button" key={value} onClick={() => onFilter(value)} className={filter === value ? 'active' : ''} aria-pressed={filter === value}>{label}</button>)}</div>
    <div className="feed-list">{visible.length ? visible.map((ball, index) => <React.Fragment key={ball.seq}>
      {(index === 0 || visible[index - 1].over !== ball.over) && <div className="over-label"><span>OVER {ball.over + 1}</span><span className="over-line"/></div>}
      <article className="delivery"><div className="delivery-marker"><span>{ballPosition(ball)}</span><span className={'feed-chip ' + classify(ball)}>{chip(ball)}</span></div><div className="delivery-copy"><h3 className={classify(ball)}>{description(ball)}</h3><p>{ball.bowler || 'Bowler'} <span>to</span> {ball.batter || 'Batter'}</p></div><div className="delivery-score"><strong>{scoreText(ball.score)}</strong><span>{ball.score.overs} ov</span></div></article>
    </React.Fragment>) : <div className="empty"><span aria-hidden="true">○</span><h3>{balls.length ? 'No matching deliveries' : 'Waiting for deliveries'}</h3><p>{balls.length ? 'Choose another filter to see more action.' : 'Ball-by-ball updates will appear here.'}</p>{filter !== 'all' && <button onClick={() => onFilter('all')}>Show all balls</button>}</div>}</div>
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
  return <section className="panel scorecard" aria-labelledby="scorecard-title">
    <div className="panel-heading"><div><div className="eyebrow">INNINGS BREAKDOWN</div><h2 id="scorecard-title">Scorecard</h2></div><span className="scorecard-total">{scoreText(score)}</span></div>
    {score && <div className="scorecard-team"><Crest name={score.battingTeam} size={35}/><div><strong>{score.battingTeam}</strong><span>{score.overs} overs · {formatRate(score.runRate)} RR</span></div></div>}
    {!complete && <div className="coverage">{history === 'loading' ? 'Loading delivery history…' : 'Player figures reflect available deliveries.'}{history === 'partial' && <button onClick={retryHistory}>Retry history</button>}</div>}
    <div className="table-wrap"><table><caption>Batting</caption><thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead><tbody>{[...batting.values()].map(player => <tr key={player.name}><th scope="row">{player.name || 'Unknown'}{last?.batter === player.name && <span className="player-dot" title="Most recent batter"/>}</th><td className="strong">{player.runs}</td><td>{player.balls}</td><td>{player.fours}</td><td>{player.sixes}</td></tr>)}</tbody></table>{!batting.size && <p className="table-empty">No batting deliveries yet.</p>}</div>
    <div className="extras-row"><span>Extras (recorded)</span><strong>{extras}</strong></div>
    <div className="table-wrap bowling-table"><table><caption>Bowling</caption><thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">Econ</th></tr></thead><tbody>{[...bowling.values()].map(player => <tr key={player.name}><th scope="row">{player.name || 'Unknown'}{last?.bowler === player.name && <span className="player-dot" title="Most recent bowler"/>}</th><td>{overs(player.balls)}</td><td className="strong">{player.runs}</td><td>{player.balls ? (player.runs * 6 / player.balls).toFixed(2) : '—'}</td></tr>)}</tbody></table>{!bowling.size && <p className="table-empty">No bowling deliveries yet.</p>}</div>
    <p className="scorecard-foot">B = legal deliveries faced · Econ = runs per over</p>
  </section>;
}

function App() {
  const { score, seq, balls, status, history, retryHistory } = useMatch();
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('all');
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
  return <>
    <header className="site-header"><div className="header-inner"><Brand/><span className="header-label"><span/> LIVE CRICKET</span><div className={'network ' + status} role="status"><i/>{statusText[status]}</div></div></header>
    <main className="page">
      <div className="page-heading"><div><div className="breadcrumb"><span>CRICKET</span><span aria-hidden="true">/</span> MATCH CENTRE</div><h2>Live scoreboard<span>.</span></h2></div><div className="format-badge"><span aria-hidden="true">◉</span> 5 OVERS <span className="format-divider"/> DEMO SERIES</div></div>
      {status !== 'live' && <div className="connection-note" role="status">{status === 'offline' ? 'You are offline. Reconnecting when your connection returns.' : status === 'syncing' ? 'Checking for missed deliveries…' : score ? 'Restoring the live connection. Last received scores are displayed.' : 'Fetching the match and connecting to the live feed…'}</div>}
      <Hero score={score} balls={balls} status={status}/>
      <div className="section-heading"><div><div className="eyebrow">MATCH COVERAGE</div><h2>Innings &amp; updates</h2></div>{seq > 0 && <div className="sequence"><span className={'sequence-dot ' + status}/> Delivery #{seq}</div>}</div>
      <div className="innings-bar"><div className="innings-tabs" aria-label="Choose innings">{innings.length ? innings.map(([id, inningScore]) => <button key={id} type="button" aria-pressed={activeInnings === id} className={activeInnings === id ? 'chosen' : ''} onClick={() => { setSelected(id === score?.innings ? null : id); setFilter('all'); }}><Crest name={inningScore.battingTeam} size={30}/><span><strong>{teams[inningScore.battingTeam]?.short ?? inningScore.battingTeam} · Innings {inningNumber(id)}</strong><small>Match {gameNumber(id)} · {scoreText(inningScore)}</small></span>{id === score?.innings && <span className="tab-live">{status === 'live' && <i/>}{status === 'live' ? 'LIVE' : 'CURRENT'}</span>}</button>) : <span className="tabs-placeholder">Innings will appear when the match loads.</span>}</div>{!watchingLive && <button className="back-live" onClick={() => { setSelected(null); setFilter('all'); }}>Back to live <span>↗</span></button>}</div>
      {history === 'partial' && <div className="history-note">Some earlier deliveries could not be loaded. <button onClick={retryHistory}>Retry history</button></div>}
      <div className="content-grid"><Feed balls={viewedBalls} filter={filter} onFilter={setFilter}/><Scorecard score={viewedScore} balls={viewedBalls} history={history} retryHistory={retryHistory}/></div>
      <footer><Brand/><span>MW vs DF · 5-over cricket</span></footer>
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
