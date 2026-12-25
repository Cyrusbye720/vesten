import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from './Avatar';
import { Icon, type IconName } from './GimpArt';
import { Modal } from './Modal';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useDirectory, useNotifications } from '../hooks/queries';
import { api, getErrorMessage } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type { NotificationItem } from '../types';

type NotificationsDialogProps = {
  open: boolean;
  onClose: () => void;
};

function iconFor(type: string): IconName {
  switch (type) {
    case 'friend_request':
      return 'user-plus';
    case 'friend_accept':
      return 'users';
    case 'moment':
      return 'square-pen';
    case 'ember':
      return 'flame';
    case 'comment':
      return 'message-circle';
    case 'warm':
      return 'heart';
    case 'plan':
      return 'calendar';
    default:
      return 'bell';
  }
}

function notificationText(notification: NotificationItem, actorName: string): string {
  switch (notification.type) {
    case 'friend_request':
      return `${actorName} sent you a friend request.`;
    case 'friend_accept':
      return `${actorName} accepted your friend request.`;
    case 'moment':
      return `${actorName} shared a Moment.`;
    case 'ember':
      return `${actorName} shared an Ember.`;
    case 'comment':
      return `${actorName} commented on your post.`;
    case 'warm':
      return `${actorName} warmed your post.`;
    case 'plan':
      return `${actorName} added a Plan to a chat.`;
    default:
      return 'Something new happened on Vesten.';
  }
}

function destinationFor(type: string): string {
  if (type === 'friend_request' || type === 'friend_accept') return '/friends';
  if (type === 'plan') return '/plans';
  return '/';
}

export function NotificationsDialog({ open, onClose }: NotificationsDialogProps) {
  const { status } = useAuth();
  const { openProfile } = useProfileModal();
  const notificationsQuery = useNotifications();
  const directory = useDirectory();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [marking, setMarking] = useState(false);
  const autoMarkedRef = useRef(false);

  const items = status === 'unlocked' ? notificationsQuery.data?.notifications || [] : [];
  const unread = notificationsQuery.data?.unread || 0;

  const markAll = async () => {
    if (marking || unread === 0) return;
    setMarking(true);
    try {
      await api('/notifications/read', { method: 'POST', body: {} });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setMarking(false);
    }
  };

  useEffect(() => {
    if (!open) {
      autoMarkedRef.current = false;
      return;
    }
    if (open && status === 'unlocked' && unread > 0 && !autoMarkedRef.current) {
      autoMarkedRef.current = true;
      void markAll();
    }
  }, [open, status, unread]);

  const openItem = async (item: NotificationItem) => {
    if (!item.readAt) {
      void api('/notifications/read', { method: 'POST', body: { ids: [item.id] } })
        .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }))
        .catch(() => undefined);
    }
    onClose();
    navigate(destinationFor(item.type));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle="Requests, comments, warms, and Plans from your friends."
      size="md"
      footer={
        <>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => {
              onClose();
              navigate('/you?tab=privacy');
            }}
          >
            <Icon name="bell" size={16} /> Alert settings
          </button>
          <button type="button" className="btn btn-soft" onClick={markAll} disabled={unread === 0 || marking}>
            <Icon name="check-check" size={16} /> {marking ? 'Marking…' : 'Mark all read'}
          </button>
        </>
      }
    >
      {notificationsQuery.isLoading ? (
        <p className="muted-copy">Loading notifications…</p>
      ) : items.length === 0 ? (
        <div className="empty-inline">
          <span className="empty-inline-icon">
            <Icon name="bell" size={20} />
          </span>
          <div>
            <strong>Nothing here yet</strong>
            <p>When friends reach out or share something, you&apos;ll see it here.</p>
          </div>
        </div>
      ) : (
        <ul className="notification-list">
          {items.map((item) => {
            const actorName = item.actorId
              ? directory.displayNameFor(item.actorId, item.actorHandle)
              : 'A friend';
            const av = item.actorId ? directory.avatarFor(item.actorId, item.actorHandle) : { mediaId: null, keyB64: null };
            return (
              <li key={item.id} className="notification-row-wrap">
                <div className={`notification-item ${item.readAt ? '' : 'is-unread'}`}>
                  {item.actorId ? (
                    <button
                      type="button"
                      className="profile-trigger"
                      onClick={() => {
                        onClose();
                        openProfile({ id: item.actorId, handle: item.actorHandle });
                      }}
                      aria-label={`View ${actorName}'s profile`}
                    >
                      <Avatar
                        name={actorName}
                        seed={item.actorHandle || item.actorId}
                        size="sm"
                        mediaId={av.mediaId}
                        keyB64={av.keyB64}
                      />
                    </button>
                  ) : (
                    <span className="notification-icon">
                      <Icon name={iconFor(item.type)} size={18} />
                    </span>
                  )}
                  <button
                    type="button"
                    className="notification-copy profile-text-trigger"
                    onClick={() => void openItem(item)}
                  >
                    <span>{notificationText(item, actorName)}</span>
                    <time dateTime={item.createdAt}>{formatRelativeTime(item.createdAt)}</time>
                  </button>
                  {item.readAt ? null : <span className="unread-dot" aria-label="Unread" />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
