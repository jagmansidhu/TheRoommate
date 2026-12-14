// Browser-only Demo Mode backend. Every endpoint the frontend calls is served
// from a localStorage-backed state object, so the app never makes a network request.
import { createInitialDemoState, localIso } from './demoFixtures';
import { clearGroceryMember, createGroceryRoutes, removeRoomGroceries } from './demoGroceries';

export const STATE_KEY = 'theroommate_demo_state_v1';
export const SESSION_KEY = 'theroommate_demo_session';

export const MAX_ROOMS_PER_USER = 3;
export const MAX_MEMBERS_PER_ROOM = 6;

const CLIENT_CACHE_KEYS = ['appUser', 'appRooms', 'appChores', 'appUtilities', 'appEvents', 'appRoomData', 'hasSeenOnboarding'];

// In-memory fallback for when localStorage throws (private mode, quota, disabled storage).
const memory = new Map();

const storageGet = (key) => {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return memory.has(key) ? memory.get(key) : null;
    }
};

const storageSet = (key, value) => {
    try {
        window.localStorage.setItem(key, value);
        memory.delete(key);
    } catch {
        memory.set(key, value);
    }
};

const storageRemove = (key) => {
    memory.delete(key);
    try {
        window.localStorage.removeItem(key);
    } catch {
        // only the memory copy existed
    }
};

const clearClientCaches = () => {
    CLIENT_CACHE_KEYS.forEach(storageRemove);
    try {
        const budgetKeys = [];
        for (let i = 0; i < window.localStorage.length; i++) {
            const key = window.localStorage.key(i);
            if (key && key.startsWith('budget-')) budgetKeys.push(key);
        }
        budgetKeys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
        // no persistent budget caches to clear
    }
};

export const loadState = () => {
    const raw = storageGet(STATE_KEY);
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.user && Array.isArray(parsed.rooms)) return parsed;
        } catch {
            // corrupted: re-seed below
        }
    }
    const fresh = createInitialDemoState();
    saveState(fresh);
    return fresh;
};

export const saveState = (state) => {
    storageSet(STATE_KEY, JSON.stringify(state));
};

// The seed is dated against the day it was created; older seeds have drifted out of
// the dashboard, utility and budget windows.
export const isSeededToday = (state, now = new Date()) =>
    typeof state?.seededAt === 'string' && state.seededAt.slice(0, 10) === localIso(now, 0, 0, 0).slice(0, 10);

// Only the demo key counts. The old live app's `appAuth` flag is not a demo session.
export const isDemoSessionActive = () => storageGet(SESSION_KEY) === 'true';

// Launching from the gate starts from a freshly dated seed, unless a session from
// today is already running (then the visitor's changes are kept).
export const startDemoSession = () => {
    if (!isDemoSessionActive() || !isSeededToday(loadState())) {
        saveState(createInitialDemoState());
        clearClientCaches();
    }
    storageSet(SESSION_KEY, 'true');
};

export const exitDemoSession = () => {
    storageRemove(SESSION_KEY);
    storageRemove('appAuth');
    clearClientCaches();
};

export const resetDemoData = () => {
    saveState(createInitialDemoState());
    clearClientCaches();
};

// Called once on app start, before any provider reads the client caches.
// Without a demo session, drop leftovers (including the old live app's appAuth/appUser)
// so the visitor lands on the gate. With one seeded on an earlier day, re-seed it.
export const initDemoSession = () => {
    if (!isDemoSessionActive()) {
        exitDemoSession();
        return false;
    }
    if (!isSeededToday(loadState())) resetDemoData();
    return true;
};

