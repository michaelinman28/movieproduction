// Where each part of the test stack listens. Not the ports `npm run dev` and `npm run api`
// use, so the tests can run while you're working on the app.
export const WEB = 'http://localhost:4179';
export const API = 'http://localhost:8789';
export const SUPABASE = 'http://localhost:54329';
/** The tests' stand-in for the publishable key. Not a real key. */
export const KEY = 'e2e-publishable-key';
