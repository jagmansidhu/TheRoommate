import apiClient from '../../apiClient';
import React, { useState } from 'react';


const JoinRoomModal = ({ show, onClose, onRoomJoined }) => {
    const [joinRoomCode, setJoinRoomCode] = useState('');
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {

            await apiClient.post(`/api/rooms/${joinRoomCode}/join`, {}, {
                withCredentials: true
            });

            onRoomJoined();
            setJoinRoomCode('');
            onClose();
        } catch (err) {
            console.error('Error joining room:', err);
            const data = err.response?.data;
            const message = typeof data === 'string' ? data : data?.message;
            setError(message || 'Failed to join room. Please check the room code.');
        } finally {
            setLoading(false);
        }
    };

    if (!show) return null;

    return (
        <div className="modal-overlay">
            <div className="modal">
                <div className="modal-header">
                    <h2>Join Room</h2>
                    <button className="modal-close" onClick={onClose}>
                        ×
                    </button>
                </div>
                {error && <div className="alert alert-error">{error}</div>}
                <form onSubmit={handleSubmit} className="form-container">
                    <div className="form-group">
                        <label htmlFor="roomCode">Room Code</label>
                        <input
                            type="text"
                            id="roomCode"
                            value={joinRoomCode}
                            onChange={(e) => setJoinRoomCode(e.target.value)}
                            placeholder="Enter room code"
                            required
                        />
                        <br/>
                        <small>Try demo code MAP-4B71 or ask the head roommate for the room code</small>
                    </div>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
                            Cancel
                        </button>
                        <button type="submit" className="btn btn-primary" disabled={loading}>
                            {loading ? 'Joining...' : 'Join Room'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default JoinRoomModal;