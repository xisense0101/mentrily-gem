import type { CoursePreviewSection } from './CoursePreviewPlayer';

export const SEEDED_PREVIEW_SECTIONS: CoursePreviewSection[] = [
  {
    id: 'section-foundations',
    title: 'Threat detection foundations',
    units: [
      {
        id: 'unit-reading',
        title: 'Read the signals before the noise',
        estimatedMinutes: 8,
        blocks: [
          { id: 'read-intro', type: 'text', html: '<h2>Start with intent, not volume</h2><p>A useful security signal explains what changed, who initiated it, and why the behavior is unusual. Build that context before escalating an event.</p>' },
          { id: 'read-mission', type: 'banner', heading: 'Field note', body: 'A single private IP is not automatically malicious. Pair it with identity, destination, and timing.', tone: 'lavender' },
          { id: 'read-board', type: 'whiteboard', title: 'Signal → context → decision', scene: {} },
        ],
      },
      {
        id: 'unit-mcq',
        title: 'Choose the first investigation step',
        estimatedMinutes: 5,
        blocks: [
          { id: 'mcq-context', type: 'text', html: '<p>A service account starts downloading records from a new region at 03:00. Which action gives you the most useful evidence first?</p>' },
          { id: 'mcq-question', type: 'quiz', question: 'What should the analyst inspect first?', choices: ['The identity and access trail', 'The marketing dashboard', 'The CSS bundle size'], selectionMode: 'single', correctIndex: 0 },
        ],
      },
      {
        id: 'unit-multi-select',
        title: 'Build an evidence set',
        estimatedMinutes: 6,
        blocks: [
          { id: 'multi-context', type: 'text', html: '<p>Select every artifact that helps determine whether the access was expected.</p>' },
          { id: 'multi-question', type: 'quiz', question: 'Which artifacts belong in the investigation?', choices: ['Authentication logs', 'Change calendar', 'Source IP reputation', 'Homepage font choice'], selectionMode: 'multiple', correctIndexes: [0, 1, 2] },
        ],
      },
    ],
  },
  {
    id: 'section-build',
    title: 'Build and explain',
    units: [
      {
        id: 'unit-coding',
        title: 'Classify suspicious addresses with Python',
        estimatedMinutes: 14,
        blocks: [
          { id: 'code-context', type: 'text', html: '<p>Complete the detector so it flags requests from private network ranges. Run it against the sample request.</p>' },
          { id: 'code-task', type: 'code', language: 'python', starterCode: "request_ip = input().strip()\nprivate_ranges = ('10.', '172.16.', '192.168.')\n\nis_private = any(request_ip.startswith(prefix) for prefix in private_ranges)\nprint(is_private)", expectedStdout: 'True', testCases: [{ id: 'private-address', name: 'Private address', stdin: '10.24.8.19', expectedStdout: 'True', hidden: false, weight: 1 }, { id: 'public-address', name: 'Public address', stdin: '8.8.8.8', expectedStdout: 'False', hidden: false, weight: 1 }] },
        ],
      },
      {
        id: 'unit-web',
        title: 'Create an incident status card',
        estimatedMinutes: 16,
        blocks: [
          { id: 'web-context', type: 'text', html: '<p>Turn the finding into a clear status card. The preview is sandboxed and updates from the unit document.</p>' },
          { id: 'web-project', type: 'web', html: '<main class="card"><span>Investigation</span><h1>Unusual API traffic</h1><p>Identity review in progress</p><button id="ack">Acknowledge</button></main>', css: 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f1fc;font-family:system-ui;color:#2d1738}.card{width:min(78%,360px);padding:32px;border-radius:24px;background:white;box-shadow:0 24px 60px #4d285126}.card span{color:#7c3aed;font-weight:800;text-transform:uppercase;font-size:11px}.card h1{margin:12px 0 8px}.card p{color:#72677a}.card button{border:0;border-radius:12px;background:#7c3aed;color:white;padding:12px 16px;font-weight:700}', javascript: "document.querySelector('#ack')?.addEventListener('click', (event) => { event.currentTarget.textContent = 'Acknowledged ✓' })", showFiles: { html: true, css: true, javascript: true } },
        ],
      },
      {
        id: 'unit-descriptive',
        title: 'Write the escalation brief',
        estimatedMinutes: 10,
        blocks: [
          { id: 'write-context', type: 'banner', heading: 'Write for the next decision-maker', body: 'State the evidence, the risk, and your recommended next action.', tone: 'peach' },
          { id: 'write-task', type: 'open_ended', prompt: 'Write a concise escalation brief for the incident commander.', rubric: 'Includes evidence, impact, confidence, and next action.' },
        ],
      },
      {
        id: 'unit-notebook',
        title: 'Explore the traffic sample',
        estimatedMinutes: 18,
        blocks: [
          { id: 'notebook-context', type: 'text', html: '<p>Use the notebook to count response codes and identify the least common result.</p>' },
          { id: 'notebook-task', type: 'notebook', starterPython: "responses = [200, 200, 401, 200, 429, 401]\nfrom collections import Counter\nprint(Counter(responses))", objective: 'Count each response code and identify the rarest result.' },
        ],
      },
    ],
  },
];
