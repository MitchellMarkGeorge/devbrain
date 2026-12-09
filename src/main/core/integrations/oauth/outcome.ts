import { SignInOutcome } from './types';

// The outcome the browser's Finishing page shows when the sign-in ended without the caller saying
// why: the exchange failed, the flow was cancelled, or no outcome came in time
export const NOT_COMPLETED: Extract<SignInOutcome, { ok: false }> = {
  ok: false,
  title: 'Sign-in not completed',
  message: 'You can close this tab and try again from DevBrain.',
};