// Callers interpolate raw input into the URL, so a literal `%` must not throw.
const safeDecode = (value) => {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

let idCounter = 0;
const newId = (prefix) => {
    idCounter += 1;
    return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
};

const ok = (data, config) => ({ status: 200, statusText: 'OK', data: clone(data), headers: {}, config });

class DemoRequestError extends Error {
    constructor(status, message, config) {
        super(message);
        this.name = 'DemoRequestError';
        this.isDemoError = true;
        this.config = config;
        this.response = { status, statusText: message, data: { message }, headers: {}, config };
    }
}

const fail = (status, message) => {
    throw new DemoRequestError(status, message);
};

const parseBody = (data) => {
    if (typeof data === 'string') {
        try {
            return JSON.parse(data);
        } catch {
            return data;
        }
    }
    return data ?? {};
};

const addInterval = (date, unit, count = 1) => {
    const next = new Date(date);
    switch ((unit || '').toUpperCase()) {
        case 'WEEKLY':
            next.setDate(next.getDate() + 7 * count);
            break;
        case 'BIWEEKLY':
            next.setDate(next.getDate() + 14 * count);
            break;
        case 'DAILY':
            next.setDate(next.getDate() + count);
            break;
        default:
            next.setMonth(next.getMonth() + count);
    }
    return next;
};

const toLocalIso = (date) => localIso(date, 0, date.getHours(), date.getMinutes());

const MAX_OCCURRENCES = 60;

// Dates from `start` through `end` (inclusive), stepping by `unit`. Always at least one.
const occurrences = (start, end, unit) => {
    const dates = [];
    let current = new Date(start);
    const last = end && !Number.isNaN(end.getTime()) ? end : start;
    while (current <= last && dates.length < MAX_OCCURRENCES) {
        dates.push(new Date(current));
        current = addInterval(current, unit);
    }
    if (dates.length === 0) dates.push(new Date(start));
    return dates;
};

const findRoom = (state, roomId) => state.rooms.find((r) => r.id === roomId);

const requireRoom = (state, roomId) => findRoom(state, roomId) || fail(404, 'Room not found.');

const selfMember = (state, room) => room?.members?.find((m) => m.email === state.user.email);

const myMemberIds = (state) =>
    state.rooms.map((r) => selfMember(state, r)?.id).filter(Boolean);

const randomCode = (prefix) => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
    return `${prefix}-${suffix}`;
};

const removeRoomData = (state, roomId) => {
    state.chores = state.chores.filter((c) => c.roomId !== roomId);
    state.utilities = state.utilities.filter((u) => u.roomId !== roomId);
    state.events = state.events.filter((e) => e.rooms?.id !== roomId);
    removeRoomGroceries(state, roomId);
};

const entryDate = (entry) => new Date(entry.paymentDate || entry.submittedAt);

const entriesForMonth = (state, params) => {
    const year = Number(params.year);
    const month = Number(params.month);
    return state.budget.entries.filter((entry) => {
        const d = entryDate(entry);
        if (Number.isNaN(d.getTime())) return false;
        if (year && d.getFullYear() !== year) return false;
        if (month && d.getMonth() + 1 !== month) return false;
        return true;
    });
};

const roundCents = (n) => Math.round(n * 100) / 100;

const fileList = (data) => {
    if (data && typeof data.getAll === 'function') {
        return data.getAll('files[]').concat(data.getAll('files'));
    }
    if (data && Array.isArray(data.files)) return data.files;
    return [];
};

// Routes: [method, pattern, handler(state, ctx) -> { data, persist? }]

