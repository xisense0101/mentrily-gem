import type { LessonBlock } from '@mentrily/contracts';

export const SEEDED_LESSON_BLOCKS: LessonBlock[] = [
  { id: 'demo-text-1', type: 'text', html: '<h2>Spot the risky request</h2><p>You are on call for a product team. Read the request path, identify the signal that needs investigation, then test your conclusion with a tiny Python check.</p>' },
  { id: 'demo-banner-1', type: 'banner', heading: 'Your mission', body: 'Find the abnormal request before it becomes an incident.', tone: 'lavender' },
  { id: 'demo-code-1', type: 'code', language: 'python', starterCode: "request_ip = '10.24.8.19'\nprivate_ranges = ('10.', '172.16.', '192.168.')\nprint(any(request_ip.startswith(prefix) for prefix in private_ranges))", expectedStdout: 'True', testCases: [{ id: 'public-private-range', name: 'Private address', stdin: '', expectedStdout: 'True', hidden: false, weight: 1 }, { id: 'hidden-public-range', name: 'Public address', stdin: '', expectedStdout: 'False', hidden: true, weight: 1 }] },
];
