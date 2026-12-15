import { initDb, query, getActiveHotelId, saveDbFileNow } from '../db/localDb';

export const INITIAL_INTERNAL_ACCESS_CODE = '9095';

const resolveHotelId = (hotelId) => Number(hotelId || getActiveHotelId() || 1);

const notifyStatusChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('internal-passwords-updated'));
  }
};

export const verifyInitialAccessPassword = (password) => {
  return String(password ?? '').trim() === INITIAL_INTERNAL_ACCESS_CODE;
};

const getRecord = async (hotelId = null) => {
  await initDb();
  const hid = resolveHotelId(hotelId);
  const res = await query(
    `SELECT billing_history_password, delete_password
     FROM internal_passwords
     WHERE hotel_id = $1
     LIMIT 1`,
    [hid]
  );
  return {
    hotelId: hid,
    billingHistoryPassword: String(res.rows[0]?.billing_history_password || ''),
    deletePassword: String(res.rows[0]?.delete_password || '')
  };
};

export const getInternalPasswordStatus = async (hotelId = null) => {
  const rec = await getRecord(hotelId);
  return {
    hasBillingHistoryPassword: Boolean(rec.billingHistoryPassword),
    hasDeletePassword: Boolean(rec.deletePassword),
    hasBillingPassword: Boolean(rec.billingHistoryPassword)
  };
};

export const verifyInternalPassword = async ({ type, password, hotelId = null } = {}) => {
  const input = String(password ?? '').trim();
  if (type === 'initial') {
    const valid = verifyInitialAccessPassword(input);
    return { valid, message: valid ? 'Verified' : 'Invalid initial access password' };
  }

  const rec = await getRecord(hotelId);
  if (type === 'billing_history' || type === 'billing') {
    if (!rec.billingHistoryPassword) return { valid: true };
    const valid = input === rec.billingHistoryPassword;
    return { valid, message: valid ? 'Verified' : 'Incorrect Billing History password' };
  }

  if (type === 'delete') {
    if (!rec.deletePassword) return { valid: true };
    const valid = input === rec.deletePassword;
    return { valid, message: valid ? 'Verified' : 'Incorrect Delete password' };
  }

  return { valid: false, message: 'Unknown password type' };
};

/**
 * Save or update Billing History / Delete internal passwords.
 * Requires initial access password (9095). Omit a field (undefined) to keep existing value;
 * pass empty string '' (or clear flag) to remove protection for that operation.
 */
export const saveInternalPasswords = async ({
  initialPassword,
  billingHistoryPassword,
  deletePassword,
  hotelId = null
} = {}) => {
  if (!verifyInitialAccessPassword(initialPassword)) {
    const err = new Error('Invalid initial access password');
    err.status = 403;
    throw err;
  }

  const current = await getRecord(hotelId);
  const nextBilling =
    billingHistoryPassword !== undefined
      ? String(billingHistoryPassword).trim()
      : current.billingHistoryPassword;
  const nextDelete =
    deletePassword !== undefined
      ? String(deletePassword).trim()
      : current.deletePassword;

  await query(
    `INSERT INTO internal_passwords (hotel_id, billing_history_password, delete_password, updated_at)
     VALUES ($1, $2, $3, datetime('now', 'localtime'))
     ON CONFLICT(hotel_id) DO UPDATE SET
       billing_history_password = excluded.billing_history_password,
       delete_password = excluded.delete_password,
       updated_at = datetime('now', 'localtime')`,
    [current.hotelId, nextBilling, nextDelete]
  );

  await saveDbFileNow();
  notifyStatusChanged();

  return {
    success: true,
    hasBillingHistoryPassword: Boolean(nextBilling),
    hasDeletePassword: Boolean(nextDelete),
    hasBillingPassword: Boolean(nextBilling)
  };
};

/**
 * Forgot Billing History Password reset using initial access code (9095).
 */
export const resetBillingHistoryPassword = async ({
  initialPassword,
  newPassword = '',
  hotelId = null
} = {}) => {
  return saveInternalPasswords({
    initialPassword,
    billingHistoryPassword: String(newPassword ?? '').trim(),
    hotelId
  });
};
