import axios from 'axios';
import { registerPlugin } from '@capacitor/core';
import { handleRequest } from './localRouter';
import {
  getInternalPasswordStatus,
  verifyInternalPassword,
  saveInternalPasswords,
  resetBillingHistoryPassword
} from './internalPasswordService';
import { requestDeletePassword } from '../utils/deleteAuth';
import { updateBillPaymentDetailsInDb } from '../db/localDb';

const normalizeApiPath = (rawUrl = '') => {
  let path = String(rawUrl || '').split('?')[0];
  if (path.startsWith('http://') || path.startsWith('https://')) {
    const match = path.match(/\/api(\/.*)$/);
    path = match ? match[1] : path;
  } else if (path.startsWith('/api')) {
    path = path.substring(4);
  }
  if (!path.startsWith('/')) path = '/' + path;
  return path.replace(/\/+$/, '') || '/';
};

const isProtectedDeleteRoute = (method, rawUrl = '') => {
  if (String(method || 'get').toLowerCase() !== 'delete') return false;
  const path = normalizeApiPath(rawUrl);
  if (/^\/tables\/\d+$/.test(path)) return true;
  return (
    path.startsWith('/menu/') ||
    path.startsWith('/expenses/') ||
    path.startsWith('/inventory/') ||
    path.startsWith('/credit/') ||
    path.startsWith('/bills/') ||
    path.startsWith('/rooms/') ||
    path.startsWith('/cancel-orders/') ||
    path.startsWith('/hotel/waiters/') ||
    path === '/hotel/clear-test-data'
  );
};

const handleInternalPasswordRoute = async (method, url, data) => {
  const path = normalizeApiPath(url);
  if (!path.startsWith('/hotel/internal-passwords')) return null;

  const m = String(method || 'get').toLowerCase();
  if (m === 'get' && path === '/hotel/internal-passwords/status') {
    return { status: 200, data: await getInternalPasswordStatus() };
  }
  if (m === 'post' && path === '/hotel/internal-passwords/verify') {
    const res = await verifyInternalPassword(data || {});
    return res.valid
      ? { status: 200, data: res }
      : { status: 403, data: { message: res.message || 'Incorrect password', ...res } };
  }
  if (m === 'post' && path === '/hotel/internal-passwords/save') {
    try {
      const saved = await saveInternalPasswords(data || {});
      return { status: 200, data: saved };
    } catch (err) {
      return { status: err.status || 403, data: { message: err.message || 'Failed to save' } };
    }
  }
  if (m === 'post' && path === '/hotel/internal-passwords/reset-billing') {
    try {
      const saved = await resetBillingHistoryPassword(data || {});
      return { status: 200, data: saved };
    } catch (err) {
      return { status: err.status || 403, data: { message: err.message || 'Reset failed' } };
    }
  }
  return null;
};

const LocalWebServer = registerPlugin('LocalWebServer');

let apiBaseURL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
  const host = window.location.hostname;
  if (host && host !== 'localhost' && host !== '127.0.0.1') {
    apiBaseURL = `${window.location.protocol}//${window.location.host}/api`;
  }
}

const api = axios.create({
  baseURL: apiBaseURL,
});

if (typeof window !== 'undefined') {
  window.executeApiBridge = async (reqId, method, path, bodyStr, authHeader) => {
    try {
      let data = bodyStr;
      if (typeof bodyStr === 'string' && bodyStr.trim()) {
        try { data = JSON.parse(bodyStr); } catch (e) {}
      }
      const headers = {};
      if (authHeader && authHeader.trim()) {
        headers['authorization'] = authHeader.trim();
        headers['Authorization'] = authHeader.trim();
      }
      const res = await handleRequest(method, path, data, headers);
      const resDataStr = typeof res.data === 'object' ? JSON.stringify(res.data) : String(res.data || '');
      await LocalWebServer.setApiResponse({
        reqId,
        status: res.status || 200,
        data: resDataStr
      });
    } catch (err) {
      await LocalWebServer.setApiResponse({
        reqId,
        status: 500,
        data: JSON.stringify({ message: err.message || 'Bridge Error' })
      });
    }
  };
}

