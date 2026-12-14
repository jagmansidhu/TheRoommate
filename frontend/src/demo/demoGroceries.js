// Demo Mode grocery lists. Mirrors GroceryController/GroceryServiceImpl (paths, DTO
// fields, permission rules), plus demo-only receipt routes that keep metadata only.
// demoStore injects its helpers, and demoFixtures passes a date helper, so this
// module imports neither of them.

const MAX_PRICE = 100000;
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const MAX_RECEIPTS_PER_LIST = 10;

const HEAD_ROOMMATE = 'HEAD_ROOMMATE';

export const memberSnapshot = (m) => (m
    ? { id: m.id, userId: m.userId, name: m.name, email: m.email, role: m.role }
    : null);

// A same-day state saved before groceries existed has no `groceryLists`.
const ensureGroceries = (state) => {
    if (!Array.isArray(state.groceryLists)) state.groceryLists = [];
    return state.groceryLists;
};

const optionalText = (value) => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed || null;
};

const sumCents = (values) => Math.round(values.reduce((sum, v) => sum + Math.round((Number(v) || 0) * 100), 0)) / 100;

const toItemDto = (list, item) => {
    const purchased = Boolean(item.purchased);
    return {
        id: item.id,
        groceryListId: list.id,
        name: item.name,
        quantity: item.quantity ?? null,
        category: item.category ?? null,
        notes: item.notes ?? null,
        // Jackson serializes Lombok's `boolean isPurchased` as `purchased`.
        purchased,
        isPurchased: purchased,
        addedBy: item.addedBy ?? null,
        purchasedBy: item.purchasedBy ?? null,
        estimatedPrice: item.estimatedPrice ?? null,
        actualPrice: item.actualPrice ?? null,
        purchasedAt: item.purchasedAt ?? null,
        createdAt: item.createdAt,
    };
};

// Totals are derived on every read and never persisted.
export const toListDto = (list, withItems) => {
    const items = list.items || [];
    const receipts = list.receipts || [];
    const bought = items.filter((i) => i.purchased);
    const dto = {
        id: list.id,
        roomId: list.roomId,
        name: list.name,
        status: list.status,
        createdAt: list.createdAt,
        completedAt: list.completedAt ?? null,
        createdBy: list.createdBy ?? null,
        totalItems: items.length,
        purchasedItems: bought.length,
        remainingItems: items.length - bought.length,
        totalSpent: sumCents(bought.map((i) => i.actualPrice)),
        receipts: receipts.map((r) => ({ ...r })),
        receiptTotal: sumCents(receipts.map((r) => r.total)),
    };
    if (withItems) dto.items = items.map((item) => toItemDto(list, item));
    return dto;
};

export const removeRoomGroceries = (state, roomId) => {
    state.groceryLists = ensureGroceries(state).filter((l) => l.roomId !== roomId);
};

// Like RoomServiceImplt's clearCreatedByMember/clearAddedByMember/clearPurchasedByMember.
export const clearGroceryMember = (state, roomId, memberId) => {
    const clear = (ref) => (ref && ref.id === memberId ? null : ref);
    ensureGroceries(state)
        .filter((l) => l.roomId === roomId)
        .forEach((list) => {
            list.createdBy = clear(list.createdBy);
            (list.items || []).forEach((item) => {
                item.addedBy = clear(item.addedBy);
                item.purchasedBy = clear(item.purchasedBy);
            });
            (list.receipts || []).forEach((receipt) => {
                receipt.uploadedBy = clear(receipt.uploadedBy);
            });
        });
};

