import * as Sentry from "@sentry/nextjs";
import { createBeforeSend } from "./src/lib/sentry-outage-limiter";

// An Algolia outage hits every /date page a crawler requests, thousands per day. AlgoliaUnavailableError
// is reported at most once per interval per server instance (see sentry-outage-limiter); all other
// errors report at 100%.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.05,
  debug: false,
  beforeSend: createBeforeSend(),
});
