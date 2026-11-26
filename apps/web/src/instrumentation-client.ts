import posthog from 'posthog-js';

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

function redactUrlQuery(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    const parsed = new URL(raw);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (/token|hash|code|secret|password/i.test(key)) {
        parsed.searchParams.set(key, '[redacted]');
      }
    }
    if (parsed.hash && /token|hash|code|secret|password/i.test(parsed.hash)) {
      parsed.hash = '#[redacted]';
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

if (typeof window !== 'undefined' && token && host) {
  posthog.init(token, {
    api_host: '/m-events',
    ui_host: host.replace('i.posthog.com', 'posthog.com'),
    defaults: '2026-08-30',
    person_profiles: 'identified_only',
    session_recording: {
      maskAllInputs: true,
    },
    before_send: (event) => {
      if (window.location.pathname.includes('/exam')) {
        posthog.stopSessionRecording();
        return null;
      }
      for (const dict of [event.properties, event.$set, event.$set_once]) {
        if (!dict) continue;
        for (const key of Object.keys(dict)) {
          if (/token|secret|password/i.test(key)) {
            delete dict[key];
          } else if (/url|referrer/i.test(key)) {
            dict[key] = redactUrlQuery(dict[key]);
          }
        }
      }
      return event;
    },
  });
}
