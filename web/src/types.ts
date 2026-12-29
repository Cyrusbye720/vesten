export type SessionUser = {
  id: string;
  handle: string;
};

export type ProfileCipher = {
  ciphertext: string;
  nonce: string;
};

export type MeUser = SessionUser & {
  createdAt: string;
  avatarMediaId?: string | null;
  settings: {
    discoverable: boolean;
    presenceVisible: boolean;
    typingEnabled: boolean;
  };
  profile: ProfileCipher | null;
  handleChangeAllowedAt: string | null;
  stepUp: boolean;
};

export type RawFriend = {
  id: string;
  handle: string;
  pubBox: string;
  pubSign: string;
  innerCircle: boolean;
  online: boolean;
  lastSeenAt?: string | null;
  avatarMediaId?: string | null;
  wrappedKey: string | null;
  profile: ProfileCipher | null;
  needsMyKey: boolean;
};

export type FriendRequestItem = {
  requestId: string;
  id: string;
  handle: string;
  note?: string;
  createdAt: string;
};

export type FriendsResponse = {
  friends: RawFriend[];
  incoming: FriendRequestItem[];
  outgoing: FriendRequestItem[];
};

export type DecryptedProfile = {
  displayName: string;
  bio: string;
  status: string;
};

export type FriendView = RawFriend & {
  profileData: DecryptedProfile | null;
  displayName: string;
  hasProfileKey: boolean;
  profileKeyB64: string | null;
};

export type LookupResponse = {
  found: boolean;
  user?: {
    id: string;
    handle: string;
    isSelf: boolean;
    isFriend: boolean;
    blockedByMe?: boolean;
    outgoingRequestId?: string | null;
    incomingRequestId?: string | null;
  };
};

export type BlockItem = {
  id: string;
  handle: string;
  createdAt: string;
};

export type ConversationMember = {
  id: string;
  handle: string;
  role: string;
  wrappedKey: string;
  online: boolean;
  lastSeenAt?: string | null;
  lastReadAt?: string | null;
  avatarMediaId?: string | null;
};

export type RawMessage = {
  id: string;
  senderId: string | null;
  replyToId?: string | null;
  ciphertext: string | null;
  nonce: string | null;
  forwarded?: boolean;
  expiresAt?: string | null;
  createdAt: string;
  deliveredAt?: string | null;
  editedAt?: string | null;
  deleted: boolean;
  reactions: MessageReactionCipher[];
  pending?: boolean;
};

export type MessageReactionCipher = {
  userId: string;
  ciphertext: string;
  nonce: string;
};

export type RawConversation = {
  id: string;
  type: 'dm' | 'crew';
  createdAt: string;
  role: string;
  wrappedKey: string;
  lastReadAt: string | null;
  disappearSeconds?: number;
  pinnedMessageId?: string | null;
  myReadReceiptsEnabled?: boolean;
  myTypingVisible?: boolean;
  myWallpaperMediaId?: string | null;
  meta: ProfileCipher | null;
  members: ConversationMember[];
  lastMessage: {
    id: string;
    senderId: string | null;
    replyToId?: string | null;
    ciphertext: string | null;
    nonce: string | null;
    createdAt: string;
    editedAt?: string | null;
    deleted: boolean;
  } | null;
  unread: number;
};

export type ConversationView = RawConversation & {
  keyB64: string;
  title: string;
  crewNote: string;
  otherMember: ConversationMember | null;
  lastPreview: string;
};

export type MessageView = RawMessage & {
  payload: ChatPayload | null;
  reactionsDecrypted: { userId: string; emoji: string }[];
};

export type ChatPayload =
  | { kind: 'text'; text: string }
  | { kind: 'media'; text: string; media: MediaMeta };

export type MediaMeta = {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'video' | 'file' | 'voice' | 'sticker';
  duration?: number;
};

export type StickerItem = {
  id: string;
  mediaId: string;
  label: string;
  pack: string;
  createdAt: string;
};

export type SavedAccountEntry = {
  id: string;
  handle: string;
  displayName: string;
  savedAt: number;
  nativeToken?: string;
  wrappedEnvelope?: string;
};

export type MomentAttachment = {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'video' | 'file';
};

export type MomentContent = {
  text: string;
  attachments: MomentAttachment[];
  audience?: MomentAudience;
  crewId?: string;
};

