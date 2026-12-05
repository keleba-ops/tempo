import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { LEGAL } from '../../lib/legal';

export function LegalPage({ eyebrow, title, intro, children }: { eyebrow: string; title: ReactNode; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="legal-page">
      <div className="container legal-inner">
        <header className="legal-head">
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          <p className="legal-intro">{intro}</p>
          <p className="legal-meta">
            Effective {LEGAL.effectiveDate} · Questions: <a href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>
          </p>
          <nav className="legal-switch" aria-label="Legal pages">
            <NavLink to="/privacy">Privacy notice</NavLink>
            <NavLink to="/terms">Terms of use</NavLink>
          </nav>
        </header>
        <article className="legal-body">{children}</article>
      </div>
    </div>
  );
}
