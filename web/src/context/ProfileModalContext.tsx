import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { UserProfileModal } from '../components/UserProfileModal';

export type ProfileTarget = {
  id?: string | null;
  handle?: string | null;
};

type ProfileModalContextValue = {
  openProfile: (target: ProfileTarget) => void;
  closeProfile: () => void;
};

const ProfileModalContext = createContext<ProfileModalContextValue>({
  openProfile: () => undefined,
  closeProfile: () => undefined,
});

export function ProfileModalProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<ProfileTarget | null>(null);

  const openProfile = useCallback((next: ProfileTarget) => {
    if (!next.id && !next.handle) return;
    setTarget(next);
  }, []);

  const closeProfile = useCallback(() => {
    setTarget(null);
  }, []);

  const value = useMemo(() => ({ openProfile, closeProfile }), [openProfile, closeProfile]);

  return (
    <ProfileModalContext.Provider value={value}>
      {children}
      <UserProfileModal target={target} onClose={closeProfile} />
    </ProfileModalContext.Provider>
  );
}

export function useProfileModal(): ProfileModalContextValue {
  return useContext(ProfileModalContext);
}
