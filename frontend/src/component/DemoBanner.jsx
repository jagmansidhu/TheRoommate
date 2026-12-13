import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData, useAuth } from '../App';

const RESET_CONFIRM_MS = 2000;

// Slim bar shown on every signed-in page while the app runs in Demo Mode.
const DemoBanner = () => {
    const { logout } = useAuth();
    const { resetDemo } = useAppData();
    const navigate = useNavigate();
    const [justReset, setJustReset] = useState(false);
    const timerRef = useRef(null);

    useEffect(() => () => clearTimeout(timerRef.current), []);

    const handleReset = () => {
        resetDemo();
        setJustReset(true);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setJustReset(false), RESET_CONFIRM_MS);
    };

    const handleExit = () => {
        logout();
        navigate('/');
    };

    return (
        <div className="demo-banner" role="region" aria-label="Demo Mode">
            <div className="demo-banner-inner">
                <span className="demo-banner-badge">Demo Mode</span>
                <p className="demo-banner-text">
                    Exploring Maya's Oak Street demo · Changes save locally in your browser
                </p>
                <div className="demo-banner-actions">
                    <button type="button" className="demo-banner-btn" onClick={handleReset}>
                        {justReset ? 'Reset!' : 'Reset Demo Data'}
                    </button>
                    <button type="button" className="demo-banner-btn demo-banner-btn--exit" onClick={handleExit}>
                        Exit Demo
                    </button>
                </div>
            </div>
        </div>
    );
};

export default DemoBanner;
