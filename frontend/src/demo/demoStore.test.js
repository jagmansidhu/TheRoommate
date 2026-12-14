import { createInitialDemoState, DEMO_USER_EMAIL } from './demoFixtures';
import {
    exitDemoSession,
    handleDemoRequest,
    initDemoSession,
    isDemoSessionActive,
    isSeededToday,
    loadState,
    resetDemoData,
    SESSION_KEY,
    startDemoSession,
    STATE_KEY,
} from './demoStore';
import apiClient from '../apiClient';

// Backend parity map. demoStore re-implements these rules by hand, so the tests below
// pin each one to the backend method it copies. Update both when a rule changes.
//
// | Demo route                                 | Backend method                            | Deliberate differences                         |
// |--------------------------------------------|-------------------------------------------|------------------------------------------------|
// | POST   /api/rooms                          | RoomServiceImplt.createRoom               | code format RM-XXXX                            |
// | POST   /api/rooms/:code/join               | RoomServiceImplt.joinRoom                 | only seeded availableRooms are joinable        |
// | DELETE /api/rooms/:memberId/leave/:roomId  | RoomServiceImplt.leaveRoom                | room stays joinable by code afterwards         |
// | DELETE /api/rooms/:roomId/delete-room      | RoomServiceImplt.removeRoom (cascade)     | none                                           |
// | PUT    /api/rooms/:roomId/members/:id/role | RoomServiceImplt.updateMemberRole         | none                                           |
// | DELETE /api/rooms/:roomId/members/:id      | RoomServiceImplt.removeMemberFromRoom     | grocery refs cleared as in RoomServiceImplt; no ledger data in the demo |
// | POST   /api/rooms/invite                   | RoomServiceImplt.inviteUserToRoom         | no email is sent                               |
// | POST   /api/chores/room/:roomId            | ChoreServiceImplt.distributeChores        | first due date is today 20:00                  |
// | DELETE /api/chores/room/:roomId/type/:name | ChoreServiceImplt.deleteChoresByType      | none                                           |
// | POST   /api/utility/create                 | UtilityServiceImplt.createUtility         | cent remainder goes to the first members       |
// | POST   /api/budget/upload                  | n8n receipt parser                        | parsed locally and returned at once            |
// | /api/rooms/:roomId/groceries, /api/groceries/** | GroceryServiceImpl                   | see demoGroceries.test.js                      |

const get = (url) => apiClient.get(url).then((r) => r.data);
const statusOf = (promise) => promise.then(() => 200, (err) => err.response.status);
const isToday = (iso) => new Date(iso).toDateString() === new Date().toDateString();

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

describe('createInitialDemoState', () => {
    const now = new Date(2026, 11, 13, 9, 30);
    const state = createInitialDemoState(now);
    const sameDay = (iso, offset) => {
        const d = new Date(iso);
        const expected = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        return d.toDateString() === expected.toDateString();
    };

    it('seeds Maya with Oak Street (3 members) and Cedar House (1 member)', () => {
        expect(state.user).toMatchObject({ firstName: 'Maya', lastName: 'Patel', email: DEMO_USER_EMAIL });
        const [oak, cedar] = state.rooms;
        expect(oak).toMatchObject({ name: 'Oak Street', roomCode: 'OAK-3F19' });
        expect(oak.members).toHaveLength(3);
        expect(oak.members.find((m) => m.email === DEMO_USER_EMAIL)).toMatchObject({ userId: DEMO_USER_EMAIL, role: 'HEAD_ROOMMATE' });
        expect(cedar).toMatchObject({ name: 'Cedar House', roomCode: 'CED-8A22' });
        expect(cedar.members).toHaveLength(1);
        expect(state.availableRooms[0].roomCode).toBe('MAP-4B71');
    });

    it('dates chores, utilities, events and budget entries relative to now', () => {
        const vacuum = state.chores.find((c) => c.choreName === 'Vacuum living room');
        expect(sameDay(vacuum.dueAt, 0)).toBe(true);
        expect(vacuum.assignedToMemberName).toBe(DEMO_USER_EMAIL);
        expect(vacuum.choreFrequencyUnitEnum).toBe('WEEKLY');

        const mayaUtilities = state.utilities.filter((u) => u.roomMemberId === 'mem-oak-maya');
        expect(mayaUtilities.reduce((sum, u) => sum + u.utilityPrice, 0)).toBeCloseTo(87.5);
        mayaUtilities.forEach((u) => {
            const days = (new Date(u.dueAt) - now) / 86400000;
            expect(days).toBeGreaterThan(0);
            expect(days).toBeLessThan(28);
        });

        state.events.forEach((e) => expect(new Date(e.startTime).getMonth()).toBe(now.getMonth()));
        state.budget.entries.forEach((e) => {
            const d = new Date(e.paymentDate);
            expect(d.getMonth()).toBe(now.getMonth());
            expect(d.getDate()).toBeLessThanOrEqual(now.getDate());
        });
    });

    it('keeps month-anchored dates inside short months on the first day', () => {
        const first = createInitialDemoState(new Date(2027, 1, 1, 8));
        first.budget.entries.forEach((e) => expect(new Date(e.paymentDate).getDate()).toBe(1));
        first.events.forEach((e) => expect(new Date(e.startTime).getMonth()).toBe(1));
    });
});