const routes = [
    // --- auth ---
    ['GET', /^\/user\/status$/, (state) => ({
        data: { authenticated: isDemoSessionActive(), email: state.user.email, username: state.user.email },
    })],
    ['POST', /^\/user\/login$/, (state) => {
        startDemoSession();
        return { data: { email: state.user.email, firstName: state.user.firstName, lastName: state.user.lastName } };
    }],
    ['POST', /^\/user\/logout$/, () => {
        exitDemoSession();
        return { data: { message: 'Exited demo' } };
    }],
    ['POST', /^\/user\/register$/, () => ({ data: { message: 'Registration is disabled in Demo Mode' } })],
    ['GET', /^\/user\/verify$/, () => ({ data: { message: 'Verification is not needed in Demo Mode' } })],
    ['POST', /^\/user\/resend-verification$/, () => ({ data: { message: 'Verification is not needed in Demo Mode' } })],
    ['PUT', /^\/user\/updateProfile$/, () => ({ data: { message: 'Password updated in Demo Mode' } })],

    // --- profile ---
    ['GET', /^\/api\/get-user$/, (state) => ({ data: state.user })],
    ['PUT', /^\/api\/profile\/update_profile$/, (state, { body }) => {
        ['firstName', 'lastName', 'phone'].forEach((field) => {
            const value = typeof body[field] === 'string' ? body[field].trim() : body[field];
            if (value) state.user[field] = value;
        });
        const fullName = `${state.user.firstName} ${state.user.lastName}`.trim();
        [...state.rooms, ...state.availableRooms].forEach((room) => {
            room.members.forEach((m) => {
                if (m.email === state.user.email) m.name = fullName;
            });
        });
        state.events.forEach((e) => {
            if (e.user?.email === state.user.email) {
                e.user = { ...e.user, firstName: state.user.firstName, lastName: state.user.lastName };
            }
        });
        return { data: state.user, persist: true };
    }],

    // --- rooms ---
    ['GET', /^\/api\/rooms$/, (state) => ({ data: state.rooms })],
    ['POST', /^\/api\/rooms\/invite$/, (state, { body }) => {
        const email = typeof body.email === 'string' ? body.email.trim() : '';
        if (!email) fail(400, 'Enter an email address to invite.');
        return { data: { message: 'Demo invite sent' } };
    }],
    ['POST', /^\/api\/rooms$/, (state, { body }) => {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name) fail(400, 'Room name is required.');
        if (state.rooms.length >= MAX_ROOMS_PER_USER) {
            fail(400, `You can belong to at most ${MAX_ROOMS_PER_USER} rooms.`);
        }
        const room = {
            id: newId('room'),
            name,
            address: body.address || '',
            description: body.description || '',
            roomCode: randomCode('RM'),
            headRoommateId: state.user.email,
            members: [{
                id: newId('mem'),
                userId: state.user.email,
                email: state.user.email,
                name: `${state.user.firstName} ${state.user.lastName}`.trim(),
                role: 'HEAD_ROOMMATE',
            }],
        };
        state.rooms.push(room);
        return { data: room, persist: true };
    }],
    ['POST', /^\/api\/rooms\/([^/]+)\/join$/, (state, { match }) => {
        const code = safeDecode(match[1]).trim().toUpperCase();
        if (state.rooms.some((r) => (r.roomCode || '').toUpperCase() === code)) {
            fail(409, 'You are already a member of this room.');
        }
        const index = state.availableRooms.findIndex((r) => (r.roomCode || '').toUpperCase() === code);
        if (index === -1) fail(404, 'Room code not found. Try demo code MAP-4B71.');
        if (state.rooms.length >= MAX_ROOMS_PER_USER) {
            fail(400, `You can belong to at most ${MAX_ROOMS_PER_USER} rooms.`);
        }
        const room = state.availableRooms[index];
        if (room.members.length >= MAX_MEMBERS_PER_ROOM) {
            fail(400, `This room is full (${MAX_MEMBERS_PER_ROOM} members max).`);
        }
        room.members.push({
            id: newId('mem'),
            userId: state.user.email,
            email: state.user.email,
            name: `${state.user.firstName} ${state.user.lastName}`.trim(),
            role: 'ROOMMATE',
        });
        state.availableRooms.splice(index, 1);
        state.rooms.push(room);
        return { data: room, persist: true };
    }],
    ['DELETE', /^\/api\/rooms\/([^/]+)\/leave\/([^/]+)$/, (state, { match }) => {
        const room = requireRoom(state, match[2]);
        const me = selfMember(state, room);
        if (!me) fail(404, 'You are not a member of this room.');
        if (me.role === 'HEAD_ROOMMATE') {
            fail(400, 'The head roommate cannot leave. Delete the room or hand over the role first.');
        }
        state.rooms = state.rooms.filter((r) => r.id !== room.id);
        state.chores = state.chores.filter((c) => !(c.roomId === room.id && c.assignedToMemberName === state.user.email));
        state.utilities = state.utilities.filter((u) => !(u.roomId === room.id && u.roomMemberId === me.id));
        clearGroceryMember(state, room.id, me.id);
        // Room events stay with the room (GET /api/events/user only lists rooms Maya is in).
        // Keep the room joinable again with its code.
        state.availableRooms.push({ ...room, members: room.members.filter((m) => m.id !== me.id) });
        return { data: { message: 'Left room' }, persist: true };
    }],
    ['DELETE', /^\/api\/rooms\/([^/]+)\/delete-room$/, (state, { match }) => {
        const room = requireRoom(state, match[1]);
        if (selfMember(state, room)?.role !== 'HEAD_ROOMMATE') {
            fail(403, 'Only the head roommate can delete this room.');
        }
        state.rooms = state.rooms.filter((r) => r.id !== room.id);
        removeRoomData(state, room.id);
        return { data: { message: 'Room deleted' }, persist: true };
    }],
    ['PUT', /^\/api\/rooms\/([^/]+)\/members\/([^/]+)\/role$/, (state, { match, body }) => {
        const room = requireRoom(state, match[1]);
        if (selfMember(state, room)?.role !== 'HEAD_ROOMMATE') {
            fail(403, 'Only the head roommate can change member roles.');
        }
        const role = body.role;
        if (role === 'HEAD_ROOMMATE') fail(400, 'Cannot assign the head roommate role.');
        if (!['ASSISTANT', 'ROOMMATE', 'GUEST'].includes(role)) fail(400, 'Unknown role.');
        const target = room.members.find((m) => m.id === match[2]) || fail(404, 'Member not found.');
        if (target.role === 'HEAD_ROOMMATE') {
            fail(400, "Cannot change the head roommate's role directly. Transfer head roommate status first.");
        }
        target.role = role;
        return { data: room, persist: true };
    }],
    ['DELETE', /^\/api\/rooms\/([^/]+)\/members\/([^/]+)$/, (state, { match }) => {
        const room = requireRoom(state, match[1]);
        if (selfMember(state, room)?.role !== 'HEAD_ROOMMATE') {
            fail(403, 'Only the head roommate can remove members.');
        }
        const target = room.members.find((m) => m.id === match[2]) || fail(404, 'Member not found.');
        if (target.email === state.user.email) fail(400, 'Use Leave to remove yourself from a room.');
        room.members = room.members.filter((m) => m.id !== target.id);
        state.utilities = state.utilities.filter((u) => u.roomMemberId !== target.id);
        state.chores = state.chores.filter((c) => !(c.roomId === room.id && c.assignedToMemberName === target.email));
        clearGroceryMember(state, room.id, target.id);
        return { data: room, persist: true };
    }],
    ['GET', /^\/api\/rooms\/([^/]+)$/, (state, { match }) => ({ data: requireRoom(state, match[1]) })],

    // --- chores ---
    ['GET', /^\/api\/chores\/user\/me$/, (state) => ({
        data: state.chores.filter((c) => c.assignedToMemberName === state.user.email),
    })],
    ['POST', /^\/api\/chores\/room\/([^/]+)$/, (state, { match, body }) => {
        const room = requireRoom(state, match[1]);
        const requests = Array.isArray(body) ? body : [body];
        const members = room.members.length ? room.members : [selfMember(state, room)].filter(Boolean);
        const created = [];
        const start = new Date();
        start.setHours(20, 0, 0, 0);
        requests.forEach((req) => {
            const name = typeof req.choreName === 'string' ? req.choreName.trim() : '';
            if (!name) fail(400, 'Chore name is required.');
            const unit = (req.frequencyUnit || 'WEEKLY').toUpperCase();
            const deadline = req.deadline ? new Date(req.deadline) : null;
            // Like ChoreServiceImplt: one occurrence per unit; `frequency` is stored, not stepped by.
            occurrences(start, deadline, unit).forEach((due, i) => {
                const assignee = members[i % members.length];
                created.push({
                    id: newId('chore'),
                    choreName: name,
                    roomId: room.id,
                    roomName: room.name,
                    assignedToMemberName: assignee?.email || state.user.email,
                    dueAt: toLocalIso(due),
                    frequency: Number(req.frequency) || 1,
                    frequencyUnit: unit,
                    choreFrequencyUnitEnum: unit,
                    isCompleted: false,
                });
            });
        });
        state.chores.push(...created);
        return { data: created, persist: true };
    }],
    ['DELETE', /^\/api\/chores\/room\/([^/]+)\/type\/(.+)$/, (state, { match }) => {
        const roomId = match[1];
        const type = safeDecode(match[2]);
        state.chores = state.chores.filter((c) => !(c.roomId === roomId && c.choreName === type));
        return { data: { message: 'Chores removed' }, persist: true };
    }],
    ['PATCH', /^\/api\/chores\/([^/]+)\/completion$/, (state, { match, body }) => {
        const chore = state.chores.find((c) => c.id === match[1]) || fail(404, 'Chore not found.');
        chore.isCompleted = Boolean(body.completed ?? body.isCompleted);
        return { data: chore, persist: true };
    }],
    ['GET', /^\/api\/chores\/([^/]+)$/, (state, { match }) => ({
        data: state.chores.filter((c) => c.roomId === match[1]),
    })],

    // --- utilities ---
    ['GET', /^\/api\/utility\/user\/me$/, (state) => {
        const ids = new Set(myMemberIds(state));
        return { data: state.utilities.filter((u) => ids.has(u.roomMemberId)) };
    }],
    ['POST', /^\/api\/utility\/create$/, (state, { body }) => {
        const room = requireRoom(state, body.roomId);
        const name = typeof body.utilityName === 'string' ? body.utilityName.trim() : '';
        if (!name) fail(400, 'Utility name is required.');
        const total = Number(body.utilityPrice);
        if (!(total > 0)) fail(400, 'Utility price must be greater than zero.');
        const unit = (body.frequencyUnit || 'MONTHLY').toUpperCase();
        const distribution = (body.utilDistributionEnum || 'EQUALSPLIT').toUpperCase();

        let shares;
        if (distribution === 'CUSTOMSPLIT') {
            const split = body.customSplit || {};
            shares = room.members
                .map((m) => ({ member: m, amount: roundCents(Number(split[m.id]) || 0) }))
                .filter((s) => s.amount > 0);
            if (shares.length === 0) fail(400, 'Custom split needs at least one amount.');
        } else {
            const count = room.members.length || 1;
            const base = Math.floor((total / count) * 100) / 100;
            let remainder = roundCents(total - base * count);
            shares = room.members.map((m) => {
                const extra = remainder > 0 ? 0.01 : 0;
                remainder = roundCents(remainder - extra);
                return { member: m, amount: roundCents(base + extra) };
            });
        }

        const start = body.startingDate ? new Date(body.startingDate) : new Date();
        if (!body.startingDate) start.setHours(12, 0, 0, 0);
        const deadline = body.deadline ? new Date(body.deadline) : null;
        const groupId = newId('util-group');
        const created = [];
        occurrences(start, deadline, unit).forEach((due) => {
            const dueAt = toLocalIso(due);
            shares.forEach(({ member: m, amount }) => {
                created.push({
                    id: newId('util'),
                    groupId,
                    utilityName: name,
                    description: body.description || '',
                    utilityPrice: amount,
                    utilDistributionEnum: distribution,
                    roomId: room.id,
                    roomName: room.name,
                    roomMemberId: m.id,
                    choreFrequencyUnitEnum: unit,
                    dueAt,
                    dueDate: dueAt,
                    isCompleted: false,
                    completed: false,
                });
            });
        });
        state.utilities.push(...created);
        return { data: created, persist: true };
    }],
    ['PATCH', /^\/api\/utility\/([^/]+)\/completion$/, (state, { match, body }) => {
        const utility = state.utilities.find((u) => u.id === match[1]) || fail(404, 'Utility not found.');
        const completed = Boolean(body.completed ?? body.isCompleted);
        utility.isCompleted = completed;
        utility.completed = completed;
        return { data: utility, persist: true };
    }],
    ['GET', /^\/api\/utility\/([^/]+)\/room\/([^/]+)$/, (state, { match }) => ({
        data: state.utilities.filter((u) => u.roomId === match[2] && u.roomMemberId === match[1]),
    })],
    ['DELETE', /^\/api\/utility\/([^/]+)$/, (state, { match }) => {
        const utility = state.utilities.find((u) => u.id === match[1]) || fail(404, 'Utility not found.');
        const group = utility.groupId;
        state.utilities = state.utilities.filter((u) => (group ? u.groupId !== group : u.id !== utility.id));
        return { data: { message: 'Utility removed' }, persist: true };
    }],
    ['GET', /^\/api\/utility\/([^/]+)$/, (state, { match }) => {
        // One row per bill, so the remove-utility picker does not list every member's share.
        const mine = new Set(myMemberIds(state));
        const byGroup = new Map();
        state.utilities
            .filter((u) => u.roomId === match[1])
            .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))
            .forEach((u) => {
                const key = u.groupId || u.id;
                const existing = byGroup.get(key);
                if (!existing || (!mine.has(existing.roomMemberId) && mine.has(u.roomMemberId))) {
                    byGroup.set(key, u);
                }
            });
        return { data: [...byGroup.values()] };
    }],

    // --- events ---
    ['GET', /^\/api\/events\/user$/, (state) => {
        const roomIds = new Set(state.rooms.map((r) => r.id));
        return { data: state.events.filter((e) => roomIds.has(e.rooms?.id)) };
    }],
    ['POST', /^\/api\/events\/room\/([^/]+)$/, (state, { match, body }) => {
        const room = requireRoom(state, match[1]);
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title) fail(400, 'Event title is required.');
        const start = new Date(body.startTime);
        const end = new Date(body.endTime);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) fail(400, 'Start and end time are required.');
        if (end <= start) fail(400, 'End time must be after start time.');
        const event = {
            id: newId('event'),
            title,
            description: body.description || '',
            startTime: body.startTime,
            endTime: body.endTime,
            rooms: { id: room.id, name: room.name, address: room.address },
            user: {
                id: state.user.id,
                firstName: state.user.firstName,
                lastName: state.user.lastName,
                email: state.user.email,
            },
        };
        state.events.push(event);
        return { data: event, persist: true };
    }],
    ['DELETE', /^\/api\/events\/([^/]+)$/, (state, { match }) => {
        if (!state.events.some((e) => e.id === match[1])) fail(404, 'Event not found.');
        state.events = state.events.filter((e) => e.id !== match[1]);
        return { data: { message: 'Event deleted' }, persist: true };
    }],

    // --- groceries (demo/demoGroceries.js) ---
    ...createGroceryRoutes({ fail, newId, requireRoom, selfMember, fileList, roundCents, nowIso: () => toLocalIso(new Date()) }),

    // --- personal budget ---
    ['GET', /^\/api\/budget\/stats$/, (state, { params }) => {
        const entries = entriesForMonth(state, params);
        const spentByCategory = {};
        let totalSpent = 0;
        entries.forEach((e) => {
            const amount = Number(e.amount) || 0;
            totalSpent += amount;
            spentByCategory[e.category] = roundCents((spentByCategory[e.category] || 0) + amount);
        });
        totalSpent = roundCents(totalSpent);
        const monthlyBudget = Number(state.budget.monthlyBudget) || 0;
        return {
            data: {
                monthlyBudget,
                totalSpent,
                remainingBudget: roundCents(monthlyBudget - totalSpent),
                spentByCategory,
            },
        };
    }],
    ['GET', /^\/api\/budget\/entries$/, (state, { params }) => ({
        data: entriesForMonth(state, params).sort((a, b) => entryDate(b) - entryDate(a)),
    })],
    ['PUT', /^\/api\/budget\/settings$/, (state, { body }) => {
        const value = Number(body.monthlyBudget);
        if (!Number.isFinite(value) || value < 0) fail(400, 'Monthly budget must be zero or more.');
        state.budget.monthlyBudget = roundCents(value);
        return { data: { monthlyBudget: state.budget.monthlyBudget }, persist: true };
    }],
    ['POST', /^\/api\/budget\/entries$/, (state, { body }) => {
        const amount = Number(body.amount);
        if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Amount must be greater than zero.');
        const entry = {
            id: newId('budget'),
            amount: roundCents(amount),
            category: body.category || 'Other',
            description: body.description || '',
            status: body.status || '',
            s3Url: null,
            paymentDate: body.paymentDate || null,
            submittedAt: new Date().toISOString(),
        };
        state.budget.entries.push(entry);
        return { data: entry, persist: true };
    }],
    ['PUT', /^\/api\/budget\/entries\/([^/]+)\/category$/, (state, { match, body }) => {
        const entry = state.budget.entries.find((e) => e.id === match[1]) || fail(404, 'Entry not found.');
        entry.category = body.category || entry.category;
        return { data: entry, persist: true };
    }],
    ['DELETE', /^\/api\/budget\/entries\/([^/]+)$/, (state, { match }) => {
        if (!state.budget.entries.some((e) => e.id === match[1])) fail(404, 'Entry not found.');
        state.budget.entries = state.budget.entries.filter((e) => e.id !== match[1]);
        return { data: { message: 'Entry deleted' }, persist: true };
    }],
    ['POST', /^\/api\/budget\/upload$/, (state, { data }) => {
        const files = fileList(data);
        if (files.length === 0) fail(400, 'Choose at least one receipt to upload.');
        const now = new Date();
        const created = files.map((file, i) => {
            const size = Number(file?.size) || 0;
            // Deterministic "parsed" total between $12 and $72 derived from the file size.
            const amount = roundCents(12 + ((size + i * 137) % 6000) / 100);
            const stamp = now.toISOString();
            return {
                id: newId('budget'),
                amount,
                category: 'Groceries',
                description: `Receipt: ${file?.name || `upload-${i + 1}`}`,
                status: 'Demo receipt scan',
                s3Url: null,
                paymentDate: stamp,
                submittedAt: stamp,
            };
        });
        state.budget.entries.push(...created);
        return { data: { demoParsed: true, entries: created }, persist: true };
    }],
];

