import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../App';
import { getGoogleSignInUrl, describeOAuthError } from './googleSignIn';
import '../../styling/Components.css';

// The live backend is offline, so /login, /register and /verify all show this
// Demo Mode gate instead of an account form. "Continue with Google" appears only
// when REACT_APP_GOOGLE_AUTH_URL is set at build time; ?oauthError=<code> from a
// failed Google sign-in shows a fixed alert message.
const Login = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { login } = useAuth();
    const googleUrl = getGoogleSignInUrl();
    const oauthError = describeOAuthError(new URLSearchParams(location.search).get('oauthError'));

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

                {oauthError && <div className="auth-alert" role="alert">{oauthError}</div>}

                <button type="button" className="btn btn-primary btn-lg w-full" onClick={launchDemo}>
                    Launch Interactive Demo
                </button>

                {googleUrl && (
                    <>
                        <div className="auth-divider" aria-hidden="true"><span>or</span></div>
                        <a className="btn btn-secondary btn-lg w-full auth-google-btn" href={googleUrl}>
                            Continue with Google
                        </a>
                    </>
                )}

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
