import { useCallback, useEffect, useRef, useState } from 'react';
import { retryDelay } from './retry.mjs';

const MATCH = 'demo';
const BALLS_URL = '/api/matches/demo/balls';
const SUMMARIES_URL = '/api/matches/demo/summaries';
const initial = { summaries: [], summaryStatus: 'loading', score: null, seq: 0, balls: [], status: 'connecting', history: 'loading' };

async function json(url, signal) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: 'no-store' });
  if (!response.ok) throw new Error('Request failed: ' + response.status);
  return response.json();
}

function isBall(ball) {
  return ball?.type === 'ball' && ball.matchId === MATCH &&
    Number.isSafeInteger(ball.seq) && ball.seq > 0 && ball.score;
}

function isSummary(summary) {
  return Number.isSafeInteger(summary?.innings) && summary.innings > 0 &&
    Number.isSafeInteger(summary.seq) && summary.seq > 0 &&
    typeof summary.team === 'string' && typeof summary.summary === 'string' &&
    ['gemini', 'fallback'].includes(summary.source) &&
    Array.isArray(summary.highlights) && summary.highlights.length === 3 &&
    summary.highlights.every(highlight => highlight && typeof highlight.text === 'string' &&
      (highlight.seq === null || (Number.isSafeInteger(highlight.seq) && highlight.seq > 0)));
}

// Merge snapshots with live frames so a delayed GET cannot evict a newer recap.
function mergeSummaries(current, incoming, live = false) {
  const byInnings = new Map(current.map(summary => [summary.innings, summary]));
  for (const summary of incoming) {
    const existing = byInnings.get(summary.innings);
    if (!existing || summary.seq > existing.seq || (live && summary.seq === existing.seq)) {
      byInnings.set(summary.innings, summary);
    }
  }
  return [...byInnings.values()].sort((a, b) => b.innings - a.innings).slice(0, 2);
}

