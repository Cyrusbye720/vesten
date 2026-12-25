import { Link } from 'react-router-dom';
import { HearthMark, Icon } from '../components/GimpArt';
import { useAuth } from '../context/AuthContext';

export function NotFoundPage() {
  const { status } = useAuth();
  const homePath = status === 'unlocked' ? '/' : status === 'locked' ? '/unlock' : '/auth';

  return (
    <div className="not-found-page">
      <div className="not-found-card">
        <HearthMark size={70} animated />
        <p className="eyebrow">Off the map</p>
        <h1>This corner of Vesten doesn&apos;t exist.</h1>
        <p className="muted-copy">
          The page may have moved, or the link had a typo. Your friends and your chats are still right where you left
          them.
        </p>
        <div className="not-found-actions">
          <Link to={homePath} className="btn btn-primary">
            <Icon name="house" size={17} /> {status === 'unlocked' ? 'Back to Moments' : 'Head to Vesten'}
          </Link>
          <Link to="/legal/security" className="btn btn-soft">
            <Icon name="compass" size={17} /> How Vesten works
          </Link>
        </div>
      </div>
    </div>
  );
}