const isNativeApp = typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform();

if (isNativeApp) {
  // Configure Axios Custom Adapter for standalone mobile offline usage
  api.defaults.adapter = async function(config) {
    try {
      let url = config.url || '';
      
      // Resolve relative URL
      if (url.startsWith('http://') || url.startsWith('https://')) {
        const match = url.match(/\/api(\/.*)$/);
        if (match) {
          url = match[1];
        }
      } else {
        if (url.startsWith('/api')) {
          url = url.substring(4);
        }
        if (config.baseURL && url.startsWith(config.baseURL)) {
          url = url.substring(config.baseURL.length);
        }
      }
      
      // Strip trailing/leading slashes to match router
      if (!url.startsWith('/')) {
        url = '/' + url;
      }

      if (config.params) {
        const searchParams = new URLSearchParams(config.params).toString();
        if (searchParams) {
          url += (url.includes('?') ? '&' : '?') + searchParams;
        }
      }

      let data = config.data;
      if (data instanceof FormData) {
        const plain = {};
        data.forEach((val, key) => {
          plain[key] = val;
        });
        data = plain;
      } else if (data && typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch (e) {}
      }

      const internalResp = await handleInternalPasswordRoute(config.method || 'get', url, data);
      const response = internalResp || await handleRequest(config.method || 'get', url, data, config.headers);

      // Resolve successfully if status code is in 2xx range
      if (response.status >= 200 && response.status < 300) {
        if (String(config.method || 'get').toLowerCase() === 'put' && data?.payment_method) {
          const putBillMatch = normalizeApiPath(url).match(/^\/bills\/(\d+)$/);
          if (putBillMatch) {
            const updatedPayment = await updateBillPaymentDetailsInDb(Number(putBillMatch[1]), data, response.data);
            if (updatedPayment && typeof response.data === 'object' && response.data !== null) {
              response.data = { ...response.data, ...updatedPayment };
            } else if (updatedPayment) {
              response.data = { id: Number(putBillMatch[1]), ...updatedPayment };
            }
          }
        }
        return {
          data: response.data,
          status: response.status,
          statusText: 'OK',
          headers: {},
          config
        };
      } else {
        const err = new Error(response.data?.message || 'API Error');
        err.response = {
          status: response.status,
          data: response.data,
          headers: {},
          config
        };
        throw err;
      }
    } catch (err) {
      if (err.response) {
        return Promise.reject(err);
      }
      return Promise.reject({
        response: {
          status: 500,
          data: { message: 'Local router crash', error: err.message },
          config
        }
      });
    }
  };
}

// Add token to each request if it exists and enforce Delete Internal Password guard
api.interceptors.request.use(async (config) => {
  const token = localStorage.getItem('token');
  if (token && token !== 'undefined' && token !== 'null') {
    config.headers.Authorization = `Bearer ${token}`;
  }

  if (isProtectedDeleteRoute(config.method, config.url) && !config.headers['x-delete-password']) {
    try {
      const status = await getInternalPasswordStatus();
      if (status?.hasDeletePassword) {
        const verifiedPassword = await requestDeletePassword();
        config.headers['x-delete-password'] = verifiedPassword;
      }
    } catch (err) {
      return Promise.reject(err);
    }
  }

  return config;
});

// Handle 401 Unauthorized and 403 Plan Expired errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const msg = error.response?.data?.message;

    if (status === 401 || (status === 403 && (msg === 'PLAN_EXPIRED' || msg === 'OFFLINE_SUSPENDED' || msg === 'OFFLINE_LIMIT_REACHED' || msg === 'SERVICE_BLOCKED'))) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.protocol === 'file:' || window.location.href.includes('#')) {
        window.location.hash = '#/login';
      } else {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
