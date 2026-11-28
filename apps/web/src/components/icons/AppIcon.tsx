'use client';

import { useId } from 'react';
import { addCollection, buildIcon, getIcon, Icon, type IconProps } from '@iconify/react';
import collections from './iconify-collections.json';
import plumpColor from '@iconify-json/streamline-plump-color/icons.json';

let initialized = false;
function ensureOfflineCollections() {
  if (initialized) return;
  addCollection(collections.ph);
  addCollection(collections.solar);
  addCollection(collections.logos);
  addCollection(collections.skills);
  addCollection(collections.freehand);
  addCollection(plumpColor);
  initialized = true;
}

ensureOfflineCollections();

function scopeDeterministicIds(body: string, scopeId: string): string {
  const safePrefix = scopeId.replace(/[^a-zA-Z0-9_-]/g, '');
  const foundIds = new Set<string>();
  const idRegex = /\sid="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = idRegex.exec(body)) !== null) {
    if (match[1]) foundIds.add(match[1]);
  }
  if (foundIds.size === 0) return body;

  let scoped = body;
  for (const id of foundIds) {
    const target = `${safePrefix}-${id}`;
    scoped = scoped
      .replaceAll(`id="${id}"`, `id="${target}"`)
      .replaceAll(`url(#${id})`, `url(#${target})`)
      .replaceAll(`href="#${id}"`, `href="#${target}"`);
  }
  return scoped;
}

export function AppIcon({ icon, className, width, height, ...props }: IconProps) {
  const uid = useId();

  if (typeof icon === 'string') {
    const data = getIcon(icon);
    if (data) {
      const built = buildIcon(data, {
        width: width ?? '1em',
        height: height ?? '1em',
      });
      const body = scopeDeterministicIds(built.body, uid);
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          role="img"
          viewBox={built.attributes.viewBox}
          width={built.attributes.width}
          height={built.attributes.height}
          className={className}
          {...props}
          dangerouslySetInnerHTML={{ __html: body }}
        />
      );
    }
  }

  return <Icon icon={icon} width={width} height={height} className={className} {...props} />;
}
