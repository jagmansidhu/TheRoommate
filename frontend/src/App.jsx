import apiClient from './apiClient';
import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {BrowserRouter as Router, Link, Route, Routes, useLocation, useNavigate} from 'react-router-dom';
import Login from './webpages/auth/Login';
import Register from './webpages/auth/Register';
import Dashboard from './webpages/Dashboard';
import Profile from './webpages/Profile';
import Home from './webpages/Home';
import Personal from "./webpages/profileRedirect/Personal";
import Budget from "./webpages/Budget";
import Rooms from "./webpages/room/Rooms";
import './styling/App.css';
import RoomDetailsPageWrapper from "./webpages/room/RoomDetailWrapper";
import Calendar from "./component/Calendar";
import PasswordReset from "./webpages/profileRedirect/PasswordReset";
import VerifyHandler from "./webpages/VerifyHandler";
import DemoBanner from "./component/DemoBanner";
import {exitDemoSession, initDemoSession, resetDemoData, startDemoSession} from "./demo/demoStore";

const ThemeContext = createContext();
const AuthContext = createContext();
const UserContext = createContext();
const AppDataContext = createContext();
const OnboardingContext = createContext();

export const useTheme = () => useContext(ThemeContext);
export const useAuth = () => useContext(AuthContext);
export const useUser = () => useContext(UserContext);
export const useAppData = () => useContext(AppDataContext);
export const useOnboarding = () => useContext(OnboardingContext);

const ThemeProvider = ({children}) => {
    const [isDarkMode, setIsDarkMode] = useState(() => {
        const saved = localStorage.getItem('darkMode');
        return saved ? JSON.parse(saved) : false;
    });

    useEffect(() => {
        localStorage.setItem('darkMode', JSON.stringify(isDarkMode));
        document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
    }, [isDarkMode]);

    return (
        <ThemeContext.Provider value={{isDarkMode, toggleTheme: () => setIsDarkMode(prev => !prev)}}>
            {children}
        </ThemeContext.Provider>
    );
};

// Demo Mode: the session lives in localStorage, so auth state is known synchronously.
// initDemoSession runs before the child providers read their caches: it clears leftovers
// from the old live app and re-seeds a demo dated on an earlier day.
const AuthProvider = ({children}) => {
    const [isAuthenticated, setIsAuthenticated] = useState(() => initDemoSession());
    const isLoading = false;

    const login = useCallback(() => {
        startDemoSession();
        setIsAuthenticated(true);
    }, []);

    const logout = useCallback(() => {
        exitDemoSession();
        setIsAuthenticated(false);
    }, []);

    return (
        <AuthContext.Provider value={{isAuthenticated, isLoading, login, logout}}>
            {children}
        </AuthContext.Provider>
    );
};

const UserProvider = ({children}) => {
    const {isAuthenticated, isLoading} = useAuth();
    const [user, setUser] = useState(() => {
        const cached = localStorage.getItem('appUser');
        return cached ? JSON.parse(cached) : null;
    });
    const [userLoading, setUserLoading] = useState(false);

    useEffect(() => {
        if (user !== null) {
            localStorage.setItem('appUser', JSON.stringify(user));
        } else {
            localStorage.removeItem('appUser');
        }
    }, [user]);

    const fetchUser = useCallback(async () => {
        setUserLoading(true);
        try {
            const res = await apiClient.get('/api/get-user');
            if (res.status === 200) {
                setUser(res.data);
            } else {
                setUser(null);
            }
        } catch (err) {
            console.error('Error fetching user profile:', err);
            setUser(null);
        } finally {
            setUserLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isAuthenticated && !isLoading) {
            if (!localStorage.getItem('appUser')) fetchUser();
        } else if (!isAuthenticated && !isLoading) {
            setUser(null);
        }
    }, [isAuthenticated, isLoading, fetchUser]);

    return (
        <UserContext.Provider value={{user, userLoading, refreshUser: fetchUser}}>
            {children}
        </UserContext.Provider>
    );
};

// ---------------------------------------------------------------------------
// Cache TTL — stale data older than this is silently re-fetched on next load.
// Prevents multi-user rooms from seeing stale chores/utilities after 60 seconds.
const CACHE_TTL_MS = 60_000;

