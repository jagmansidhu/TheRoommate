import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import apiClient from '../../../apiClient';
import { ROLES } from '../../../constants/roles';
import {
    costByRequester,
    estimatedRemaining,
    formatMoney,
    FORMER_ROOMMATE,
    isPurchased,
    parsePriceInput,
} from './groceryTotals';
import '../../../styling/Groceries.css';

const STATUS_LABEL = { ACTIVE: 'Active', COMPLETED: 'Completed', ARCHIVED: 'Archived' };
const EMPTY_ITEM = { name: '', quantity: '', estimatedPrice: '' };

const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;
const memberName = (member) => member?.name || FORMER_ROOMMATE;
const priceText = (n) => (n === null || n === undefined ? '' : Number(n).toFixed(2));

const GroceryListSection = ({ room, currentUserEmail }) => {
    const roomId = room.id;
    const ids = useId();
    const fileInputRef = useRef(null);

    const [lists, setLists] = useState([]);
    const [list, setList] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [newListName, setNewListName] = useState('');
    const [itemForm, setItemForm] = useState(EMPTY_ITEM);
    const [buying, setBuying] = useState(null);
    const [receiptFile, setReceiptFile] = useState(null);
    const [receiptTotal, setReceiptTotal] = useState('');
    const [confirmDelete, setConfirmDelete] = useState(false);

    const me = room.members?.find((m) => m.userId === currentUserEmail || m.email === currentUserEmail);
    const isHead = me?.role === ROLES.HEAD_ROOMMATE;

    const loadList = useCallback(async (listId) => {
        if (!listId) {
            setList(null);
            return;
        }
        const { data } = await apiClient.get(`/api/groceries/${listId}`);
        setList(data);
    }, []);

    // Re-reads the room's lists and selects `preferredId`, else the first active list.
    const loadLists = useCallback(async (preferredId) => {
        const { data } = await apiClient.get(`/api/rooms/${roomId}/groceries`);
        const all = Array.isArray(data) ? data : [];
        setLists(all);
        const next = all.find((l) => l.id === preferredId) || all.find((l) => l.status === 'ACTIVE') || all[0];
        await loadList(next?.id);
    }, [roomId, loadList]);

    useEffect(() => {
        setLoading(true);
        loadLists()
            .catch((err) => setError(errorMessage(err, 'Could not load grocery lists.')))
            .finally(() => setLoading(false));
    }, [loadLists]);

    const run = async (action, fallback) => {
        setBusy(true);
        setError('');
        try {
            await action();
        } catch (err) {
            setError(errorMessage(err, fallback));
        } finally {
            setBusy(false);
        }
    };

    const resetListUi = () => {
        setBuying(null);
        setConfirmDelete(false);
    };

    const selectList = (listId) => {
        resetListUi();
        run(() => loadList(listId), 'Could not open that list.');
    };

    const createList = (e) => {
        e.preventDefault();
        const name = newListName.trim();
        if (!name) {
            setError('Enter a name for the new list.');
            return;
        }
        run(async () => {
            const { data } = await apiClient.post(`/api/rooms/${roomId}/groceries`, { name });
            setNewListName('');
            resetListUi();
            await loadLists(data.id);
        }, 'Could not create the list.');
    };

    const addItem = (e) => {
        e.preventDefault();
        const name = itemForm.name.trim();
        if (!name) {
            setError('Enter an item name.');
            return;
        }
        const price = parsePriceInput(itemForm.estimatedPrice);
        if (price.error) {
            setError(price.error);
            return;
        }
        run(async () => {
            await apiClient.post(`/api/groceries/${list.id}/items`, {
                name,
                quantity: itemForm.quantity.trim() || null,
                estimatedPrice: price.value,
            });
            setItemForm(EMPTY_ITEM);
            await loadList(list.id);
        }, 'Could not add the item.');
    };

    const confirmBought = (item) => {
        const price = parsePriceInput(buying?.price);
        if (price.error) {
            setError(price.error);
            return;
        }
        run(async () => {
            const body = price.value === null ? {} : { actualPrice: price.value };
            await apiClient.put(`/api/groceries/items/${item.id}/purchase`, body);
            setBuying(null);
            await loadList(list.id);
        }, 'Could not mark the item bought.');
    };

    const itemAction = (request, fallback) => run(async () => {
        await request();
        await loadList(list.id);
    }, fallback);

    const attachReceipt = (e) => {
        e.preventDefault();
        if (!receiptFile) {
            setError('Choose a receipt to attach.');
            return;
        }
        const total = parsePriceInput(receiptTotal);
        if (total.error) {
            setError(total.error);
            return;
        }
        run(async () => {
            const form = new FormData();
            form.append('files', receiptFile);
            if (total.value !== null) form.append('total', String(total.value));
            const { data } = await apiClient.post(`/api/groceries/${list.id}/receipts`, form);
            setList(data);
            setReceiptFile(null);
            setReceiptTotal('');
            if (fileInputRef.current) fileInputRef.current.value = '';
        }, 'Could not attach the receipt.');
    };

    const removeReceipt = (receipt) => run(async () => {
        const { data } = await apiClient.delete(`/api/groceries/${list.id}/receipts/${receipt.id}`);
        setList(data);
    }, 'Could not remove the receipt.');

    const changeStatus = (action) => run(async () => {
        await apiClient.post(`/api/groceries/${list.id}/${action}`);
        resetListUi();
        await loadLists(list.id);
    }, 'Could not update the list.');

    const deleteList = () => {
        if (!confirmDelete) {
            setConfirmDelete(true);
            return;
        }
        run(async () => {
            await apiClient.delete(`/api/groceries/${list.id}`);
            resetListUi();
            await loadLists();
        }, 'Could not delete the list.');
    };

    const items = list?.items || [];
    const toBuy = items.filter((item) => !isPurchased(item));
    const bought = items.filter(isPurchased);
    const requesters = costByRequester(items);
    const isActive = list?.status === 'ACTIVE';
    const isArchived = list?.status === 'ARCHIVED';
    const canRemove = (ref) => isHead || (Boolean(me) && ref?.id === me.id);

    const renderRemove = (item) => canRemove(item.addedBy) && (
        <button
            type="button"
            className="btn btn-ghost btn-sm gr-remove"
            aria-label={`Remove ${item.name}`}
            onClick={() => itemAction(() => apiClient.delete(`/api/groceries/items/${item.id}`), 'Could not remove the item.')}
            disabled={busy}
        >
            Remove
        </button>
    );

    const renderToBuy = (item) => {
        const isConfirming = buying?.itemId === item.id;
        const priceId = `${ids}-paid-${item.id}`;
        return (
            <li key={item.id} className="gr-item">
                <div className="gr-item-main">
                    <span className="gr-item-name">{item.name}</span>
                    {item.quantity && <span className="gr-item-qty">{item.quantity}</span>}
                    <span className="gr-item-meta">Added by {memberName(item.addedBy)}</span>
                </div>
                <span className="gr-item-price" title="Estimated price">
                    {item.estimatedPrice === null || item.estimatedPrice === undefined ? 'No estimate' : `est. ${formatMoney(item.estimatedPrice)}`}
                </span>
                {isConfirming ? (
                    <div className="gr-confirm">
                        <label className="gr-visually-hidden" htmlFor={priceId}>Price paid for {item.name}</label>
                        <input
                            id={priceId}
                            className="form-input gr-price-input"
                            aria-label={`Price paid for ${item.name}`}
                            inputMode="decimal"
                            placeholder="0.00"
                            value={buying.price}
                            onChange={(e) => setBuying({ itemId: item.id, price: e.target.value })}
                        />
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => confirmBought(item)} disabled={busy}>
                            Confirm
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBuying(null)} disabled={busy}>
                            Cancel
                        </button>
                    </div>
                ) : (
                    <div className="gr-item-actions">
                        <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            aria-label={`Mark bought: ${item.name}`}
                            onClick={() => {
                                setError('');
                                setBuying({ itemId: item.id, price: priceText(item.estimatedPrice) });
                            }}
                            disabled={busy}
                        >
                            Bought
                        </button>
                        {renderRemove(item)}
                    </div>
                )}
            </li>
        );
    };

    const renderBought = (item) => (
        <li key={item.id} className="gr-item gr-item-bought">
            <div className="gr-item-main">
                <span className="gr-item-name">{item.name}</span>
                {item.quantity && <span className="gr-item-qty">{item.quantity}</span>}
                <span className="gr-item-meta">
                    Added by {memberName(item.addedBy)} · Bought by {memberName(item.purchasedBy)}
                </span>
            </div>
            <span className="gr-item-price" title="Price paid">
                {item.actualPrice === null || item.actualPrice === undefined ? 'No price' : formatMoney(item.actualPrice)}
            </span>
            <div className="gr-item-actions">
                <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`Mark not bought: ${item.name}`}
                    onClick={() => itemAction(() => apiClient.delete(`/api/groceries/items/${item.id}/purchase`), 'Could not undo the purchase.')}
                    disabled={busy}
                >
                    Undo
                </button>
                {renderRemove(item)}
            </div>
        </li>
    );

    return (
        <section className="rd-card gr-section" aria-labelledby={`${ids}-title`}>
            <div className="gr-header">
                <h2 id={`${ids}-title`} className="rd-card-title">Grocery List</h2>
                {lists.length > 0 && list && (
                    <div className="gr-picker">
                        <label className="gr-visually-hidden" htmlFor={`${ids}-list`}>Grocery list</label>
                        <select
                            id={`${ids}-list`}
                            className="form-input"
                            aria-label="Grocery list"
                            value={list.id}
                            onChange={(e) => selectList(e.target.value)}
                            disabled={busy}
                        >
                            {lists.map((l) => (
                                <option key={l.id} value={l.id}>{l.name} · {STATUS_LABEL[l.status] || l.status}</option>
                            ))}
                        </select>
                    </div>
                )}
            </div>

            {error && <p className="gr-error" role="alert">{error}</p>}

            <form className="gr-inline-form" onSubmit={createList}>
                <label className="gr-visually-hidden" htmlFor={`${ids}-new-list`}>New list name</label>
                <input
                    id={`${ids}-new-list`}
                    className="form-input"
                    aria-label="New list name"
                    placeholder="New list, e.g. Weekly groceries"
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    maxLength={100}
                />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>Create List</button>
            </form>

            {loading && <p className="rd-empty-text">Loading grocery lists…</p>}
            {!loading && lists.length === 0 && (
                <p className="rd-empty-text">No grocery lists yet. Start one for the house.</p>
            )}

            {!loading && list && (
                <div className="gr-body">
                    {isActive && (
                        <form className="gr-add-form" onSubmit={addItem}>
                            <div className="gr-field gr-field-grow">
                                <label htmlFor={`${ids}-item-name`}>Item name</label>
                                <input
                                    id={`${ids}-item-name`}
                                    className="form-input"
                                    aria-label="Item name"
                                    required
                                    maxLength={100}
                                    value={itemForm.name}
                                    onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                                />
                            </div>
                            <div className="gr-field">
                                <label htmlFor={`${ids}-item-qty`}>Quantity</label>
                                <input
                                    id={`${ids}-item-qty`}
                                    className="form-input"
                                    aria-label="Quantity"
                                    placeholder="2 cartons"
                                    maxLength={50}
                                    value={itemForm.quantity}
                                    onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })}
                                />
                            </div>
                            <div className="gr-field">
                                <label htmlFor={`${ids}-item-price`}>Estimated price</label>
                                <input
                                    id={`${ids}-item-price`}
                                    className="form-input"
                                    aria-label="Estimated price"
                                    inputMode="decimal"
                                    placeholder="4.99"
                                    value={itemForm.estimatedPrice}
                                    onChange={(e) => setItemForm({ ...itemForm, estimatedPrice: e.target.value })}
                                />
                            </div>
                            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Add Item</button>
                        </form>
                    )}

                    <div className="gr-groups">
                        <div className="gr-group">
                            <h3 className="gr-group-title">To buy</h3>
                            {toBuy.length === 0
                                ? <p className="gr-muted">Nothing left to buy.</p>
                                : <ul className="gr-items">{toBuy.map(renderToBuy)}</ul>}
                        </div>
                        <div className="gr-group">
                            <h3 className="gr-group-title">Bought</h3>
                            {bought.length === 0
                                ? <p className="gr-muted">Nothing bought yet.</p>
                                : <ul className="gr-items">{bought.map(renderBought)}</ul>}
                        </div>
                    </div>

                    <div className="gr-summary">
                        <dl className="gr-totals">
                            <div className="gr-total">
                                <dt>Spent</dt>
                                <dd>{formatMoney(list.totalSpent ?? 0)}</dd>
                            </div>
                            <div className="gr-total">
                                <dt>Estimated remaining</dt>
                                <dd>{formatMoney(estimatedRemaining(items))}</dd>
                            </div>
                        </dl>
                        <div className="gr-requesters">
                            <h3 className="gr-group-title">Cost by requester</h3>
                            {requesters.length === 0 ? (
                                <p className="gr-muted">Nothing bought yet.</p>
                            ) : (
                                <ul className="gr-requester-list">
                                    {requesters.map((r) => (
                                        <li key={r.memberId ?? 'former'}>
                                            <span>{r.name}</span>
                                            <span>{formatMoney(r.total)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>

                    <div className="gr-receipts">
                        <h3 className="gr-group-title">Receipts</h3>
                        {(list.receipts || []).length === 0 ? (
                            <p className="gr-muted">No receipts attached.</p>
                        ) : (
                            <ul className="gr-receipt-list">
                                {list.receipts.map((r) => (
                                    <li key={r.id} className="gr-receipt">
                                        <span className="gr-item-name">{r.fileName}</span>
                                        <span className="gr-item-price">{r.total === null || r.total === undefined ? 'No total' : formatMoney(r.total)}</span>
                                        <span className="gr-item-meta">Attached by {memberName(r.uploadedBy)}</span>
                                        {canRemove(r.uploadedBy) && (
                                            <button
                                                type="button"
                                                className="btn btn-ghost btn-sm gr-remove"
                                                aria-label={`Remove receipt ${r.fileName}`}
                                                onClick={() => removeReceipt(r)}
                                                disabled={busy}
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                        {!isArchived && (
                            <form className="gr-add-form" onSubmit={attachReceipt}>
                                <div className="gr-field gr-field-grow">
                                    <label htmlFor={`${ids}-receipt-file`}>Receipt file</label>
                                    <input
                                        id={`${ids}-receipt-file`}
                                        ref={fileInputRef}
                                        type="file"
                                        className="gr-file-input"
                                        aria-label="Receipt file"
                                        accept="image/*,application/pdf"
                                        onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                                    />
                                </div>
                                <div className="gr-field">
                                    <label htmlFor={`${ids}-receipt-total`}>Receipt total</label>
                                    <input
                                        id={`${ids}-receipt-total`}
                                        className="form-input"
                                        aria-label="Receipt total"
                                        inputMode="decimal"
                                        placeholder="Optional"
                                        value={receiptTotal}
                                        onChange={(e) => setReceiptTotal(e.target.value)}
                                    />
                                </div>
                                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>Attach Receipt</button>
                            </form>
                        )}
                        <p className="gr-muted gr-note">Demo Mode keeps each receipt's name, size and total, not the file itself.</p>
                    </div>

                    <div className="gr-list-actions">
                        {isActive && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => changeStatus('complete')} disabled={busy}>
                                Mark Shopping Done
                            </button>
                        )}
                        {isHead && !isArchived && (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => changeStatus('archive')} disabled={busy}>
                                Archive List
                            </button>
                        )}
                        {canRemove(list.createdBy) && (
                            <>
                                <button type="button" className="btn btn-danger btn-sm" onClick={deleteList} disabled={busy}>
                                    {confirmDelete ? 'Confirm Delete' : 'Delete List'}
                                </button>
                                {confirmDelete && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                                        Keep List
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
};

export default GroceryListSection;
