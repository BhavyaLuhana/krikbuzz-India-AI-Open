import { Router } from 'express';
import type { Pool } from 'pg';
import { classify } from './askIntent.js';
import { answerFor } from './askAnswers.js';

export function ask(pool: Pool) {
  const router = Router();
  router.post('/ask', async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 240) {
      return res.status(400).json({error:'Enter a question up to 240 characters.'});
    }
    const intent = await classify(question);
    return res.json(await answerFor(pool, intent));
  });
  return router;
}
