import { useState } from 'react';
import { Globe, Utensils, ChevronDown, ChevronUp } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

/**
 * Single collapsible Language Settings card combining:
 * - App UI Language (English / Marathi)
 * - Menu/Items Language (English / Marathi)
 */
const MenuLanguageSettings = ({ collapsible = true, defaultExpanded = false }) => {
  const { language, setLanguage, menuLanguage, setMenuLanguage, t } = useLanguage();
  const [isExpanded, setIsExpanded] = useState(collapsible ? defaultExpanded : true);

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
    <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--bg-border)', borderRadius: '24px', padding: '18px 22px', boxSizing: 'border-box' }}>
      <div
        onClick={collapsible ? () => setIsExpanded(prev => !prev) : undefined}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          cursor: collapsible ? 'pointer' : 'default',
          userSelect: 'none'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <div style={{ width: '38px', height: '38px', borderRadius: '12px', backgroundColor: 'rgba(14, 165, 233, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0ea5e9', flexShrink: 0 }}>
            <Globe size={20} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: 'var(--text-primary)' }}>
              {t('profile_language_settings', 'Language Settings')}
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {`App UI: ${language === 'mr' ? 'Marathi' : 'English'} · Menu/Items: ${menuLanguage === 'mr' ? 'Marathi' : 'English'}`}
            </p>
          </div>
        </div>

        {collapsible && (
          <button
            type="button"
            aria-label={isExpanded ? 'Collapse Language Settings' : 'Expand Language Settings'}
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded(prev => !prev);
            }}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              border: '1px solid var(--bg-border)',
              backgroundColor: 'var(--bg-base)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0
            }}
          >
            {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        )}
      </div>

      {isExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', marginTop: '18px', paddingTop: '16px', borderTop: '1px solid var(--bg-border)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
              <Globe size={16} color="#0ea5e9" />
              <span>App UI Language</span>
            </div>
            {renderTogglePair(language, setLanguage)}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '14px', borderTop: '1px solid var(--bg-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
              <Utensils size={16} color="#10b981" />
              <span>Menu/Items Language</span>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {t('profile_menu_language_desc', 'Applies to menu items, item search, KOT printing, and final bill printing.')}
            </p>
            {renderTogglePair(menuLanguage, setMenuLanguage)}
          </div>
        </div>
      )}
    </div>
  );
};

export default MenuLanguageSettings;
