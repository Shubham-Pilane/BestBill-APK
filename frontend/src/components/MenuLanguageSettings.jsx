import { Globe, Utensils } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const MenuLanguageSettings = () => {
  const { language, setLanguage, menuLanguage, setMenuLanguage, t } = useLanguage();

  const renderTogglePair = (selected, onSelect) => (
    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
      <button
        type="button"
        onClick={() => onSelect('en')}
        style={{
          flex: '1 1 130px',
          padding: '10px 14px',
          borderRadius: '12px',
          border: selected === 'en' ? '2px solid #0ea5e9' : '1px solid var(--bg-border)',
          backgroundColor: selected === 'en' ? 'rgba(14, 165, 233, 0.14)' : 'var(--bg-base)',
          color: selected === 'en' ? '#0ea5e9' : 'var(--text-primary)',
          fontWeight: 800,
          fontSize: '13px',
          cursor: 'pointer'
        }}
      >
        {t('profile_lang_en', 'English (English)')}
      </button>
      <button
        type="button"
        onClick={() => onSelect('mr')}
        style={{
          flex: '1 1 130px',
          padding: '10px 14px',
          borderRadius: '12px',
          border: selected === 'mr' ? '2px solid #10b981' : '1px solid var(--bg-border)',
          backgroundColor: selected === 'mr' ? 'rgba(16, 185, 129, 0.14)' : 'var(--bg-base)',
          color: selected === 'mr' ? '#10b981' : 'var(--text-primary)',
          fontWeight: 800,
          fontSize: '13px',
          cursor: 'pointer'
        }}
      >
        {t('profile_lang_mr', 'Marathi (मराठी)')}
      </button>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
          <Globe size={16} color="#0ea5e9" />
          <span>{t('profile_app_language', 'Select Language for App')}</span>
        </div>
        {renderTogglePair(language, setLanguage)}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '14px', borderTop: '1px solid var(--bg-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
          <Utensils size={16} color="#10b981" />
          <span>{t('profile_menu_language', 'Select Language for Menu/Items')}</span>
        </div>
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
          {t('profile_menu_language_desc', 'Menu items, item search, KOT printing, and final bills use this language independently from app UI.')}
        </p>
        {renderTogglePair(menuLanguage, setMenuLanguage)}
      </div>
    </div>
  );
};

export default MenuLanguageSettings;
