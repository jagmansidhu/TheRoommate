// Seed data for Demo Mode: Maya Patel's Oak Street and Cedar House workspace.
// Shapes follow the backend DTOs so the existing pages render it unchanged.
// Dates are relative to `now`, so the dashboard and calendar are never empty.
// Grocery lists come from demoGroceries' createDemoGroceryLists, stored as `groceryLists`.
import { createDemoGroceryLists } from './demoGroceries';

export const DEMO_USER_EMAIL = 'maya@oakstreet.demo';

const pad = (n) => String(n).padStart(2, '0');

// Local wall-clock ISO string without a zone suffix, so `new Date(value)`
// lands on the intended local day instead of shifting across UTC midnight.
export const localIso = (baseDate, dayOffset = 0, hour = 12, minute = 0) => {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + dayOffset, hour, minute, 0);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
};

// A day of `now`'s month, clamped into [1, maxDay].
const dayInMonth = (now, day, maxDay) => {
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const cap = Math.min(maxDay ?? lastDay, lastDay);
    return Math.max(1, Math.min(day, cap));
};

const monthDate = (now, day, hour, minute = 0, maxDay) => {
    const d = new Date(now.getFullYear(), now.getMonth(), dayInMonth(now, day, maxDay), hour, minute, 0);
    return localIso(d, 0, hour, minute);
};

const member = (id, name, email, role) => ({ id, userId: email, email, name, role });

