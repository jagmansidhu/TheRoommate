import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../App';
import '../../styling/Components.css';

// The live backend is offline, so /login, /register and /verify all show this
// Demo Mode gate instead of an account form.
const Login = () => {
    const navigate = useNavigate();
    const { login } = useAuth();

    const launchDemo = () => {
        login();
        navigate('/dashboard');
    };

    return (
        <div className="auth-container">
            <div className="auth-card demo-gate">
                <span className="demo-gate-badge">Demo Mode · Backend offline</span>
                <div className="auth-header">
                    <h1>Explore TheRoommate</h1>
                    <p>
                        The live backend is paused right now, so sign-in and sign-up are switched off.
                        You can still try the whole app in your browser with a seeded demo house.
                    </p>
                </div>

                <button type="button" className="btn btn-primary btn-lg w-full" onClick={launchDemo}>
                    Launch Interactive Demo
                </button>

                <div className="auth-footer">
                    <p>
                        <Link to="/">Back to overview</Link>
                    </p>
                </div>
            </div>
        </div>
    );
};

export default Login;