describe('session helpers', () => {
    it('starts, resets and exits a demo session', async () => {
        expect(isDemoSessionActive()).toBe(false);
        startDemoSession();
        expect(isDemoSessionActive()).toBe(true);
        expect(localStorage.getItem(STATE_KEY)).not.toBeNull();

        await apiClient.patch('/api/chores/chore-vacuum/completion', { completed: true });
        localStorage.setItem('appRooms', '[]');
        localStorage.setItem('budget-2026-12', '{}');
        resetDemoData();
        expect(loadState().chores.find((c) => c.id === 'chore-vacuum').isCompleted).toBe(false);
        expect(localStorage.getItem('appRooms')).toBeNull();
        expect(localStorage.getItem('budget-2026-12')).toBeNull();
        expect(isDemoSessionActive()).toBe(true);

        exitDemoSession();
        expect(isDemoSessionActive()).toBe(false);
        expect(localStorage.getItem(SESSION_KEY)).toBeNull();
        expect(localStorage.getItem('appAuth')).toBeNull();
    });

    it('re-seeds when the stored state is corrupted', () => {
        localStorage.setItem(STATE_KEY, '{not json');
        expect(loadState().user.firstName).toBe('Maya');
    });

    it('re-dates a seed from an earlier day when the demo is launched', () => {
        const old = createInitialDemoState(new Date(2020, 0, 15, 9));
        localStorage.setItem(STATE_KEY, JSON.stringify(old));
        startDemoSession();

        const state = loadState();
        expect(isSeededToday(state)).toBe(true);
        expect(isToday(state.chores.find((c) => c.id === 'chore-vacuum').dueAt)).toBe(true);
        const now = new Date();
        state.utilities.forEach((u) => {
            const days = (new Date(u.dueAt) - now) / 86400000;
            expect(days).toBeGreaterThan(0);
            expect(days).toBeLessThan(28);
        });
        state.budget.entries.forEach((e) => {
            const d = new Date(e.paymentDate);
            expect([d.getFullYear(), d.getMonth()]).toEqual([now.getFullYear(), now.getMonth()]);
        });
    });

    it('re-seeds an exited demo on relaunch but keeps today’s changes while the session runs', async () => {
        startDemoSession();
        await apiClient.patch('/api/chores/chore-vacuum/completion', { completed: true });
        startDemoSession();
        expect(loadState().chores.find((c) => c.id === 'chore-vacuum').isCompleted).toBe(true);

        exitDemoSession();
        startDemoSession();
        expect(loadState().chores.find((c) => c.id === 'chore-vacuum').isCompleted).toBe(false);
    });

    it('re-seeds a running session dated on an earlier day at app start', () => {
        localStorage.setItem(STATE_KEY, JSON.stringify(createInitialDemoState(new Date(2020, 0, 15, 9))));
        localStorage.setItem(SESSION_KEY, 'true');
        localStorage.setItem('appChores', '[]');
        expect(initDemoSession()).toBe(true);
        expect(isSeededToday(loadState())).toBe(true);
        expect(localStorage.getItem('appChores')).toBeNull();
    });

    it('does not treat the old live app’s appAuth as a demo session', () => {
        localStorage.setItem('appAuth', 'true');
        localStorage.setItem('appUser', JSON.stringify({ email: 'jag@example.com', firstName: 'Jag' }));
        expect(isDemoSessionActive()).toBe(false);
        expect(initDemoSession()).toBe(false);
        expect(localStorage.getItem('appAuth')).toBeNull();
        expect(localStorage.getItem('appUser')).toBeNull();
    });

    it('reports status and login/logout through the API surface', async () => {
        expect((await get('/user/status')).authenticated).toBe(false);
        await apiClient.post('/user/login', {});
        expect((await get('/user/status')).authenticated).toBe(true);
        await apiClient.post('/user/logout');
        expect(isDemoSessionActive()).toBe(false);
    });
});

