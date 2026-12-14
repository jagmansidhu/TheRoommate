import { describeOAuthError, getGoogleSignInUrl, GOOGLE_AUTH_URL_ENV } from './googleSignIn';

const CANCELLED = 'Google sign-in was cancelled.';
const UNVERIFIED = 'Your Google account has no verified email address, so we could not sign you in.';
const GENERIC = 'Google sign-in failed. Please try again.';

describe('getGoogleSignInUrl', () => {
    afterEach(() => {
        delete process.env.REACT_APP_GOOGLE_AUTH_URL;
    });

    it('reads REACT_APP_GOOGLE_AUTH_URL', () => {
        expect(GOOGLE_AUTH_URL_ENV).toBe('REACT_APP_GOOGLE_AUTH_URL');
    });

    it.each([[{}], [{ REACT_APP_GOOGLE_AUTH_URL: '' }], [{ REACT_APP_GOOGLE_AUTH_URL: '   ' }]])(
        'returns null when unset or blank (%p)',
        (env) => {
            expect(getGoogleSignInUrl(env)).toBeNull();
        },
    );

    it('returns the trimmed value for an absolute https URL', () => {
        expect(getGoogleSignInUrl({ REACT_APP_GOOGLE_AUTH_URL: ' https://api.example.com/oauth2/authorization/google ' }))
            .toBe('https://api.example.com/oauth2/authorization/google');
    });

    it('accepts an absolute http URL', () => {
        expect(getGoogleSignInUrl({ REACT_APP_GOOGLE_AUTH_URL: 'http://localhost:8085/oauth2/authorization/google' }))
            .toBe('http://localhost:8085/oauth2/authorization/google');
    });

    it.each(['javascript:alert(1)', 'data:text/html,x', '/oauth2/authorization/google', 'not a url'])(
        'returns null for %p',
        (value) => {
            expect(getGoogleSignInUrl({ REACT_APP_GOOGLE_AUTH_URL: value })).toBeNull();
        },
    );

    it('reads process.env when called with no argument', () => {
        expect(getGoogleSignInUrl()).toBeNull();
        process.env.REACT_APP_GOOGLE_AUTH_URL = 'https://api.example.com/oauth2/authorization/google';
        expect(getGoogleSignInUrl()).toBe('https://api.example.com/oauth2/authorization/google');
    });
});

describe('describeOAuthError', () => {
    it.each([null, undefined, ''])('returns null for %p', (code) => {
        expect(describeOAuthError(code)).toBeNull();
    });

    it('maps known codes to fixed messages', () => {
        expect(describeOAuthError('access_denied')).toBe(CANCELLED);
        expect(describeOAuthError('unverified_email')).toBe(UNVERIFIED);
    });

    it.each(['server_error', 'login_failed', '<script>x</script>', 'constructor', '__proto__'])(
        'maps %p to the generic message',
        (code) => {
            expect(describeOAuthError(code)).toBe(GENERIC);
        },
    );

    it('never echoes the raw code', () => {
        expect(describeOAuthError('<script>x</script>')).not.toContain('<script>');
    });
});
