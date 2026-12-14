import { DEMO_USER_EMAIL } from './demoFixtures';
import { loadState, STATE_KEY } from './demoStore';
import apiClient from '../apiClient';

// Backend parity map for the grocery routes in demoGroceries.js. Update both when a rule changes.
//
// | Demo route                                      | Backend method (GroceryServiceImpl) | Deliberate differences                              |
// |-------------------------------------------------|-------------------------------------|-----------------------------------------------------|
// | GET    /api/rooms/:roomId/groceries[?activeOnly] | getGroceryListsForRoom / getActive… | DTO also carries receipts + receiptTotal            |
// | POST   /api/rooms/:roomId/groceries             | createGroceryList                   | blank name 400 (backend: @Valid)                    |
// | GET    /api/groceries/:listId                    | getGroceryListById                  | none                                                |
// | POST   /api/groceries/:listId/items              | addItem                             | price range 0–100,000                               |
// | PUT    /api/groceries/items/:itemId              | updateItem                          | price range 0–100,000                               |
// | PUT    /api/groceries/items/:itemId/purchase     | markItemPurchased                   | price range 0–100,000                               |
// | DELETE /api/groceries/items/:itemId/purchase     | unmarkItemPurchased                 | none                                                |
// | DELETE /api/groceries/items/:itemId              | removeItem                          | 403 where the backend returns 400                   |
// | POST   /api/groceries/:listId/complete           | completeList                        | none                                                |
// | POST   /api/groceries/:listId/archive            | archiveList                         | 403 where the backend returns 400                   |
// | DELETE /api/groceries/:listId                    | deleteList                          | 403 where the backend returns 400                   |
// | POST   /api/groceries/:listId/receipts           | demo-only, no backend endpoint yet  | metadata only, never the file                       |
// | DELETE /api/groceries/:listId/receipts/:id       | demo-only, no backend endpoint yet  | uploader or head roommate                           |
// Everywhere: a missing list/item/room is 404 and a non-member is 403 (the backend
// answers both with 400 via UserApiError).

const OAK = 'room-oak-street';
const CEDAR = 'room-cedar-house';
const WEEKLY = 'grocery-oak-weekly';
const COSTCO = 'grocery-oak-costco';

const get = (url, config) => apiClient.get(url, config).then((r) => r.data);
const statusOf = (promise) => promise.then(() => 200, (err) => err.response.status);
const messageOf = (promise) => promise.then(() => null, (err) => err.response.data.message);

const editState = (fn) => {
    const state = loadState();
    fn(state);
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
};
const setMayaRole = (role) => editState((state) => {
    state.rooms.find((r) => r.id === OAK).members.find((m) => m.email === DEMO_USER_EMAIL).role = role;
});
const storedList = (id) => loadState().groceryLists.find((l) => l.id === id);
const receiptForm = (file, total) => {
    const form = new FormData();
    if (file) form.append('files', file);
    if (total !== undefined) form.append('total', total);
    return form;
};

let fetchSpy;
let xhrOpenSpy;

beforeEach(() => {
    localStorage.clear();
    fetchSpy = jest.fn(() => Promise.reject(new Error('network disabled')));
    global.fetch = fetchSpy;
    xhrOpenSpy = jest.spyOn(window.XMLHttpRequest.prototype, 'open');
});

afterEach(() => {
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrOpenSpy).not.toHaveBeenCalled();
    xhrOpenSpy.mockRestore();
    delete global.fetch;
});

