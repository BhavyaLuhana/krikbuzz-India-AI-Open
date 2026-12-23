import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const secret = () => randomBytes(32).toString('hex');
const template = await readFile('.env.example', 'utf8');
const config = template
  .replaceAll('local_dev_password', secret())
  .replace('replace_with_a_long_random_secret', secret())
  .replace('replace_with_fan_password', secret())
  .replace('replace_with_admin_password', secret());

try {
  await writeFile('.env', config, { flag: 'wx', mode: 0o600 });
  console.log('Created local .env with unique credentials.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Existing .env left unchanged.');
}
