export interface AuditEntry {
  type: string;
  entityId: string;
  at?: Date;
}

export declare const audit: {
  /** @deprecated use `record` */
  log(type: string, entityId: string): Promise<void>;
  record(entry: AuditEntry): Promise<void>;
};
