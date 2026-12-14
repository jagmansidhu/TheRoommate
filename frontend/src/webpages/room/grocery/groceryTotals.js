// Pure helpers for the room grocery list. Money is summed in cents to avoid float drift.

export const FORMER_ROOMMATE = 'Former roommate';
export const PRICE_ERROR = 'Enter a price like 4.99';

const MAX_PRICE = 100000;

const toCents = (n) => Math.round((Number(n) || 0) * 100);

// The backend serializes Lombok's `boolean isPurchased` as `purchased`.
export const isPurchased = (item) => Boolean(item?.purchased ?? item?.isPurchased);

export const parsePriceInput = (str) => {
    const raw = String(str ?? '').trim().replace(/^\$\s*/, '');
    if (raw === '') return { value: null, error: null };
    if (!/^\d+(\.\d*)?$|^\.\d+$/.test(raw)) return { value: null, error: PRICE_ERROR };
    const n = Number(raw);
    if (!Number.isFinite(n) || n > MAX_PRICE) return { value: null, error: PRICE_ERROR };
    return { value: Math.round(n * 100) / 100, error: null };
};

export const formatMoney = (n) => {
    if (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) return '—';
    return `$${(toCents(n) / 100).toFixed(2)}`;
};

export const estimatedRemaining = (items = []) =>
    items.filter((item) => !isPurchased(item)).reduce((sum, item) => sum + toCents(item.estimatedPrice), 0) / 100;

// What each requester's bought items cost: the read-only preview of the future
// one-time bill charged to whoever added the item.
export const costByRequester = (items = []) => {
    const groups = new Map();
    items.filter(isPurchased).forEach((item) => {
        const memberId = item.addedBy?.id ?? null;
        const group = groups.get(memberId) || { memberId, name: item.addedBy?.name || FORMER_ROOMMATE, cents: 0 };
        group.cents += toCents(item.actualPrice);
        groups.set(memberId, group);
    });
    return [...groups.values()]
        .map(({ memberId, name, cents }) => ({ memberId, name, total: cents / 100 }))
        .sort((a, b) => b.total - a.total);
};
