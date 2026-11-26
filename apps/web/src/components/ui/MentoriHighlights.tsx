'use client';

import type { ReactNode } from 'react';
import { RoughNotation } from 'react-rough-notation';

export function EditorialUnderline({
  children,
  color = 'var(--accent-warm)',
  strokeWidth = 2.6,
}: {
  children: ReactNode;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <RoughNotation type="underline" show color={color} strokeWidth={strokeWidth} padding={2} iterations={2}>
      {children}
    </RoughNotation>
  );
}

export function EditorialHighlight({
  children,
  color = '#ede5ff',
}: {
  children: ReactNode;
  color?: string;
}) {
  return (
    <RoughNotation type="highlight" show color={color} padding={[2, 6]} iterations={1}>
      {children}
    </RoughNotation>
  );
}
