// CRA 5's jsdom does not expose TextEncoder, which react-router-dom v7 needs at import time.
const { TextEncoder, TextDecoder } = require('util');
global.TextEncoder = global.TextEncoder || TextEncoder;
global.TextDecoder = global.TextDecoder || TextDecoder;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = require('react');
const { act } = require('react');
const { createRoot } = require('react-dom/client');
const App = require('../../App').default;
const { STATE_KEY, isDemoSessionActive, loadState } = require('../../demo/demoStore');
const { createInitialDemoState } = require('../../demo/demoFixtures');

let container;
let root;
let fetchSpy;
let xhrOpenSpy;

const flush = async () => {
    for (let i = 0; i < 5; i++) {
        // eslint-disable-next-line no-await-in-loop
        await act(async () => { await Promise.resolve(); });
    }
};

const renderAt = async (path) => {
    window.history.pushState({}, '', path);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(React.createElement(App)); });
    await flush();
};

const button = (label) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const link = (label) => [...container.querySelectorAll('a')].find((a) => a.textContent.trim() === label);

const click = async (el) => {
    await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
};

beforeEach(() => {
    localStorage.clear();
    delete process.env.REACT_APP_GOOGLE_AUTH_URL;
    fetchSpy = jest.fn(() => Promise.reject(new Error('network disabled')));
    global.fetch = fetchSpy;
    xhrOpenSpy = jest.spyOn(window.XMLHttpRequest.prototype, 'open');
});

afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrOpenSpy).not.toHaveBeenCalled();
    xhrOpenSpy.mockRestore();
    delete global.fetch;
    delete process.env.REACT_APP_GOOGLE_AUTH_URL;
});

describe.each(['/login', '/register', '/verify?token=abc'])('%s', (path) => {
    it('shows the Demo Mode gate with no credential form', async () => {
        await renderAt(path);
        expect(container.textContent).toContain('Explore TheRoommate');
        expect(container.textContent).toMatch(/Demo Mode/i);
        expect(container.querySelector('input[type="email"], input[type="password"]')).toBeNull();
        expect(button('Launch Interactive Demo')).toBeDefined();
    });
});

describe('demo flow', () => {
    it('launches into Maya’s dashboard, resets the data and exits', async () => {
        await renderAt('/login');
        await click(button('Launch Interactive Demo'));

        expect(window.location.pathname).toBe('/dashboard');
        expect(isDemoSessionActive()).toBe(true);
        expect(container.textContent).toContain('Welcome back, Maya');
        expect(container.textContent).toContain('Vacuum living room');
        expect(container.querySelector('.demo-banner')).not.toBeNull();
        const activeRooms = [...container.querySelectorAll('.stat-card, [class*="stat"]')]
            .find((el) => el.textContent.includes('Active Rooms'));
        expect(activeRooms.textContent).toContain('2');

        const state = loadState();
        state.chores.find((c) => c.id === 'chore-vacuum').isCompleted = true;
        localStorage.setItem(STATE_KEY, JSON.stringify(state));
        await click(button('Reset Demo Data'));
        expect(loadState().chores.find((c) => c.id === 'chore-vacuum').isCompleted).toBe(false);
        expect(button('Reset!')).toBeDefined();
        expect(container.textContent).toContain('Welcome back, Maya');

        const exit = container.querySelector('.demo-banner .demo-banner-btn--exit');
        await click(exit);
        expect(window.location.pathname).toBe('/');
        expect(isDemoSessionActive()).toBe(false);
        expect(container.querySelector('.demo-banner')).toBeNull();
        expect(container.textContent).toContain('Try Interactive Demo');
    });

    it('keeps the session across a reload', async () => {
        await renderAt('/login');
        await click(button('Launch Interactive Demo'));
        await act(async () => { root.unmount(); });
        container.remove();

        await renderAt('/rooms?manage=true');
        expect(container.textContent).toContain('Oak Street');
        expect(container.textContent).toContain('Cedar House');
    });

    it('shows the signed-in navbar with the banner on /verify during a session', async () => {
        await renderAt('/login');
        await click(button('Launch Interactive Demo'));
        await act(async () => { root.unmount(); });
        container.remove();

        await renderAt('/verify?token=abc');
        expect(container.querySelector('.demo-banner')).not.toBeNull();
        expect(container.textContent).not.toContain('Try Demo');
    });

    it('sends a visitor with the old live app’s login caches to the gate, not a mixed session', async () => {
        localStorage.setItem('appAuth', 'true');
        localStorage.setItem('appUser', JSON.stringify({ email: 'jag@example.com', firstName: 'Jag' }));
        await renderAt('/');
        expect(container.textContent).toContain('Try Interactive Demo');
        expect(container.textContent).not.toContain('Jag');
        expect(container.querySelector('.demo-banner')).toBeNull();
        expect(localStorage.getItem('appUser')).toBeNull();

        await act(async () => { root.unmount(); });
        container.remove();
        await renderAt('/login');
        await click(button('Launch Interactive Demo'));
        expect(container.textContent).toContain('Welcome back, Maya');
    });

    it('re-dates a session seeded on an earlier day when the app opens', async () => {
        localStorage.setItem(STATE_KEY, JSON.stringify(createInitialDemoState(new Date(2020, 0, 15, 9))));
        localStorage.setItem('theroommate_demo_session', 'true');
        await renderAt('/dashboard');
        const vacuum = loadState().chores.find((c) => c.id === 'chore-vacuum');
        expect(new Date(vacuum.dueAt).toDateString()).toBe(new Date().toDateString());
        expect(container.textContent).toContain('Vacuum living room');
    });
});

