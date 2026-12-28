import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/roboto/latin-400.css';
import '@fontsource/roboto/latin-500.css';
import '@fontsource/roboto/latin-700.css';
import '@fontsource/roboto-condensed/latin-400.css';
import '@fontsource/roboto-condensed/latin-700.css';
import './styles';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { hasToken } from './core/api';
import { registerServiceWorker } from './core/pwa';
import { parseHash } from './core/route';
import { installGuard } from './core/security';
import { prefetch, type PageKey } from './pages/registry';

installGuard();

// Start downloading the screen we are about to need while React and the first server answers are still on their way.
const here = parseHash();
if (hasToken()) { prefetch('dashboard'); prefetch((here.page === 'notifications' ? 'notifications' : here.sub === 'security' ? 'security' : here.sub === 'support' ? 'support' : here.tab || 'home') as PageKey); }
else prefetch(location.hash === '#/signin' || location.hash === '#/signup' ? 'auth' : 'landing');

createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary level="app"><App /></ErrorBoundary></React.StrictMode>);
registerServiceWorker({ update: 'Update available.', reload: 'Reload' });
