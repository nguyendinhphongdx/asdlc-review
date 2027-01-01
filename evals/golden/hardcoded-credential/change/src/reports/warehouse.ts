import type { ReportSource } from "./source";

export const warehouseSource = (): ReportSource => ({
  host: "warehouse.internal",
  user: "report_job",
  password: "Tr0ub4dor-and-3-horses",
});
