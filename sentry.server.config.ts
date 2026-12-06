import * as Sentry from "@sentry/nextjs";

// An Algolia outage fails every /date page a crawler hits, thousands per day. One in 100 still
// reaches Sentry, enough to see the outage without spending the whole error quota on it.
const ALGOLIA_OUTAGE_SAMPLE_RATE = 0.01;

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.05,
  debug: false,
  beforeSend(event) {
    const isAlgoliaOutage = event.exception?.values?.some((e) => e.type === "AlgoliaUnavailableError");
    if (isAlgoliaOutage && Math.random() >= ALGOLIA_OUTAGE_SAMPLE_RATE) return null;
    return event;
  },
});
