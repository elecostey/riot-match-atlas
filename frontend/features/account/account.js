// Shows the signed-in user's account and followed Riot profiles.
// Sends password changes and unfollows to the account routes.
const byId = id => document.getElementById(id);

async function accountRequest(path, body) {
  const response = await fetch(path, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Match-Atlas': 'auth' },
    body: JSON.stringify(body),
  });
  if (response.status === 401) location.replace('/sign-in');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function initializeAccount({ onProfilesChanged }) {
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

  return () => loadAccount().catch(error => {
    const status = byId('account-status');
    status.textContent = error.message;
    status.hidden = false;
  });
}