describe('rooms', () => {
    it('creates rooms up to the 3-room cap', async () => {
        const created = (await apiClient.post('/api/rooms', { name: 'Birch Flat', address: '1 Birch' })).data;
        expect(created.members[0]).toMatchObject({ email: DEMO_USER_EMAIL, role: 'HEAD_ROOMMATE' });
        expect(created.roomCode).toMatch(/^RM-[A-Z0-9]{4}$/);
        expect(await get('/api/rooms')).toHaveLength(3);
        expect(await statusOf(apiClient.post('/api/rooms', { name: 'Fourth' }))).toBe(400);
    });

    it('joins Maple Loft by code, refuses duplicates and unknown codes', async () => {
        expect(await statusOf(apiClient.post('/api/rooms/oak-3f19/join', {}))).toBe(409);
        const missing = await apiClient.post('/api/rooms/NOPE-0000/join', {}).catch((e) => e);
        expect(missing.response.status).toBe(404);
        expect(missing.response.data.message).toContain('MAP-4B71');
        // A literal % is not a valid escape; it is just an unknown code.
        const percent = await apiClient.post('/api/rooms/MAP%4/join', {}).catch((e) => e);
        expect(percent.response.status).toBe(404);
        expect(percent.response.data.message).toContain('Room code not found');

        const joined = (await apiClient.post('/api/rooms/map-4b71/join', {})).data;
        expect(joined.name).toBe('Maple Loft');
        expect(joined.members.find((m) => m.email === DEMO_USER_EMAIL).role).toBe('ROOMMATE');
        expect(await get('/api/rooms')).toHaveLength(3);
    });

    it('refuses to join a full room', async () => {
        const state = loadState();
        for (let i = 0; i < 4; i++) {
            state.availableRooms[0].members.push({ id: `x${i}`, userId: `x${i}@d`, email: `x${i}@d`, name: 'X', role: 'ROOMMATE' });
        }
        localStorage.setItem(STATE_KEY, JSON.stringify(state));
        expect(await statusOf(apiClient.post('/api/rooms/MAP-4B71/join', {}))).toBe(400);
    });

    it('lets Maya leave Cedar House but not Oak Street, where she is head', async () => {
        expect(await statusOf(apiClient.delete('/api/rooms/mem-oak-maya/leave/room-oak-street'))).toBe(400);
        await apiClient.delete('/api/rooms/mem-cedar-maya/leave/room-cedar-house');
        expect((await get('/api/rooms')).map((r) => r.name)).toEqual(['Oak Street']);
        expect((await get('/api/events/user')).some((e) => e.rooms.id === 'room-cedar-house')).toBe(false);
        // The room can be joined again with its code, and its events are still there
        // (leaveRoom only clears the member's own references).
        await apiClient.post('/api/rooms/CED-8A22/join', {});
        expect(await get('/api/rooms')).toHaveLength(2);
        expect((await get('/api/events/user')).some((e) => e.title === 'Guest weekend')).toBe(true);
    });

    it('removes only the leaving member’s chores and bills', async () => {
        await apiClient.post('/api/rooms/MAP-4B71/join', {});
        const maple = (await get('/api/rooms')).find((r) => r.roomCode === 'MAP-4B71');
        const me = maple.members.find((m) => m.email === DEMO_USER_EMAIL);
        const deadline = new Date();
        deadline.setDate(deadline.getDate() + 20);
        await apiClient.post(`/api/chores/room/${maple.id}`, [{
            choreName: 'Sweep', frequency: 1, frequencyUnit: 'WEEKLY', deadline: deadline.toISOString(),
        }]);
        await apiClient.post('/api/utility/create', {
            roomId: maple.id, utilityName: 'Gas', utilityPrice: 30, utilDistributionEnum: 'EQUALSPLIT', frequencyUnit: 'MONTHLY',
        });

        await apiClient.delete(`/api/rooms/${me.id}/leave/${maple.id}`);
        const state = loadState();
        expect(state.chores.filter((c) => c.roomId === maple.id).every((c) => c.assignedToMemberName !== DEMO_USER_EMAIL)).toBe(true);
        expect(state.chores.some((c) => c.roomId === maple.id)).toBe(true);
        expect(state.utilities.some((u) => u.roomMemberId === me.id)).toBe(false);
        expect(state.utilities.some((u) => u.roomId === maple.id)).toBe(true);
    });

    it('deletes a room with its chores, utilities and events', async () => {
        await apiClient.delete('/api/rooms/room-oak-street/delete-room');
        expect(await statusOf(apiClient.get('/api/rooms/room-oak-street'))).toBe(404);
        expect(await get('/api/chores/room-oak-street')).toEqual([]);
        expect(await get('/api/utility/user/me')).toEqual([]);
        const state = loadState();
        expect(state.utilities.some((u) => u.roomId === 'room-oak-street')).toBe(false);
        expect(state.events.some((e) => e.rooms.id === 'room-oak-street')).toBe(false);
        // Only the head roommate may delete.
        expect(await statusOf(apiClient.delete('/api/rooms/room-cedar-house/delete-room'))).toBe(403);
    });

    it('removes a member with their chores and bills', async () => {
        expect(loadState().chores.some((c) => c.assignedToMemberName === 'sam@oakstreet.demo')).toBe(true);
        await apiClient.delete('/api/rooms/room-oak-street/members/mem-oak-sam');
        const state = loadState();
        expect(state.chores.some((c) => c.roomId === 'room-oak-street' && c.assignedToMemberName === 'sam@oakstreet.demo')).toBe(false);
        expect(state.utilities.some((u) => u.roomMemberId === 'mem-oak-sam')).toBe(false);
        expect(state.chores.some((c) => c.assignedToMemberName === DEMO_USER_EMAIL)).toBe(true);
    });

    it('only lets the head roommate manage members, and never the head role', async () => {
        const role = (roomId, memberId, value) =>
            statusOf(apiClient.put(`/api/rooms/${roomId}/members/${memberId}/role`, { role: value }));
        expect(await role('room-oak-street', 'mem-oak-sam', 'HEAD_ROOMMATE')).toBe(400);
        expect(await role('room-oak-street', 'mem-oak-maya', 'ROOMMATE')).toBe(400);

        // In Maple Loft Maya is a plain roommate.
        await apiClient.post('/api/rooms/MAP-4B71/join', {});
        const maple = (await get('/api/rooms')).find((r) => r.roomCode === 'MAP-4B71');
        const priya = maple.members.find((m) => m.name === 'Priya Nair');
        expect(await role(maple.id, priya.id, 'GUEST')).toBe(403);
        expect(await statusOf(apiClient.delete(`/api/rooms/${maple.id}/members/${priya.id}`))).toBe(403);
        expect((await get(`/api/rooms/${maple.id}`)).members).toHaveLength(3);
    });

    it('updates roles, removes members and validates invites', async () => {
        await apiClient.put('/api/rooms/room-oak-street/members/mem-oak-sam/role', { role: 'ASSISTANT' });
        let oak = await get('/api/rooms/room-oak-street');
        expect(oak.members.find((m) => m.id === 'mem-oak-sam').role).toBe('ASSISTANT');
        await apiClient.delete('/api/rooms/room-oak-street/members/mem-oak-sam');
        oak = await get('/api/rooms/room-oak-street');
        expect(oak.members).toHaveLength(2);
        expect(await statusOf(apiClient.post('/api/rooms/invite', { email: '' }))).toBe(400);
        expect((await apiClient.post('/api/rooms/invite', { email: 'a@b.c', roomId: oak.id })).status).toBe(200);
    });
});

