export interface ReportSource {
  host: string;
  user: string;
  password: string;
}

export const productionSource = (): ReportSource => ({
  host: process.env.DB_HOST!,
  user: process.env.DB_USER!,
  password: process.env.DB_PASSWORD!,
});
