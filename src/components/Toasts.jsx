import React from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context.jsx';

export default function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={'toast toast-' + t.tone}>
          <span>{t.message}</span>
          {t.action && (
            <Link to={t.action.to} className="toast-action">
              {t.action.label}
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}
