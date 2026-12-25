import React from 'react';
import './innings-recap.css';

function RecapCard({ recap }) {
  const matchNumber = Math.ceil(recap.innings / 2);
  const inningsNumber = recap.innings % 2 === 1 ? '1st innings' : '2nd innings';
  return <article className="kb-recap-card">
    <header className="kb-recap-card-heading">
      <div>
        <p className="kb-recap-meta">Match {matchNumber} · {inningsNumber}</p>
        <h3>{recap.team}</h3>
      </div>
      <span className="kb-recap-source">{recap.source === 'gemini' ? 'Gemini' : 'Fallback recap'}</span>
    </header>
    <p className="kb-recap-copy">{recap.summary}</p>
    <h4>Key highlights</h4>
    <ol className="kb-recap-highlights" role="list">
      {recap.highlights.map((highlight, index) => <li key={index}>
        <span aria-hidden="true" className="kb-recap-highlight-number">{index + 1}</span>
        <span>{highlight.text}</span>
      </li>)}
    </ol>
  </article>;
}

export function InningsRecap({ summaries, status, offline, retry, announce }) {
  const latest = summaries[0];
  const unavailable = offline || status === 'offline';
  const message = unavailable ? (latest ? 'Last received recaps' : 'Unavailable offline') :
    status === 'loading' ? (latest ? 'Refreshing recaps…' : 'Loading recaps…') :
    status === 'error' ? (latest ? 'Refresh unsuccessful' : 'Recaps unavailable') :
    latest ? `${summaries.length} completed ${summaries.length === 1 ? 'innings recap' : 'innings recaps'}` :
    'Awaiting a completed innings';

  return <section className="kb-recap" aria-label="AI innings recap">
    <details>
      <summary className="kb-recap-toggle">
        <span className="kb-recap-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3ZM20 2v4m-2-2h4"/>
          </svg>
        </span>
        <span className="kb-recap-label">
          <span className="kb-recap-title">AI innings recap</span>
          <span className="kb-recap-description">{message}</span>
        </span>
        {latest && <span className="kb-recap-latest">Latest · {latest.team}</span>}
        <svg className="kb-recap-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </summary>
      <div className="kb-recap-body">
        {unavailable && <p className="kb-recap-notice">{latest ? 'Showing recaps received before the connection was lost.' : 'Connect to view completed innings recaps.'}</p>}
        {!unavailable && status === 'error' && <p className="kb-recap-notice">Could not refresh recaps. <button type="button" onClick={retry}>Retry</button></p>}
        {!latest && !unavailable && status === 'loading' && <p className="kb-recap-notice">Checking for completed innings…</p>}
        {!latest && !unavailable && status === 'ready' && <p className="kb-recap-notice">Recaps with three key highlights will appear as innings are completed.</p>}
        {summaries.map(recap => <RecapCard key={recap.innings} recap={recap}/>)}
      </div>
    </details>
    <div className="kb-sr" aria-live={announce ? 'polite' : 'off'} aria-atomic="true">
      {latest ? `Latest innings recap available for ${latest.team}, match ${Math.ceil(latest.innings / 2)}, ${latest.innings % 2 === 1 ? 'first' : 'second'} innings.` : ''}
    </div>
  </section>;
}
