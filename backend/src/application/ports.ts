import type { Category } from '../domain/category.ts';
import type { Event, EventContent } from '../domain/event.ts';
import type { ReceivedRequest, SentRequest, Sharing, ShareRequestStatus, Subscription } from '../domain/share.ts';

export type Clock = () => Temporal.ZonedDateTime; // 시간대는 Asia/Seoul

export type PasswordHasher = {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>; // 해시 형식이 아니면 false
};

export type SessionTokens = { create(): string; hash(token: string): Uint8Array };

export type LoginSession = { userId: number; sessionId: number };

export type AccessTokens = {
  issue(session: LoginSession, issuedAt: Temporal.Instant, expiresAt: Temporal.Instant): Promise<string>;
  verify(token: string, now: Temporal.Instant): Promise<LoginSession | undefined>;
};

export type UserRepository = {
  createUser(user: { email: string; passwordHash: string; displayName: string }): Promise<number>;
  findUserByEmail(email: string): Promise<{ id: number; passwordHash: string } | undefined>;
  findUser(userId: number): Promise<{ email: string; displayName: string; passwordHash: string } | undefined>;
  deleteUser(userId: number): Promise<void>;
  createSession(userId: number, tokenHash: Uint8Array, expiresAt: Temporal.Instant): Promise<void>;
  findSession(tokenHash: Uint8Array, now: Temporal.Instant): Promise<{ id: number; userId: number; expiresAt: Temporal.Instant } | undefined>;
  hasSession(userId: number, sessionId: number, now: Temporal.Instant): Promise<boolean>;
  deleteSession(tokenHash: Uint8Array): Promise<number | undefined>; // 지운 세션의 userId
  deleteExpiredSessions(userId: number, now: Temporal.Instant): Promise<void>;
};

export type CategoryRepository = {
  createDefaultCategory(userId: number): Promise<void>;
  listCategories(userId: number): Promise<Category[]>;
  createCategory(userId: number, name: string): Promise<Category>; // 이름 중복: ConflictError
  renameCategory(userId: number, categoryId: number, name: string): Promise<Category | undefined>; // 〃
  lockCategory(userId: number, categoryId: number): Promise<boolean>; // '기본'이면 false
  deleteCategory(userId: number, categoryId: number): Promise<void>;
};

export type EventRepository = {
  listVisibleEvents(userId: number): Promise<Event[]>;
  findOwnEvent(userId: number, eventId: number, lock?: boolean): Promise<Event | undefined>;
  createEvent(userId: number, content: EventContent, categoryId: number | null): Promise<Event>; // 남의 카테고리: NotFoundError('categoryId')
  updateEvent(userId: number, eventId: number, content: EventContent, categoryId: number | null, completed: boolean): Promise<Event | undefined>; // 〃
  setCompleted(userId: number, eventId: number, completed: boolean): Promise<Event | undefined>;
  deleteEvent(userId: number, eventId: number): Promise<boolean>;
  moveEventsToDefaultCategory(userId: number, categoryId: number): Promise<void>;
};

export type ShareRepository = {
  createRequest(userId: number, recipientEmail: string, reason: string, requestedAt: Temporal.Instant): Promise<SentRequest>; // 대기 중: ConflictError
  isSubscribed(userId: number, recipientEmail: string): Promise<boolean>;
  listSentRequests(userId: number): Promise<SentRequest[]>;
  listReceivedRequests(userId: number): Promise<ReceivedRequest[]>;
  cancelRequest(userId: number, requestId: number): Promise<boolean>;
  answerRequest(userId: number, requestId: number, status: 'approved' | 'rejected'): Promise<number | undefined>; // 요청자의 ID
  findRequestStatus(userId: number, requestId: number, role: 'requester' | 'recipient'): Promise<ShareRequestStatus | undefined>;
  createShare(userId: number, requestId: number, subscriberId: number): Promise<void>; // 활성 공유가 있음: ConflictError
  replaceShareCategories(userId: number, shareId: number, categoryIds: number[]): Promise<void>; // 남의 카테고리: NotFoundError('categoryIds')
  lockActiveShares(userId: number): Promise<void>;
  lockShare(userId: number, shareId: number): Promise<'active' | 'ended' | undefined>;
  endSharesWithoutCategories(userId: number): Promise<number>; // 끝낸 수
  endShare(userId: number, shareId: number, role: 'owner' | 'subscriber'): Promise<boolean>;
  hasShare(userId: number, shareId: number, role: 'owner' | 'subscriber'): Promise<boolean>;
  listShares(userId: number): Promise<{ sharing: Sharing[]; subscriptions: Subscription[] }>;
};

export type Repositories = { users: UserRepository; categories: CategoryRepository; events: EventRepository; shares: ShareRepository };

export type Transaction = <T>(work: (repos: Repositories) => Promise<T>) => Promise<T>;
