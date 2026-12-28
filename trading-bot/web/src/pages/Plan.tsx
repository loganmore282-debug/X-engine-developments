// Plan and payments, opened from Account: the subscription (or the payment steps when not active) and every payment so far.
import { CardSkeleton } from '../components/Skeleton';
import { PageTitle } from '../components/ui';
import { useT } from '../core/i18n';
import { ActivatePanel } from '../features/dashboard/ActivatePanel';
import { useDash } from '../features/dashboard/context';
import { PaymentHistory, Subscription } from '../features/account/PlanSections';

export default function Plan() {
  const t = useT(); const { user, history } = useDash();
  return (
    <div className="x-page x-planpage">
      <PageTitle title={t('Plan and payments')} back="#/me" />
      {history === null ? <CardSkeleton /> : user.subscribed ? <Subscription user={user} history={history} /> : <ActivatePanel />}
      {history && history.length > 0 && <PaymentHistory history={history} />}
    </div>
  );
}
