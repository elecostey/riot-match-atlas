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

const iconPaths = {
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  follow: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 10-4m5 0v6m-3-3h6"/>',
  settings: '<path d="m10 3-.7 2.2-2 .9-2.1-.9-2 3.4 1.6 1.6v2.6l-1.6 1.6 2 3.4 2.1-.9 2 .9.7 2.2h4l.7-2.2 2-.9 2.1.9 2-3.4-1.6-1.6v-2.6l1.6-1.6-2-3.4-2.1.9-2-.9L14 3z"/><circle cx="12" cy="11.5" r="3"/>',
  exit: '<path d="M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5"/>',
};

function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + iconPaths[name] + '</svg>';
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
    </nav>
    <div class="site-header-account">
      <span id="account-name" hidden></span>
      <div class="header-profile" hidden>
        <button id="account-picker" class="header-profile-trigger" aria-controls="header-profile-menu" aria-expanded="false" type="button"></button>
        <div id="header-profile-menu" class="header-popover header-profile-menu" hidden>
          <div class="header-profile-options" role="group" aria-label="Followed Riot accounts"></div>
          <button type="button" class="header-menu-row header-profile-follow" data-follow>${icon('plus')}Follow new account</button>
        </div>
      </div>
      <div class="header-user" hidden>
        <button type="button" class="secondary-btn header-user-trigger" aria-label="User options" aria-controls="header-user-menu" aria-expanded="false">${icon('user')}</button>
        <div id="header-user-menu" class="header-popover" hidden>
          <a data-page="/account" href="/account" class="header-menu-row">${icon('settings')}Account settings</a>
          <button type="button" class="header-menu-row" data-follow>${icon('follow')}Follow new account</button>
          <button type="button" id="sign-out" class="header-menu-row">${icon('exit')}Sign out</button>
        </div>
      </div>
      <span class="site-header-error" role="status" hidden></span>
    </div>`;
  const navigation = header.querySelector('.page-nav');
  const links = [...header.querySelectorAll('a[data-page]')];
  const accountName = header.querySelector('#account-name');
  const profile = header.querySelector('.header-profile');
  const user = header.querySelector('.header-user');
  const picker = header.querySelector('#account-picker');
  const userTrigger = header.querySelector('.header-user-trigger');
  const profileMenu = header.querySelector('#header-profile-menu');
  const userMenu = header.querySelector('#header-user-menu');
  const options = header.querySelector('.header-profile-options');
  const followButtons = [...header.querySelectorAll('[data-follow]')];
  const signOut = header.querySelector('#sign-out');
  const error = header.querySelector('.site-header-error');
  let selected = new URL(location.href).searchParams.get('account') || 'default';
  let accounts = [];
  let openMenu;
  let iconVersion;
  const iconRequests = new Map();

  function loadIcon(accountId) {
    if (!iconRequests.has(accountId)) {
      if (!iconVersion) {
        iconVersion = fetch('https://ddragon.leagueoflegends.com/api/versions.json')
          .then(response => response.ok ? response.json() : [])
          .then(versions => versions[0]).catch(() => undefined);
      }
      const query = accountId === 'default' ? '' : '?' + new URLSearchParams({ account: accountId });
      const request = fetch('/api/profile-icon' + query)
        .then(response => response.ok ? response.json() : {})
        .then(async ({ profileIconId }) => {
          const version = await iconVersion;
          if (Number.isInteger(profileIconId) && version) {
            return 'https://ddragon.leagueoflegends.com/cdn/' + version + '/img/profileicon/' + profileIconId + '.png';
          }
        })
        .catch(() => undefined);
      iconRequests.set(accountId, request);
    }
    return iconRequests.get(accountId);
  }

  function identity(account, loadPortrait) {
    const portrait = document.createElement('span');
    portrait.className = 'header-profile-icon';
    portrait.innerHTML = icon('user');
    if (loadPortrait) void Promise.resolve(account.iconUrl ?? loadIcon(account.id)).then(url => {
      if (!url || !portrait.isConnected) return;
      const image = new Image();
      image.alt = '';
      image.addEventListener('load', () => portrait.replaceChildren(image), { once: true });
      image.src = url;
    });
    const text = document.createElement('span');
    text.className = 'header-profile-text';
    const name = document.createElement('strong');
    const detail = document.createElement('span');
    const separator = account.name.lastIndexOf('#');
    name.textContent = separator < 0 ? account.name : account.name.slice(0, separator);
    const code = serverLabels[account.platform]?.match(/\(([^()]+)\)$/)?.[1] ?? account.platform;
    detail.textContent = [separator < 0 ? '' : account.name.slice(separator), code].filter(Boolean).join(' \u00b7 ');
    text.append(name, detail);
    return [portrait, text];
  }

  function renderProfileIdentity(container, account) {
    const key = account ? JSON.stringify([account.id, account.name, account.platform]) : '';
    if (container.dataset.identity === key) return;
    container.hidden = !account;
    container.replaceChildren(...(account ? identity(account, true) : []));
    container.dataset.identity = key;
  }

  function renderOptions() {
    options.replaceChildren(...accounts.map(account => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'header-menu-row header-profile-option';
      row.setAttribute('aria-pressed', String(account.id === selected));
      row.append(...identity(account, true));
      if (account.id === selected) row.insertAdjacentHTML('beforeend', icon('check'));
      row.addEventListener('click', () => {
        closeMenu(true);
        if (account.id === selected) return;
        if (onSelectAccount) onSelectAccount(account.id);
        else location.assign(dashboardUrl(account.id));
      });
      return row;
    }));
  }

  function closeMenu(restoreFocus = false) {
    if (!openMenu) return;
    const { button, panel } = openMenu;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    openMenu = undefined;
    if (restoreFocus) button.focus();
  }

  function toggleMenu(button, panel) {
    const wasOpen = openMenu?.panel === panel;
    closeMenu();
    if (wasOpen) return;
    if (panel === profileMenu) renderOptions();
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    openMenu = { button, panel };
  }

  function selectAccount(id) {
    selected = id;
    const account = accounts.find(account => account.id === id);
    profile.hidden = !account;
    const identityKey = account ? JSON.stringify([account.id, account.name, account.platform]) : '';
    if (account && picker.dataset.identity !== identityKey) {
      picker.replaceChildren(...identity(account, true));
      picker.insertAdjacentHTML('beforeend', icon('chevron'));
      picker.setAttribute('aria-label', 'Riot account: ' + account.name);
      picker.dataset.identity = identityKey;
    }
    const query = id && id !== 'default' ? '?' + new URLSearchParams({ account: id }) : '';
    for (const link of links) link.href = link.dataset.page + query;
    header.querySelector('.brand').href = dashboardUrl(id);
  }

  function setPage(path) {
    closeMenu();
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
    accountName.textContent = featuredName + ' \u00b7 EU West';
    accountName.hidden = false;
  }

  function renderAccounts(status) {
    accounts = status.accounts ?? [];
    user.hidden = !status.authenticated;
    selectAccount(status.accountId ?? 'default');
    if (openMenu?.panel === profileMenu) renderOptions();
  }

  async function refreshAccounts() {
    const query = selected === 'default' ? '' : '?' + new URLSearchParams({ account: selected });
    let response = await fetch('/api/setup' + query);
    if (response.status === 404 && query) response = await fetch('/api/setup');
    if (response.ok) renderAccounts(await response.json());
  }

  picker.addEventListener('click', () => toggleMenu(picker, profileMenu));
  userTrigger.addEventListener('click', () => toggleMenu(userTrigger, userMenu));
  document.addEventListener('click', event => {
    if (openMenu && !openMenu.button.contains(event.target) && !openMenu.panel.contains(event.target)) closeMenu();
  });
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openMenu) {
      event.preventDefault();
      closeMenu(true);
    }
  });
  for (const button of followButtons) button.addEventListener('click', () => {
    closeMenu(true);
    if (onAddAccount) onAddAccount();
    else location.assign(dashboardUrl(selected, true));
  });
  signOut.addEventListener('click', async () => {
    closeMenu(true);
    signOut.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch('/api/sign-out', {
        method: 'POST', headers: { 'X-Match-Atlas': 'auth' },
      });
      if (!response.ok) throw new Error();
      location.replace('/');
    } catch {
      error.textContent = 'Could not sign out. Try again.';
      error.hidden = false;
    } finally {
      signOut.disabled = false;
    }
  });

  return {
    renderAccounts, refreshAccounts, selectAccount, setPage, renderProfileIdentity,
    setAddDisabled(value) { for (const button of followButtons) button.disabled = value; },
  };
}
