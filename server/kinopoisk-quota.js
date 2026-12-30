// Both catalog commands use the same rolling quota in the catalog database.
export async function reserveKinopoiskRequest(db) {
  await db.query('BEGIN');
  try {
    // Serialize the check and insert, including through Neon's transaction pooler.
    await db.query('SELECT pg_advisory_xact_lock(812237552)');
    await db.query("DELETE FROM kinopoisk_api_requests WHERE requested_at <= statement_timestamp() - interval '24 hours'");
    const { rowCount } = await db.query(`
      INSERT INTO kinopoisk_api_requests (requested_at)
      SELECT statement_timestamp()
      WHERE (SELECT count(*) FROM kinopoisk_api_requests) < 500
    `);
    await db.query('COMMIT');
    return rowCount === 1;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}
