// Switches between mounted screens using real URLs and browser history.
// Handles ordinary same-origin page links while leaving sign-in,
// downloads, and links opened in a new tab to the browser.
export function createRouter(pages, onPageChanged, prepareUrl) {
  function showPage() {
    for (const [path, page] of pages) page.hidden = path !== location.pathname;
    onPageChanged(location.pathname);
  }

  function navigate(url) {
    const destination = prepareUrl(new URL(url, location.href));
    if (destination.href !== location.href) history.pushState(null, '', destination);
    showPage();
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.hash || !pages.has(url.pathname)) return;
    event.preventDefault();
    navigate(url);
  });
  window.addEventListener('popstate', showPage);
  return { navigate, showPage };
}
