import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import { createApp } from '../dist/app.js';
import { advance, snapshot, scoreBall } from '../dist/engine.js';

test('simulate, reconstruct innings across games, and replay multiple REST pages', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const name of ['001', '002', '003', '005']) await db.exec(await readFile('db/' + name + '.sql', 'utf8'));
  const pool = {query: db.query.bind(db), connect: async () => ({query:db.query.bind(db), release() {}})};
  const secret = 'test-only-in-memory-signing-secret';
  const {rows:[admin]} = await db.query("INSERT INTO users(email,name,role,password_hash) VALUES ('admin@test.dev','Admin','admin','unused') RETURNING id");
  const token = jwt.sign({},secret,{subject:admin.id, expiresIn:60});
  let wakes = 0;
  const server = createApp(pool, secret, () => wakes++).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const get = path => fetch('http://127.0.0.1:' + server.address().port + '/api/matches' + path);
  const [initial] = await (await get('')).json();
  assert.equal(initial.seq, 0);
  assert.equal((await get('/demo/balls?since=-1')).status,400);
  assert.equal((await get('/unknown/balls')).status,404);
  const result = await fetch('http://127.0.0.1:' + server.address().port + '/api/matches/demo/simulate',
    {method:'POST',headers:{authorization:'Bearer ' + token}});
  assert.equal(result.status,200);
  assert.equal((await result.json()).seq,1);
  assert.equal(wakes,1);
  assert.equal(await advance(pool),null);
  for(let n=1;n<260;n++) await advance(pool,true);
  const {balls} = await (await get('/demo/balls?since=0')).json();
  assert.equal(balls.length,260);
  let score = initial.score;
  for (const [i, ball] of balls.entries()) {
    assert.equal(ball.seq,i+1);
    if (ball.innings !== score.innings) {
      assert.equal(ball.innings,score.innings+1);
      assert(score.legalBalls===30 || score.wickets===10 || (score.target && score.runs>=score.target));
      score = {...initial.score, innings:ball.innings, battingTeam:score.bowlingTeam,
        bowlingTeam:score.battingTeam, target:ball.innings%2===0 ? score.runs+1 : null};
    }
    assert.equal(ball.over,Math.floor(score.legalBalls/6));
    score = scoreBall(score,ball);
    assert.deepEqual(ball.score,score);
  }
  const [current] = await snapshot(pool);
  assert.deepEqual(current.recent,balls.slice(-24));
  assert.deepEqual(current.score,score);
  assert.deepEqual((await (await get('/demo/balls?since=259')).json()).balls,balls.slice(-1));
  await db.exec(await readFile('db/002.sql','utf8'));
  assert.deepEqual(await snapshot(pool),[current]);
});
