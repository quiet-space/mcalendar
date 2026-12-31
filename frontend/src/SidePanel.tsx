// 와이어프레임 3.1: 위쪽 줄과 왼쪽 패널. 화면을 옮겨도 남아 있어 패널의 열림과 포커스가 유지된다
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet } from 'react-router';
import { logout } from './api.ts';
import type { Me } from './types.ts';

type Session = {
  me: Me;
  /** 서버에서 이미 로그인이 끝났을 때(탈퇴) 로그인 화면으로 보낸다. notice는 거기에 한 번 보여준다 */
  endSession(notice?: string): void;
  openPanel(): void;
};
type Slot = HTMLDivElement | null;

const SessionContext = createContext<Session | null>(null);
const SlotContext = createContext<{ top: Slot; panel: Slot }>({ top: null, panel: null });

export const useSession = () => useContext(SessionContext)!;

/** 위쪽 줄의 메뉴 버튼 옆에 그린다 */
export function TopBar({ children }: { children: ReactNode }) {
  const { top } = useContext(SlotContext);
  return top && createPortal(children, top);
}

/** 패널의 메뉴 아래에 그린다. 패널이 닫혀 있어도 마운트된 채다 */
export function PanelBottom({ children }: { children: ReactNode }) {
  const { panel } = useContext(SlotContext);
  return panel && createPortal(children, panel);
}

const narrowQuery = () => matchMedia('(max-width: 1023.98px)');
function watchNarrow(onChange: () => void) {
  const query = narrowQuery();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const menu = [['/events', '일정'], ['/shares', '공유'], ['/categories', '카테고리'], ['/account', '내 정보']];

export function SidePanel({ me, endSession }: Pick<Session, 'me' | 'endSession'>) {
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState<Slot>(null);
  const [panel, setPanel] = useState<Slot>(null);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const narrow = useSyncExternalStore(watchNarrow, () => narrowQuery().matches);
  const overlay = narrow && open; // 360px: 패널이 내용 위에 뜬다

  function close() {
    setOpen(false);
    menuButton.current?.focus();
  }

  useEffect(() => {
    if (!overlay) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [overlay]);

  async function handleLogout() {
    setLogoutFailed(false);
    try {
      await logout();
      endSession();
    } catch {
      setLogoutFailed(true);
    }
  }

  const openPanel = () => {
    setOpen(true);
    if (narrow) menuButton.current?.focus();
  };

  return (
    <SessionContext value={{ me, endSession, openPanel }}>
      <SlotContext value={{ top, panel }}>
        <div className="layout">
          {/* inert인 곳을 누르면 header가 대상이 된다 */}
          <header className="topbar" onClick={(event) => overlay && event.target === event.currentTarget && close()}>
            <button ref={menuButton} type="button" className="menu-button" aria-label="메뉴" aria-expanded={open} aria-controls="side-panel" onClick={() => setOpen(!open)}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" /></svg>
            </button>
            <div className="topbar-slot" ref={setTop} inert={overlay} />
          </header>
          <div className="layout-body">
            <aside id="side-panel" className="panel" hidden={!open}>
              <div className="panel-brand">MCalendar</div>
              <nav aria-label="메뉴">
                {menu.map(([to, label]) => (
                  <NavLink key={to} to={to} className="menu-item" onClick={() => narrow && close()}>{label}</NavLink>
                ))}
                <button type="button" className="menu-item" onClick={handleLogout}>로그아웃</button>
              </nav>
              {/* (임시) 와이어프레임에 로그아웃 실패 문구가 없다 */}
              {logoutFailed && <p className="error panel-error" role="alert">로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요.</p>}
              <div className="panel-bottom" ref={setPanel} />
            </aside>
            {overlay && <div className="panel-backdrop" onClick={close} />}
            <main className="content" inert={overlay}>
              <Outlet />
            </main>
          </div>
        </div>
      </SlotContext>
    </SessionContext>
  );
}
