/**
 * The part of the page actually on screen, in the same coordinates as
 * getBoundingClientRect() and position: fixed.
 *
 * With the on-screen keyboard open (iPad, iPhone, Android phones), the browser keeps the
 * page's full height but shows only the part above the keyboard, and may scroll that part
 * down the page: things fixed to the top or bottom of the page then sit off screen. Use
 * this, not window.innerHeight, to place anything that must stay in sight, and listen to
 * onViewportChange to follow the keyboard opening, closing and scrolling.
 */
export function visibleArea() {
  const v = window.visualViewport;
  if (!v) return { top: 0, bottom: window.innerHeight, height: window.innerHeight };
  const top = Math.max(0, v.offsetTop);
  return { top, bottom: top + v.height, height: v.height };
}

/** Calls fn when the visible part of the page moves or changes size. Returns a stop function. */
export function onViewportChange(fn: () => void) {
  const v = window.visualViewport;
  window.addEventListener('resize', fn);
  v?.addEventListener('resize', fn);
  v?.addEventListener('scroll', fn);
  return () => {
    window.removeEventListener('resize', fn);
    v?.removeEventListener('resize', fn);
    v?.removeEventListener('scroll', fn);
  };
}
