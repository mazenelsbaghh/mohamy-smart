// Also rendered to static HTML at build time. Keep this component independent
// of the router, session, web fonts and the dashboard stylesheets.
export const accountViews = {
  '/auth': 'signup',
  '/auth/sign-up': 'signup',
  '/auth/login': 'login',
  '/auth/verify-phone': 'otp',
  '/auth/forgot-password': 'recovery',
} as const;

type AccountView = typeof accountViews[keyof typeof accountViews] | 'admin';
type Variant = 'account' | 'office' | 'page' | 'table' | 'list' | 'calendar' | 'text' | 'cards';
type Props = {
  message?: string;
  variant?: Variant;
  account?: AccountView;
  theme?: 'light' | 'dark';
  isCard?: boolean;
};

function Bars({ count }: { count: number }) {
  return Array.from({ length: count }, (_, i) => <span className="ms-bar" key={i} />);
}

function Account({ view }: { view: AccountView }) {
  return (
    <div className="ms-auth" data-view={view} aria-hidden="true">
      <div className="ms-auth-card">
        <div className="ms-wordmark"><Bars count={1} /></div>
        <span className="ms-bar ms-title" />
        <span className="ms-bar ms-caption" />
        <div className="ms-fields">
          <Bars count={6} />
        </div>
        <div className="ms-options"><Bars count={2} /></div>
        <span className="ms-bar ms-submit" />
        <span className="ms-bar ms-switch" />
        <div className="ms-footer"><Bars count={3} /></div>
      </div>
    </div>
  );
}

function Rows({ table }: { table: boolean }) {
  return (
    <div className={table ? 'ms-table' : 'ms-list'} aria-hidden="true">
      {Array.from({ length: table ? 5 : 3 }, (_, i) => (
        <div className="ms-row" key={i}><Bars count={table ? 4 : 2} /></div>
      ))}
    </div>
  );
}

function Page() {
  return (
    <div className="ms-page" aria-hidden="true">
      <div className="ms-heading"><Bars count={2} /></div>
      <div className="ms-panel"><Rows table /></div>
    </div>
  );
}

function Content({ variant = 'list', account = 'login' }: Props) {
  switch (variant) {
    case 'account': return <Account view={account} />;
    case 'office': return (
      <div className="ms-office" aria-hidden="true">
        <div className="ms-rail"><Bars count={7} /></div>
        <div className="ms-toolbar"><Bars count={2} /></div>
        <Page />
      </div>
    );
    case 'page': return <Page />;
    case 'calendar': return <div aria-hidden="true" className="ms-calendar"><Bars count={35} /></div>;
    case 'text': return <div aria-hidden="true" className="ms-text"><Bars count={5} /></div>;
    case 'cards': return (
      <div className="ms-cards" aria-hidden="true">
        {[1, 2, 3].map(id => <div className="ms-panel ms-text" key={id}><Bars count={5} /></div>)}
      </div>
    );
    default: return <Rows table={variant === 'table'} />;
  }
}

export default function LoadingState({ message = 'تحميل المحتوى', theme, ...props }: Props) {
  return (
    <div className="ms-loading" data-theme={theme} role="status" dir="rtl">
      <span className="ms-label">{message}</span>
      <Content {...props} />
    </div>
  );
}