const readCache = (key) => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const { data, cachedAt } = JSON.parse(raw);
        if (Date.now() - cachedAt > CACHE_TTL_MS) return null; // stale
        return data;
    } catch {
        return null;
    }
};

const writeCache = (key, data) => {
    try {
        localStorage.setItem(key, JSON.stringify({ data, cachedAt: Date.now() }));
    } catch {
        // localStorage can throw in private mode — fail silently
    }
};

const clearCache = (...keys) => keys.forEach(k => localStorage.removeItem(k));

// Patch one item (by id) inside a list field of every cached room entry.
const patchRoomEntries = (roomData, field, id, patch) => {
    let changed = false;
    const next = {};
    Object.entries(roomData).forEach(([roomId, entry]) => {
        const list = entry?.[field];
        if (Array.isArray(list) && list.some(item => item.id === id)) {
            changed = true;
            next[roomId] = { ...entry, [field]: list.map(item => item.id === id ? { ...item, ...patch } : item) };
        } else {
            next[roomId] = entry;
        }
    });
    return changed ? next : roomData;
};

// ---------------------------------------------------------------------------
// AppDataProvider
// Caches shared app data so pages don't re-fetch on every navigation.
// All caches have a 60-second TTL — stale data is re-fetched transparently.
//
const AppDataProvider = ({children}) => {
    const {isAuthenticated, isLoading} = useAuth();
    const {refreshUser} = useUser();
    const [demoVersion, setDemoVersion] = useState(0);

    const [rooms, setRooms] = useState(() => readCache('appRooms') ?? []);
    const [roomsLoading, setRoomsLoading] = useState(false);
    // False until the first rooms fetch settles, so pages never mistake "not loaded yet"
    // for "no rooms" (which would open onboarding right after launching the demo).
    const [roomsFetched, setRoomsFetched] = useState(() => !!readCache('appRooms')?.length);

    useEffect(() => {
        if (isAuthenticated) writeCache('appRooms', rooms);
    }, [rooms, isAuthenticated]);

    const fetchRooms = useCallback(async () => {
        setRoomsLoading(true);
        try {
            const res = await apiClient.get('/api/rooms');
            if (res.status === 200) setRooms(res.data);
        } catch (err) {
            console.error('AppData: failed to fetch rooms', err);
        } finally {
            setRoomsLoading(false);
            setRoomsFetched(true);
        }
    }, []);

    const appendRoom       = useCallback(r  => setRooms(prev => [...prev, r]), []);
    const removeRoom       = useCallback(id => setRooms(prev => prev.filter(r => r.id !== id)), []);
    const updateRoom       = useCallback(r  => setRooms(prev => prev.map(x => x.id === r.id ? r : x)), []);

    const [userChores, setUserChores] = useState(() => readCache('appChores') ?? []);
    const [userChoresLoading, setUserChoresLoading] = useState(false);

    useEffect(() => {
        if (isAuthenticated) writeCache('appChores', userChores);
    }, [userChores, isAuthenticated]);

    const fetchUserChores = useCallback(async () => {
        setUserChoresLoading(true);
        try {
            const res = await apiClient.get('/api/chores/user/me');
            if (res.status === 200) setUserChores(res.data);
        } catch (err) {
            console.error('AppData: failed to fetch user chores', err);
        } finally {
            setUserChoresLoading(false);
        }
    }, []);

    const appendUserChore = useCallback(c  => setUserChores(prev => [...prev, c]), []);
    const removeUserChore = useCallback(id => setUserChores(prev => prev.filter(c => c.id !== id)), []);
    const updateUserChore = useCallback((choreId, patch) => {
        setUserChores(prev => prev.map(chore => chore.id === choreId ? { ...chore, ...patch } : chore));
        // Keep any cached room view in step, so a dashboard toggle shows on the room page too.
        setRoomDataState(prev => patchRoomEntries(prev, 'chores', choreId, patch));
    }, []);

    // --- user utilities ---
    const [userUtilities, setUserUtilities] = useState(() => readCache('appUtilities') ?? []);
    const [userUtilitiesLoading, setUserUtilitiesLoading] = useState(false);

    useEffect(() => {
        if (isAuthenticated) writeCache('appUtilities', userUtilities);
    }, [userUtilities, isAuthenticated]);

    const normalizeUtility = useCallback((utility) => ({
        ...utility,
        isCompleted: utility?.isCompleted ?? utility?.completed ?? false,
    }), []);

    const fetchUserUtilities = useCallback(async () => {
        setUserUtilitiesLoading(true);
        try {
            const res = await apiClient.get('/api/utility/user/me');
            if (res.status === 200) setUserUtilities((res.data || []).map(normalizeUtility));
        } catch (err) {
            console.error('AppData: failed to fetch user utilities', err);
        } finally {
            setUserUtilitiesLoading(false);
        }
    }, [normalizeUtility]);

    const appendUserUtility = useCallback(u  => setUserUtilities(prev => [...prev, normalizeUtility(u)]), [normalizeUtility]);
    const removeUserUtility = useCallback(id => setUserUtilities(prev => prev.filter(u => u.id !== id)), []);
    const updateUserUtility = useCallback((utilityId, patch) => {
        setUserUtilities(prev => prev.map(utility => {
            if (utility.id !== utilityId) return utility;
            const merged = { ...utility, ...patch };
            if (Object.prototype.hasOwnProperty.call(patch, 'isCompleted')) {
                merged.completed = patch.isCompleted;
            }
            return merged;
        }));
        const roomPatch = Object.prototype.hasOwnProperty.call(patch, 'isCompleted')
            ? { ...patch, completed: patch.isCompleted }
            : patch;
        setRoomDataState(prev => patchRoomEntries(prev, 'userUtilities', utilityId, roomPatch));
    }, []);

    // --- per-room data cache (lazy) ---
    // Shape: { [roomId]: { chores, utilities, userUtilities, memberId, cachedAt } }
    const [roomData, setRoomDataState] = useState(() => readCache('appRoomData') ?? {});

    useEffect(() => {
        if (isAuthenticated) writeCache('appRoomData', roomData);
    }, [roomData, isAuthenticated]);

    // Read cached data for a room — returns null if not loaded or stale
    const getRoomData = useCallback((roomId) => {
        const entry = roomData[roomId];
        if (!entry) return null;
        if (Date.now() - (entry.cachedAt ?? 0) > CACHE_TTL_MS) return null; // stale
        return entry;
    }, [roomData]);

    // Write room data into cache after a fetch or mutation
    const setRoomData = useCallback((roomId, data) => {
        setRoomDataState(prev => ({ ...prev, [roomId]: { ...data, cachedAt: Date.now() } }));
    }, []);

    // Merge a partial patch into existing room cache (e.g. after a mutation)
    // Preserves the original cachedAt so TTL runs from the last full fetch.
    const patchRoomData = useCallback((roomId, patch) => {
        setRoomDataState(prev => ({
            ...prev,
            [roomId]: { ...(prev[roomId] || {}), ...patch },
        }));
    }, []);

    // Drop a room from cache (after leave/delete)
    const invalidateRoomData = useCallback((roomId) => {
        setRoomDataState(prev => {
            const next = { ...prev };
            delete next[roomId];
            return next;
        });
    }, []);

    // Fetch and cache all three room-scoped payloads in one Promise.all.
    // Safe to call on every mount — skips network if cache is still fresh.
    const loadRoomData = useCallback(async (roomId, memberId) => {
        const cached = roomData[roomId];
        if (cached && Date.now() - (cached.cachedAt ?? 0) < CACHE_TTL_MS) return; // still fresh
        try {
            const [choresRes, utilitiesRes, userUtilitiesRes] = await Promise.all([
                apiClient.get(`/api/chores/${roomId}`),
                apiClient.get(`/api/utility/${roomId}`),
                apiClient.get(`/api/utility/${memberId}/room/${roomId}`),
            ]);
            setRoomData(roomId, {
                memberId,
                chores: choresRes.data || [],
                utilities: (utilitiesRes.data || []),
                userUtilities: (userUtilitiesRes.data || []),
            });
        } catch (err) {
            console.error('AppData: failed to load room data for', roomId, err);
        }
    }, [roomData, setRoomData]);

    // Force-refresh a room (after create/delete mutations)
    const refreshRoomData = useCallback(async (roomId, memberId) => {
        const noCacheHeaders = { headers: { 'Cache-Control': 'no-cache' } };
        try {
            const [choresRes, utilitiesRes, userUtilitiesRes] = await Promise.all([
                apiClient.get(`/api/chores/${roomId}`, noCacheHeaders),
                apiClient.get(`/api/utility/${roomId}`, noCacheHeaders),
                apiClient.get(`/api/utility/${memberId}/room/${roomId}`, noCacheHeaders),
            ]);
            setRoomData(roomId, {
                memberId,
                chores: choresRes.data || [],
                utilities: (utilitiesRes.data || []),
                userUtilities: (userUtilitiesRes.data || []),
            });
        } catch (err) {
            console.error('AppData: failed to refresh room data for', roomId, err);
        }
    }, [setRoomData]);

    const [events, setEvents] = useState(() => readCache('appEvents') ?? []);
    const [eventsLoading, setEventsLoading] = useState(false);
    const eventsLoadedRef = useRef(!!readCache('appEvents')?.length);

    useEffect(() => {
        if (isAuthenticated) writeCache('appEvents', events);
    }, [events, isAuthenticated]);

    const fetchEvents = useCallback(async () => {
        setEventsLoading(true);
        try {
            const res = await apiClient.get('/api/events/user');
            if (res.status === 200) setEvents(res.data);
        } catch (err) {
            console.error('AppData: failed to fetch events', err);
        } finally {
            setEventsLoading(false);
        }
    }, []);

    // loadEvents is safe to call on every Calendar mount — it's a no-op after the first load.
    const loadEvents    = useCallback(() => {
        if (eventsLoadedRef.current) return;
        eventsLoadedRef.current = true;
        fetchEvents();
    }, [fetchEvents]);
    const refreshEvents = useCallback(() => { eventsLoadedRef.current = false; fetchEvents(); }, [fetchEvents]);

    const appendEvent = useCallback(e  => setEvents(prev => [...prev, e]), []);
    const removeEvent = useCallback(id => setEvents(prev => prev.filter(e => e.id !== id)), []);

    // Restore the seeded fixtures, drop every client cache, and reload from the store.
    // demoVersion remounts the routed page so page-local state (budget, room view) refetches too.
    const resetDemo = useCallback(() => {
        resetDemoData();
        setRoomDataState({});
        eventsLoadedRef.current = false;
        setEvents([]);
        refreshUser();
        fetchRooms();
        fetchUserChores();
        fetchUserUtilities();
        setDemoVersion(v => v + 1);
    }, [refreshUser, fetchRooms, fetchUserChores, fetchUserUtilities]);

    // --- eager load on login, reset on logout ---
    useEffect(() => {
        if (isAuthenticated && !isLoading) {
            if (!readCache('appRooms')?.length) fetchRooms();
            if (!readCache('appChores')?.length) fetchUserChores();
            if (!readCache('appUtilities')?.length) fetchUserUtilities();
        } else if (!isAuthenticated && !isLoading) {
            setRooms([]);
            setUserChores([]);
            setUserUtilities([]);
            setEvents([]);
            setRoomDataState({});
            setRoomsFetched(false);
            eventsLoadedRef.current = false;
            clearCache('appRooms','appChores','appUtilities','appEvents','appRoomData');
        }
    }, [isAuthenticated, isLoading, fetchRooms, fetchUserChores, fetchUserUtilities]);

    return (
        <AppDataContext.Provider value={{
            rooms, roomsLoading: roomsLoading || (isAuthenticated && !roomsFetched),
            refreshRooms: fetchRooms, appendRoom, removeRoom, updateRoom,
            userChores, userChoresLoading,
            refreshUserChores: fetchUserChores, appendUserChore, removeUserChore, updateUserChore,
            userUtilities, userUtilitiesLoading,
            refreshUserUtilities: fetchUserUtilities, appendUserUtility, removeUserUtility, updateUserUtility,
            events, eventsLoading, loadEvents, refreshEvents, appendEvent, removeEvent,
            // per-room cache
            roomData, getRoomData, setRoomData, patchRoomData, invalidateRoomData,
            loadRoomData, refreshRoomData,
            demoVersion, resetDemo,
        }}>
            {children}
        </AppDataContext.Provider>
    );
};