export const createGroceryRoutes = (h) => {
    const parsePrice = (value) => {
        if (value === null || value === undefined) return null;
        if (typeof value === 'string' && value.trim() === '') return null;
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0 || n > MAX_PRICE) h.fail(400, 'Prices must be between 0 and 100,000.');
        return h.roundCents(n);
    };

    const requireMember = (state, room) => h.selfMember(state, room) || h.fail(403, 'You are not a member of this room.');

    const isHead = (me) => me.role === HEAD_ROOMMATE;

    const listContext = (state, listId) => {
        const list = ensureGroceries(state).find((l) => l.id === listId) || h.fail(404, 'Grocery list not found.');
        const room = h.requireRoom(state, list.roomId);
        return { list, room, me: requireMember(state, room) };
    };

    const itemContext = (state, itemId) => {
        const list = ensureGroceries(state).find((l) => (l.items || []).some((i) => i.id === itemId))
            || h.fail(404, 'Grocery item not found.');
        const ctx = listContext(state, list.id);
        return { ...ctx, item: list.items.find((i) => i.id === itemId) };
    };

    const itemFields = (body) => {
        const name = optionalText(body.name);
        if (!name) h.fail(400, 'Item name is required.');
        return {
            name,
            quantity: optionalText(body.quantity),
            category: optionalText(body.category),
            notes: optionalText(body.notes),
            estimatedPrice: parsePrice(body.estimatedPrice),
        };
    };

    const formValue = (data, body, key) => (data && typeof data.get === 'function' ? data.get(key) : body?.[key]);

    return [
        ['GET', /^\/api\/rooms\/([^/]+)\/groceries$/, (state, { match, params }) => {
            const lists = ensureGroceries(state);
            const room = h.requireRoom(state, match[1]);
            requireMember(state, room);
            const activeOnly = String(params.activeOnly) === 'true';
            const data = lists
                .filter((l) => l.roomId === room.id && (!activeOnly || l.status === 'ACTIVE'))
                .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
                .map((l) => toListDto(l, false));
            return { data };
        }],
        ['POST', /^\/api\/rooms\/([^/]+)\/groceries$/, (state, { match, body }) => {
            const lists = ensureGroceries(state);
            const room = h.requireRoom(state, match[1]);
            const me = requireMember(state, room);
            const name = optionalText(body.name);
            if (!name) h.fail(400, 'List name is required.');
            const list = {
                id: h.newId('grocery'),
                roomId: room.id,
                name,
                status: 'ACTIVE',
                createdAt: h.nowIso(),
                completedAt: null,
                createdBy: memberSnapshot(me),
                items: [],
                receipts: [],
            };
            lists.push(list);
            return { data: toListDto(list, true), persist: true };
        }],

        // --- items (before the /api/groceries/:listId patterns) ---
        ['PUT', /^\/api\/groceries\/items\/([^/]+)\/purchase$/, (state, { match, body }) => {
            const { list, item, me } = itemContext(state, match[1]);
            const actualPrice = parsePrice(body?.actualPrice);
            item.purchased = true;
            item.purchasedBy = memberSnapshot(me);
            item.actualPrice = actualPrice;
            item.purchasedAt = h.nowIso();
            return { data: toItemDto(list, item), persist: true };
        }],
        ['DELETE', /^\/api\/groceries\/items\/([^/]+)\/purchase$/, (state, { match }) => {
            const { list, item } = itemContext(state, match[1]);
            item.purchased = false;
            item.purchasedBy = null;
            item.actualPrice = null;
            item.purchasedAt = null;
            return { data: toItemDto(list, item), persist: true };
        }],
        ['PUT', /^\/api\/groceries\/items\/([^/]+)$/, (state, { match, body }) => {
            const { list, item } = itemContext(state, match[1]);
            if (item.purchased) h.fail(400, 'Cannot update a purchased item');
            Object.assign(item, itemFields(body));
            return { data: toItemDto(list, item), persist: true };
        }],
        ['DELETE', /^\/api\/groceries\/items\/([^/]+)$/, (state, { match }) => {
            const { list, item, me } = itemContext(state, match[1]);
            const isAdder = item.addedBy?.id === me.id;
            if (!isAdder && !isHead(me)) h.fail(403, 'You can only remove items you added');
            list.items = list.items.filter((i) => i.id !== item.id);
            return { data: null, persist: true };
        }],

        // --- lists ---
        ['GET', /^\/api\/groceries\/([^/]+)$/, (state, { match }) => ({
            data: toListDto(listContext(state, match[1]).list, true),
        })],
        ['POST', /^\/api\/groceries\/([^/]+)\/items$/, (state, { match, body }) => {
            const { list, me } = listContext(state, match[1]);
            if (list.status !== 'ACTIVE') h.fail(400, 'Cannot add items to a completed or archived list');
            const item = {
                id: h.newId('grocery-item'),
                ...itemFields(body),
                purchased: false,
                addedBy: memberSnapshot(me),
                purchasedBy: null,
                actualPrice: null,
                purchasedAt: null,
                createdAt: h.nowIso(),
            };
            list.items = list.items || [];
            list.items.push(item);
            return { data: toItemDto(list, item), persist: true };
        }],
        ['POST', /^\/api\/groceries\/([^/]+)\/complete$/, (state, { match }) => {
            const { list } = listContext(state, match[1]);
            list.status = 'COMPLETED';
            list.completedAt = h.nowIso();
            return { data: toListDto(list, true), persist: true };
        }],
        ['POST', /^\/api\/groceries\/([^/]+)\/archive$/, (state, { match }) => {
            const { list, me } = listContext(state, match[1]);
            if (!isHead(me)) h.fail(403, 'Only head roommates can archive grocery lists');
            list.status = 'ARCHIVED';
            return { data: toListDto(list, true), persist: true };
        }],
        ['DELETE', /^\/api\/groceries\/([^/]+)$/, (state, { match }) => {
            const { list, me } = listContext(state, match[1]);
            const isCreator = list.createdBy?.id === me.id;
            if (!isHead(me) && !isCreator) h.fail(403, "You don't have permission to delete this list");
            state.groceryLists = state.groceryLists.filter((l) => l.id !== list.id);
            return { data: null, persist: true };
        }],

        // --- receipts: demo-only, no backend endpoint yet. Metadata only, never file bytes. ---
        ['POST', /^\/api\/groceries\/([^/]+)\/receipts$/, (state, { match, data, body }) => {
            const { list, me } = listContext(state, match[1]);
            if (list.status === 'ARCHIVED') h.fail(400, 'Cannot attach receipts to an archived list.');
            const files = h.fileList(data);
            if (files.length === 0) h.fail(400, 'Choose a receipt to attach.');
            if (files.length > 1) h.fail(400, 'Attach one receipt at a time.');
            const [file] = files;
            const contentType = String(file?.type || '');
            if (!contentType.startsWith('image/') && contentType !== 'application/pdf') {
                h.fail(400, 'Receipts must be an image or PDF.');
            }
            const fileSize = Number(file?.size) || 0;
            if (fileSize > MAX_RECEIPT_BYTES) h.fail(400, 'Receipt is larger than 10 MB.');
            list.receipts = list.receipts || [];
            if (list.receipts.length >= MAX_RECEIPTS_PER_LIST) {
                h.fail(400, `A list can hold at most ${MAX_RECEIPTS_PER_LIST} receipts.`);
            }
            list.receipts.push({
                id: h.newId('receipt'),
                fileName: String(file?.name || 'receipt'),
                fileSize,
                contentType,
                total: parsePrice(formValue(data, body, 'total')),
                uploadedAt: h.nowIso(),
                uploadedBy: memberSnapshot(me),
            });
            return { data: toListDto(list, true), persist: true };
        }],
        ['DELETE', /^\/api\/groceries\/([^/]+)\/receipts\/([^/]+)$/, (state, { match }) => {
            const { list, me } = listContext(state, match[1]);
            const receipt = (list.receipts || []).find((r) => r.id === match[2]) || h.fail(404, 'Receipt not found.');
            if (receipt.uploadedBy?.id !== me.id && !isHead(me)) {
                h.fail(403, 'You can only remove receipts you attached');
            }
            list.receipts = list.receipts.filter((r) => r.id !== receipt.id);
            return { data: toListDto(list, true), persist: true };
        }],
    ];
};

