import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LoadingState, { accountViews } from './src/components/LoadingState';

// A cold visit must have a visible shell even while the JS chunks are in flight.
// Use the very same markup for first paint and the React session/lazy boundaries.
export function startupSkeleton(admin = false) {
  return {
    name: 'office-startup-skeleton',
    transformIndexHtml(html: string) {
      const css = readFileSync(resolve(import.meta.dirname, 'src/components/LoadingState.css'), 'utf8');
      const views = admin ? { '/auth': 'admin', '/auth/login': 'admin' } : accountViews;
      const account = renderToStaticMarkup(createElement(LoadingState, { variant: 'account' }));
      const office = renderToStaticMarkup(createElement(LoadingState, { variant: 'office' }));
      const startup = `<div id="root"><template>${account}${office}</template>
        <script>
          (() => {
            const root = document.getElementById('root');
            const shells = root.querySelector('template').content;
            const path = location.pathname.toLowerCase().replace(/\\/+$/, '');
            const view = ${JSON.stringify(views)}[path];
            const shell = view ? shells.firstElementChild : shells.lastElementChild;
            if (view) {
              shell.querySelector('.ms-auth').dataset.view = view;
            } else {
              try {
                if (localStorage.getItem('theme') === 'dark') shell.dataset.theme = 'dark';
              } catch { /* Keep the default light theme. */ }
              if (path === '/privacy-policy' || path === '/terms-conditions') {
                shell.querySelector('.ms-office').replaceWith(shell.querySelector('.ms-page'));
              }
            }
            root.replaceChildren(shell);
          })();
        </script>
      </div>`;
      return html.replace('</title>', `</title><style>${css}</style>`)
        .replace('<div id="root"></div>', startup);
    },
  };
}
