import { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

import { toast } from 'react-hot-toast';
import api from '../services/api';
import { App as CapacitorApp } from '@capacitor/app';
import ExitConfirmModal from './ExitConfirmModal';
import ConfirmModal from './ConfirmModal';
import { clearAllLocalData } from '../db/localDb';
import { 
  LayoutDashboard, 
  UtensilsCrossed, 
  LogOut, 
  Trash2,
  UserCircle, 
  History, 
  Wallet, 
  Menu, 
  X, 
  Bell,
  ShieldCheck,
  ChefHat,
  Headset,
  Phone,
  Mail,
  Boxes,
  AlertTriangle,
  Ban,
  Receipt,
  Globe
} from 'lucide-react';

const playInternalChime = () => {
    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const playNote = (freq, startTime, duration) => {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.className = "generated-note";
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, startTime);
            gain.gain.setValueAtTime(0.1, startTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(startTime);
            osc.stop(startTime + duration);
        };
        const now = audioCtx.currentTime;
        playNote(880, now, 0.4);      
        playNote(1108.73, now + 0.1, 0.4); 
        playNote(1318.51, now + 0.2, 0.6); 
    } catch (e) { console.error("Audio Error:", e); }
};

const Layout = ({ children }) => {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();

  const location = useLocation();
  const isWaiter = user?.role === 'waiter';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showSupport, setShowSupport] = useState(false);

  const getNavName = (path, defaultName) => {
    switch (path) {
      case '/': return t('nav_dashboard', defaultName);
      case '/menu': return t('nav_menu_management', defaultName);
      case '/kitchen-kot': return t('nav_kitchen_kot', defaultName);
      case '/history': return t('nav_billing_history', defaultName);
      case '/cancel-orders': return t('nav_cancel_orders', defaultName);
      case '/expenses': return t('nav_expense', defaultName);
      case '/credit': return t('nav_credit_management', defaultName);
      case '/inventory': return t('nav_inventory', defaultName);
      case '/profile': return t('nav_profile_settings', defaultName);
      default: return defaultName;
    }
  };

  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  useEffect(() => {
    let sub = null;
    const setupBackButton = async () => {
      try {
        if (window.Capacitor && window.Capacitor.isNativePlatform()) {
          sub = await CapacitorApp.addListener('backButton', () => {
            setShowExitConfirm(true);
          });
        }
      } catch (e) {
        console.error('BackButton listener error:', e);
      }
    };
    setupBackButton();
    return () => {
      if (sub && typeof sub.remove === 'function') {
        sub.remove();
      }
    };
  }, []);

  const handleConfirmExit = () => {
    setShowExitConfirm(false);
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
      CapacitorApp.exitApp();
    } else {
      window.history.back();
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (isDeletingAccount) return;
    setIsDeletingAccount(true);
    try {
      await clearAllLocalData();
      setShowDeleteConfirm(false);
      logout();
      window.location.hash = '#/login';
      window.location.reload();
    } catch (err) {
      console.error('Account deletion error:', err);
      toast.error('Failed to erase local account data.');
      setIsDeletingAccount(false);
    }
  };

  const inventoryEnabled = user?.inventoryEnabled !== false;

  const baseNavItems = isWaiter 
      ? [
          { name: 'Table Dashboard', path: '/', icon: <LayoutDashboard size={20} /> },
          { name: 'Profile Settings', path: '/profile', icon: <UserCircle size={20} /> },
        ]
      : [
          { name: 'Table Dashboard', path: '/', icon: <LayoutDashboard size={20} /> },
          { name: 'Manage Menu', path: '/menu', icon: <UtensilsCrossed size={20} /> },
          { name: 'Kitchen KOT', path: '/kitchen-kot', icon: <ChefHat size={20} /> },
          { name: 'Billing History', path: '/history', icon: <History size={20} /> },
          { name: 'Cancel Orders', path: '/cancel-orders', icon: <Ban size={20} /> },
          { name: 'Expense Management', path: '/expenses', icon: <Receipt size={20} /> },
          { name: 'Credit Management', path: '/credit', icon: <Wallet size={20} /> },
          { name: 'Inventory Management', path: '/inventory', icon: <Boxes size={20} /> },
          { name: 'Profile Settings', path: '/profile', icon: <UserCircle size={20} /> },
        ];

  const simpleKotEnabled = user?.simpleKotEnabled || user?.kotEnabled || false;
  const cancelOrdersEnabled = user?.cancelOrdersEnabled === true;

  const navItems = baseNavItems.filter(item => {
    if (item.path === '/kitchen-kot' && !simpleKotEnabled) return false;
    if (item.path === '/cancel-orders' && !cancelOrdersEnabled) return false;
    if (item.path === '/inventory' && !inventoryEnabled) return false;
    return true;
  });

  const showLockedModuleToast = () => {
    const msg = import.meta.env.VITE_BUILD_TARGET === 'playstore'
      ? "This module is not enabled in your organization's license profile. Contact your BestBill administrator."
      : "You need license for that to unlock this feature. Contact BestBill Solutions: 9822401802";
    toast.error(msg, {
      style: {
        borderRadius: '12px',
        background: 'var(--bg-card)',
        color: '#fff',
        border: '1px solid #ef4444',
        fontWeight: '900',
        fontSize: '14px'
      }
    });
  };

  const handleNavClick = (e, item) => {
    if (item.path === '/kitchen-kot' && !simpleKotEnabled) {
      e.preventDefault();
      showLockedModuleToast();
      return;
    }
    if (item.path === '/inventory' && !inventoryEnabled) {
      e.preventDefault();
      showLockedModuleToast();
      return;
    }
    setMobileMenuOpen(false);
  };


  return (
    <div style={{display: 'flex', minHeight: '100vh', backgroundColor: 'var(--bg-layout)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div 
          onClick={() => setMobileMenuOpen(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(2, 6, 23, 0.8)', backdropFilter: 'blur(4px)', zIndex: 150 }}
        />
      )}

      {/* Sidebar */}
      <aside 
        style={{ 
          width: '280px', 
          backgroundColor: 'var(--bg-card)', 
          borderRight: '1px solid var(--bg-border)', 
          display: 'flex', 
          flexDirection: 'column', 
          position: 'fixed', 
          top: 0, 
          left: 0,
          bottom: 0,
          height: '100vh', 
          zIndex: 200,
          transition: 'transform 0.3s ease',
          transform: mobileMenuOpen ? 'translateX(0)' : 'translateX(-100%)',
          overflowY: 'auto'
        }} 
        className="sidebar-responsive"
      >
        <div style={{ padding: '40px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <img src="/logo.svg" alt="BestBill Logo" style={{ width: '48px', height: '48px', objectFit: 'contain' }} />
            <h1 style={{ fontSize: '28px', fontWeight: 900, margin: 0 }}>Best<span style={{ color: '#38bdf8' }}>Bill</span></h1>
          </div>
          {/* Close button only for mobile */}
          <button className="mobile-only" onClick={() => setMobileMenuOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)' }}>
            <X size={24} />
          </button>
        </div>

        <nav style={{ flex: 1, padding: '0 24px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {navItems.map((item) => (
            <Link 
              key={item.path} 
              to={item.path} 
              onClick={(e) => handleNavClick(e, item)}
              style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px 20px', borderRadius: '14px', textDecoration: 'none', color: location.pathname === item.path ? '#0ea5e9' : 'var(--text-secondary)', backgroundColor: location.pathname === item.path ? 'rgba(14, 165, 233, 0.1)' : 'transparent', fontWeight: 700, fontSize: '16px' }}
            >
              {item.icon}
              <span style={{ flex: 1 }}>{getNavName(item.path, item.name)}</span>
              {(item.path === '/orders') && pendingGuestOrders > 0 && (
                <span style={{ backgroundColor: '#ef4444', color: 'white', fontSize: '11px', fontWeight: 900, padding: '2px 8px', borderRadius: '100px' }}>{pendingGuestOrders}</span>
              )}
            </Link>
          ))}
        </nav>

        {/* Customer Care */}
        <div style={{ padding: '0 24px', marginTop: '8px' }}>
          <button
            onClick={() => setShowSupport(!showSupport)}
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 20px', borderRadius: '14px', backgroundColor: showSupport ? 'rgba(14, 165, 233, 0.1)' : 'transparent', border: 'none', cursor: 'pointer', color: showSupport ? '#0ea5e9' : 'var(--text-secondary)', fontWeight: 700, fontSize: '16px', textAlign: 'left' }}
          >
            <Headset size={20} />
            <span style={{ flex: 1 }}>{t('customer_care', 'Customer Care')}</span>
          </button>
          {showSupport && (
            <div style={{ backgroundColor: 'rgba(14, 165, 233, 0.05)', borderRadius: '14px', padding: '16px', border: '1px solid rgba(14, 165, 233, 0.1)', marginTop: '6px', animation: 'fadeIn 0.2s ease' }}>
              <p style={{ color: 'var(--text-secondary)', fontSize: '11px', fontWeight: 700, margin: '0 0 8px 0', lineHeight: '1.5' }}><span style={{ color: 'var(--text-primary)' }}>BestBill Solutions Pvt Ltd</span></p>
              <a href="tel:+919822401802" style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: '11px', fontWeight: 700, textDecoration: 'none', marginBottom: '4px' }}>
                <Phone size={12} style={{ color: '#10b981' }} /> +91 9822401802
              </a>
              <a href="mailto:bestbillsolutions@gmail.com" style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: '11px', fontWeight: 700, textDecoration: 'none' }}>
                <Mail size={12} style={{ color: '#f59e0b' }} /> bestbillsolutions@gmail.com
              </a>
              <p style={{ color: 'var(--text-muted)', fontSize: '10px', fontWeight: 600, margin: '10px 0 0 0', lineHeight: '1.5' }}>{t('customer_care_desc', 'For any support, queries, or technical assistance, please contact us.')}</p>
            </div>
          )}
        </div>

        <div style={{ padding: '16px 24px 24px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <button onClick={logout} style={{ width: '100%', padding: '14px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderRadius: '12px', border: '1px solid rgba(239, 68, 68, 0.3)', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
            <LogOut size={18} /> {t('nav_logout', 'Sign Out')}
          </button>
          {!isWaiter && (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              style={{
                width: '100%',
                padding: '10px 12px',
                backgroundColor: 'transparent',
                color: 'var(--text-muted)',
                borderRadius: '10px',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <Trash2 size={14} /> {t('nav_delete_account', 'Delete Account & Data')}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="main-content-wrapper" style={{ flex: 1, display: 'flex', flexDirection: 'column', width: '100%', minWidth: 0 }}>
        {user?.licenseWarning && (
          <div style={{ backgroundColor: '#fef2f2', borderBottom: '1px solid #fecaca', padding: '12px 24px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', zIndex: 101 }}>
            <AlertTriangle size={20} color="#ef4444" />
            <div style={{ color: '#991b1b', fontSize: '13px', fontWeight: 600, lineHeight: '1.4' }}>
              <span style={{ fontWeight: 800 }}>License Verification Required:</span> Your application has not been connected to the internet for the last {user.offlineDays || 25} days. Please connect to the internet for at least 2 minutes to verify your license. Otherwise, you will lose access in {30 - (user.offlineDays || 25)} days. {import.meta.env.VITE_BUILD_TARGET === 'playstore' ? <>Contact your <strong>BestBill administrator</strong> if verification fails.</> : <>For any queries, contact <strong>BestBill Solutions</strong> at <strong>9822401802</strong>.</>}
            </div>
          </div>
        )}
        <header className="responsive-header" style={{ minHeight: '84px', height: 'auto', backgroundColor: 'var(--bg-card)', paddingTop: 'max(40px, env(safe-area-inset-top, 40px))', paddingBottom: '14px', paddingLeft: '20px', paddingRight: '20px', display: 'none', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--bg-border)', position: 'sticky', top: 0, zIndex: 100 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button onClick={() => setMobileMenuOpen(true)} style={{color: 'var(--text-primary)', background: 'var(--border-rgba-05)', border: '1px solid var(--border-rgba-1)', padding: '10px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Menu size={24} />
            </button>
            <h1 style={{ fontSize: '20px', fontWeight: 900, margin: 0 }}>Best<span style={{ color: '#38bdf8' }}>Bill</span></h1>
          </div>
          {user && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Link to="/profile" style={{ display: 'block', textDecoration: 'none', cursor: 'pointer' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--bg-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #334155' }}>
                   <UserCircle size={20} color="var(--text-secondary)" />
                </div>
              </Link>
            </div>
          )}
        </header>

        <main style={{ flex: 1, padding: '40px' }} className="main-responsive">{children}</main>
      </div>

      <style>{`
        @media (min-width: 1025px), (min-width: 769px) and (orientation: landscape) {
          .sidebar-responsive {
            transform: translateX(0) !important;
            position: fixed !important;
            top: 0 !important;
            left: 0 !important;
            bottom: 0 !important;
            height: 100vh !important;
            z-index: 200 !important;
          }
          .main-content-wrapper {
            margin-left: 280px !important;
            width: calc(100% - 280px) !important;
          }
          .responsive-header {
            display: none !important;
          }
          .mobile-only {
            display: none !important;
          }
        }
        @media (max-width: 768px), (max-width: 1024px) and (orientation: portrait) {
          .responsive-header {
            display: flex !important;
            position: fixed !important;
            top: 0 !important;
            left: 0 !important;
            right: 0 !important;
            width: 100% !important;
            z-index: 999 !important;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08) !important;
          }
          .main-responsive {
            padding-top: calc(max(40px, env(safe-area-inset-top, 40px)) + 68px) !important;
            padding-left: 16px !important;
            padding-right: 16px !important;
            padding-bottom: 24px !important;
          }
          .sidebar-responsive {
            width: 280px !important;
            position: fixed !important;
            top: 0 !important;
            left: 0 !important;
            bottom: 0 !important;
            height: 100vh !important;
            z-index: 2000 !important;
          }
          .main-content-wrapper {
            margin-left: 0 !important;
            width: 100% !important;
          }
        }
      `}</style>
      <ExitConfirmModal 
        isOpen={showExitConfirm} 
        onConfirm={handleConfirmExit} 
        onCancel={() => setShowExitConfirm(false)} 
      />
      <ConfirmModal
        isOpen={showDeleteConfirm}
        title={t('delete_account_title', 'Delete Account & All Local Data?')}
        message={t('delete_account_message', 'This permanently erases your hotel profile, menu items, billing history, and local database from this device. This cannot be undone.')}
        confirmText={isDeletingAccount ? 'Deleting...' : t('delete_account_confirm', 'Delete Account & Erase Data')}
        onConfirm={handleConfirmDeleteAccount}
        onCancel={() => !isDeletingAccount && setShowDeleteConfirm(false)}
      />
    </div>
  );
};
export default Layout;
export { playInternalChime };
