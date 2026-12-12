import { useState, useEffect, useRef } from 'react';
import { Lock, X, ShieldAlert, Eye, EyeOff } from 'lucide-react';
import { registerDeletePasswordHandler } from '../utils/deleteAuth';
import { verifyInternalPassword } from '../services/internalPasswordService';
import { useLanguage } from '../context/LanguageContext';

const DeletePasswordModal = () => {
  const { t } = useLanguage();
  const [requestState, setRequestState] = useState(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifying, setVerifying] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    return registerDeletePasswordHandler((resolve, reject) => {
      setPassword('');
      setShowPassword(false);
      setErrorMsg('');
      setVerifying(false);
      setRequestState({ resolve, reject });
    });
  }, []);

  useEffect(() => {
    if (requestState) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [requestState]);

  if (!requestState) return null;

  const handleCancel = () => {
    const err = new Error('Delete cancelled');
    err.isDeleteCancelled = true;
    requestState.reject(err);
    setRequestState(null);
    setPassword('');
    setErrorMsg('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!password.trim()) {
      setErrorMsg(t('enter_delete_password', 'Please enter the Delete password'));
      return;
    }

    setVerifying(true);
    setErrorMsg('');
    try {
      const res = await verifyInternalPassword({ type: 'delete', password });
      if (!res?.valid) {
        setErrorMsg(res?.message || t('incorrect_delete_password', 'Incorrect Delete password'));
        setVerifying(false);
        return;
      }
      const verifiedPassword = password;
      const resolver = requestState.resolve;
      setRequestState(null);
      setPassword('');
      resolver(verifiedPassword);
    } catch (err) {
      setErrorMsg(err?.message || 'Verification failed');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        backgroundColor: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={handleCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '400px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid rgba(244, 63, 94, 0.35)',
          borderRadius: '24px',
          padding: '24px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)',
          boxSizing: 'border-box'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '12px', backgroundColor: 'rgba(244, 63, 94, 0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f43f5e' }}>
              <ShieldAlert size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: 'var(--text-primary)' }}>
                {t('delete_password_required', 'Delete Password Required')}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {t('delete_password_prompt', 'Enter Delete password to authorize deletion')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            style={{ border: 'none', background: 'var(--bg-base)', color: 'var(--text-muted)', width: '32px', height: '32px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ position: 'relative' }}>
            <Lock size={16} style={{ position: 'absolute', left: '14px', top: '14px', color: 'var(--text-muted)' }} />
            <input
              ref={inputRef}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={t('enter_delete_password', 'Enter Delete Password')}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                backgroundColor: 'var(--bg-base)',
                border: `2px solid ${errorMsg ? '#f43f5e' : 'var(--bg-border)'}`,
                color: 'var(--text-primary)',
                borderRadius: '14px',
                padding: '12px 42px 12px 40px',
                fontSize: '14px',
                fontWeight: 700,
                outline: 'none'
              }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(prev => !prev)}
              style={{ position: 'absolute', right: '12px', top: '12px', border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {errorMsg && (
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#f43f5e', backgroundColor: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.25)', borderRadius: '10px', padding: '8px 12px' }}>
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={handleCancel}
              style={{ flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-secondary)', fontWeight: 800, fontSize: '13px', cursor: 'pointer' }}
            >
              {t('cancel', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={verifying}
              style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', backgroundColor: '#f43f5e', color: '#ffffff', fontWeight: 900, fontSize: '13px', cursor: verifying ? 'wait' : 'pointer' }}
            >
              {verifying ? t('verifying', 'Verifying...') : t('confirm_delete', 'Authorize Delete')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default DeletePasswordModal;