const splitUrl = (url = '') => {
    const [rawPath, query = ''] = String(url).split('?');
    const path = rawPath.replace(/^https?:\/\/[^/]+/, '').replace(/\/+$/, '') || '/';
    const params = {};
    new URLSearchParams(query).forEach((value, key) => {
        params[key] = value;
    });
    return { path, params };
};

export const handleDemoRequest = ({ method = 'GET', url = '', data, params, config } = {}) => {
    const verb = String(method).toUpperCase();
    const { path, params: queryParams } = splitUrl(url);
    const ctx = { params: { ...queryParams, ...(params || {}) }, data, body: parseBody(data) };

    try {
        for (const [routeMethod, pattern, handler] of routes) {
            if (routeMethod !== verb) continue;
            const match = path.match(pattern);
            if (!match) continue;
            const state = loadState();
            const result = handler(state, { ...ctx, match });
            if (result.persist) saveState(state);
            return Promise.resolve(ok(result.data, config));
        }
        throw new DemoRequestError(404, `Demo Mode has no handler for ${verb} ${path}`);
    } catch (err) {
        if (err instanceof DemoRequestError) {
            err.config = config;
            err.response.config = config;
            return Promise.reject(err);
        }
        return Promise.reject(new DemoRequestError(500, err?.message || 'Demo Mode error', config));
    }
};