// Seed lists for demoFixtures. Deterministic ids; `at(dayOffset, hour)` dates them
// relative to the seed's `now`.
export const createDemoGroceryLists = (at, { oakStreet, cedarHouse }) => {
    const oak = (key) => memberSnapshot(oakStreet.members.find((m) => m.id === `mem-oak-${key}`));
    const maya = oak('maya');
    const jordan = oak('jordan');
    const sam = oak('sam');
    const cedarMaya = memberSnapshot(cedarHouse.members.find((m) => m.id === 'mem-cedar-maya'));

    const item = (id, name, addedBy, dayOffset, extra = {}) => ({
        id,
        name,
        quantity: null,
        category: null,
        notes: null,
        purchased: false,
        addedBy,
        purchasedBy: null,
        estimatedPrice: null,
        actualPrice: null,
        purchasedAt: null,
        createdAt: at(dayOffset, 10),
        ...extra,
    });
    const bought = (by, price, dayOffset) => ({
        purchased: true,
        purchasedBy: by,
        actualPrice: price,
        purchasedAt: at(dayOffset, 18),
    });

    return [
        {
            id: 'grocery-oak-weekly',
            roomId: oakStreet.id,
            name: 'Weekly groceries',
            status: 'ACTIVE',
            createdAt: at(-2, 9),
            completedAt: null,
            createdBy: maya,
            items: [
                item('grocery-item-oat-milk', 'Oat milk', maya, -2, { quantity: '2 cartons', estimatedPrice: 4.99 }),
                item('grocery-item-eggs', 'Eggs', jordan, -2, { quantity: '1 dozen', estimatedPrice: 3.49, ...bought(jordan, 3.79, -1) }),
                item('grocery-item-coffee', 'Coffee beans', sam, -1, { estimatedPrice: 12.0 }),
                item('grocery-item-spinach', 'Spinach', maya, -1, { estimatedPrice: 2.5, ...bought(sam, 2.99, -1) }),
                item('grocery-item-dish-soap', 'Dish soap', jordan, -1, { category: 'Household', estimatedPrice: 3.25 }),
            ],
            receipts: [],
        },
        {
            id: 'grocery-oak-costco',
            roomId: oakStreet.id,
            name: 'Costco run',
            status: 'COMPLETED',
            createdAt: at(-11, 9),
            completedAt: at(-9, 16),
            createdBy: jordan,
            items: [
                item('grocery-item-paper-towels', 'Paper towels', jordan, -11, { estimatedPrice: 18.99, ...bought(jordan, 18.99, -9) }),
                item('grocery-item-olive-oil', 'Olive oil', maya, -11, { estimatedPrice: 14.49, ...bought(jordan, 14.49, -9) }),
                item('grocery-item-rice', 'Rice 20 lb', sam, -10, { estimatedPrice: 16.99, ...bought(jordan, 16.99, -9) }),
            ],
            receipts: [
                {
                    id: 'receipt-costco',
                    fileName: 'costco-receipt.jpg',
                    fileSize: 248000,
                    contentType: 'image/jpeg',
                    total: 50.47,
                    uploadedAt: at(-9, 17),
                    uploadedBy: jordan,
                },
            ],
        },
        {
            id: 'grocery-cedar-weekend',
            roomId: cedarHouse.id,
            name: 'Weekend supplies',
            status: 'ACTIVE',
            createdAt: at(-3, 11),
            completedAt: null,
            createdBy: cedarMaya,
            items: [
                item('grocery-item-charcoal', 'Charcoal', cedarMaya, -3, { estimatedPrice: 9.99 }),
                // A former roommate added this one; their member reference was cleared.
                item('grocery-item-lemonade', 'Lemonade', null, -3),
            ],
            receipts: [],
        },
    ];
};