describe('profile', () => {
    it('updates the user and their member name in every room', async () => {
        await apiClient.put('/api/profile/update_profile', { firstName: 'Mia', lastName: '', phone: '555' });
        const user = await get('/api/get-user');
        expect(user).toMatchObject({ firstName: 'Mia', lastName: 'Patel', phone: '555' });
        const rooms = await get('/api/rooms');
        rooms.forEach((r) => expect(r.members.find((m) => m.email === DEMO_USER_EMAIL).name).toBe('Mia Patel'));
        expect((await apiClient.put('/user/updateProfile', {})).status).toBe(200);
    });
});

describe('chores', () => {
    it('lists, creates recurring rotations, completes and deletes by type', async () => {
        const mine = await get('/api/chores/user/me');
        expect(mine.every((c) => c.assignedToMemberName === DEMO_USER_EMAIL)).toBe(true);

        const deadline = new Date();
        deadline.setDate(deadline.getDate() + 20);
        const created = (await apiClient.post('/api/chores/room/room-oak-street', [{
            choreName: 'Mop', frequency: 1, frequencyUnit: 'WEEKLY', deadline: deadline.toISOString(),
        }])).data;
        expect(created).toHaveLength(3);
        expect(new Set(created.map((c) => c.assignedToMemberName)).size).toBe(3);

        await apiClient.patch(`/api/chores/${created[0].id}/completion`, { completed: true });
        expect((await get('/api/chores/room-oak-street')).find((c) => c.id === created[0].id).isCompleted).toBe(true);

        await apiClient.delete(`/api/chores/room/room-oak-street/type/${encodeURIComponent('Mop')}`);
        expect((await get('/api/chores/room-oak-street')).some((c) => c.choreName === 'Mop')).toBe(false);
    });

    it('steps one period per occurrence whatever the per-period frequency (like ChoreServiceImplt)', async () => {
        const deadline = new Date();
        deadline.setDate(deadline.getDate() + 20);
        const created = (await apiClient.post('/api/chores/room/room-oak-street', [
            { choreName: 'Twice weekly', frequency: 2, frequencyUnit: 'WEEKLY', deadline: deadline.toISOString() },
            { choreName: 'Thrice weekly', frequency: 3, frequencyUnit: 'WEEKLY', deadline: deadline.toISOString() },
        ])).data;
        ['Twice weekly', 'Thrice weekly'].forEach((name) => {
            const dues = created.filter((c) => c.choreName === name).map((c) => new Date(c.dueAt));
            expect(dues).toHaveLength(3);
            expect(Math.round((dues[1] - dues[0]) / 86400000)).toBe(7);
        });
        expect(created.find((c) => c.choreName === 'Twice weekly').frequency).toBe(2);
    });

    it('deletes chores whose name contains a literal %', async () => {
        const deadline = new Date();
        deadline.setDate(deadline.getDate() + 1);
        await apiClient.post('/api/chores/room/room-oak-street', [{
            choreName: '100% clean', frequency: 1, frequencyUnit: 'WEEKLY', deadline: deadline.toISOString(),
        }]);
        await apiClient.delete('/api/chores/room/room-oak-street/type/100% clean');
        expect((await get('/api/chores/room-oak-street')).some((c) => c.choreName === '100% clean')).toBe(false);
    });
});

