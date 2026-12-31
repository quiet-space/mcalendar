// backend/swagger.yaml의 요청과 응답. backend/src/presentation/types.ts와 같은 이름을 쓴다 (LY-4)

export type ErrorCode = 'invalidInput' | 'loginRequired' | 'originNotAllowed' | 'notFound' | 'conflict' | 'serverError';
export type FieldError = { field: string | null; message: string };
export type ErrorResponse = { code: ErrorCode; errors: FieldError[] };
export type HealthResponse = { status: 'ok' | 'error'; database: 'ok' | 'error' };

// 인증과 내 정보
export type SignUpRequest = { email: string; password: string; displayName: string };
export type LogInRequest = { email: string; password: string };
export type TokenResponse = { accessToken: string };
export type Me = { email: string; displayName: string; today: string };
export type WithdrawRequest = { password: string };

// 카테고리
export type CategoryInput = { name: string };
export type Category = { id: number; name: string; isDefault: boolean };
export type CategoryList = { categories: Category[] };
export type CategoryRef = { id: number; name: string };

// 일정. 날짜는 "2027-03-01", 시간은 "10:00" 문자열이다
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type EventStatus = 'notStarted' | 'inProgress' | 'completed' | 'overdue';
export type EventSort = 'startAsc' | 'startDesc' | 'endAsc' | 'endDesc';
export type Occurrence = { startDate: string; startTime: string | null; endDate: string; endTime: string | null };
export type Schedule = Occurrence & { repeat: Repeat; repeatUntil: string | null };
export type CreateEventRequest = Schedule & { title: string; categoryId: number | null };
export type UpdateEventRequest = CreateEventRequest & { completed: boolean };
export type SetCompletedRequest = { completed: boolean };
export type EventResponse = Schedule & {
  id: number; owner: Owner | null; category: CategoryRef; title: string;
  lastEndDate: string | null; lastEndTime: string | null; status: EventStatus;
};
export type EventList = { events: EventResponse[] };
export type CalendarResponse = { today: string; events: (EventResponse & { occurrences: Occurrence[] })[] };
export type MoveEventRequest = { days: number; minutes: number };
export type OccurrenceStart = { date: string; time: string | null };
export type StartChange = { from: OccurrenceStart; to: OccurrenceStart };
export type MovePreview = {
  occurrence: StartChange;
  first: StartChange;
  repeatUntil: { from: string; to: string } | null;
  actualDate: string | null;
  movedDates: string[];
};

// 공유
export type Person = { displayName: string; email: string };
export type Owner = Person & { id: number };
export type ShareRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type SendRequestRequest = { recipientEmail: string; reason: string };
export type SentShareRequest = { id: number; recipientEmail: string; reason: string; status: ShareRequestStatus; requestedDate: string };
export type SentShareRequestList = { shareRequests: SentShareRequest[] };
export type ReceivedShareRequest = { id: number; requester: Person; reason: string; requestedDate: string };
export type ReceivedShareRequestList = { shareRequests: ReceivedShareRequest[] };
export type ApproveRequestRequest = { categoryIds: number[] };
export type ChangeShareCategoriesRequest = { categoryIds: number[] };
export type SharingItem = { id: number; subscriber: Person; categories: CategoryRef[] };
export type SubscriptionItem = { id: number; owner: Owner; categories: CategoryRef[] };
export type ShareList = { sharing: SharingItem[]; subscriptions: SubscriptionItem[] };
