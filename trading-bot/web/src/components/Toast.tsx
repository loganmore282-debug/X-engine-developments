import { dismissToast, toasts } from '../core/toast';
import { useT } from '../core/i18n';
import { Icon } from './Icon';

export function ToastHost() {
  const t = useT(); const { items } = toasts.use();
  if (!items.length) return null;
  return (
    <div className="toasts" role="region" aria-label={t('Messages')}>
      {items.map((x) => (
        <div key={x.id} className={`toast ${x.tone || 'info'}`} role="status">
          <p>{x.text}</p>
          {x.action && <button type="button" className="toast-act" onClick={() => { const a = x.action!; dismissToast(x.id); a.run(); }}>{x.action.label}</button>}
          <button type="button" className="toast-x" onClick={() => dismissToast(x.id)} aria-label={t('Dismiss')}><Icon name="cross" size={16} /></button>
        </div>
      ))}
    </div>
  );
}