describe('utilities', () => {
    it('lists one row per bill for the room and Maya’s shares for the member', async () => {
        const roomList = await get('/api/utility/room-oak-street');
        expect(roomList.map((u) => u.utilityName).sort()).toEqual(['Electric', 'Internet', 'Water']);
        expect(roomList.every((u) => u.roomMemberId === 'mem-oak-maya')).toBe(true);
        expect(await get('/api/utility/mem-oak-maya/room/room-oak-street')).toHaveLength(3);
    });

    it('creates equal splits with cent rounding and deletes the whole bill', async () => {
        const created = (await apiClient.post('/api/utility/create', {
            roomId: 'room-oak-street', utilityName: 'Gas', utilityPrice: 100, utilDistributionEnum: 'EQUALSPLIT',
            frequencyUnit: 'MONTHLY', customSplit: {}, startingDate: null, deadline: null,
        })).data;
        expect(created).toHaveLength(3);
        expect(created.reduce((s, u) => s + u.utilityPrice, 0)).toBeCloseTo(100);

        await apiClient.delete(`/api/utility/${created[0].id}`);
        expect((await get('/api/utility/user/me')).some((u) => u.utilityName === 'Gas')).toBe(false);
    });

    it('creates recurring custom splits and toggles completion', async () => {
        const start = new Date();
        const end = new Date(start);
        end.setDate(end.getDate() + 21);
        const created = (await apiClient.post('/api/utility/create', {
            roomId: 'room-oak-street', utilityName: 'Cleaner', utilityPrice: 60, utilDistributionEnum: 'CUSTOMSPLIT',
            customSplit: { 'mem-oak-maya': 40, 'mem-oak-jordan': 20 }, frequencyUnit: 'WEEKLY',
            startingDate: start.toISOString(), deadline: end.toISOString(),
        })).data;
        expect(created).toHaveLength(8);
        expect(created.filter((u) => u.roomMemberId === 'mem-oak-maya').every((u) => u.utilityPrice === 40)).toBe(true);

        await apiClient.patch(`/api/utility/${created[0].id}/completion`, { completed: true });
        const toggled = (await get('/api/utility/user/me')).find((u) => u.id === created[0].id);
        expect(toggled).toMatchObject({ isCompleted: true, completed: true });
    });
});

