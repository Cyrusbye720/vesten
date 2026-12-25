import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AmbientControls, AmbientScene } from './AmbientScene';
import { HearthMark, Icon } from './GimpArt';
import { isNative } from '../lib/native';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-stage">
      <AmbientScene variant="auth" />
      <header className="auth-topbar">
        <div className="brand-lockup">
          <span className="brand-mark">
            <HearthMark size={28} animated />
          </span>
          <span className="brand-name">Vesten</span>
        </div>
        <AmbientControls />
      </header>

      <div className="auth-grid">
        <aside className="auth-hero-float">
          <h1>Pull up a chair for your real friends.</h1>
          <p className="auth-lead">
            A calm, living room for small circles. Share moments, light short-lived embers, chat, and make plans, all
            locked on your device before it leaves.
          </p>
          <ul className="auth-pills">
            <li>
              <Icon name="lock" size={15} />
              <span>Locked on your device</span>
            </li>
            <li>
              <Icon name="message-heart" size={15} />
              <span>No algorithms or ads</span>
            </li>
            <li>
              <Icon name="flame" size={15} />
              <span>Moments &amp; Embers</span>
            </li>
          </ul>
          <p className="auth-hero-note">No email needed. Your password stays on your device.</p>
        </aside>

        <main className="auth-panel">
          <div className="auth-panel-inner">{children}</div>
        </main>
      </div>

      <footer className="auth-footer auth-footer-float">
        <Link to="/legal/privacy" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
          Privacy
        </Link>
        <Link to="/legal/terms" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
          Terms
        </Link>
        <Link to="/legal/guidelines" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
          Guidelines
        </Link>
        <Link to="/legal/security" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
          Security
        </Link>
      </footer>
    </div>
  );
}
