import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './index.css';
import App from './App.tsx';
import { dismissSplashWhenReady } from '@components/game/title-screen/splash';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

createRoot(rootElement).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

// The splash in index.html stays until a page is on the stage, then fades into it.
dismissSplashWhenReady();