export const createInitialDemoState = (now = new Date()) => {
    const user = {
        id: 1,
        authId: 'demo-maya',
        firstName: 'Maya',
        lastName: 'Patel',
        email: DEMO_USER_EMAIL,
        phone: '555-014-2890',
    };

    const oakStreet = {
        id: 'room-oak-street',
        name: 'Oak Street',
        address: '412 Oak St, Apt 3',
        description: 'Three of us. Chores rotate weekly. Internet and power split equal.',
        roomCode: 'OAK-3F19',
        headRoommateId: DEMO_USER_EMAIL,
        members: [
            member('mem-oak-maya', 'Maya Patel', DEMO_USER_EMAIL, 'HEAD_ROOMMATE'),
            member('mem-oak-jordan', 'Jordan Lee', 'jordan@oakstreet.demo', 'ASSISTANT'),
            member('mem-oak-sam', 'Sam Kim', 'sam@oakstreet.demo', 'ROOMMATE'),
        ],
    };

    const cedarHouse = {
        id: 'room-cedar-house',
        name: 'Cedar House',
        address: '88 Cedar Ave',
        description: 'Weekend place. Guest nights go on the calendar.',
        roomCode: 'CED-8A22',
        headRoommateId: 'host@cedarhouse.demo',
        members: [
            member('mem-cedar-maya', 'Maya Patel', DEMO_USER_EMAIL, 'ROOMMATE'),
        ],
    };

    const mapleLoft = {
        id: 'room-maple-loft',
        name: 'Maple Loft',
        address: '215 Maple St, Unit 2',
        description: 'Quiet study apartment near transit.',
        roomCode: 'MAP-4B71',
        headRoommateId: 'alex@mapleloft.demo',
        members: [
            member('mem-maple-alex', 'Alex Rivera', 'alex@mapleloft.demo', 'HEAD_ROOMMATE'),
            member('mem-maple-priya', 'Priya Nair', 'priya@mapleloft.demo', 'ROOMMATE'),
        ],
    };

    const chore = (id, choreName, dayOffset, hour, unit, assignee, isCompleted) => ({
        id,
        choreName,
        roomId: oakStreet.id,
        roomName: oakStreet.name,
        assignedToMemberName: assignee,
        dueAt: localIso(now, dayOffset, hour),
        frequency: 1,
        frequencyUnit: unit,
        choreFrequencyUnitEnum: unit,
        isCompleted,
    });

    const chores = [
        chore('chore-vacuum', 'Vacuum living room', 0, 20, 'WEEKLY', DEMO_USER_EMAIL, false),
        chore('chore-trash', 'Take out trash', 2, 19, 'WEEKLY', DEMO_USER_EMAIL, false),
        chore('chore-dishes', 'Do the dishes', 4, 21, 'WEEKLY', DEMO_USER_EMAIL, true),
        chore('chore-bathroom', 'Bathroom clean', 7, 18, 'BIWEEKLY', 'sam@oakstreet.demo', false),
        chore('chore-counters', 'Wipe kitchen counters', -1, 20, 'WEEKLY', DEMO_USER_EMAIL, true),
        chore('chore-recycling', 'Take out recycling', -2, 19, 'WEEKLY', DEMO_USER_EMAIL, true),
    ];

    // One row per member per bill, grouped by `groupId` (an equal split).
    const utilities = [];
    const bill = (key, utilityName, total, dayOffset, mayaCompleted) => {
        const share = Math.round((total / oakStreet.members.length) * 100) / 100;
        oakStreet.members.forEach((m) => {
            const isMaya = m.email === DEMO_USER_EMAIL;
            const completed = isMaya ? mayaCompleted : false;
            const dueAt = localIso(now, dayOffset, 12);
            utilities.push({
                id: `util-${key}-${m.id.replace('mem-oak-', '')}`,
                groupId: `util-group-${key}`,
                utilityName,
                description: `${utilityName} for ${oakStreet.name}`,
                utilityPrice: share,
                utilDistributionEnum: 'EQUALSPLIT',
                roomId: oakStreet.id,
                roomName: oakStreet.name,
                roomMemberId: m.id,
                choreFrequencyUnitEnum: 'MONTHLY',
                dueAt,
                dueDate: dueAt,
                isCompleted: completed,
                completed,
            });
        });
    };
    // Maya's shares match the landing-page preview: $28.00 + $41.50 + $18.00 = $87.50.
    bill('internet', 'Internet', 84.0, 11, false);
    bill('electric', 'Electric', 124.5, 13, false);
    bill('water', 'Water', 54.0, 5, true);

    const eventUser = { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email };
    const roomRef = (r) => ({ id: r.id, name: r.name, address: r.address });
    const meetingDay = dayInMonth(now, now.getDate() + 3);
    const guestDay = dayInMonth(now, now.getDate() + 9);
    const events = [
        {
            id: 'event-house-meeting',
            title: 'House meeting',
            description: 'Monthly check-in: chores rotation and bills.',
            startTime: monthDate(now, meetingDay, 19),
            endTime: monthDate(now, meetingDay, 20),
            rooms: roomRef(oakStreet),
            user: eventUser,
        },
        {
            id: 'event-guest-weekend',
            title: 'Guest weekend',
            description: 'Friends staying over at Cedar House.',
            startTime: monthDate(now, guestDay, 17),
            endTime: monthDate(now, guestDay, 21),
            rooms: roomRef(cedarHouse),
            user: eventUser,
        },
    ];

    // Budget entries stay inside the current month and never in the future.
    const today = now.getDate();
    const entry = (id, day, description, status, category, amount) => {
        const paymentDate = monthDate(now, day, 12, 0, today);
        return { id, amount, category, description, status, s3Url: null, paymentDate, submittedAt: paymentDate };
    };
    const budget = {
        monthlyBudget: 1200,
        entries: [
            entry('budget-tj', 2, "Trader Joe's run", "Trader Joe's", 'Groceries', 54.8),
            entry('budget-produce', 6, 'Weekly produce & pantry', 'Whole Foods', 'Groceries', 159.4),
            entry('budget-internet', 1, 'Internet share', 'Oak Street', 'Rent & Utilities', 28.0),
            entry('budget-electric', 3, 'Electric & water share', 'Oak Street', 'Rent & Utilities', 59.5),
            entry('budget-noodles', 4, 'Noodles with Jordan', 'Pho Hoa', 'Food & Dining', 18.4),
            entry('budget-coffee', 5, 'Coffee & pastries', 'Blue Bottle', 'Food & Dining', 43.7),
        ],
    };

    return {
        // Local day the seed was dated against; the store re-seeds once this is in the past.
        seededAt: localIso(now, 0, 0, 0),
        user,
        rooms: [oakStreet, cedarHouse],
        availableRooms: [mapleLoft],
        chores,
        utilities,
        events,
        budget,
        groceryLists: createDemoGroceryLists((dayOffset, hour) => localIso(now, dayOffset, hour), { oakStreet, cedarHouse }),
    };
};
