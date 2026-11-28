const required = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DATABASE_URL',
];
const missing = required.filter(k => !process.env[k]);
if (missing.length) {
  console.error('\nMissing required environment variables:\n  - ' + missing.join('\n  - ') + '\n\nSet them in Vercel/Railway before deploying.');
  process.exit(2);
}
console.log('All required envs present.');
