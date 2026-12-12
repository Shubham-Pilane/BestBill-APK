// Utility to synchronize DELETE operations with DeletePasswordModal
let activeHandler = null;

export const registerDeletePasswordHandler = (fn) => {
  activeHandler = fn;
  return () => {
    if (activeHandler === fn) activeHandler = null;
  };
};

export const requestDeletePassword = () => {
  return new Promise((resolve, reject) => {
    if (typeof activeHandler === 'function') {
      activeHandler(resolve, reject);
    } else {
      const err = new Error('Delete confirmation UI unavailable');
      err.isDeleteCancelled = true;
      reject(err);
    }
  });
};
