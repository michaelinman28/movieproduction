import { avatarUri, initialsOf } from '../lib/avatar';

/**
 * A person's avatar in a circle: their drawn face (src/lib/avatar.ts) when we know who they
 * are (`id`), or their photo, else their initials. `className` sets the size: avatar-lg (56px),
 * avatar-sm (40px), avatar (36px) or "avatar sm" (30px).
 */
export function Avatar({ id, name, photo, className = 'avatar-sm' }: { id?: string | null; name?: string | null; photo?: string | null; className?: string }) {
  const src = photo || (id ? avatarUri(id) : null);
  return (
    <span className={`${className} avatar-img`} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : initialsOf(name)}
    </span>
  );
}
