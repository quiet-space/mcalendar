import type { ErrorCode, ErrorResponse, FieldError, TokenResponse } from './types.ts';

// node:test에는 import.meta.env가 없다
const BASE: string = import.meta.env?.VITE_API_BASE_URL ?? '';

// 와이어프레임 3.2. 네트워크 오류와 500으로 저장하지 못했을 때 보여준다
export const SAVE_FAILED = '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

export class ApiError extends Error {
  readonly status: number; // 네트워크 오류는 0
  readonly code: ErrorCode | 'network';
  readonly errors: FieldError[];

  constructor(status: number, code: ErrorCode | 'network', errors: FieldError[] = []) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }

  messagesFor(field: string | null): string[] {
    return this.errors.filter((error) => error.field === field).map((error) => error.message);
  }
}

// OP-4: 액세스 토큰은 메모리에만 둔다
let token: string | null = null;
let issuing: Promise<string> | null = null;
let generation = 0; // 로그인·로그아웃마다 바뀐다. 그 전에 보낸 요청이 토큰을 되살리거나 새 계정으로 재시도하지 않게 한다
let onLoginRequired = () => {};

export function setLoginRequiredHandler(handler: () => void): void {
  onLoginRequired = handler;
}

export function clearToken(): void {
  generation++;
  token = null;
  issuing = null;
}

const loggedOut = () => new ApiError(401, 'loginRequired');

async function send<T>(method: string, path: string, body: unknown, { headers, ...init }: RequestInit): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(BASE + path, {
      ...init,
      method,
      headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await response.text();
  } catch {
    throw new ApiError(0, 'network');
  }
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiError(response.status, 'serverError');
  }
  if (!response.ok) {
    const error = data as Partial<ErrorResponse> | undefined;
    throw new ApiError(response.status, error?.code ?? 'serverError', error?.errors);
  }
  return data as T;
}

// OP-24: 여러 요청이 동시에 필요로 해도 발급은 하나만 보낸다
function issueToken(): Promise<string> {
  if (issuing) return issuing;
  const started = generation;
  const promise: Promise<string> = send<TokenResponse>('POST', '/token', undefined, { credentials: 'include' })
    .then(({ accessToken }) => {
      if (started !== generation) throw loggedOut();
      return (token = accessToken);
    })
    .catch((error: ApiError) => {
      if (started === generation && error.status === 401) onLoginRequired();
      throw error;
    })
    .finally(() => {
      if (issuing === promise) issuing = null;
    });
  return (issuing = promise);
}

/** 204이면 undefined다. 실패하면 ApiError를 던진다. */
export async function request<T = void>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  if (path === '/signup') return send<T>(method, path, body, {}); // 로그인 전에 부른다
  const started = generation;
  const call = (accessToken: string) => {
    if (started !== generation) throw loggedOut();
    return send<T>(method, path, body, { headers: { Authorization: `Bearer ${accessToken}` } });
  };
  const used = token ?? (await issueToken());
  try {
    return await call(used);
  } catch (error) {
    if ((error as ApiError).status !== 401 || started !== generation) throw error;
    // 다른 요청이 이미 새 토큰을 받았으면 그것을 쓴다
    return call(token && token !== used ? token : await issueToken());
  }
}

export async function login(email: string, password: string): Promise<void> {
  await send('POST', '/login', { email, password }, { credentials: 'include' });
  clearToken();
}

/** 실패하면 로그인 상태를 그대로 두고 던진다. */
export async function logout(): Promise<void> {
  await send('POST', '/logout', undefined, { credentials: 'include' });
  clearToken();
}
