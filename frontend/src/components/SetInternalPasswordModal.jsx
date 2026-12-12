import { useState, useEffect } from 'react';
import { Lock, KeyRound, ReceiptText, Trash2, X, Check, Eye, EyeOff, ArrowLeft, ShieldCheck } from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  getInternalPasswordStatus,
  saveInternalPasswords,
  verifyInitialAccessPassword
} from '../services/internalPasswordService';

/**
 * SetInternalPasswordModal
 * Placed under Profile Settings -> Modules and Licensing -> "Set Internal Password" button.
 * Step 1: Prompts for fixed initial access password (9095).
 * Step 2: Opens a clean window offering:
 *   - Set Password for Billing History
 *   - Set Password for Delete
 */
const SetInternalPasswordModal = ({ isOpen, onClose }) => {
  const [step, setStep] = useState('verify_initial'); // 'verify_initial' | 'options' | 'edit_billing' | 'edit_delete'
  const [initialCode, setInitialCode] = useState('');
  const [showInitial, setShowInitial] = useState(false);
  const [initialError, setInitialError] = useState('');

  const [status, setStatus] = useState({ hasBillingHistoryPassword: false, hasDeletePassword: false });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadStatus = async () => {
    try {
      const s = await getInternalPasswordStatus();
      setStatus({
        hasBillingHistoryPassword: Boolean(s.hasBillingHistoryPassword),
        hasDeletePassword: Boolean(s.hasDeletePassword)
      });
    } catch (e) {}
  };

  useEffect(() => {
    if (isOpen) {
      setStep('verify_initial');
      setInitialCode('');
      setInitialError('');
      setNewPassword('');
      setConfirmPassword('');
      setShowInitial(false);
      setShowNewPwd(false);
      loadStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleVerifyInitial = (e) => {
    e.preventDefault();
    if (!verifyInitialAccessPassword(initialCode)) {
      setInitialError('Incorrect initial access password.');
      return;
    }
    setInitialError('');
    setStep('options');
  };

  const openEditor = (targetStep) => {
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPwd(false);
    setStep(targetStep);
  };

  const handleSaveTarget = async (targetType, clearPassword = false) => {
    if (!clearPassword) {
      if (!newPassword.trim()) {
        toast.error('Please enter a password');
        return;
      }
      if (newPassword.trim() !== confirmPassword.trim()) {
        toast.error('Passwords do not match');
        return;
      }
    }

    setSaving(true);
    try {
      const value = clearPassword ? '' : newPassword.trim();
      const updated = await saveInternalPasswords({
        initialPassword: initialCode,
        ...(targetType === 'billing' ? { billingHistoryPassword: value } : { deletePassword: value })
      });
      setStatus({
        hasBillingHistoryPassword: Boolean(updated.hasBillingHistoryPassword),
        hasDeletePassword: Boolean(updated.hasDeletePassword)
      });
      toast.success(
        clearPassword
          ? `${targetType === 'billing' ? 'Billing History' : 'Delete'} password removed`
          : `${targetType === 'billing' ? 'Billing History' : 'Delete'} password saved!`
      );
      setStep('options');
    } catch (err) {
      toast.error(err?.message || 'Failed to update password');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9990,
        backgroundColor: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '440px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--bg-border)',
          borderRadius: '24px',
          padding: '24px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
          boxSizing: 'border-box'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '12px', backgroundColor: 'rgba(14, 165, 233, 0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0ea5e9' }}>
              <KeyRound size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: 'var(--text-primary)' }}>
                Set Internal Password
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {step === 'verify_initial'
                  ? 'Enter initial access password to continue'
                  : 'Configure Billing History & Delete protection'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: 'none', background: 'var(--bg-base)', color: 'var(--text-muted)', width: '32px', height: '32px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>

        {step === 'verify_initial' && (
          <form onSubmit={handleVerifyInitial} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ position: 'relative' }}>
              <Lock size={16} style={{ position: 'absolute', left: '14px', top: '14px', color: 'var(--text-muted)' }} />
              <input
                autoFocus
                type={showInitial ? 'text' : 'password'}
                value={initialCode}
                onChange={(e) => {
                  setInitialCode(e.target.value);
                  if (initialError) setInitialError('');
                }}
                placeholder="Enter Initial Access Password"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  backgroundColor: 'var(--bg-base)',
                  border: `2px solid ${initialError ? '#f43f5e' : 'var(--bg-border)'}`,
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
                onClick={() => setShowInitial(prev => !prev)}
                style={{ position: 'absolute', right: '12px', top: '12px', border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
              >
                {showInitial ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {initialError && (
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#f43f5e', backgroundColor: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.25)', borderRadius: '10px', padding: '8px 12px' }}>
                {initialError}
              </div>
            )}

            <button
              type="submit"
              style={{ width: '100%', padding: '12px', borderRadius: '14px', border: 'none', backgroundColor: '#0ea5e9', color: '#ffffff', fontWeight: 900, fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
            >
              <ShieldCheck size={18} /> Verify & Open Settings
            </button>
          </form>
        )}

        {step === 'options' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <button
              type="button"
              onClick={() => openEditor('edit_billing')}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '16px',
                borderRadius: '16px',
                border: '1px solid var(--bg-border)',
                backgroundColor: 'var(--bg-base)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: 'rgba(56, 189, 248, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#38bdf8' }}>
                  <ReceiptText size={20} />
                </div>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 900, color: 'var(--text-primary)' }}>
                    Set Password for Billing History
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
                    Lock Billing History reports & analytics
                  </div>
                </div>
              </div>
              <span style={{
                fontSize: '10px',
                fontWeight: 900,
                padding: '4px 8px',
                borderRadius: '8px',
                textTransform: 'uppercase',
                backgroundColor: status.hasBillingHistoryPassword ? 'rgba(16, 185, 129, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                color: status.hasBillingHistoryPassword ? '#10b981' : 'var(--text-muted)'
              }}>
                {status.hasBillingHistoryPassword ? 'Active' : 'Not Set'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => openEditor('edit_delete')}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '16px',
                borderRadius: '16px',
                border: '1px solid var(--bg-border)',
                backgroundColor: 'var(--bg-base)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: 'rgba(244, 63, 94, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f43f5e' }}>
                  <Trash2 size={20} />
                </div>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 900, color: 'var(--text-primary)' }}>
                    Set Password for Delete
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
                    Protect table, menu item & record deletions
                  </div>
                </div>
              </div>
              <span style={{
                fontSize: '10px',
                fontWeight: 900,
                padding: '4px 8px',
                borderRadius: '8px',
                textTransform: 'uppercase',
                backgroundColor: status.hasDeletePassword ? 'rgba(16, 185, 129, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                color: status.hasDeletePassword ? '#10b981' : 'var(--text-muted)'
              }}>
                {status.hasDeletePassword ? 'Active' : 'Not Set'}
              </span>
            </button>
          </div>
        )}

        {(step === 'edit_billing' || step === 'edit_delete') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveTarget(step === 'edit_billing' ? 'billing' : 'delete', false);
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <button
              type="button"
              onClick={() => setStep('options')}
              style={{ alignSelf: 'flex-start', border: 'none', background: 'none', color: '#38bdf8', fontSize: '12px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', padding: 0, marginBottom: '4px' }}
            >
              <ArrowLeft size={14} /> Back to Options
            </button>

            <div style={{ fontSize: '14px', fontWeight: 900, color: 'var(--text-primary)' }}>
              {step === 'edit_billing' ? 'Set Password for Billing History' : 'Set Password for Delete'}
            </div>

            <div style={{ position: 'relative' }}>
              <input
                autoFocus
                type={showNewPwd ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter New Password"
                style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', borderRadius: '12px', padding: '12px 42px 12px 14px', fontSize: '14px', fontWeight: 700, outline: 'none' }}
              />
              <button
                type="button"
                onClick={() => setShowNewPwd(prev => !prev)}
                style={{ position: 'absolute', right: '12px', top: '12px', border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
              >
                {showNewPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            <input
              type={showNewPwd ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm New Password"
              style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px', fontWeight: 700, outline: 'none' }}
            />

            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
              {((step === 'edit_billing' && status.hasBillingHistoryPassword) ||
                (step === 'edit_delete' && status.hasDeletePassword)) && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveTarget(step === 'edit_billing' ? 'billing' : 'delete', true)}
                  style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid rgba(244, 63, 94, 0.3)', backgroundColor: 'rgba(244, 63, 94, 0.1)', color: '#f43f5e', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
                >
                  Remove
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', backgroundColor: '#10b981', color: '#ffffff', fontWeight: 900, fontSize: '13px', cursor: saving ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <Check size={16} strokeWidth={3} /> {saving ? 'Saving...' : 'Save Password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default SetInternalPasswordModal;
