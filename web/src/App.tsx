import { useEffect, useRef } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { HearthMark, Icon } from './components/GimpArt';
import { useAuth } from './context/AuthContext';
import { AuthPage } from './pages/AuthPage';
import { RecoveryPage } from './pages/RecoveryPage';
import { UnlockScreen } from './pages/UnlockScreen';
import { MomentsPage } from './pages/MomentsPage';
import { ChatsPage } from './pages/ChatsPage';
import { ChatThreadPage } from './pages/ChatThreadPage';
import { PlansPage } from './pages/PlansPage';
import { FriendsPage } from './pages/FriendsPage';
import { YouPage } from './pages/YouPage';
import { JoinCrewPage } from './pages/JoinCrewPage';
import { ResetPasswordPage, VerifyEmailPage } from './pages/EmailFlowPages';
import { GuidelinesPage, PrivacyPage, SecurityPage, TermsPage } from './pages/LegalPages';
import { NotFoundPage } from './pages/NotFoundPage';

function CacheGuard() {
  const { status } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const previous = useRef(status);

  useEffect(() => {
    if (previous.current === 'unlocked' && status !== 'unlocked') {
      queryClient.clear();
    }
    previous.current = status;
  }, [status, queryClient]);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string }>).detail;
      if (detail?.path && detail.path.startsWith('/')) {
        navigate(detail.path);
      }
    };
    window.addEventListener('vesten:navigate', onNavigate);
    return () => window.removeEventListener('vesten:navigate', onNavigate);
  }, [navigate]);

  return null;
}

function Splash() {
  return (
    <div className="app-splash" role="status" aria-live="polite">
      <HearthMark size={76} animated />
      <span className="brand-name">Vesten</span>
      <span className="app-splash-note">
        <Icon name="loader" size={16} className="spin" /> Warming up your private room…
      </span>
    </div>
  );
}

function RequireUnlocked() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <Splash />;
  if (status === 'anonymous') return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
  if (status === 'locked') return <Navigate to="/unlock" replace />;
  return <Outlet />;
}

function SessionEndedModal() {
  const { sessionEndedNotice, dismissSessionEnded } = useAuth();
  if (!sessionEndedNotice) return null;
  return (
    <div
      className="modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-ended-title"
      style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,0.68)' }}
    >
      <div className="auth-card" style={{ maxWidth: 420, width: '100%' }}>
        <div className="auth-card-head">
          <span className="auth-card-stamp">
            <Icon name="lock" size={24} />
          </span>
          <h2 id="session-ended-title">You have been signed out</h2>
          <p>{sessionEndedNotice}</p>
        </div>
        <button type="button" className="btn btn-primary btn-full btn-lg" onClick={dismissSessionEnded}>
          Sign in again
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <CacheGuard />
      <SessionEndedModal />
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/unlock" element={<UnlockScreen />} />
        <Route path="/recover" element={<RecoveryPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/legal/privacy" element={<PrivacyPage />} />
        <Route path="/legal/terms" element={<TermsPage />} />
        <Route path="/legal/guidelines" element={<GuidelinesPage />} />
        <Route path="/legal/security" element={<SecurityPage />} />
        <Route element={<RequireUnlocked />}>
          <Route path="/join/:token" element={<JoinCrewPage />} />
          <Route element={<AppShell />}>
            <Route path="/" element={<MomentsPage />} />
            <Route path="/chats" element={<ChatsPage />} />
            <Route path="/chats/:conversationId" element={<ChatThreadPage />} />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/friends" element={<FriendsPage />} />
            <Route path="/you" element={<YouPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
