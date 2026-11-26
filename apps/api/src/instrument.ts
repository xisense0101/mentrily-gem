import * as Sentry from '@sentry/nestjs';

/** Initializes Sentry v11 for exceptions only (Datadog owns backend APM traces). */
export function initObservability(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) {
    return;
  }
  Sentry.init({
    dsn,
    tracesSampleRate: 0,
    environment: process.env.NODE_ENV ?? 'development',
  });
}