export function useMatch() {
  const [match, setMatch] = useState(initial);
  const receivedAt = useRef(null);
  useEffect(() => {
    const sample = receivedAt.current;
    if (!sample || sample.seq !== match.seq) return;
    receivedAt.current = null;
    // Local browser diagnostic only. React commit is not proof of screen paint.
    performance.clearMeasures('krikbuzz-receive-to-commit');
    performance.measure('krikbuzz-receive-to-commit', {
      start: sample.time, end: performance.now(), detail: {seq: sample.seq}
    });
  }, [match.seq]);
  const reloadHistory = useRef(() => {});
  const retryHistory = useCallback(() => reloadHistory.current(), []);
  const reloadSummaries = useRef(() => {});
  const retrySummaries = useCallback(() => reloadSummaries.current(), []);
  const reconnect = useRef(() => {});
  const retryConnection = useCallback(() => reconnect.current(), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const archive = new Map();
    const pending = new Map();
    let cursor = 0;
    let score = null;
    let initialized = false;
    let initialFailed = false;
    let socket = null;
    let timer = null;
    let heartbeat = null;
    let attempt = 0;
    let connecting = false;
    let repairing = false;
    let historyGeneration = 0;
    let summaryRequest = null;

    function cancelSummaries() {
      summaryRequest?.abort();
      summaryRequest = null;
    }

    async function loadSummaries() {
      if (signal.aborted || !navigator.onLine) return;
      cancelSummaries();
      const request = new AbortController();
      summaryRequest = request;
      setMatch(previous => ({ ...previous, summaryStatus: 'loading' }));
      try {
        const result = await json(SUMMARIES_URL, request.signal);
        if (signal.aborted || summaryRequest !== request || !navigator.onLine) return;
        if (!Array.isArray(result.summaries) || !result.summaries.every(isSummary)) {
          throw new Error('Invalid summaries');
        }
        setMatch(previous => ({ ...previous,
          summaries: mergeSummaries(previous.summaries, result.summaries), summaryStatus: 'ready' }));
      } catch {
        if (!signal.aborted && summaryRequest === request && navigator.onLine) {
          setMatch(previous => ({ ...previous, summaryStatus: 'error' }));
        }
      } finally {
        if (summaryRequest === request) summaryRequest = null;
      }
    }
    reloadSummaries.current = loadSummaries;
    const game = innings => Math.ceil(innings / 2);

    const status = value => {
      if (!signal.aborted) setMatch(previous => ({ ...previous, status: value }));
    };
    const publish = () => {
      if (signal.aborted) return;
      const balls = [...archive.values()].sort((a, b) => a.seq - b.seq);
      setMatch(previous => ({ ...previous, balls, score, seq: cursor }));
    };

    function receive(balls) {
      let changed = false;
      let switched = false;
      for (const ball of balls) {
        if (!isBall(ball)) continue;
        if (ball.seq <= cursor) {
          if (game(ball.innings) === game(score?.innings ?? ball.innings) && !archive.has(ball.seq)) {
            archive.set(ball.seq, ball);
            changed = true;
          }
        } else {
          pending.set(ball.seq, ball);
        }
      }
      while (pending.has(cursor + 1)) {
        const ball = pending.get(cursor + 1);
        pending.delete(ball.seq);
        cursor = ball.seq;
        if (score && game(score.innings) !== game(ball.innings)) {
          archive.clear();
          historyGeneration++;
          switched = true;
        }
        score = ball.score;
        archive.set(ball.seq, ball);
        changed = true;
      }
      if (changed) publish();
      if (switched) loadHistory();
    }

    function closeSocket() {
      clearTimeout(heartbeat);
      if (socket) {
        const old = socket;
        socket = null;
        old.close();
      }
    }

    function schedule() {
      if (signal.aborted || timer !== null) return;
      if (!navigator.onLine) {
        status('offline');
        return;
      }
      if (!initialized) initialFailed = true;
      status(initialized ? 'reconnecting' : 'error');
      const delay = retryDelay(attempt++);
      timer = setTimeout(() => {
        timer = null;
        connect();
      }, delay);
    }

    async function loadHistory() {
      if (!initialized || signal.aborted || !score) return;
      const generation = ++historyGeneration;
      const currentGame = game(score.innings);
      const head = cursor;
      setMatch(previous => ({ ...previous, history: 'loading' }));
      try {
        let since = Math.max(0, head - 150);
        while (true) {
          const result = await json(BALLS_URL + '?since=' + since, signal);
          if (signal.aborted || generation !== historyGeneration) return;
          if (!Array.isArray(result.balls)) throw new Error('Invalid history');
          const page = result.balls.filter(ball => isBall(ball) && ball.seq <= head);
          receive(page.filter(ball => game(ball.innings) === currentGame));
          // Expand backwards only while the current game may start before this window.
          if (since === 0 || page.some(ball => game(ball.innings) < currentGame)) break;
          since = Math.max(0, since - 150);
        }
        if (!signal.aborted && generation === historyGeneration)
          setMatch(previous => ({ ...previous, history: 'ready' }));
      } catch {
        if (!signal.aborted && generation === historyGeneration)
          setMatch(previous => ({ ...previous, history: 'partial' }));
      }
    }
    reloadHistory.current = loadHistory;

    async function repair() {
      if (repairing || signal.aborted || !navigator.onLine || socket?.readyState !== WebSocket.OPEN) return;
      repairing = true;
      const activeSocket = socket;
      try {
        const before = cursor;
        const result = await json(BALLS_URL + '?since=' + before, signal);
        if (signal.aborted || socket !== activeSocket) return;
        if (!Array.isArray(result.balls)) throw new Error('Invalid repair response');
        receive(result.balls);
        if (pending.size && cursor === before) throw new Error('Sequence gap persists');
        status(pending.size ? 'syncing' : 'live');
        if (pending.size === 0) attempt = 0;
      } catch {
        if (!signal.aborted && socket === activeSocket) {
          closeSocket();
          schedule();
        }
      } finally {
        repairing = false;
        if (!signal.aborted && socket && (pending.size || socket !== activeSocket)) repair();
      }
    }

    async function connect() {
      if (signal.aborted || connecting || socket) return;
      if (!navigator.onLine) {
        status('offline');
        return;
      }
      connecting = true;
      try {
        if (!initialized) {
          status(initialFailed ? 'error' : 'connecting');
          const matches = await json('/api/matches', signal);
          const snapshot = matches.find(match => match.id === MATCH);
          if (!snapshot || !Number.isSafeInteger(snapshot.seq) || snapshot.seq < 0 || !snapshot.score ||
              (snapshot.recent != null && !Array.isArray(snapshot.recent))) {
            throw new Error('Match unavailable');
          }
          if (signal.aborted) return;
          initialized = true;
          cursor = snapshot.seq;
          score = snapshot.score;
          receive(snapshot.recent ?? []);
          publish();
          loadHistory();
        }
        if (signal.aborted) return;
        if (!navigator.onLine) {
          status('offline');
          return;
        }
        const url = new URL('/ws', window.location.href);
        url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('matchId', MATCH);
        url.searchParams.set('since', String(cursor));
        const ws = new WebSocket(url);
        socket = ws;
        status('connecting');
        heartbeat = setTimeout(() => {
          if (socket === ws && ws.readyState !== WebSocket.OPEN) {
            closeSocket();
            schedule();
          }
        }, 12000);
        ws.onopen = () => {
          if (signal.aborted || socket !== ws) return;
          clearTimeout(heartbeat);
          status('syncing');
          loadSummaries();
          repair();
        };
        ws.onmessage = event => {
          if (signal.aborted || socket !== ws) return;
          try {
            const ball = JSON.parse(event.data);
            if (ball.type !== 'ball') {
              if (ball.type === 'summary' && isSummary(ball.summary)) {
                setMatch(previous => ({ ...previous,
                  summaries: mergeSummaries(previous.summaries, [ball.summary], true) }));
              }
              if (ball.type === 'commentary') {
                const existing = archive.get(ball.seq) ?? pending.get(ball.seq);
                if (existing) {
                  const updated = {...existing, commentary:ball.text, commentarySource:ball.source};
                  if (archive.has(ball.seq)) { archive.set(ball.seq, updated); publish(); }
                  else pending.set(ball.seq, updated);
                }
              }
              window.dispatchEvent(new CustomEvent('krikbuzz', {detail:ball}));
              return;
            }
            if (!isBall(ball)) return;
            if (ball.seq === cursor + 1 && !repairing && !pending.size) {
              receivedAt.current = {seq:ball.seq,time:performance.now()};
            }
            receive([ball]);
            if (pending.size) {
              status('syncing');
              repair();
            } else if (!repairing) {
              attempt = 0;
              status('live');
            }
          } catch {
            closeSocket();
            schedule();
          }
        };
        ws.onerror = () => {
          if (socket !== ws) return;
          closeSocket();
          schedule();
        };
        ws.onclose = event => {
          if (!signal.aborted) {
            console.debug('WebSocket closed', { code: event.code, wasClean: event.wasClean });
          }
          if (socket !== ws) return;
          closeSocket();
          schedule();
        };
      } catch {
        schedule();
      } finally {
        connecting = false;
      }
    }

    function offline() {
      cancelSummaries();
      setMatch(previous => ({ ...previous, summaryStatus: 'offline' }));
      clearTimeout(timer);
      timer = null;
      closeSocket();
      status('offline');
    }
    function retry() {
      if (signal.aborted || connecting || socket || !navigator.onLine) return;
      clearTimeout(timer);
      timer = null;
      attempt = 0;
      connect();
    }
    reconnect.current = retry;

    function online() {
      loadSummaries();
      retry();
      if (initialized) loadHistory();
    }

    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    if (navigator.onLine) loadSummaries();
    else setMatch(previous => ({ ...previous, summaryStatus: 'offline' }));
    connect();
    return () => {
      controller.abort();
      cancelSummaries();
      reloadSummaries.current = () => {};
      clearTimeout(timer);
      closeSocket();
      reloadHistory.current = () => {};
      reconnect.current = () => {};
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);

  return { ...match, retryHistory, retryConnection, retrySummaries };
}
