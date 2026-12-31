// W-07
import { useState } from 'react';
import { TopBar, useSession } from '../SidePanel.tsx';
import { WithdrawDialog } from './WithdrawDialog.tsx';

export function AccountPage() {
  const { me } = useSession();
  const [withdrawing, setWithdrawing] = useState(false);

  return (
    <>
      <TopBar>
        <h1 className="screen-name">내 정보</h1>
      </TopBar>
      <div className="page page-narrow">
        {/* (임시) WQ2: 표시 이름은 읽기만 한다 */}
        <dl className="account">
          <dt>이메일</dt>
          <dd>{me.email}</dd>
          <dt>표시 이름</dt>
          <dd>{me.displayName}</dd>
        </dl>
        <button type="button" className="button-text" onClick={() => setWithdrawing(true)}>회원 탈퇴</button>
      </div>
      {withdrawing && <WithdrawDialog onClose={() => setWithdrawing(false)} />}
    </>
  );
}