const LoggedOutNavbar = () => {
    return (
        <header className="App-header">
            <div className="header-content">
                <Link to="/" className="logo">
                    <span>TheRoommate</span>
                </Link>
                <nav className="nav">
                    <Link to="/login" className="btn btn-secondary">Try Demo</Link>
                </nav>
            </div>
        </header>
    );
};


const LoggedInNavbar = () => {
    const {logout} = useAuth();
    const navigate = useNavigate();

    const exitDemo = () => {
        logout();
        navigate('/');
    };

    return (
        <header className="App-header">
            <div className="header-content">
                <Link to="/dashboard" className="logo">
                    <span>TheRoommate</span>
                </Link>
                <nav className="nav">
                    <Link to="/dashboard" className="nav-link">Dashboard</Link>
                    <Link to="/calendar" className="nav-link">Calendar</Link>
                    <Link to="/profile" className="nav-link">Profile</Link>
                    <Link to="/rooms" className="nav-link">Rooms</Link>
                    <Link to="/personal" className="nav-link">Personal</Link>
                    <button onClick={exitDemo} className="btn btn-secondary">Exit Demo</button>
                </nav>
            </div>
        </header>
    );
};


const AppContent = () => {
    const {isAuthenticated, isLoading} = useAuth();
    const {demoVersion} = useAppData();
    const location = useLocation();
    const [isOnboarding, setIsOnboarding] = useState(false);
    const hideNavbarPaths = ['/complete-profile'];

    // Public paths that don't need a demo session.
    const publicPaths = ['/', '/login', '/register', '/verify'];
    const isPublicPath = publicPaths.includes(location.pathname);
    const isLanding = !isAuthenticated && location.pathname === '/';

    if (!isPublicPath && isLoading) {
        return (
            <div className="loading">
                <div className="spinner"></div>
                <span>Loading...</span>
            </div>
        );
    }

    const shouldHideNavbar = hideNavbarPaths.includes(location.pathname) || isOnboarding;

    return (
        <OnboardingContext.Provider value={{isOnboarding, setIsOnboarding}}>
        <div className="App">
            {!shouldHideNavbar && (isAuthenticated ? <LoggedInNavbar/> : <LoggedOutNavbar/>)}
            {isAuthenticated && !isOnboarding && <DemoBanner/>}
            <main className="main-content" key={demoVersion}>
                <div className={`content-wrapper${isLanding ? ' content-wrapper--landing' : ''}`}>
                    <Routes>
                        <Route path="/" element={
                            isAuthenticated ? <Dashboard/> : <Home/>
                        }/>
                        <Route path="/dashboard" element={
                            isAuthenticated ? <Dashboard/> : <Login/>
                        }/>
                        <Route path="/profile" element={
                            isAuthenticated ? <Profile/> : <Login/>
                        }/>
                        <Route path="/rooms" element={
                            isAuthenticated ? <Rooms/> : <Login/>
                        }/>
                        <Route path="/calendar" element={
                            isAuthenticated ? <Calendar/> : <Login/>
                        }/>
                        <Route path="/rooms/:roomId" element={
                            isAuthenticated ? <RoomDetailsPageWrapper/> : <Login/>
                        }/>
                        <Route path="/reset-password" element={isAuthenticated ? <PasswordReset/> : <Login/>}/>
                        <Route path="/update-personal" element={isAuthenticated ? <Personal/> : <Login/>}/>
                        <Route path="/personal" element={isAuthenticated ? <Budget/> : <Login/>}/>
                        <Route path="/login" element={<Login/>}/>
                        <Route path="/verify" element={<VerifyHandler/>}/>
                        <Route path="/register" element={<Register/>}/>
                    </Routes>
                </div>
            </main>
        </div>
        </OnboardingContext.Provider>
    );
};

export default function App() {
    return (
        <ThemeProvider>
            <AuthProvider>
                <UserProvider>
                    <AppDataProvider>
                        <Router>
                            <AppContent/>
                        </Router>
                    </AppDataProvider>
                </UserProvider>
            </AuthProvider>
        </ThemeProvider>
    );
}