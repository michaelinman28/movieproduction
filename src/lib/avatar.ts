import { createAvatar } from '@dicebear/core';
import * as notionists from '@dicebear/notionists';

/**
 * Every person's avatar: a hand-drawn face from DiceBear's "Notionists" style (by Zoish,
 * CC0 1.0; DiceBear's code is MIT), drawn in the browser from the person's id, so each person
 * always gets the same face everywhere and nothing is fetched from another site. A person
 * with a photo (profiles.avatar_url) shows that instead.
 */
const BACKGROUNDS = ['c0aede', 'd1d4f9', 'b6e3f4', 'ffd5dc', 'ffdfbf', 'c7f0d8', 'f4e3b6'];
const cache = new Map<string, string>();

/** The avatar for a person (by their profile id) as an image address (a data: URI). */
export function avatarUri(seed: string): string {
  let uri = cache.get(seed);
  if (!uri) {
    uri = createAvatar(notionists, { seed, backgroundColor: BACKGROUNDS, radius: 50 }).toDataUri();
    cache.set(seed, uri);
  }
  return uri;
}

/** Someone's initials, for when there's no person to draw (a funding source, "System"). */
export const initialsOf = (name: string | null | undefined) =>
  (name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
