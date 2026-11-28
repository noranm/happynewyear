import { useState } from 'react';
import { JeonGame } from './jeon';
import { KiteGame } from './kite';

type Scene = 'menu' | 'kite' | 'jeon';

// 단독 실행용 호스트. 한옥마을 본 프로젝트가 생기면 각 게임의 onReturnToVillage에서 장면을 바꾸면 된다.
export default function App() {
  const [scene, setScene] = useState<Scene>('menu');
  const toMenu = () => setScene('menu');

  if (scene === 'kite') return <KiteGame onReturnToVillage={toMenu} />;
  if (scene === 'jeon') return <JeonGame onReturnToVillage={toMenu} />;

  return (
    <div className="app-menu">
      <div className="app-menu__card">
        <p className="app-menu__eyebrow">설맞이 한옥마을</p>
        <h1 className="app-menu__title">미니게임</h1>
        <button type="button" className="app-menu__btn" onClick={() => setScene('kite')}>
          연날리기
        </button>
        <button type="button" className="app-menu__btn" onClick={() => setScene('jeon')}>
          엄마 몰래 전 집어먹기
        </button>
      </div>
    </div>
  );
}
