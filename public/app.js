// Starts the dashboard and advisor on the main page.
import { initializeDashboard } from './features/dashboard/dashboard.js';
import { initializeAdvisorPanel } from './features/draft-advisor/draft-advisor-view.js';
import { int, makeRuneRow } from './shared/league-ui.js';

initializeDashboard();
initializeAdvisorPanel({ int, makeRuneRow });
