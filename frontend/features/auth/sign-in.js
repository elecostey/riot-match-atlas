// Handles sign-in, email verification, and password reset forms.
// Email links pass their one-time token to the server only on form submission.
// The default view shows the featured player links. A mode opens an account form.
const form = document.getElementById('sign-in-form');
const error = document.getElementById('sign-in-error');
const submit = form.querySelector('button');

async function postAccountAction(action, data) {
  const response = await fetch(`/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Match-Atlas': 'auth' },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error((await response.json()).error);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  error.hidden = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    await postAccountAction('sign-in', { ...data, keepSignedIn: form.elements.keepSignedIn.checked });
    location.replace('/');
  } catch (failure) {
    error.textContent = failure.message || 'Could not sign in.';
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

const emailModes = {
  'sign-up': ['Create a Senna Lab account', 'If you can sign up with this address, check your inbox for a verification link.'],
  reset: ['Reset your password', 'If this address has a Senna Lab account, check your inbox for a reset link.'],
  'sign-up-complete': ['Set your password', 'Email verified. You can now sign in.'],
  'reset-complete': ['Choose a new password', 'Password updated. You can now sign in.'],
};
const pageUrl = new URL(location.href);
const initialMode = pageUrl.searchParams.get('mode');
const isCompletion = initialMode === 'sign-up-complete' || initialMode === 'reset-complete';
const token = isCompletion ? pageUrl.hash.slice(1) : '';
if (token) history.replaceState(null, '', pageUrl.pathname + pageUrl.search);

const card = form.closest('.auth-card');
const nav = document.getElementById('email-nav');
const headingElement = document.getElementById('sign-in-heading');
const signInHeading = headingElement.textContent;
const signInDescription = document.getElementById('sign-in-description');
const signupBenefits = document.getElementById('signup-benefits');
const signupDescription = document.getElementById('signup-description');
const signupSignIn = document.getElementById('signup-sign-in');
const linkForm = document.getElementById('email-link-form');
const passwordForm = document.getElementById('email-password-form');
const emailError = document.getElementById('email-error');
const status = document.getElementById('email-status');
const welcome = document.getElementById('welcome-content');
const emailEnabled = card.dataset.emailOptions === 'on';

let modeVersion = 0;

function showMode() {
  const version = ++modeVersion;
  const url = new URL(location.href);
  const mode = url.pathname === '/sign-up' ? 'sign-up' : url.searchParams.get('mode');
  const isEmailMode = emailEnabled && Object.hasOwn(emailModes, mode);
  const isSignup = isEmailMode && mode === 'sign-up';
  const isLanding = url.pathname === '/';
  const isSignIn = !isLanding && !isEmailMode;
  welcome.hidden = !isLanding;
  card.hidden = isLanding;
  card.classList.toggle('auth-split', isSignup || isSignIn);
  signupBenefits.hidden = !(isSignup || isSignIn);
  signupDescription.hidden = !isSignup;
  signupSignIn.hidden = !isSignup;
  nav.hidden = !isEmailMode || isSignup;
  linkForm.querySelector('button').textContent = isSignup ? 'Send activation link' : 'Send link';
  form.hidden = isEmailMode;
  signInDescription.hidden = isEmailMode;
  linkForm.hidden = true;
  passwordForm.hidden = true;
  error.hidden = true;
  emailError.hidden = true;
  status.hidden = true;
  headingElement.textContent = signInHeading;
  if (!isEmailMode) return;
  const complete = mode.endsWith('-complete');
  const [heading, success] = emailModes[mode];
  const emailForm = complete ? passwordForm : linkForm;
  const button = emailForm.querySelector('button');
  headingElement.textContent = heading;
  emailForm.hidden = false;
  emailForm.onsubmit = async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(emailForm));
    button.disabled = true;
    emailError.hidden = true;
    status.hidden = true;
    try {
      if (complete && data.password !== data.confirmation) throw new Error('Passwords do not match.');
      await postAccountAction(mode, complete ? { token, password: data.password } : { email: data.email });
      if (version !== modeVersion) return;
      status.textContent = success;
      status.hidden = false;
      if (complete) {
        emailForm.reset();
        emailForm.hidden = true;
      }
    } catch (failure) {
      if (version !== modeVersion) return;
      emailError.textContent = failure.message || 'Could not complete the request.';
      emailError.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
}

showMode();
if (emailEnabled) {
  nav.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.href !== location.href) history.pushState(null, '', link.href);
    showMode();
    headingElement.focus();
  });
  window.addEventListener('popstate', showMode);
}
