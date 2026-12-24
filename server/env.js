// Local .env is optional on hosting platforms, where variables are injected.
export function loadLocalEnv() {
  try { process.loadEnvFile('.env'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