export type MomentAudience = 'friends' | 'inner' | 'crew' | 'selected' | 'only_me';

export type CommentView = {
  id: string;
  authorId: string;
  authorHandle: string;
  text: string;
  createdAt: string;
};

export type WarmView = {
  userId: string;
  handle: string;
  emoji: string;
};

export type MomentView = {
  id: string;
  authorId: string;
  authorHandle: string;
  authorAvatarMediaId?: string | null;
  kind: 'moment' | 'ember';
  crewId?: string | null;
  text: string;
  attachments: MomentAttachment[];
  createdAt: string;
  deliveredAt?: string | null;
  editedAt?: string | null;
  archivedAt?: string | null;
  expiresAt: string | null;
  comments: CommentView[];
  warmedByMe: boolean;
  warms: WarmView[];
  mine: boolean;
  postKeyB64: string | null;
  authorPubBox?: string;
  holderIds: string[];
  seenBy: { userId: string; handle: string; seenAt: string }[];
  audience: MomentAudience | null;
};

export type RawMoment = {
  id: string;
  authorId: string;
  authorHandle: string;
  authorPubBox: string;
  authorAvatarMediaId?: string | null;
  kind: 'moment' | 'ember';
  crewId?: string | null;
  ciphertext: string;
  nonce: string;
  createdAt: string;
  deliveredAt?: string | null;
  editedAt?: string | null;
  archivedAt?: string | null;
  expiresAt: string | null;
  wrappedKey: string;
  mediaIds: string[];
  comments: { id: string; authorId: string; authorHandle: string; ciphertext: string; nonce: string; createdAt: string }[];
  warmedByMe: boolean;
  warms: { userId: string; handle: string; ciphertext: string; nonce: string }[];
  holderIds: string[];
  seenBy: { userId: string; handle: string; seenAt: string }[];
};

export type MomentsPageResponse = {
  items: RawMoment[];
  nextPageToken: string | null;
};

export type RawPlan = {
  id: string;
  conversationId: string;
  createdBy: string | null;
  messageId: string | null;
  ciphertext: string;
  nonce: string;
  createdAt: string;
  updatedAt: string;
  rsvps: { userId: string; ciphertext: string; nonce: string }[];
};

export type PlanData = {
  title: string;
  startsAt: string;
  location: string;
  notes: string;
};

export type RsvpStatus = 'going' | 'maybe' | 'cant';

export type PlanView = RawPlan & {
  data: PlanData | null;
  conversationTitle: string;
  rsvpMap: Record<string, RsvpStatus>;
};

export type NotificationItem = {
  id: string;
  type: string;
  actorId: string | null;
  actorHandle: string | null;
  entityId: string | null;
  data: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
};

export type SessionItem = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string;
  current: boolean;
};

export type SecurityEventItem = {
  id: string;
  type: string;
  ip: string | null;
  userAgent: string;
  meta: Record<string, unknown>;
  createdAt: string;
};

export type ReleaseAsset = {
  name: string;
  url: string;
  size: number;
};

export type UpdateInfo = {
  version: string | null;
  name?: string;
  url?: string;
  notes?: string;
  publishedAt?: string | null;
  repo?: string;
  error?: string;
  privateRepo?: boolean;
  assets?: {
    windows: ReleaseAsset | null;
    macos: ReleaseAsset | null;
    macosZip: ReleaseAsset | null;
    linuxDeb: ReleaseAsset | null;
    linuxRpm: ReleaseAsset | null;
    linuxAppImage: ReleaseAsset | null;
    android: ReleaseAsset | null;
    ios: ReleaseAsset | null;
    iosSim: ReleaseAsset | null;
  };
};

export type EmailState = {
  configured: boolean;
  provider: string;
  verifiedEmail: string | null;
  verifiedAt: string | null;
  resetCooldownUntil: string | null;
  pendingEmail: string | null;
  pendingExpiresAt: string | null;
};

export type PasskeyItem = {
  id: string;
  credentialId: string;
  aaguid: string;
  backedUp: boolean;
  hasPrf: boolean;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type PasskeyConfig = {
  enabled: boolean;
  rpId: string;
  rpName: string;
};

export type CrewInviteItem = {
  id: string;
  maxUses: number;
  uses: number;
  expiresAt: string;
  createdAt: string;
};