describe('grocery lists', () => {
    it('lists the seeded Oak Street lists newest first, without items', async () => {
        const lists = await get(`/api/rooms/${OAK}/groceries`);
        expect(lists.map((l) => l.name)).toEqual(['Weekly groceries', 'Costco run']);
        expect(lists[0]).not.toHaveProperty('items');
        expect(lists[0]).toMatchObject({ status: 'ACTIVE', totalItems: 5, purchasedItems: 2, remainingItems: 3 });

        const active = await get(`/api/rooms/${OAK}/groceries`, { params: { activeOnly: 'true' } });
        expect(active.map((l) => l.name)).toEqual(['Weekly groceries']);
        expect((await get(`/api/rooms/${OAK}/groceries?activeOnly=true`)).length).toBe(1);
    });

    it('computes totals on read without persisting them', async () => {
        const weekly = await get(`/api/groceries/${WEEKLY}`);
        expect(weekly.totalSpent).toBe(6.78);
        expect(weekly.items).toHaveLength(5);
        expect(weekly.items.find((i) => i.name === 'Eggs')).toMatchObject({
            purchased: true, isPurchased: true, actualPrice: 3.79, groceryListId: WEEKLY,
        });

        const costco = await get(`/api/groceries/${COSTCO}`);
        expect(costco).toMatchObject({ status: 'COMPLETED', totalSpent: 50.47, receiptTotal: 50.47 });
        expect(costco.receipts[0]).toMatchObject({ fileName: 'costco-receipt.jpg', total: 50.47 });
        expect(storedList(COSTCO)).not.toHaveProperty('totalSpent');

        expect(await statusOf(apiClient.get('/api/groceries/nope'))).toBe(404);
        expect(await messageOf(apiClient.get('/api/groceries/nope'))).toBe('Grocery list not found.');
    });

    it('creates a list for a member and validates the name and room', async () => {
        expect(await messageOf(apiClient.post(`/api/rooms/${OAK}/groceries`, { name: '   ' }))).toBe('List name is required.');
        expect(await statusOf(apiClient.post('/api/rooms/room-nope/groceries', { name: 'X' }))).toBe(404);

        const { data } = await apiClient.post(`/api/rooms/${OAK}/groceries`, { name: '  Party snacks ' });
        expect(data).toMatchObject({ name: 'Party snacks', status: 'ACTIVE', roomId: OAK, items: [], totalSpent: 0 });
        expect(data.createdBy).toMatchObject({ id: 'mem-oak-maya', name: 'Maya Patel', userId: DEMO_USER_EMAIL });
        expect(storedList(data.id).name).toBe('Party snacks');
    });

    it('answers 403 when Maya is not a member of the room', async () => {
        editState((state) => {
            const oak = state.rooms.find((r) => r.id === OAK);
            oak.members = oak.members.filter((m) => m.email !== DEMO_USER_EMAIL);
        });
        expect(await statusOf(apiClient.get(`/api/rooms/${OAK}/groceries`))).toBe(403);
        expect(await statusOf(apiClient.get(`/api/groceries/${WEEKLY}`))).toBe(403);
    });
});

describe('grocery items', () => {
    it('adds an item with a rounded price and rejects bad prices', async () => {
        const { data } = await apiClient.post(`/api/groceries/${WEEKLY}/items`, {
            name: 'Bananas', quantity: '6', estimatedPrice: '1.295',
        });
        expect(data).toMatchObject({ name: 'Bananas', quantity: '6', estimatedPrice: 1.3, purchased: false, isPurchased: false });
        expect(data.addedBy.id).toBe('mem-oak-maya');
        expect(storedList(WEEKLY).items).toHaveLength(6);

        expect(await statusOf(apiClient.post(`/api/groceries/${WEEKLY}/items`, { name: 'X', estimatedPrice: -1 }))).toBe(400);
        expect(await messageOf(apiClient.post(`/api/groceries/${WEEKLY}/items`, { name: 'X', estimatedPrice: 'abc' })))
            .toBe('Prices must be between 0 and 100,000.');
        expect(await messageOf(apiClient.post(`/api/groceries/${WEEKLY}/items`, { name: ' ' }))).toBe('Item name is required.');
        expect(await messageOf(apiClient.post(`/api/groceries/${COSTCO}/items`, { name: 'Late add' })))
            .toBe('Cannot add items to a completed or archived list');
    });

    it('updates an unbought item but not a bought one', async () => {
        const { data } = await apiClient.put('/api/groceries/items/grocery-item-oat-milk', { name: 'Oat milk', quantity: '3 cartons', estimatedPrice: 7 });
        expect(data).toMatchObject({ quantity: '3 cartons', estimatedPrice: 7 });
        expect(await messageOf(apiClient.put('/api/groceries/items/grocery-item-eggs', { name: 'Eggs' })))
            .toBe('Cannot update a purchased item');
    });

    it('marks an item bought and not bought, updating totalSpent', async () => {
        const { data } = await apiClient.put('/api/groceries/items/grocery-item-oat-milk/purchase', { actualPrice: 5.25 });
        expect(data).toMatchObject({ purchased: true, isPurchased: true, actualPrice: 5.25 });
        expect(data.purchasedBy).toMatchObject({ id: 'mem-oak-maya', name: 'Maya Patel' });
        expect(data.purchasedAt).toEqual(expect.any(String));
        expect((await get(`/api/groceries/${WEEKLY}`)).totalSpent).toBe(12.03);

        const undone = (await apiClient.delete('/api/groceries/items/grocery-item-oat-milk/purchase')).data;
        expect(undone).toMatchObject({ purchased: false, isPurchased: false, purchasedBy: null, actualPrice: null, purchasedAt: null });
        expect((await get(`/api/groceries/${WEEKLY}`)).totalSpent).toBe(6.78);

        const noPrice = (await apiClient.put('/api/groceries/items/grocery-item-coffee/purchase')).data;
        expect(noPrice).toMatchObject({ purchased: true, actualPrice: null });
        expect((await get(`/api/groceries/${WEEKLY}`)).totalSpent).toBe(6.78);
        expect(await statusOf(apiClient.put('/api/groceries/items/nope/purchase', {}))).toBe(404);
    });

    it('lets only the adder or the head roommate remove an item', async () => {
        setMayaRole('ROOMMATE');
        expect(await messageOf(apiClient.delete('/api/groceries/items/grocery-item-dish-soap')))
            .toBe('You can only remove items you added');
        expect(await statusOf(apiClient.delete('/api/groceries/items/grocery-item-dish-soap'))).toBe(403);
        expect(await statusOf(apiClient.delete('/api/groceries/items/grocery-item-oat-milk'))).toBe(200);

        setMayaRole('HEAD_ROOMMATE');
        expect(await statusOf(apiClient.delete('/api/groceries/items/grocery-item-dish-soap'))).toBe(200);
        expect(storedList(WEEKLY).items.map((i) => i.name)).toEqual(['Eggs', 'Coffee beans', 'Spinach']);
    });
});

