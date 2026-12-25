import { readFile, appendFile } from 'node:fs/promises';
import { parse } from 'dotenv';
import * as webpush from 'web-push';

const file = new URL('../.env', import.meta.url);
const env = parse(await readFile(file,'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
}));
if (env.VAPID_PUBLIC_KEY || env.VAPID_PRIVATE_KEY) {
  console.log('Existing VAPID keys left untouched. Keep the same pair across deployments.');
} else {
  const {publicKey, privateKey} = webpush.generateVAPIDKeys();
  const subject = env.VAPID_SUBJECT || 'https://krikbuzz-india-ai-open.onrender.com';
  const lines = [env.VAPID_SUBJECT ? '' : 'VAPID_SUBJECT='+subject,
    'VAPID_PUBLIC_KEY='+publicKey, 'VAPID_PRIVATE_KEY='+privateKey];
  await appendFile(file,'\n'+lines.join('\n')+'\n',{mode:0o600});
  console.log('Saved VAPID settings in .env. Copy them privately into the Render environment.');
}
