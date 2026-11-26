export type TablerIllustrationName =
  | '2fa'
  | 'ai'
  | 'api'
  | 'boy-and-laptop'
  | 'chart'
  | 'chatbot'
  | 'cloud'
  | 'computer-fix'
  | 'contract'
  | 'conversation'
  | 'device-security'
  | 'fingerprint'
  | 'graduation'
  | 'hacker'
  | 'hybrid-work'
  | 'idea'
  | 'not-found'
  | 'onboarding'
  | 'project'
  | 'reading'
  | 'search'
  | 'shield'
  | 'success'
  | 'teamwork'
  | 'telescope'
  | 'upgrade'
  | 'version-control'
  | 'video'
  | 'videoconference'
  | 'welcome-on-board';

interface TablerIllustrationProps {
  name: TablerIllustrationName;
  alt: string;
  className?: string;
}

export function TablerIllustration({ name, alt, className = '' }: TablerIllustrationProps) {
  return (
    <span className={`relative inline-flex items-center justify-center overflow-hidden ${className}`}>
      <img
        src={`/illustrations/tabler/light/${name}.png`}
        alt={alt}
        width={1600}
        height={1200}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-contain mix-blend-multiply dark:hidden"
      />
      <img
        src={`/illustrations/tabler/dark/${name}.png`}
        alt={alt}
        width={1600}
        height={1200}
        loading="lazy"
        decoding="async"
        className="hidden h-full w-full rounded-xl object-contain dark:block"
      />
    </span>
  );
}
