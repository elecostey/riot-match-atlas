// Starts the Draft and Recall Advisor page.
// Passes in the shared helpers for rune icons and numbers.
import { initializeAdvisorPanel } from './features/draft-advisor/draft-advisor-view.js';
import { int, makeRuneRow } from './shared/league-ui.js';

initializeAdvisorPanel({ int, makeRuneRow });
