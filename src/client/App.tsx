import React from 'react';
import { TopBar } from './components/TopBar.js';
import { LanguageProvider } from './i18n/LanguageContext.js';
import { GameStoreProvider, useGameStore } from './state/gameStore.js';
import { CampView } from './views/CampView.js';
import { CardMapView } from './views/CardMapView.js';
import { CombatView } from './views/CombatView.js';
import { SummaryView } from './views/SummaryView.js';

const FateboundShell: React.FC = () => {
  const { view } = useGameStore();

  return (
    <div className="fb-app-shell">
      <TopBar />
      <main className="fb-main">
        {view === 'camp' && <CampView />}
        {view === 'map' && <CardMapView />}
        {view === 'combat' && <CombatView />}
        {view === 'summary' && <SummaryView />}
      </main>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <LanguageProvider>
      <GameStoreProvider>
        <FateboundShell />
      </GameStoreProvider>
    </LanguageProvider>
  );
};

export default App;
