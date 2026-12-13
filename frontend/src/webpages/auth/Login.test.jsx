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

const click = async (el) => {
    await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
};

beforeEach(() => {
    localStorage.clear();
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

        // Change something, then reset back to the seed.
        const state = loadState();
        state.chores.find((c) => c.id === 'chore-vacuum').isCompleted = true;
        localStorage.setItem(STATE_KEY, JSON.stringify(state));
        await click(button('Reset Demo Data'));
        expect(loadState().chores.find((c) => c.id === 'chore-vacuum').isCompleted).toBe(false);
        expect(button('Reset!')).toBeDefined();
        expect(container.textContent).toContain('Welcome back, Maya');

        // The banner's exit ends the session and returns to the landing page.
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
});
