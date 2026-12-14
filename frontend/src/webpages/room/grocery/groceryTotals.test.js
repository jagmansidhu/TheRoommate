import {
    costByRequester,
    estimatedRemaining,
    formatMoney,
    FORMER_ROOMMATE,
    isPurchased,
    parsePriceInput,
    PRICE_ERROR,
} from './groceryTotals';

const maya = { id: 'm1', name: 'Maya Patel' };
const sam = { id: 'm2', name: 'Sam Kim' };

describe('isPurchased', () => {
    it('reads `purchased` and falls back to `isPurchased`', () => {
        expect(isPurchased({ purchased: true })).toBe(true);
        expect(isPurchased({ purchased: false, isPurchased: true })).toBe(false);
        expect(isPurchased({ isPurchased: true })).toBe(true);
        expect(isPurchased({})).toBe(false);
        expect(isPurchased(null)).toBe(false);
    });
});

describe('parsePriceInput', () => {
    it.each([
        ['', null],
        ['   ', null],
        ['$', null],
        [null, null],
        [undefined, null],
        ['4.99', 4.99],
        ['$4.99', 4.99],
        ['$ 12', 12],
        ['0', 0],
        ['.5', 0.5],
        ['12.345', 12.35],
    ])('accepts %p as %p', (input, value) => {
        expect(parsePriceInput(input)).toEqual({ value, error: null });
    });

    it.each(['-1', 'abc', '4.99.1', '1e3', '100001'])('rejects %p', (input) => {
        expect(parsePriceInput(input)).toEqual({ value: null, error: PRICE_ERROR });
    });
});

describe('formatMoney', () => {
    it('formats dollars and shows a dash for missing values', () => {
        expect(formatMoney(0)).toBe('$0.00');
        expect(formatMoney(6.78)).toBe('$6.78');
        expect(formatMoney(12)).toBe('$12.00');
        expect(formatMoney(null)).toBe('—');
        expect(formatMoney(undefined)).toBe('—');
        expect(formatMoney('abc')).toBe('—');
    });
});

describe('estimatedRemaining', () => {
    it('sums estimates of items not bought, treating missing estimates as 0', () => {
        const items = [
            { estimatedPrice: 4.99, purchased: false },
            { estimatedPrice: 0.1, purchased: false },
            { estimatedPrice: 0.2, isPurchased: false },
            { estimatedPrice: null, purchased: false },
            { purchased: false },
            { estimatedPrice: 3.49, purchased: true },
        ];
        expect(estimatedRemaining(items)).toBe(5.29);
        expect(estimatedRemaining([])).toBe(0);
        expect(estimatedRemaining()).toBe(0);
    });
});

describe('costByRequester', () => {
    it('groups bought items by adder, with a null adder as a former roommate', () => {
        const items = [
            { addedBy: maya, purchased: true, actualPrice: 2.99 },
            { addedBy: maya, purchased: true, actualPrice: 0.1 },
            { addedBy: maya, purchased: false, actualPrice: null, estimatedPrice: 99 },
            { addedBy: sam, purchased: true, actualPrice: 16.99 },
            { addedBy: null, purchased: true, actualPrice: 1 },
            { addedBy: null, isPurchased: true, actualPrice: null },
        ];
        expect(costByRequester(items)).toEqual([
            { memberId: 'm2', name: 'Sam Kim', total: 16.99 },
            { memberId: 'm1', name: 'Maya Patel', total: 3.09 },
            { memberId: null, name: FORMER_ROOMMATE, total: 1 },
        ]);
        expect(costByRequester([])).toEqual([]);
    });
});
