export interface Tx {
  one<T>(sql: string, params: unknown[]): Promise<T | undefined>;
  run(sql: string, params: unknown[]): Promise<void>;
}

export declare const db: Tx & { transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> };
