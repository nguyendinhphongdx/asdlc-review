import type { Task } from "../tasks/task";
import type { ExportStrategy } from "./export-strategy";
import { ExporterRegistry } from "./exporter-registry";

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;

export class CsvExportStrategy implements ExportStrategy {
  readonly format = "csv";

  export(tasks: Task[]): string {
    return ["id,title,done", ...tasks.map((t) => [t.id, quote(t.title), t.done].join(","))].join("\n");
  }
}

ExporterRegistry.register("csv", () => new CsvExportStrategy());
