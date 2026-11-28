// 연날리기만 단독으로 여는 진입점 (Artifact 배포용). 메뉴가 있는 전체 앱은 main.tsx.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { KiteGame } from './kite';
import './app.css';

function KiteOnly() {
  const [toast, setToast] = useState<string | null>(null);
  const handleReturnToVillage = () => {
    setToast('한옥마을은 아직 준비 중이에요');
    window.setTimeout(() => setToast(null), 1800);
  };
  return (
    <>
      <KiteGame onReturnToVillage={handleReturnToVillage} />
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
    <KiteOnly />
  </StrictMode>,
);
