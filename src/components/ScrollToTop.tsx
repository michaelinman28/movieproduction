import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Opens each page at the top (Michael, 2026-12-01: tapping Spending in the left nav
 * opened it scrolled far down). Going back (the browser's Back) keeps the browser's own
 * place, and a link that opens an item (`?open=`) or a spot on the page (#…) is left to
 * scroll to it.
 */
export function ScrollToTop() {
  const { pathname, search, hash } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (type === 'POP' || hash || new URLSearchParams(search).has('open')) return;
    window.scrollTo(0, 0);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
