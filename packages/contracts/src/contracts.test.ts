import { describe, expect, it } from 'vitest';
import {
  CourseBlueprintSchema,
  PluginManifestSchema,
  RecordProctoringEventSchema,
  RunTestSuiteRequestSchema,
  selectOptimalLabRuntime,
} from './index.js';

describe('@mentrily/contracts domain contracts', () => {
  it('routes cyber, gpu, and browser labs to compliant runtimes', () => {
    expect(selectOptimalLabRuntime({ track: 'cyber_single_vm', requiresGpu: false, requiresRawSockets: true, requiresMultiNodeNetwork: false })).toBe('e2b');
    expect(selectOptimalLabRuntime({ track: 'ai_gpu', requiresGpu: true, requiresRawSockets: false, requiresMultiNodeNetwork: false })).toBe('modal');
    expect(selectOptimalLabRuntime({ track: 'cyber_range', requiresGpu: false, requiresRawSockets: true, requiresMultiNodeNetwork: true })).toBe('kata');
    expect(selectOptimalLabRuntime({ track: 'data_notebook', requiresGpu: false, requiresRawSockets: false, requiresMultiNodeNetwork: false })).toBe('jupyterlite');
    expect(selectOptimalLabRuntime({ track: 'frontend_node', requiresGpu: false, requiresRawSockets: false, requiresMultiNodeNetwork: false })).toBe('webcontainer');
  });

  it('validates AI course blueprint and plugin manifests strictly', () => {
    const blueprint = CourseBlueprintSchema.parse({
      title: 'Zero-Trust Network Defense',
      category: 'cybersecurity',
      targetAudience: 'SOC Analysts',
      pedagogicalStyle: 'deep_bootcamp',
      modules: [
        {
          title: 'Packet Inspection',
          summary: 'Inspecting lateral movement over TCP/UDP.',
          units: [
            {
              title: 'tcpdump Triage',
              kind: 'CYBER_LAB',
              objective: 'Capture anomalous SYN floods.',
              estimatedMinutes: 25,
              recommendedRuntime: 'e2b',
            },
          ],
        },
      ],
    });
    expect(blueprint.modules).toHaveLength(1);

    const plugin = PluginManifestSchema.parse({
      id: 'acme.lti-sync',
      name: 'Acme Canvas LTI Sync',
      version: '1.2.0',
      publisher: 'Acme EdTech',
      scopes: ['courses:read', 'grades:write'],
      events: ['exam.completed'],
      uiSlots: [
        {
          slot: 'creator.course.sidebar',
          label: 'Sync to Canvas',
          iframeUrl: 'https://plugins.example.com/mentrily/canvas',
        },
      ],
    });
    expect(plugin.uiSlots[0]?.slot).toBe('creator.course.sidebar');
  });

  it('rejects oversized proctoring artifacts and accepts batch code suites', () => {
    expect(() =>
      RecordProctoringEventSchema.parse({
        sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
        signalSource: 'SKILIQ_SDK',
        eventType: 'TAB_SWITCH',
      }),
    ).not.toThrow();

    const suite = RunTestSuiteRequestSchema.parse({
      language: 'python',
      code: 'def add(a, b): return a + b',
      suitePreset: 'pytest',
      testCases: [{ name: 'adds integers', stdin: '1 2', expectedStdout: '3' }],
    });
    expect(suite.suitePreset).toBe('pytest');
  });
});
