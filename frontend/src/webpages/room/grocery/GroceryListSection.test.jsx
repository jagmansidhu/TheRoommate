import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GroceryListSection from './GroceryListSection';
import { loadState } from '../../../demo/demoStore';
import { DEMO_USER_EMAIL } from '../../../demo/demoFixtures';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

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

const render = async (room) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
        root.render(<GroceryListSection room={room} currentUserEmail={DEMO_USER_EMAIL} />);
    });
    await flush();
};

const button = (label) => [...container.querySelectorAll('button')]
    .find((b) => b.textContent.trim() === label || b.getAttribute('aria-label') === label);
const input = (label) => container.querySelector(`input[aria-label="${label}"]`);
const group = (title) => [...container.querySelectorAll('.gr-group')]
    .find((g) => g.querySelector('.gr-group-title').textContent === title);
const total = (label) => [...container.querySelectorAll('.gr-total')]
    .find((t) => t.querySelector('dt').textContent === label).querySelector('dd').textContent;

const click = async (el) => {
    await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
};

const type = async (el, value) => {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
};

const weeklyItems = () => loadState().groceryLists.find((l) => l.id === 'grocery-oak-weekly').items;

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

describe('GroceryListSection in Oak Street (Maya is head roommate)', () => {
    beforeEach(async () => {
        await render(loadState().rooms[0]);
    });

    it('shows the seeded weekly list and its spent total', () => {
        expect(container.querySelector('h2').textContent).toBe('Grocery List');
        expect(container.querySelector('select[aria-label="Grocery list"]').value).toBe('grocery-oak-weekly');
        expect(group('To buy').textContent).toContain('Oat milk');
        expect(group('To buy').textContent).toContain('Added by Jordan Lee');
        expect(group('Bought').textContent).toContain('Eggs');
        expect(group('Bought').textContent).toContain('Bought by Jordan Lee');
        expect(total('Spent')).toBe('$6.78');
        expect(total('Estimated remaining')).toBe('$20.24');
        expect(container.querySelector('.gr-requesters').textContent).toContain('Jordan Lee');
    });

    it('adds an item that persists', async () => {
        await type(input('Item name'), 'Bananas');
        await type(input('Estimated price'), '1.29');
        await click(button('Add Item'));
        expect(group('To buy').textContent).toContain('Bananas');
        expect(group('To buy').textContent).toContain('est. $1.29');
        expect(weeklyItems().find((i) => i.name === 'Bananas')).toMatchObject({ estimatedPrice: 1.29, purchased: false });
        expect(input('Item name').value).toBe('');
    });

    it('marks an item bought with the price paid', async () => {
        await click(button('Mark bought: Oat milk'));
        const price = input('Price paid for Oat milk');
        expect(price.value).toBe('4.99');
        await type(price, '5.25');
        await click(button('Confirm'));
        expect(group('Bought').textContent).toContain('Oat milk');
        expect(group('To buy').textContent).not.toContain('Oat milk');
        expect(total('Spent')).toBe('$12.03');
        expect(weeklyItems().find((i) => i.name === 'Oat milk')).toMatchObject({ purchased: true, actualPrice: 5.25 });

        await click(button('Mark not bought: Oat milk'));
        expect(group('To buy').textContent).toContain('Oat milk');
        expect(total('Spent')).toBe('$6.78');
    });

    it('rejects an invalid price without sending it', async () => {
        const before = localStorage.getItem('theroommate_demo_state_v1');
        await type(input('Item name'), 'Bananas');
        await type(input('Estimated price'), 'cheap');
        await click(button('Add Item'));
        expect(container.querySelector('[role="alert"]').textContent).toBe('Enter a price like 4.99');
        expect(localStorage.getItem('theroommate_demo_state_v1')).toBe(before);

        await click(button('Mark bought: Coffee beans'));
        await type(input('Price paid for Coffee beans'), '-3');
        await click(button('Confirm'));
        expect(container.querySelector('[role="alert"]').textContent).toBe('Enter a price like 4.99');
        expect(weeklyItems().find((i) => i.name === 'Coffee beans').purchased).toBe(false);
    });

    it('lets the head roommate remove anyone’s item and manage the list', async () => {
        ['Oat milk', 'Coffee beans', 'Dish soap', 'Eggs', 'Spinach'].forEach((name) => {
            expect(button(`Remove ${name}`)).toBeDefined();
        });
        expect(button('Archive List')).toBeDefined();
        expect(button('Mark Shopping Done')).toBeDefined();

        await click(button('Remove Dish soap'));
        expect(group('To buy').textContent).not.toContain('Dish soap');

        await click(button('Delete List'));
        expect(button('Confirm Delete')).toBeDefined();
        await click(button('Confirm Delete'));
        expect(container.querySelector('select[aria-label="Grocery list"]').value).toBe('grocery-oak-costco');
        expect(group('Bought').textContent).toContain('Paper towels');
        expect(input('Item name')).toBeNull();
    });

    it('attaches a receipt and lists its file name', async () => {
        const file = new File(['receipt'], 'trader-joes.png', { type: 'image/png' });
        const fileInput = input('Receipt file');
        Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
        await act(async () => { fileInput.dispatchEvent(new Event('change', { bubbles: true })); });
        await type(input('Receipt total'), '23.10');
        await click(button('Attach Receipt'));
        const receipts = container.querySelector('.gr-receipts').textContent;
        expect(receipts).toContain('trader-joes.png');
        expect(receipts).toContain('$23.10');
        expect(receipts).toContain('Attached by Maya Patel');
        expect(button('Remove receipt trader-joes.png')).toBeDefined();
    });
});

describe('GroceryListSection in Cedar House (Maya is a roommate)', () => {
    it('hides Archive and the remove button on items Maya did not add', async () => {
        await render(loadState().rooms[1]);
        expect(group('To buy').textContent).toContain('Lemonade');
        expect(group('To buy').textContent).toContain('Added by Former roommate');
        expect(button('Archive List')).toBeUndefined();
        expect(button('Remove Lemonade')).toBeUndefined();
        expect(button('Remove Charcoal')).toBeDefined();
        expect(button('Delete List')).toBeDefined();
    });
});

describe('GroceryListSection with no lists', () => {
    it('shows the empty state and creates a list', async () => {
        const state = loadState();
        state.groceryLists = [];
        localStorage.setItem('theroommate_demo_state_v1', JSON.stringify(state));
        await render(state.rooms[0]);
        expect(container.textContent).toContain('No grocery lists yet. Start one for the house.');

        await type(input('New list name'), 'Party snacks');
        await click(button('Create List'));
        expect(container.querySelector('select[aria-label="Grocery list"]').selectedOptions[0].textContent)
            .toBe('Party snacks · Active');
        expect(input('Item name')).not.toBeNull();
    });
});
