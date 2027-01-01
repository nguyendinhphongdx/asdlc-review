/** Used by the weekly export job. */
export const weeklyReportQuery = "SELECT coalesce(nickname, name) AS label, id FROM users ORDER BY id";
