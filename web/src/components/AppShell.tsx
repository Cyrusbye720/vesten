import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { AmbientControls, AmbientScene } from './AmbientScene';
import { Avatar } from './Avatar';
import { HearthMark, Icon, type IconName } from './GimpArt';
import { NotificationsDialog } from './NotificationsDialog';
import { UpdateBanner } from './UpdateBanner';
import { useAuth } from '../context/AuthContext';
import { ProfileModalProvider } from '../context/ProfileModalContext';
import { useConversations, useFriendsData, useMeProfile, useNotifications } from '../hooks/queries';
import { useI18n } from '../lib/i18n';
import { isNative, nativeNotificationPermission } from '../lib/native';

const NAV_ITEMS: { to: string; labelKey: string; icon: IconName; end: boolean }[] = [
  { to: '/', labelKey: 'nav.moments', icon: 'square-pen', end: true },
  { to: '/chats', labelKey: 'nav.chats', icon: 'message-circle', end: false },
  { to: '/plans', labelKey: 'nav.plans', icon: 'calendar', end: false },
  { to: '/friends', labelKey: 'nav.friends', icon: 'users', end: false },
  { to: '/you', labelKey: 'nav.you', icon: 'user-round', end: false },
];

function titleKeyForPath(pathname: string): string {
  if (pathname === '/') return 'title.moments';
  if (pathname.startsWith('/chats/')) return 'title.conversation';
  if (pathname === '/chats') return 'title.chats';
  if (pathname === '/plans') return 'title.plans';
  if (pathname === '/friends') return 'title.friends';
  if (pathname === '/you') return 'title.you';
  return 'Vesten';
}

function badgeText(count: number): string {
  if (count > 99) return '99+';
  return String(count);
}

export function AppShell() {
  const { me, keyring } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const profile = useMeProfile();
  const queryClient = useQueryClient();
  const fetchingCount = useIsFetching();
  const conversationsQuery = useConversations();
  const friendsQuery = useFriendsData();
  const notificationsQuery = useNotifications();

  const unreadMessages = (conversationsQuery.data || []).reduce((sum, item) => sum + (item.unread || 0), 0);
  const incomingRequests = friendsQuery.data?.incoming.length || 0;
  const unreadNotifications = notificationsQuery.data?.unread || 0;
  const pageTitleKey = titleKeyForPath(location.pathname);
  const pageTitle = pageTitleKey === 'Vesten' ? 'Vesten' : t(pageTitleKey);
  const displayName = profile.displayName || me?.handle || 'You';
  const handle = me?.handle || '';

  const isThread = location.pathname.startsWith('/chats/');

  useEffect(() => {
    document.title = unreadMessages > 0 ? `(${badgeText(unreadMessages)}) Vesten` : 'Vesten';
  }, [unreadMessages]);

  useEffect(() => {
    if (!isNative) return;
    try {
      if (localStorage.getItem('vesten_notif_prompted') === '1') return;
      localStorage.setItem('vesten_notif_prompted', '1');
    } catch {
      return;
    }
    void nativeNotificationPermission();
  }, []);

  const badgeFor = (to: string): number => {
    if (to === '/chats') return unreadMessages;
    if (to === '/friends') return incomingRequests;
    return 0;
  };

  return (
    <ProfileModalProvider>
      <div className={`app-frame${isThread ? ' is-thread-view' : ''}`}>
        <AmbientScene variant="shell" />
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <aside className="app-rail" aria-label="Primary navigation">
          <Link to="/" className="brand-lockup brand-link rail-brand">
            <HearthMark size={38} animated={false} />
            <span className="brand-name">Vesten</span>
          </Link>
          <nav className="rail-nav">
            {NAV_ITEMS.map((item) => {
              const count = badgeFor(item.to);
              const label = t(item.labelKey);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `rail-link ${isActive ? 'is-active' : ''}`}
                >
                  <span className="rail-link-icon">
                    <Icon name={item.icon} size={20} />
                  </span>
                  <span className="rail-link-label">{label}</span>
                  {count > 0 ? (
                    <span className="nav-badge" aria-label={`${count} unread`}>
                      {badgeText(count)}
                    </span>
                  ) : null}
                </NavLink>
              );
            })}
          </nav>
          <div className="rail-foot">
            <Link to="/you" className="rail-user">
              <Avatar
                name={displayName}
                seed={handle || displayName}
                size="sm"
                mediaId={me?.avatarMediaId || null}
                keyB64={keyring?.profileKey || null}
              />
              <span className="rail-user-copy">
                <strong>{displayName}</strong>
                <span>@{handle}</span>
              </span>
            </Link>
            <p className="rail-note">
              <span className="rail-note-icon">
                <Icon name="lock" size={13} />
              </span>
              {t('common.e2ee')}
            </p>
          </div>
        </aside>

        <div className="app-main">
          <header className="app-topbar">
            <div className="topbar-title">
              <span className="topbar-brand-mark">
                <HearthMark size={30} />
              </span>
              <h1>{pageTitle}</h1>
            </div>
            <div className="topbar-actions">
              <button
                type="button"
                className={`icon-btn topbar-bell${fetchingCount > 0 ? ' is-spinning' : ''}`}
                onClick={() => void queryClient.invalidateQueries()}
                aria-label={fetchingCount > 0 ? 'Syncing latest data' : 'Refresh data'}
                title={fetchingCount > 0 ? 'Syncing...' : 'Refresh'}
              >
                <Icon name="refresh" size={17} />
              </button>
              <AmbientControls compact />
              <button
                type="button"
                className="icon-btn topbar-bell"
                onClick={() => setNotificationsOpen(true)}
                aria-label={
                  unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : 'Open notifications'
                }
              >
                <Icon name="bell" size={19} />
                {unreadNotifications > 0 ? (
                  <span className="bell-badge" aria-hidden="true">
                    {badgeText(unreadNotifications)}
                  </span>
                ) : null}
              </button>
            </div>
          </header>

          <UpdateBanner />

          <main className="app-content" id="main-content" tabIndex={-1}>
            <Outlet />
          </main>

          <nav className="tabbar" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const count = badgeFor(item.to);
              const label = t(item.labelKey);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `tab-item ${isActive ? 'is-active' : ''}`}
                >
                  <span className="tab-icon">
                    <Icon name={item.icon} size={21} />
                    {count > 0 ? (
                      <span className="tab-badge" aria-hidden="true">
                        {badgeText(count)}
                      </span>
                    ) : null}
                  </span>
                  <span className="tab-label">{label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <NotificationsDialog open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />
      </div>
    </ProfileModalProvider>
  );
}