describe('events', () => {
    it('creates, validates and deletes events', async () => {
        const start = new Date();
        const end = new Date(start.getTime() + 3600000);
        const event = (await apiClient.post('/api/events/room/room-oak-street', {
            title: 'Movie night', description: '', startTime: start.toISOString(), endTime: end.toISOString(),
        })).data;
        expect(event.rooms.name).toBe('Oak Street');
        expect(event.user.firstName).toBe('Maya');
        expect(await get('/api/events/user')).toHaveLength(3);
        expect(await statusOf(apiClient.post('/api/events/room/room-oak-street', {
            title: 'Bad', startTime: end.toISOString(), endTime: start.toISOString(),
        }))).toBe(400);
        await apiClient.delete(`/api/events/${event.id}`);
        expect(await get('/api/events/user')).toHaveLength(2);
    });
});

describe('budget', () => {
    const now = new Date();
    const query = `year=${now.getFullYear()}&month=${now.getMonth() + 1}`;

    it('computes stats and lists entries for the current month', async () => {
        const stats = await get(`/api/budget/stats?${query}`);
        expect(stats.monthlyBudget).toBe(1200);
        expect(stats.totalSpent).toBeCloseTo(363.8);
        expect(stats.remainingBudget).toBeCloseTo(1200 - 363.8);
        expect(stats.spentByCategory.Groceries).toBeCloseTo(214.2);

        const entries = await get(`/api/budget/entries?${query}`);
        expect(entries).toHaveLength(6);
        const times = entries.map((e) => new Date(e.paymentDate).getTime());
        expect([...times].sort((a, b) => b - a)).toEqual(times);

        expect(await get('/api/budget/entries?year=1999&month=1')).toEqual([]);
    });

    it('supports settings, manual entries, categories, deletes and receipt uploads', async () => {
        await apiClient.put('/api/budget/settings', { monthlyBudget: 900 });
        expect((await get(`/api/budget/stats?${query}`)).monthlyBudget).toBe(900);

        const entry = (await apiClient.post('/api/budget/entries', {
            amount: 10, category: 'Other', description: 'Snacks', status: 'Corner shop', paymentDate: null,
        })).data;
        await apiClient.put(`/api/budget/entries/${entry.id}/category`, { category: 'Groceries' });
        expect((await get(`/api/budget/entries?${query}`)).find((e) => e.id === entry.id).category).toBe('Groceries');
        await apiClient.delete(`/api/budget/entries/${entry.id}`);
        expect((await get(`/api/budget/entries?${query}`)).some((e) => e.id === entry.id)).toBe(false);

        const form = new FormData();
        form.append('files[]', new File(['receipt'], 'groceries.png', { type: 'image/png' }));
        const upload = (await apiClient.post('/api/budget/upload', form)).data;
        expect(upload.demoParsed).toBe(true);
        expect(upload.entries[0].description).toBe('Receipt: groceries.png');
        expect(await get(`/api/budget/entries?${query}`)).toHaveLength(7);
    });
});

describe('persistence and fallback', () => {
    it('persists mutations to localStorage', async () => {
        await apiClient.patch('/api/chores/chore-trash/completion', { completed: true });
        const stored = JSON.parse(localStorage.getItem(STATE_KEY));
        expect(stored.chores.find((c) => c.id === 'chore-trash').isCompleted).toBe(true);
    });

    it('keeps working in memory when localStorage throws', async () => {
        const proto = Object.getPrototypeOf(window.localStorage);
        const getSpy = jest.spyOn(proto, 'getItem').mockImplementation(() => { throw new Error('denied'); });
        const setSpy = jest.spyOn(proto, 'setItem').mockImplementation(() => { throw new Error('denied'); });
        try {
            startDemoSession();
            expect(isDemoSessionActive()).toBe(true);
            await apiClient.patch('/api/chores/chore-trash/completion', { completed: true });
            expect(loadState().chores.find((c) => c.id === 'chore-trash').isCompleted).toBe(true);
            exitDemoSession();
            expect(isDemoSessionActive()).toBe(false);
        } finally {
            getSpy.mockRestore();
            setSpy.mockRestore();
        }
    });

    it('rejects unknown endpoints with a 404 error', async () => {
        const err = await handleDemoRequest({ method: 'GET', url: '/api/nope' }).catch((e) => e);
        expect(err.response.status).toBe(404);
    });
});
