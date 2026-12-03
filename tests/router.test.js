// Checks that page links and browser history switch between the same
// screen objects without navigating away or resetting their state.
import assert from 'node:assert/strict';
import { createRouter } from '../frontend/router.js';

const events = new Map();
globalThis.location = new URL('https://example.test/');
globalThis.document = { addEventListener: (type, handler) => events.set(type, handler) };
globalThis.window = {
  addEventListener: (type, handler) => events.set(type, handler),
  scrollTo() {},
};
globalThis.history = {
  pushState(_state, _title, url) { location.href = url.href; },
};

const dashboard = { hidden: true, selectedFilter: 'healer' };
const draft = { hidden: true, picks: ['Senna'] };
const account = { hidden: true };
const pages = new Map([['/', dashboard], ['/draft', draft], ['/account', account]]);
const seen = [];
const router = createRouter(pages, path => seen.push(path), url => url);
router.showPage();
assert.equal(dashboard.hidden, false);

function click(href, modifiers = {}) {
  let intercepted = false;
  const link = { href, target: '', hasAttribute: () => false };
  events.get('click')({
    button: 0,
    target: { closest: () => link },
    preventDefault() { intercepted = true; },
    ...modifiers,
  });
  return intercepted;
}

assert.equal(click('https://example.test/draft?draftEnemies=Ashe'), true);
assert.equal(location.search, '?draftEnemies=Ashe');
assert.equal(dashboard.hidden, true);
assert.equal(draft.hidden, false);
assert.equal(click('https://example.test/account', { ctrlKey: true }), false);
assert.equal(click('https://example.test/sign-in'), false);

router.navigate('/account');
assert.equal(account.hidden, false);
location.href = 'https://example.test/';
events.get('popstate')();
assert.equal(account.hidden, true);
assert.equal(dashboard.hidden, false);
assert.equal(dashboard.selectedFilter, 'healer');
assert.deepEqual(draft.picks, ['Senna']);
assert.deepEqual(seen, ['/', '/draft', '/account', '/']);
