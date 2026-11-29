import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { ACCOUNT_SESSIONS, isAccountEntryPath } from './components/cupcake/accountMode';
import { AccountSplash } from './components/cupcake/AccountSplash';
import './index.css';

// The coach link, account app and public site have independent entry bundles.
const isRobynView = /^\/cupcake\/robyn\/?$/.test(window.location.pathname);
const RobynPage = lazy(() => import('./pages/cupcake/robyn/page.tsx'));
const App = lazy(() => import('./App.tsx'));
const AccountPage = lazy(() => import('./pages/cupcake/sandbox/cupcakegpt/page.tsx')
  .catch(() => ({ default: () => <AccountSplash unavailable/> })));

if (ACCOUNT_SESSIONS) {
  // A same-document history change must never carry account transport into a different route.
  window.addEventListener('popstate', () => {
    if (!isAccountEntryPath(window.location.pathname)) window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {ACCOUNT_SESSIONS ? <div className="min-h-screen bg-[#020410] text-white relative">
      <Suspense fallback={<AccountSplash/>}><AccountPage/></Suspense>
    </div> : <Suspense fallback={null}>{isRobynView ? <RobynPage/> : <App/>}</Suspense>}
  </StrictMode>
);