describe('list status', () => {
    it('completes a list as any member', async () => {
        const { data } = await apiClient.post(`/api/groceries/${WEEKLY}/complete`);
        expect(data.status).toBe('COMPLETED');
        expect(data.completedAt).toEqual(expect.any(String));
        expect((await get(`/api/rooms/${OAK}/groceries?activeOnly=true`))).toEqual([]);
    });

    it('archives only as head roommate', async () => {
        expect(await messageOf(apiClient.post('/api/groceries/grocery-cedar-weekend/archive')))
            .toBe('Only head roommates can archive grocery lists');
        expect(await statusOf(apiClient.post('/api/groceries/grocery-cedar-weekend/archive'))).toBe(403);
        expect((await apiClient.post(`/api/groceries/${COSTCO}/archive`)).data.status).toBe('ARCHIVED');
    });

    it('deletes a list as its creator or the head roommate', async () => {
        expect(await statusOf(apiClient.delete('/api/groceries/grocery-cedar-weekend'))).toBe(200);
        expect(storedList('grocery-cedar-weekend')).toBeUndefined();

        setMayaRole('ROOMMATE');
        expect(await messageOf(apiClient.delete(`/api/groceries/${COSTCO}`)))
            .toBe("You don't have permission to delete this list");
        setMayaRole('HEAD_ROOMMATE');
        expect(await statusOf(apiClient.delete(`/api/groceries/${COSTCO}`))).toBe(200);
    });
});

