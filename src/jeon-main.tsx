// 「엄마 몰래 전 집어먹기」만 단독으로 여는 진입점 (친구에게 보내는 링크용). 메뉴가 있는 전체 앱은 main.tsx.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { JeonGame } from './jeon';
import './app.css';

function JeonOnly() {
  const [toast, setToast] = useState<string | null>(null);
  const handleReturnToVillage = () => {
    setToast('한옥마을은 아직 준비 중이에요');
    window.setTimeout(() => setToast(null), 1800);
  };
  return (
    <>
      <JeonGame onReturnToVillage={handleReturnToVillage} />
      {toast && (
        <div className="app-toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <JeonOnly />
  </StrictMode>,
);
