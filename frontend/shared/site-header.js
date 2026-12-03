// Builds the shared header and displays followed Riot profiles.
// The Dashboard handles account switches in place. Other pages load
// the profile list and keep the selected account in their links.
export const serverLabels = {
  EUW1: 'Europe West (EUW)',
  EUN1: 'Europe Nordic & East (EUNE)',
  NA1: 'North America (NA)',
  LA1: 'Latin America North (LAN)',
  LA2: 'Latin America South (LAS)',
  BR1: 'Brazil (BR)',
  OC1: 'Oceania (OCE)',
  KR: 'Korea (KR)',
  JP1: 'Japan (JP)',
  TR1: 'Türkiye (TR)',
  RU: 'Russia (RU)',
  ME1: 'Middle East (ME)',
  PH2: 'Philippines (PH)',
  SG2: 'Southeast Asia (SEA)',
  TH2: 'Thailand (TH)',
  TW2: 'Taiwan (TW)',
  VN2: 'Vietnam (VN)',
};

function dashboardUrl(id, follow = false) {
  const params = new URLSearchParams();
  if (id && id !== 'default') params.set('account', id);
  if (follow) params.set('follow', '1');
  const query = params.toString();
  return query ? `/?${query}` : '/';
}

export function createSiteHeader({ featuredName, onSelectAccount, onAddAccount } = {}) {
  const header = document.getElementById('site-header');
  header.innerHTML = `
    <a class="brand" href="/" aria-label="Senna Lab home">
      <span class="brand-symbol" aria-hidden="true">&#9672;</span>
      <span>SENNA<span class="brand-accent">LAB</span></span>
    </a>
    <nav class="page-nav" aria-label="Main navigation">
      <a href="/" data-page="/">Dashboard</a>
      <a href="/draft" data-page="/draft">Draft Advisor</a>
      <a href="/account" data-page="/account" hidden>Account settings</a>
    </nav>
    <div class="site-header-account">
      <span id="account-name" hidden></span>
      <select id="account-picker" aria-label="Riot account" hidden></select>
      <button id="add-account" class="secondary-btn" type="button" hidden>Add account</button>
      <button id="sign-out" class="secondary-btn" type="button" hidden>Sign out</button>
      <span class="site-header-error" role="status" hidden></span>
    </div>`;
  const navigation = header.querySelector('.page-nav');
  const links = [...navigation.querySelectorAll('a')];
  const settings = navigation.querySelector('[data-page="/account"]');
  const accountName = header.querySelector('#account-name');
  const picker = header.querySelector('#account-picker');
  const addAccount = header.querySelector('#add-account');
  const signOut = header.querySelector('#sign-out');
  const error = header.querySelector('.site-header-error');
  let selected = new URL(location.href).searchParams.get('account') || 'default';

  function selectAccount(id) {
    selected = id;
    picker.value = id;
    const query = id && id !== 'default' ? `?${new URLSearchParams({ account: id })}` : '';
    for (const link of links) link.href = link.dataset.page + query;
    header.querySelector('.brand').href = dashboardUrl(id);
  }

  function setPage(path) {
    for (const link of links) {
      if (link.dataset.page === path) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }
  setPage(location.pathname);
  selectAccount(selected);
  if (featuredName) {
    const signIn = document.createElement('a');
    signIn.href = '/sign-in';
    signIn.textContent = 'Sign in';
    navigation.replaceChildren(signIn);
    accountName.textContent = `${featuredName} · EU West`;
    accountName.hidden = false;
  }

  function renderAccounts(status) {
    const accounts = status.accounts ?? [];
    accountName.hidden = accounts.length !== 1;
    accountName.textContent = accounts[0]?.name ?? '';
    picker.hidden = accounts.length < 2;
    addAccount.hidden = accounts.length === 0;
    settings.hidden = !status.authenticated;
    signOut.hidden = !status.authenticated;
    picker.replaceChildren(...accounts.map(account => {
      const option = document.createElement('option');
      option.value = account.id;
      const code = serverLabels[account.platform]?.match(/\(([^()]+)\)$/)?.[1] ?? account.platform;
      option.textContent = `${account.name} · (${code})`;
      return option;
    }));
    selectAccount(status.accountId ?? 'default');
  }

  async function refreshAccounts() {
    const query = selected === 'default' ? '' : `?${new URLSearchParams({ account: selected })}`;
    let response = await fetch('/api/setup' + query);
    if (response.status === 404 && query) response = await fetch('/api/setup');
    if (response.ok) renderAccounts(await response.json());
  }

  picker.addEventListener('change', () => {
    if (onSelectAccount) onSelectAccount(picker.value);
    else {
      selectAccount(picker.value);
      const url = new URL(location.href);
      if (selected === 'default') url.searchParams.delete('account');
      else url.searchParams.set('account', selected);
      history.replaceState(history.state, '', url);
    }
  });
  addAccount.addEventListener('click', () => {
    if (onAddAccount) onAddAccount();
    else location.assign(dashboardUrl(selected, true));
  });
  signOut.addEventListener('click', async () => {
    signOut.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch('/api/sign-out', {
        method: 'POST', headers: { 'X-Match-Atlas': 'auth' },
      });
      if (!response.ok) throw new Error();
      location.replace('/sign-in');
    } catch {
      error.textContent = 'Could not sign out. Try again.';
      error.hidden = false;
    } finally {
      signOut.disabled = false;
    }
  });

  return {
    renderAccounts, refreshAccounts, selectAccount, setPage,
    setAddDisabled(value) { addAccount.disabled = value; },
  };
}
