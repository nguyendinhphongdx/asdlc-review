import type { ExportStrategy } from "./export-strategy";
import { ExporterRegistry } from "./exporter-registry";

export class ExporterFactory {
  create(format: string): ExportStrategy {
    return ExporterRegistry.resolve(format)();
  }
}