describe('receipts (demo-only)', () => {
    it('stores receipt metadata and a rounded total, never the file', async () => {
        const file = new File(['PNG-RECEIPT-BYTES'], 'r.png', { type: 'image/png' });
        const { data } = await apiClient.post(`/api/groceries/${WEEKLY}/receipts`, receiptForm(file, '12.345'));
        expect(data.receipts).toHaveLength(1);
        expect(data.receipts[0]).toMatchObject({
            fileName: 'r.png', contentType: 'image/png', fileSize: file.size, total: 12.35,
        });
        expect(data.receipts[0].uploadedBy.id).toBe('mem-oak-maya');
        expect(data.receiptTotal).toBe(12.35);

        const raw = localStorage.getItem(STATE_KEY);
        expect(raw).not.toContain('PNG-RECEIPT-BYTES');
        expect(raw).not.toContain('data:');
        expect(Object.keys(storedList(WEEKLY).receipts[0]).sort())
            .toEqual(['contentType', 'fileName', 'fileSize', 'id', 'total', 'uploadedAt', 'uploadedBy']);
    });

    it('rejects a missing file, a wrong type, an oversized file and archived lists', async () => {
        expect(await messageOf(apiClient.post(`/api/groceries/${WEEKLY}/receipts`, receiptForm(null, '4'))))
            .toBe('Choose a receipt to attach.');
        const text = new File(['hi'], 'notes.txt', { type: 'text/plain' });
        expect(await messageOf(apiClient.post(`/api/groceries/${WEEKLY}/receipts`, receiptForm(text))))
            .toBe('Receipts must be an image or PDF.');
        const big = new File(['x'], 'big.pdf', { type: 'application/pdf' });
        Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
        expect(await messageOf(apiClient.post(`/api/groceries/${WEEKLY}/receipts`, receiptForm(big))))
            .toBe('Receipt is larger than 10 MB.');

        await apiClient.post(`/api/groceries/${COSTCO}/archive`);
        const pdf = new File(['x'], 'r.pdf', { type: 'application/pdf' });
        expect(await statusOf(apiClient.post(`/api/groceries/${COSTCO}/receipts`, receiptForm(pdf)))).toBe(400);
    });

    it('caps a list at 10 receipts', async () => {
        for (let i = 0; i < 10; i++) {
            // eslint-disable-next-line no-await-in-loop
            await apiClient.post(`/api/groceries/${WEEKLY}/receipts`, receiptForm(new File(['x'], `r${i}.png`, { type: 'image/png' })));
        }
        const extra = receiptForm(new File(['x'], 'r10.png', { type: 'image/png' }));
        expect(await statusOf(apiClient.post(`/api/groceries/${WEEKLY}/receipts`, extra))).toBe(400);
    });

    it('lets only the uploader or the head roommate remove a receipt', async () => {
        const own = (await apiClient.post(`/api/groceries/${COSTCO}/receipts`,
            receiptForm(new File(['x'], 'mine.png', { type: 'image/png' })))).data.receipts.find((r) => r.fileName === 'mine.png');

        setMayaRole('ROOMMATE');
        expect(await statusOf(apiClient.delete(`/api/groceries/${COSTCO}/receipts/receipt-costco`))).toBe(403);
        expect(await statusOf(apiClient.delete(`/api/groceries/${COSTCO}/receipts/${own.id}`))).toBe(200);

        setMayaRole('HEAD_ROOMMATE');
        const { data } = await apiClient.delete(`/api/groceries/${COSTCO}/receipts/receipt-costco`);
        expect(data.receipts).toEqual([]);
        expect(data.receiptTotal).toBe(0);
    });
});

describe('room changes', () => {
    it('drops a deleted room’s grocery lists', async () => {
        await apiClient.delete(`/api/rooms/${OAK}/delete-room`);
        expect(loadState().groceryLists.map((l) => l.roomId)).toEqual([CEDAR]);
    });

    it('clears references to a removed member, like RoomServiceImplt', async () => {
        await apiClient.delete(`/api/rooms/${OAK}/members/mem-oak-sam`);
        const weekly = await get(`/api/groceries/${WEEKLY}`);
        expect(weekly.items.find((i) => i.name === 'Coffee beans').addedBy).toBeNull();
        expect(weekly.items.find((i) => i.name === 'Spinach').purchasedBy).toBeNull();
        expect(weekly.items.find((i) => i.name === 'Spinach').addedBy.id).toBe('mem-oak-maya');
        const costco = await get(`/api/groceries/${COSTCO}`);
        expect(costco.items.find((i) => i.name === 'Rice 20 lb').addedBy).toBeNull();
        expect(JSON.stringify(loadState().groceryLists)).not.toContain('mem-oak-sam');
    });

    it('clears Maya’s references when she leaves a room', async () => {
        await apiClient.delete(`/api/rooms/mem-cedar-maya/leave/${CEDAR}`);
        const cedar = loadState().groceryLists.find((l) => l.roomId === CEDAR);
        expect(cedar.createdBy).toBeNull();
        expect(cedar.items.find((i) => i.name === 'Charcoal').addedBy).toBeNull();
    });

    it('serves a stored state saved before groceries existed', async () => {
        editState((state) => { delete state.groceryLists; });
        expect(await get(`/api/rooms/${OAK}/groceries`)).toEqual([]);
        const { data } = await apiClient.post(`/api/rooms/${OAK}/groceries`, { name: 'Fresh start' });
        expect(loadState().groceryLists.map((l) => l.id)).toEqual([data.id]);
    });
});
