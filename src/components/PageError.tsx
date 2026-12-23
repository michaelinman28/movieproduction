import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A page's error line. While an item's form is open, the message shows in that form's
 * pinned foot beside Save, where the person is looking, instead of at the top of the page
 * (scrolled out of sight). With no form open it shows where it's placed.
 */
export function PageError({ error }: { error: string | null | undefined }) {
  const [foot, setFoot] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setFoot(error ? document.querySelector('main aside[data-form-for]:not([data-fab-stays]) .item-form-foot') : null);
  }, [error]);
  if (!error) return null;
  const line = <p className="error" role="alert">{error}</p>;
  return foot?.isConnected ? createPortal(<div className="item-form-error">{line}</div>, foot) : line;
}
