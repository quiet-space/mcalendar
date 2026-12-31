import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { AccountPage } from './account/AccountPage.tsx';
import { clearToken, request, setLoginRequiredHandler } from './api.ts';
import { LoginPage } from './auth/LoginPage.tsx';
import { SignupPage } from './auth/SignupPage.tsx';
import { CategoriesPage } from './categories/CategoriesPage.tsx';
import { EventsPage } from './events/EventsPage.tsx';
import { LoadStatus } from './LoadStatus.tsx';
import { SharesPage } from './shares/SharesPage.tsx';
import { SidePanel } from './SidePanel.tsx';
import type { Me } from './types.ts';

// 불러오기 실패 문구의 "일정을" 자리 (와이어프레임 3.2)
const subjects: Record<string, string> = { '/shares': '공유를', '/categories': '카테고리를', '/account': '내 정보를' };

function Screens() {
  const [me, setMe] = useState<Me | null>(); // undefined: 아직 모름, null: 로그인하지 않음
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string>();
  const { pathname } = useLocation();

  async function loadMe() {
    setMe(undefined);
    setFailed(false);
    try {
      setMe(await request<Me>('GET', '/me'));
    } catch {
      setFailed(true); // 토큰 발급이 401이면 me가 null이 되어 이 값은 쓰이지 않는다
    }
  }

  useEffect(() => {
    setLoginRequiredHandler(() => setMe(null));
    loadMe();
  }, []);

  // 로그인 화면에 한 번 넘겼으면 지운다
  useEffect(() => {
    if (pathname === '/login') setNotice(undefined);
  }, [pathname]);

  function endSession(text?: string) {
    clearToken();
    setNotice(text);
    setMe(null);
  }

  if (me === undefined) {
    return <main>{failed ? <LoadStatus failed={subjects[pathname] ?? '일정을'} onRetry={loadMe} /> : <LoadStatus />}</main>;
  }

  return (
    <Routes>
      <Route path="/login" element={me ? <Navigate to="/events" replace /> : <LoginPage onLogin={loadMe} />} />
      <Route path="/signup" element={me ? <Navigate to="/events" replace /> : <SignupPage />} />
      <Route element={me ? <SidePanel me={me} endSession={endSession} /> : <Navigate to="/login" replace state={notice ? { notice } : null} />}>
        <Route path="/events" element={<EventsPage />} />
        <Route path="/shares" element={<SharesPage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/account" element={<AccountPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/events" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Screens />
    </BrowserRouter>
  );
}
