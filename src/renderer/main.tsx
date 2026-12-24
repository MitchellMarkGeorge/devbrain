// the stylesheets first: layers.css declares the cascade layers' order before any other stylesheet
// uses one, and the components' stylesheets load with the modules below
import '@renderer/styles/layers.css';
import '@renderer/styles/fonts.css';
import '@renderer/styles/tokens.css';
import '@renderer/styles/base.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createHashHistory } from '@tanstack/react-router';
import log from 'electron-log/renderer';
import {
  WindowFrameProvider,
  detectPlatform,
  type WindowFrame,
} from '@renderer/components/lib/platform';
import { MotionProvider } from '@renderer/components/lib/motion';
import { events, ipc, queryInvalidator, queryClient, trpc } from '@renderer/ipc';
import { readInitialLoadContext, seedQueryCache } from '@renderer/ipc/initial-load-context';
import { applyThemeSetting } from '@renderer/app/theme';
import { createAppRouter, followOutsideChanges } from '@renderer/app/router';
import { AppWindow } from '@renderer/app/AppWindow';
import { answerFlushRequests } from '@renderer/shared/lib/pending-saves';

// this might have to be done in the App component so the stopCatching() method can be called
log.errorHandler.startCatching();

// refetch what main says changed outside any call: sync, and a switch of workspace
queryInvalidator.listen(events);

// save what is typed, and say so, when main asks before a quit, a close or a reload
answerFlushRequests({ events, queryClient, flushed: (id) => ipc.app.flushed.mutate({ id }) });

// what main holds now, so the first render shows the right screen with its data, in its theme
const initialLoadContext = readInitialLoadContext();
seedQueryCache(queryClient, initialLoadContext);
applyThemeSetting(initialLoadContext?.settings?.theme ?? 'system');

// The app's one router, never made again. Hash history: main loads the page at its root
// (devbrainapp://app/, or the dev server's), which serves index.html, with the route in the hash,
// and reads the window's page from the URL's hash (src/main/runtime/last-page.ts)
const router = createAppRouter({
  history: createHashHistory(),
  context: { queryClient, trpc, ipc },
});
// a delete, a close or an open elsewhere moves the window to onboarding or that workspace
followOutsideChanges(router, events);

// The window around the page: the platform from the preload, the system's own window controls
// (drawn by the page only for the website's screenshots, `--window-frame=macos`),
// and the Windows title bar's menu button popping up the app menu (src/main/runtime/window-chrome.ts)
const windowFrame: WindowFrame = {
  platform: detectPlatform(),
  controls: window.ipcBridge?.drawnControls ? 'drawn' : 'system',
  onOpenAppMenu: (at) => {
    ipc.app.showMenu
      .mutate(at)
      .catch((error: unknown) => log.error('Showing the app menu failed', error));
  },
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <WindowFrameProvider value={windowFrame}>
        <MotionProvider>
          <AppWindow
            router={router}
            devBrainAvailable={initialLoadContext?.devBrainAvailable ?? true}
          />
        </MotionProvider>
      </WindowFrameProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
