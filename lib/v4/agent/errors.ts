/** Migrasi tabel agen belum diterapkan di database ini. */
export class AgentNotMigratedError extends Error {
  constructor(message = "Tabel belum ada. Terapkan migrasi 2026120900*, 202612100001_property_project.sql, 202612110001_playbooks.sql, dan 202612120001_wa_conversation.sql.") {
    super(message);
  }
}
