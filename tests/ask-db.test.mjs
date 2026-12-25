import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { answerFor } from '../dist/askAnswers.js';
import { classify } from '../dist/askIntent.js';
import { scoreBall } from '../dist/engine.js';

test('Ask uses one recorded innings for chase, over, crease and legal-ball answers', async t => {
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec(await readFile('db/002.sql','utf8'));
  const ask = async question => answerFor(db, await classify(question, async () => null));
  let seq = 0;
  let score = (await db.query('SELECT score FROM matches')).rows[0].score;
  async function record(batRuns, extraType=null) {
    const extra = {batRuns, extras:extraType ? 1 : 0, extraType, wicket:false};
    const over = Math.floor(score.legalBalls/6);
    score = scoreBall(score,extra);
    const ball = {seq:++seq, score, innings:score.innings, over, ...extra,
      batter:score.innings===1?'Arjun Mehta':'Aditya Sharma', bowler:'Test bowler'};
    await db.query("INSERT INTO balls VALUES ('demo',$1,$2)",[seq,ball]);
    await db.query("UPDATE matches SET seq=$1,score=$2 WHERE id='demo'",[seq,score]);
  }
  await record(6);
  assert.deepEqual((await ask('What is the required run rate?')).evidence,[]);
  assert.deepEqual((await ask('What is the target?')).evidence,[]);
  for(let i=1;i<30;i++) await record(2);
  const target = score.runs+1;
  score = {innings:2, battingTeam:'Delhi Falcons',bowlingTeam:'Mumbai Waves',
    runs:0,wickets:0,legalBalls:0,overs:'0.0',runRate:0,target};
  for(let i=0;i<6;i++) await record(2);
  await record(0,'wide');
  await record(4,'no-ball');
  await record(2);
  const runs=await ask('How many runs have been scored in this over?');
  assert.match(runs.answer,/Over 2.*8 runs/);
  assert.deepEqual(runs.evidence,[37,38,39]);
  assert.equal(runs.seq,39);
  assert.match((await ask('How many balls are left?')).answer,/23 legal balls/);
  assert.match((await ask('Required run rate?')).answer,/11\.74/);
  assert.match((await ask('How many runs do they need to win?')).answer,/45 needed from 23/);
  assert.match((await ask('Which team is batting?')).answer,/Delhi Falcons/);
  assert.match((await ask('Who is at the other end?')).answer,/Veer Singh/);
  assert.match((await ask('Who is the top scorrer?')).answer,/Aditya Sharma leads on 18 runs/);
  assert.deepEqual((await ask('How many extras?')).evidence,[37,38]);
  for(let i=0;i<23;i++) await record(0);
  assert.deepEqual((await ask('Required rate?')).evidence,[]);
  assert.match((await ask('What is the target?')).answer,/chase has ended/);
  await db.query('DELETE FROM balls WHERE seq=38');
  assert.deepEqual((await ask('Who is the top scorer?')).evidence,[]);
});
