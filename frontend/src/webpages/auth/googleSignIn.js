// Google sign-in entry for the Demo Mode gate. The backend's Google OAuth2 flow
// starts at <backend>/oauth2/authorization/google and reports failures back to
// /login with ?oauthError=<code>. Both helpers are pure so the gate stays
// network-free and testable.
export const GOOGLE_AUTH_URL_ENV = 'REACT_APP_GOOGLE_AUTH_URL';

// Returns the configured Google sign-in URL, or null unless it is an absolute
// http(s) URL. Read at call time so tests can set process.env per test.
export const getGoogleSignInUrl = (env = process.env) => {
    const value = (env[GOOGLE_AUTH_URL_ENV] || '').trim();
    if (!value) return null;
    try {
        const { protocol } = new URL(value);
        return protocol === 'https:' || protocol === 'http:' ? value : null;
    } catch {
        return null;
    }
};

const OAUTH_ERROR_MESSAGES = {
    access_denied: 'Google sign-in was cancelled.',
    unverified_email: 'Your Google account has no verified email address, so we could not sign you in.',
};
const GENERIC_OAUTH_ERROR = 'Google sign-in failed. Please try again.';

// Maps a ?oauthError code to a fixed message. The raw code is never shown.
export const describeOAuthError = (code) => {
    if (!code) return null;
    return Object.prototype.hasOwnProperty.call(OAUTH_ERROR_MESSAGES, code)
        ? OAUTH_ERROR_MESSAGES[code]
        : GENERIC_OAUTH_ERROR;
};
