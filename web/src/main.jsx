import React, { useLayoutEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMatch } from './useMatch.jsx';
import { WicketAlerts } from './WicketAlerts.jsx';
import { Community, Account, useSession } from './Community.jsx';
import { InstallApp, useOfflineCard } from './Pwa.jsx';
import { InningsRecap } from './InningsRecap.jsx';
import { MatchBall } from './MatchBall.jsx';
import { currentOver } from './match-display.mjs';
import './styles.css';
import './seam.css';

const teams = {
  'Mumbai Waves': { short: 'MW', city: 'Mumbai', name: 'Waves', color: '#44edfa', dark: '#0b3678' },
  'Delhi Falcons': { short: 'DF', city: 'Delhi', name: 'Falcons', color: '#ffae60', dark: '#9f203c' },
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

function Brand({home,score,status}) {
  const [compact,setCompact] = useState(false);
  const hasScore = Boolean(score);
  const showScore = hasScore && compact;
  React.useEffect(()=>{
    if (!hasScore) return;
    const observer = new IntersectionObserver(([entry])=>{
      setCompact(!entry.isIntersecting && entry.boundingClientRect.top<0);
    },{rootMargin:'-76px 0px 0px'});
    observer.observe(document.querySelector('.score-line'));
    return ()=>observer.disconnect();
  },[hasScore]);
  const summary = showScore ? ', '+statusText[status]+', '+score.battingTeam+' '+scoreText(score)+' at '+score.overs+' overs' : '';
  return <button className="kb-brand" onClick={home} aria-label={'Krikbuzz home'+summary} data-compact={showScore}>
    <svg width="49" height="36" viewBox="0 0 49 36" aria-hidden="true">
      <path d="M1 12h17M8 6h14M4 18h12M0 24h19M9 30h12" stroke="currentColor" strokeWidth="3"/>
      <circle cx="30" cy="18" r="17" fill="currentColor"/>
      <path d="M14 25Q26 10 44 8M16 28Q30 13 46 11" stroke="var(--paper)" strokeWidth="1.8" fill="none" strokeDasharray="3 1.3"/>
    </svg><span className="brand-type">krikbuzz</span>
    {score && <span className="compact-score">{teams[score.battingTeam]?.short} {scoreText(score)}<small>{statusText[status]} · {score.overs} ov</small></span>}
  </button>;
}

function Alerts({token}) {
  return <div className="alerts-menu">
    <button type="button" aria-label="Wicket alert settings" title="Wicket alerts" popoverTarget="alerts">
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
      </svg>
    </button>
    <div id="alerts" popover="auto"><WicketAlerts token={token}/></div>
  </div>;
}
const links = [
  ['match','Match centre','Live','M2 12h4l3-8 5 16 3-8h5'],
  ['predict','Predict','Predict','M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5L22 2m-5 1v4h4'],
  ['ask','Ask Krikbuzz','Ask','M10 4q0 9-8 9 8 0 8 9 0-9 8-9-8 0-8-9M19 2v6m-3-3h6'],
  ['chat','Fan chat','Chat','M21 11a9 8 0 0 1-12 8l-6 2 2-5A9 8 0 1 1 21 11ZM9 11h.1m3 0h.1m3 0h.1'],
  ['ranks','Leaderboard','Ranks','M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 2v6m-4 1h8']
];
function Navigation({active,go}) {
  return <nav aria-label="Match sections" className="kb-nav">{links.map(([id,label,short,path]) =>
    <button key={id} onClick={()=>go(id)} aria-label={label} aria-current={active===id?'location':undefined}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
      <span>{label}</span><small>{short}</small>
    </button>)}</nav>;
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

function Hero({ score, balls, status, explore }) {
  const batting = score?.battingTeam ?? 'Mumbai Waves';
  const bowling = score?.bowlingTeam ?? 'Delhi Falcons';
  const over = currentOver(balls,score?.innings);
  const last = over.balls.at(-1);
  const remaining = Math.max(0, 30 - (score?.legalBalls ?? 0));
  const needed = score?.target == null ? null : Math.max(0, score.target - score.runs);
  const chaseDone = needed === 0;
  const completed = score && (chaseDone || remaining === 0 || score.wickets >= 10);
  const required = needed != null && remaining > 0 ? needed * 6 / remaining : null;
  const note = !score ? 'Waiting for play' : chaseDone ? batting + ' reached the target' :
    completed ? (needed === 1 ? 'Match tied' : needed !== null ? bowling + ' win by ' + (needed-1) + (needed===2?' run':' runs') : 'Innings complete · ' + score.runs + ' runs') :
    needed !== null ? 'Need ' + needed + (needed===1?' run':' runs') + ' from ' + remaining + (remaining===1?' ball':' balls') :
    'Setting the target';
  const previous = balls.findLast(b=>b.innings === score?.innings-1)?.score;
  return <section className="kb-hero" aria-label={status==='live'?'Current match score':'Last received match score'}>
    <div className="arena">
      <div className="match-info"><span className={'signal '+status}><i/>{statusText[status]}</span>
        <span>{score ? 'Match '+String(gameNumber(score.innings)).padStart(2,'0') : 'Demo'}</span>
        <span>5 overs</span>
        <span>{score ? (inningNumber(score.innings)===1?'1st':'2nd')+' innings' : 'Match centre'}</span>
      </div>
      <h1><span className="kb-sr">Batting team </span>{batting}</h1>
      <div className="opposition"><span>vs</span> {bowling}
        {score?.target != null && <small>{previous ? scoreText(previous)+' ('+previous.overs+')' : score.target-1}</small>}
      </div>
      <div className="score-line">
        <strong className={score?.runs>=100 || score?.wickets>=10 ? "match-score wide" : "match-score"} aria-label={score ? score.runs+' runs for '+score.wickets+' wickets' : 'Awaiting score'}>
          <span key={score?.runs}>{score?.runs??'–'}</span><em>/</em><span key={'w'+score?.wickets}>{score?.wickets??'–'}</span>
        </strong>
        <div className="overs"><b>{score?.overs??'–'}</b> Overs</div>
      </div>
      <div className="match-note"><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="currentColor"><path d="m2 16 12-12 6 6L8 22H2zM16 4l4-4 4 4-4 4z"/><circle cx="19" cy="19" r="3"/></svg>{note}</div>
      <MatchBall last={last} live={status==='live'}/>
    </div>
    <div className="score-strip">
      <div className="stats">
        <span>Run rate <b>{formatRate(score?.runRate)}</b></span>
        <span>Balls left <b>{score ? completed ? 0 : remaining : '—'}</b></span>
        {score?.target != null && <span>Target <b>{score.target}</b></span>}
        {required != null && !completed && <span>Req. rate <b>{formatRate(required)}</b></span>}
      </div>
      <div className="recent">
        <span>This over</span>
        <div className="over-balls">
          {over.balls.map(ball=><button type="button" onClick={()=>explore(ball)} key={ball.seq}
            className={'ball '+classify(ball)} title={'Explore '+ballPosition(ball)+' · '+description(ball)}
            aria-label={'Explore ball '+ballPosition(ball)+', '+description(ball)}>{chip(ball)}</button>)}
          {!completed && Array.from({length:over.remaining},(_,i)=><span key={'empty'+i} className="unused" aria-hidden="true"/>)}
        </div>
        <button className="open-explorer" type="button" aria-label="Explore deliveries" title="Explore deliveries" disabled={!last} onClick={()=>explore(last)}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><path d="M5 19 19 5M5 5h14v14"/></svg>
        </button>
      </div>
    </div>
  </section>;
}

// Freeze the selected innings on open so the slider does not move under the
// user's finger when a new game starts. The underlying feed keeps streaming.
function Explorer({ snapshot, close }) {
  const ref = React.useRef(null);
  const [index,setIndex] = useState(snapshot.index);
  const {balls} = snapshot;
  const ball = balls[index];
  useLayoutEffect(()=>{ref.current.showModal();},[]);
  return <dialog ref={ref} className="explorer" aria-label="Delivery explorer" onClose={close}>
    <div className="explorer-head">Delivery explorer <button type="button" aria-label="Close delivery explorer" onClick={()=>ref.current.close()}>×</button></div>
    <div className="explorer-main" aria-live="polite">
      <small>{ball.score.battingTeam} · Ball {ballPosition(ball)}</small>
      <h2 key={ball.seq}>{description(ball)}</h2>
      <p>{ball.bowler} to {ball.batter}</p>
      <b>Score after delivery · {scoreText(ball.score)}</b>
      {ball.commentary && <p className="explorer-line">{ball.commentary}</p>}
    </div>
    <div className="explorer-track">
      <div aria-hidden="true">{balls.map((b,i)=><i key={b.seq} className={classify(b)+(index===i?' chosen':'')} style={{height:(b.wicket?32:8+4*(b.batRuns+b.extras))+'px'}}/>)}</div>
      <input type="range" aria-label="Delivery" min="0" max={balls.length-1} value={index} aria-valuetext={'Delivery '+(index+1)+' of '+balls.length} onChange={e=>setIndex(Number(e.target.value))}/>
      <div className="explorer-actions">
        <button disabled={index===0} onClick={()=>setIndex(index-1)} aria-label="Previous delivery">←</button>
        <span>{index+1} / {balls.length} deliveries</span>
        <button disabled={index===balls.length-1} onClick={()=>setIndex(index+1)} aria-label="Next delivery">→</button>
      </div>
    </div>
  </dialog>;
}
function overTotals(balls) {
  const totals = new Map();
  for (const b of balls) totals.set(b.over, (totals.get(b.over) ?? 0) + b.batRuns + b.extras);
  return totals;
}

function RunsByOver({balls}) {
  const totals = overTotals(balls);
  const peak = Math.max(1, ...totals.values());
  return <figure className="run-chart">
    <figcaption>Runs by over</figcaption>
    <ol>{Array.from({length:5}, (_,over)=>{
      const runs = totals.get(over);
      return <li key={over} aria-label={'Over '+(over+1)+(runs==null?' not played':', '+runs+' runs')}>
        <b>{runs ?? '–'}</b>
        <div style={{height: (runs == null ? 0 : Math.max(3, runs/peak*48))+'px'}}/>
        <span>Ov {over+1}</span>
      </li>;
    })}</ol>
  </figure>;
}

function Feed({ balls, filter, onFilter, explore }) {
  const totals = overTotals(balls);
  const visible = [...balls].reverse().filter(ball => filter === 'all' || (filter === 'boundary' && [4, 6].includes(ball.batRuns)) || (filter === 'wicket' && ball.wicket) || (filter === 'extra' && ball.extras > 0));
  return <section className="kb-panel" aria-labelledby="feed-title">
    <h2 className="kb-sr" id="feed-title">Latest deliveries</h2>
    <div className="kb-filter-group" aria-label="Filter deliveries">{[['all', 'All balls'], ['boundary', 'Boundaries'], ['wicket', 'Wickets'], ['extra', 'Extras']].map(([value, label]) => <button type="button" key={value} onClick={() => onFilter(value)} className={filter === value ? 'active' : ''} aria-pressed={filter === value}>{label}</button>)}</div>
    <div className="kb-feed-list">{visible.length ? visible.map((ball, index) => <React.Fragment key={ball.seq}>
      {(index === 0 || visible[index - 1].over !== ball.over) && <div className="kb-over-label"><span>OVER {ball.over + 1}</span><span className="kb-over-line"/><span>{totals.get(ball.over)} {totals.get(ball.over)===1?"RUN":"RUNS"}</span></div>}
      <article className="kb-delivery"><div className="kb-delivery-marker"><span>{ballPosition(ball)}</span><button type="button" className={'ball kb-feed-chip ' + classify(ball)} aria-label={'Explore delivery '+ballPosition(ball)+' · '+description(ball)} title="Explore delivery" onClick={()=>explore(ball)}>{chip(ball)}</button></div><div className="kb-delivery-copy"><h3 className={classify(ball)}>{ball.bowler || 'Bowler'} <span>to</span> {ball.batter || 'Batter'}</h3><p>{description(ball)}</p>{(ball.commentary) && <p className="kb-delivery-commentary">{ball.commentary}</p>}</div><div className="kb-delivery-score"><strong>{scoreText(ball.score)}</strong><span>{ball.score.overs} ov</span></div></article>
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
    {complete && balls.length>0 && <RunsByOver balls={balls}/>}
    {!complete && <div className="kb-coverage">{history === 'loading' ? 'Loading delivery history…' : 'Player figures reflect available deliveries.'}{history === 'partial' && <button onClick={retryHistory}>Retry history</button>}</div>}
    <div className="kb-table-wrap"><table><caption>Batting</caption><thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead><tbody>{[...batting.values()].map(player => <tr key={player.name}><th scope="row">{player.name || 'Unknown'}{last?.batter === player.name && <span className="kb-player-dot" title="Most recent batter"/>}</th><td className="strong">{player.runs}</td><td>{player.balls}</td><td>{player.fours}</td><td>{player.sixes}</td></tr>)}</tbody></table>{!batting.size && <p className="kb-table-empty">No batting deliveries yet.</p>}</div>
    <div className="kb-extras-row"><span>Extras (recorded)</span><strong>{extras}</strong></div>
    <div className="kb-table-wrap kb-bowling-table"><table><caption>Bowling</caption><thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">Econ</th></tr></thead><tbody>{[...bowling.values()].map(player => <tr key={player.name}><th scope="row">{player.name || 'Unknown'}{last?.bowler === player.name && <span className="kb-player-dot" title="Most recent bowler"/>}</th><td>{overs(player.balls)}</td><td className="strong">{player.runs}</td><td>{player.balls ? (player.runs * 6 / player.balls).toFixed(2) : '—'}</td></tr>)}</tbody></table>{!bowling.size && <p className="kb-table-empty">No bowling deliveries yet.</p>}</div>
    <p className="kb-scorecard-foot">B = legal deliveries faced · Econ = runs per over</p>
  </section>;
}

function App() {
  const session = useSession();
  const liveMatch = useMatch();
  const { score, seq, balls, status, history, retryHistory, retryConnection,
    savedAt, offline, ready, failed } = useOfflineCard(liveMatch);
  const [snapshot,setSnapshot] = useState(null);
  function explore(ball) {
    const history = balls.filter(b=>b.innings===ball.innings);
    setSnapshot({balls:history,index:history.findIndex(b=>b.seq===ball.seq)});
  }
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('all');
  const [tab, setTab] = useState(() => navigator.onLine ? 'feed' : 'scorecard');
  const [announce, setAnnounce] = useState(false);
  const [destination, setDestination] = useState({id:'match',serial:0});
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
  function go(id, scroll=true) {
    setDestination(old=>({id,scroll,serial:old.serial+1}));
  }
  useLayoutEffect(()=>{
    if (!destination.scroll) return;
    const {id}=destination;
    const target = document.getElementById(id==='ask' || id==='chat' ? 'discuss' : id);
    target?.focus({preventScroll:true});
    const fits = matchMedia('(max-width:800px)').matches && target?.getBoundingClientRect().bottom + window.scrollY < window.innerHeight - 75;
    if (id==='match' || fits) window.scrollTo({top:0});
    else target?.scrollIntoView({block:'start'});
  },[destination]);
  return <div className="kb-app">
    <a className="skip" href="#coverage" onClick={()=>go("match")}>Skip to match coverage</a>
    <header className="kb-site-header"><div className="kb-header-inner"><Brand score={score} status={status} home={()=>go("match")}/>
      {offline ? <span className="saved-label">Match centre</span> : <><Navigation active={destination.id} go={go}/><div className="header-tools"><Alerts token={session?.token}/><Account/></div></>}
    </div></header>
    <main id="match" tabIndex={-1} className="kb-page">
      <div className="kb-sr" role="status">{statusText[status]}</div>
      {offline ? <div className="offline-note" role="status">
        <div><strong>{status==='offline'?'Offline':status==='error'?'Connection unavailable':'Connecting'}</strong>
          {savedAt ? <span>Scorecard saved <time dateTime={new Date(savedAt).toISOString()}>{new Date(savedAt).toLocaleString()}</time></span>
            : <span>{score?'Showing the last received score.':'No scorecard saved yet. Connect to load the match.'}</span>}
          <small>Predictions, Ask and chat resume when connected.</small>
        </div>
        {status==='error' && <button onClick={retryConnection}>Retry</button>}
      </div> : status!=='live' && <div className="kb-connection-note" role="status">
        {status==='syncing'?'Checking for missed deliveries…':score?'Restoring the live connection. Showing the last received score.':'Connecting to the live feed…'}
      </div>}
      <div className="kb-sr" aria-live={announce ? 'polite' : 'off'} aria-atomic="true">
        {score && score.battingTeam + ', ' + score.runs + ' runs for ' + score.wickets + ' wickets after ' + score.legalBalls + ' legal balls.'}
      </div>
      {(!offline || score) && <>
      <Hero score={score} balls={balls} status={status} explore={explore}/>
      {snapshot && <Explorer snapshot={snapshot} close={()=>setSnapshot(null)}/>}
      <div className={offline?'kb-content-grid saved-view':'kb-content-grid'} data-section={offline?'match':destination.id}>
        <section id="coverage" className="kb-feed-zone" tabIndex={-1} aria-label="Match coverage">
          <div className="kb-view-tabs">
            {['feed','scorecard'].map(id=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)}>
              <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={id==='feed'?'M2 12h4l3-8 5 16 3-8h5':'M4 20V10m8 10V4m8 16V7'}/></svg>
              {id==='feed'?'Ball by ball':'Scorecard'}
            </button>)}
            <label className="choose"><span className="kb-sr">Choose innings</span>
              <select value={activeInnings??''} disabled={innings.length<2} onChange={e=>{const id=Number(e.target.value);setSelected(id===score?.innings?null:id);setFilter('all');}}>
              {innings.length ? innings.map(([id,s])=><option key={id} value={id}>{teams[s.battingTeam]?.short} · Inn {inningNumber(id)}{id===score?.innings && status==='live'?' (live)':''}</option>) : <option>Innings</option>}</select>
            </label>
          </div>
          <InningsRecap summaries={liveMatch.summaries} status={liveMatch.summaryStatus}
            offline={offline} retry={liveMatch.retrySummaries} announce={announce}/>
          {!watchingLive && <button className="kb-back-live" onClick={()=>{setSelected(null);setFilter('all');}}>Return to current innings ↗</button>}
          {history==='partial' && <div className="kb-history-note">Some deliveries are unavailable. <button onClick={retryHistory}>Retry history</button></div>}
          {tab==='feed' ? <Feed explore={explore} balls={viewedBalls} filter={filter} onFilter={setFilter}/> : <Scorecard score={viewedScore} balls={viewedBalls} history={history} retryHistory={retryHistory}/>}
        </section>
        {liveMatch.score && <Community score={score} seq={seq} status={status} destination={destination} onTab={id=>go(id,false)}/>}
      </div>
      </>}
      <footer className="kb-footer"><InstallApp/>{!offline && (ready ? <span className="saved-label">✓ Scorecard available offline</span> : failed && <span>Offline saving unavailable</span>)}<span>Demo match · 5-over cricket</span><button aria-pressed={announce} onClick={()=>setAnnounce(!announce)}>Screen reader updates · {announce?'On':'Off'}</button><button onClick={()=>go('match')}>Back to top ↑</button></footer>
    </main>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
