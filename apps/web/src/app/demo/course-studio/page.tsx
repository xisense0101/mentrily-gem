import { LessonStudioWorkspace } from '@/components/course-studio/LessonStudioWorkspace';
import { SEEDED_LESSON_BLOCKS } from '@/components/course-studio/demo-data';

export const dynamic = 'force-dynamic';

export default function SeededCourseStudioDemoPage() {
  return <LessonStudioWorkspace workspaceSlug="demo" courseId="demo-course" unitId="demo-lesson" initialTitle="Detect suspicious API traffic" initialMinutes={18} initialBlocks={SEEDED_LESSON_BLOCKS} demoMode curriculum={[{ id: 'section-1', title: 'Threat detection foundations', units: [{ id: 'demo-lesson', title: 'Detect suspicious API traffic', status: 'draft' }, { id: 'demo-follow-up', title: 'Write the escalation brief', status: 'draft' }] }]} />;
}