describe('Google sign-in entry', () => {
    const GOOGLE_URL = 'https://api.example.com/oauth2/authorization/google';
    const hasText = (text) => [...container.querySelectorAll('*')].some((el) => el.textContent.trim() === text);
    const alertText = () => container.querySelector('[role="alert"]')?.textContent.trim();

    it('hides the Google link and alert when nothing is configured', async () => {
        await renderAt('/login');
        expect(hasText('Continue with Google')).toBe(false);
        expect(container.querySelector('[role="alert"]')).toBeNull();
        expect(button('Launch Interactive Demo')).toBeDefined();
    });

    it.each(['/login', '/register'])('links to the configured URL on %s', async (path) => {
        process.env.REACT_APP_GOOGLE_AUTH_URL = GOOGLE_URL;
        await renderAt(path);
        const google = link('Continue with Google');
        expect(google).toBeDefined();
        expect(google.getAttribute('href')).toBe(GOOGLE_URL);
        expect(google.getAttribute('target')).toBeNull();
        expect(button('Launch Interactive Demo')).toBeDefined();
    });

    it('renders no link for a non-http(s) URL', async () => {
        process.env.REACT_APP_GOOGLE_AUTH_URL = 'javascript:alert(1)';
        await renderAt('/login');
        expect(link('Continue with Google')).toBeUndefined();
        expect(hasText('Continue with Google')).toBe(false);
    });

    it('explains a cancelled Google sign-in', async () => {
        await renderAt('/login?oauthError=access_denied');
        expect(alertText()).toBe('Google sign-in was cancelled.');
        expect(button('Launch Interactive Demo')).toBeDefined();
    });

    it('explains a Google account without a verified email', async () => {
        await renderAt('/login?oauthError=unverified_email');
        expect(alertText()).toBe('Your Google account has no verified email address, so we could not sign you in.');
    });

    it('shows a generic message for an unknown code without echoing it', async () => {
        await renderAt('/login?oauthError=%3Cscript%3E');
        expect(alertText()).toBe('Google sign-in failed. Please try again.');
        expect(container.innerHTML).not.toContain('<script>');
        expect(container.innerHTML).not.toContain('&lt;script&gt;');
    });
});
