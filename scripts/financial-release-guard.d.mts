export const FINANCIAL_FLAGS: readonly string[];
export function assertFinancialReleaseEnvironment(options: {
  mode: string;
  env: Record<string, string | undefined>;
  deployment?: string;
  stagingOrigin?: string;
}): void;
