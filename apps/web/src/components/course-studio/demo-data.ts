import type { LessonBlock } from '@mentrily/contracts';

export const SEEDED_LESSON_BLOCKS: LessonBlock[] = [
  { id: 'demo-text-1', type: 'text', html: '<h2>Spot the risky request</h2><p>You are on call for a product team. Read the request path, identify the signal that needs investigation, then test your conclusion with a tiny Python check.</p>' },
  { id: 'demo-banner-1', type: 'banner', heading: 'Your mission', body: 'Find the abnormal request before it becomes an incident.', tone: 'lavender' },
  { id: 'demo-quiz-1', type: 'quiz', question: 'Which signal deserves immediate investigation?', choices: ['A request from a private IP range', 'A normal 200 response', 'A cached static asset'], selectionMode: 'single', correctIndex: 0 },
  { id: 'demo-code-1', type: 'code', language: 'python', starterCode: "request_ip = '10.24.8.19'\nprivate_ranges = ('10.', '172.16.', '192.168.')\nprint(any(request_ip.startswith(prefix) for prefix in private_ranges))", expectedStdout: 'True' },
];
