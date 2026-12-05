// Shows the signed-in user's account and followed Riot profiles.
// Refreshes active imports and resumes interrupted imports from Account settings.
// Sends password changes and unfollows to the account routes.
const byId = id => document.getElementById(id);

async function accountRequest(path, body, requestType = 'auth') {
  const response = await fetch(path, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Match-Atlas': requestType },
    body: JSON.stringify(body),
  });
  if (response.status === 401) location.replace('/sign-in');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function initializeAccount({ onProfilesChanged, onImportContinued }) {
  let importPoll;
  let importRevision = 0;
  let resumeError = '';

  async function loadImports(revision) {
    const isCurrent = () => revision === importRevision && location.pathname === '/account';
    if (!isCurrent()) return;
    const status = byId('account-import-status');
    const list = byId('account-import-list');
    try {
      const { imports } = await accountRequest('/api/account/imports');
      if (!isCurrent()) return;
      const rows = imports.map(profile => {
        const row = document.createElement('li');
        const identity = document.createElement('div');
        identity.className = 'account-import-identity';
        const spinner = document.createElement('span');
        spinner.className = 'import-ribbon-icon account-import-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        const name = document.createElement('strong');
        name.textContent = profile.name;
        const progress = document.createElement('span');
        progress.className = 'account-import-progress';
        progress.textContent = profile.checked
          ? `${profile.checked.toLocaleString()} ranked games checked · ${profile.saved.toLocaleString()} Senna matches saved`
          : 'Checking recent ranked games…';
        const interrupted = profile.phase === 'interrupted';
        if (!interrupted) identity.append(spinner);
        identity.append(name);
        if (interrupted) {
          progress.textContent = 'Import interrupted';
          const resume = document.createElement('button');
          resume.type = 'button';
          resume.className = 'secondary-btn';
          resume.textContent = 'Continue import';
          resume.addEventListener('click', async () => {
            resume.disabled = true;
            clearTimeout(importPoll);
            const resumeRevision = ++importRevision;
            resumeError = '';
            try {
              const continued = await accountRequest('/api/setup', { account: profile.id }, 'setup');
              onImportContinued(continued, profile.name);
            } catch (error) {
              resumeError = error.message || 'Could not continue the import.';
            }
            void loadImports(resumeRevision);
          });
          row.append(identity, progress, resume);
          return row;
        }
        row.append(identity, progress);
        return row;
      });
      list.replaceChildren(...rows);
      list.hidden = !rows.length;
      status.hidden = Boolean(rows.length) && !resumeError;
      status.textContent = resumeError || (rows.length ? '' : 'No imports to show.');
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = error.message || 'Could not load import progress.';
      status.hidden = false;
    }
    if (isCurrent()) importPoll = setTimeout(() => loadImports(revision), 3000);
  }

  async function loadAccount() {
    const account = await accountRequest('/api/account');
    byId('account-identity').textContent = account.email || account.username;
    const list = byId('account-profile-list');
    list.replaceChildren();
    for (const profile of account.accounts) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = '/?' + new URLSearchParams({ account: profile.id });
      link.textContent = `${profile.name} · ${profile.platform}`;
      const button = document.createElement('button');
      button.className = 'secondary-btn';
      button.textContent = 'Unfollow';
      button.setAttribute('aria-label', `Unfollow ${profile.name}`);
      button.addEventListener('click', async () => {
        if (!confirm(`Unfollow ${profile.name}? Its saved matches will be kept.`)) return;
        button.disabled = true;
        const status = byId('account-profile-status');
        try {
          await accountRequest('/api/account/unfollow', { accountId: profile.id });
          onProfilesChanged();
          await loadAccount();
          status.textContent = `Unfollowed ${profile.name}.`;
        } catch (error) {
          status.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
      row.append(link, button);
      list.append(row);
    }
    if (!account.accounts.length) {
      const row = document.createElement('li');
      row.textContent = 'You aren’t following any Riot profiles yet.';
      list.append(row);
    }
    byId('account-info').hidden = false;
    byId('account-profiles').hidden = false;
    byId('account-status').hidden = true;
  }

  byId('account-password').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button');
    const status = byId('password-status');
    submit.disabled = true;
    status.textContent = '';
    try {
      await accountRequest('/api/account/password', Object.fromEntries(new FormData(form)));
      form.reset();
      status.textContent = 'Password updated.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  return () => {
    clearTimeout(importPoll);
    void loadImports(++importRevision);
    return loadAccount().catch(error => {
      const status = byId('account-status');
      status.textContent = error.message;
      status.hidden = false;
    });
  };
}
