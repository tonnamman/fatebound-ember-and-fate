import React from 'react';
import { Flame, Languages, Volume2, VolumeX, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';

export const TopBar: React.FC = () => {
  const { lang, toggleLang, t, bi } = useLanguage();
  const { audioMuted, toggleAudio, errorBanner, clearError, meta, view } = useGameStore();

  return (
    <header className="fb-topbar">
      <div className="fb-topbar-brand">
        <span className="fb-brand-icon" aria-hidden="true">
          <Flame size={20} />
        </span>
        <div>
          <div className="fb-brand-title">{t('appTitle')}</div>
          <div className="fb-brand-sub">{t('appSubtitle')}</div>
        </div>
      </div>

      <div className="fb-topbar-actions">
        <div className="fb-meta-pills" title={bi('ทรัพยากร Meta ถาวร', 'Permanent Meta Currencies')}>
          <span className="fb-badge fb-badge-ember">
            ✦ {meta.soulShards} {bi('Shards', 'Shards')}
          </span>
          <span className="fb-badge fb-badge-gold">
            ❖ {meta.survivalPoints} {bi('Survival', 'Survival')}
          </span>
          <span className="fb-badge fb-badge-muted">
            {view.toUpperCase()}
          </span>
        </div>

        <button
          type="button"
          className="fb-btn fb-btn-ghost"
          data-testid="lang-toggle"
          onClick={toggleLang}
        >
          <Languages size={15} />
          <span>{lang === 'th' ? 'TH / EN' : 'EN / TH'}</span>
        </button>

        <button
          type="button"
          className="fb-btn fb-btn-ghost"
          data-testid="audio-toggle"
          onClick={toggleAudio}
        >
          {audioMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          <span>{audioMuted ? t('audioOff') : t('audioOn')}</span>
        </button>
      </div>

      {errorBanner && (
        <div className="fb-error-toast" role="alert">
          <span>{bi(errorBanner.messageTh, errorBanner.messageEn)}</span>
          <button type="button" className="fb-icon-close" onClick={clearError} aria-label="Close">
            <X size={14} />
          </button>
        </div>
      )}
    </header>
  );
};

export default TopBar;
