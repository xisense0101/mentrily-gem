import { describe, expect, it } from 'vitest';
import { parseDraftForm } from './draft-input';

describe('builder draft form parser', () => {
  it('trims valid draft title and description cleanly', () => {
    const fd = new FormData();
    fd.set('title', '  Applied Red Teaming  ');
    fd.set('description', '  Hands-on Firecracker VM modules  ');
    fd.set('category', 'cybersecurity');
    expect(parseDraftForm(fd)).toEqual({
      title: 'Applied Red Teaming',
      description: 'Hands-on Firecracker VM modules',
      category: 'cybersecurity',
    });
  });

  it('rejects empty titles or unknown categories', () => {
    const empty = new FormData();
    empty.set('title', '   ');
    empty.set('description', 'ok');
    empty.set('category', 'cybersecurity');
    expect(parseDraftForm(empty)).toBeNull();

    const badCat = new FormData();
    badCat.set('title', 'Valid Title');
    badCat.set('description', '');
    badCat.set('category', 'invalid_cat');
    expect(parseDraftForm(badCat)).toBeNull();
  });
});
