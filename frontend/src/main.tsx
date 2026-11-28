import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './app.css';

import {forwardRef, StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter, Link as RouterLink} from 'react-router-dom';
import {Theme} from '@astryxdesign/core/theme';
import {LinkProvider} from '@astryxdesign/core/Link';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';
import App from './App';

/** Os links do Astryx (SideNavItem, Button com href) navegam pelo react-router, sem recarregar a página. */
const LinkRoteador = forwardRef<HTMLAnchorElement, any>(function LinkRoteador({href, to, ...resto}, ref) {
  const destino = to ?? href ?? '#';
  if (typeof destino === 'string' && /^https?:\/\//.test(destino)) {
    return <a ref={ref} href={destino} {...resto} />;
  }
  return <RouterLink ref={ref} to={destino} {...resto} />;
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={neutralTheme}>
      <BrowserRouter>
        <LinkProvider component={LinkRoteador}>
          <App />
        </LinkProvider>
      </BrowserRouter>
    </Theme>
  </StrictMode>,
);
