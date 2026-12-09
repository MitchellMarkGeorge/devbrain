import {
  IntegrationAccountMismatchError,
  IntegrationAlreadyConnectedError,
  IntegrationScopeError,
} from '../shared/errors';
import { NOT_COMPLETED } from './oauth/outcome';
import { SignInOutcome } from './oauth/types';

// What the browser's Finishing page says when an OAuth sign-in failed after the code exchange. The
// failures that come from the user's own choices on the provider's page are named, in the words of
// the app's toasts (use-integration-flows.tsx); anything else is "not completed", and the app's
// toast says more. Shown as text, so an account's label goes in as it is.
export function signInFailure(error: unknown): SignInOutcome {
  if (error instanceof IntegrationScopeError) {
    return {
      ok: false,
      title: 'Permission not granted',
      message:
        'DevBrain needs every permission it asked for. Try again from DevBrain and leave them all ticked.',
    };
  }
  if (error instanceof IntegrationAlreadyConnectedError) {
    return {
      ok: false,
      title: 'Already connected',
      message: `${error.accountLabel} is already connected to the workspace. You can close this tab.`,
    };
  }
  if (error instanceof IntegrationAccountMismatchError) {
    return {
      ok: false,
      title: 'Wrong account',
      message: `That sign-in was for another account. Try again from DevBrain and sign in as ${error.accountLabel}.`,
    };
  }
  return NOT_COMPLETED;
}
