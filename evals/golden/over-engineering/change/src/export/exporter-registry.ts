import type { ExportStrategy } from "./export-strategy";

export class ExporterRegistry {
  private static readonly strategies = new Map<string, () => ExportStrategy>();

  static register(format: string, create: () => ExportStrategy): void {
    this.strategies.set(format, create);
  }

  static resolve(format: string): () => ExportStrategy {
    const create = this.strategies.get(format);
    if (!create) throw new Error(`Unknown export format: ${format}`);
    return create;
  }
}
