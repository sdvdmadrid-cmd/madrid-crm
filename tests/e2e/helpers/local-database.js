/**
 * Tests that create accounts may only run against a local database.
 * Asks the running server, because it may have been started with a different env file
 * than this process. Anything other than a clear "local" refuses.
 */
async function assertLocalDatabase(baseURL = 'http://localhost:3000') {
  let health = null;
  try {
    const response = await fetch(`${baseURL}/api/health`);
    health = await response.json();
  } catch {
    health = null;
  }
  if (health?.databaseLocal !== true) {
    throw new Error(
      'Refusing to run: this creates accounts and the app at ' +
        `${baseURL} is not using a local database. Start a local Supabase, then run ` +
        '`node scripts/dev-isolated.mjs`.',
    );
  }
}

module.exports = { assertLocalDatabase };
