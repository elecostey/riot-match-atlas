// Starts the shared header and opens the screen named in the URL.
// Initializes each screen once so filters and draft picks survive navigation.
import { initializeDashboard } from './features/dashboard/dashboard.js';
import { initializeAccount } from './features/account/account.js';
import { initializeDraft } from './draft.js';
import { saveDraftPicks } from './features/draft-advisor/draft-advisor-view.js';
import { createSiteHeader } from './shared/site-header.js';
import { createRouter } from './router.js';

const pages = new Map([...document.querySelectorAll('main[data-page]')]
  .map(page => [page.dataset.page, page]));

if (location.pathname.startsWith('/featured/')) {
  pages.get('/').hidden = false;
  initializeDashboard();
} else {
  let dashboard;
  let dashboardStale = false;
  let draftStarted = false;
  let refreshAccount;
  const draftParams = ['draftAllies', 'draftEnemies'];
  let draftPicks = new URLSearchParams(location.pathname === '/draft' ? location.search : '');

  function prepareUrl(url) {
    if (url.pathname === '/draft' && draftStarted) {
      for (const key of draftParams) {
        if (draftPicks.has(key)) url.searchParams.set(key, draftPicks.get(key));
        else url.searchParams.delete(key);
      }
    }
    return url;
  }

  const header = createSiteHeader({
    onSelectAccount(id) {
      if (location.pathname === '/') dashboard.switchAccount(id);
      else {
        const url = new URL(location.href);
        url.searchParams.set('account', id);
        history.replaceState(history.state, '', url);
        header.selectAccount(id);
      }
    },
    onAddAccount() {
      if (location.pathname === '/') dashboard.addAccount();
      else {
        const dashboardLink = document.querySelector('#site-header [data-page="/"]');
        const url = new URL(dashboardLink.href);
        url.searchParams.set('follow', '1');
        router.navigate(url);
      }
    },
  });

  const titles = {
    '/': document.title,
    '/draft': 'Draft Advisor · Senna Lab',
    '/account': 'Account settings · Senna Lab',
  };
  const router = createRouter(pages, path => {
    header.setPage(path);
    document.title = titles[path];
    if (path !== '/') dashboard?.deactivate();
    if (path === '/') {
      if (dashboard) dashboard.activate(dashboardStale);
      else dashboard = initializeDashboard(header);
      dashboardStale = false;
    } else if (path === '/draft') {
      if (!draftStarted) {
        draftPicks = new URLSearchParams(location.search);
        draftStarted = true;
        initializeDraft(ids => {
          const url = saveDraftPicks(new URL(location.href), ids);
          draftPicks = url.searchParams;
          if (location.pathname === '/draft') history.replaceState(history.state, '', url);
        });
      } else history.replaceState(history.state, '', prepareUrl(new URL(location.href)));
    } else if (path === '/account') {
      if (!refreshAccount) {
        refreshAccount = initializeAccount({
          onImportContinued(status, name) {
            dashboard?.watchImport(status, name);
          },
          onProfilesChanged() {
            dashboardStale = true;
            void header.refreshAccounts().catch(() => {});
          },
        });
      }
      void refreshAccount();
    }
  }, prepareUrl);
  router.showPage();
  if (location.pathname !== '/') void header.refreshAccounts().catch(() => {});
}
