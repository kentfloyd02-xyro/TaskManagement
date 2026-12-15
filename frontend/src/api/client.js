import axios from 'axios';
import { dbUpsertAndDeduplicate, dbPutMany, dbGetUserByEmail } from '../db/indexedDB';
import { handleOfflineGet, handleOfflineMutation } from '../utils/offlineSync';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
});

// Helper to get active user
const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem('student_user') || sessionStorage.getItem('student_user');
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};

// Helper to check if current token is an offline IndexedDB session token
const isOfflineToken = (token) => typeof token === 'string' && token.startsWith('offline_token_');

// Public routes that are allowed to hit the server even with an offline token
const isPublicEndpoint = (url = '') =>
  url.startsWith('/auth/login') ||
  url.startsWith('/auth/register') ||
  url.startsWith('/auth/offline-accounts') ||
  url.startsWith('/auth/forgot-password') ||
  url.startsWith('/auth/reset-password') ||
  url.startsWith('/health');

// Deduplicated silent re-authentication when user is online but holding an offline_token_
let reauthPromise = null;
const trySilentReauth = async () => {
  if (!navigator.onLine) return { token: null, reason: 'offline' };
  if (reauthPromise) return reauthPromise;

  reauthPromise = (async () => {
    try {
      const currentUser = getCurrentUser();
      if (!currentUser?.email) return { token: null, reason: 'no_user' };

      const localRec = await dbGetUserByEmail(currentUser.email);
      if (!localRec?.password) return { token: null, reason: 'no_password' };

      const baseURL = import.meta.env.VITE_API_URL || '/api';
      const res = await axios.post(
        `${baseURL}/auth/login`,
        { email: localRec.email, password: localRec.password },
        { timeout: 15000 }
      );

      if (res.data?.success && res.data?.token) {
        const userData = res.data.user;
        if (userData?.email?.toLowerCase() === 'kentfloyd02@gmail.com') {
          userData.role = 'admin';
        }
        localStorage.setItem('student_token', res.data.token);
        localStorage.setItem('student_user', JSON.stringify(userData));
        sessionStorage.setItem('student_token', res.data.token);
        sessionStorage.setItem('student_user', JSON.stringify(userData));
        window.dispatchEvent(new CustomEvent('student-planner-token-upgraded', { detail: { token: res.data.token, user: userData } }));
        return { token: res.data.token, reason: 'ok' };
      }
      return { token: null, reason: 'invalid_creds' };
    } catch (err) {
      if (!err.response || err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED' || [502, 503, 504].includes(err.response?.status)) {
        return { token: null, reason: 'server_unreachable' };
      }
      return { token: null, reason: 'auth_failed' };
    } finally {
      reauthPromise = null;
    }
  })();

  return reauthPromise;
};

// Request interceptor to inject JWT bearer token (and seamlessly upgrade offline_token when online)
api.interceptors.request.use(
  async (config) => {
    let token = localStorage.getItem('student_token') || sessionStorage.getItem('student_token');
    const url = config.url || '';

    // If holding an offline token while online, attempt silent upgrade to real JWT first!
    let reauthReason = 'offline';
    if (isOfflineToken(token) && !isPublicEndpoint(url) && navigator.onLine) {
      const upgraded = await trySilentReauth();
      if (upgraded.token) {
        token = upgraded.token;
      } else {
        reauthReason = upgraded.reason;
      }
    }

    // If still in an offline session and calling a protected endpoint,
    // serve directly from IndexedDB without sending a fake token to the server.
    if (isOfflineToken(token) && !isPublicEndpoint(url)) {
      config.adapter = async () => {
        const currentUser = getCurrentUser();
        const method = (config.method || 'get').toUpperCase();

        if (method === 'GET') {
          const offlineRes = await handleOfflineGet(url, currentUser);
          if (offlineRes) {
            return {
              ...offlineRes,
              status: 200,
              statusText: 'OK (Offline Session)',
              headers: {},
              config,
            };
          }
          return {
            data: { success: true, data: [], isOffline: true },
            status: 200,
            statusText: 'OK (Offline Empty Fallback)',
            headers: {},
            config,
          };
        }

        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
          let payload = config.data;
          if (typeof payload === 'string') {
            try {
              payload = JSON.parse(payload);
            } catch (e) {}
          }
          const offlineRes = await handleOfflineMutation(method, url, payload, currentUser);
          if (offlineRes) {
            return {
              ...offlineRes,
              status: 200,
              statusText: 'OK (Offline Mutation)',
              headers: {},
              config,
            };
          }
        }

        let clearMessage = 'Walang internet connection. Kailangan ng internet para sa AI feature na ito.';
        if (navigator.onLine) {
          if (reauthReason === 'server_unreachable') {
            clearMessage =
              'May internet ka, pero hindi makakonekta sa backend server (maaaring naka-sleep o hindi pa naka-start ang server). Pakisubukan muli makalipas ang ilang segundo.';
          } else {
            clearMessage =
              'Naka-Offline Session ka pa mula sa huling login. Mag-logout muna at mag-login ulit habang online para ma-activate ang AI Reviewer.';
          }
        }

        return {
          data: { success: false, message: clearMessage, isOffline: true },
          status: 200,
          statusText: 'OK (Offline Notice)',
          headers: {},
          config,
        };
      };
      return config;
    }

    if (token && !isOfflineToken(token)) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Natural key extractors for deduplication
const taskNaturalKey = (t) => `${(t.title || '').trim().toLowerCase()}_${t.academicPeriod || ''}`;
const schedNaturalKey = (s) =>
  `${(s.subjectCode || s.subjectName || '').trim().toLowerCase()}_${(s.days || []).join('-')}_${s.startTime || ''}`;
const subNaturalKey = (s) => `${(s.code || s.name || '').trim().toLowerCase()}`;
const revNaturalKey = (r) => `${(r.title || r.subject || '').trim().toLowerCase()}_${r.category || ''}`;

// Response interceptor
api.interceptors.response.use(
  (response) => {
    // Background auto-cache and deduplicate into IndexedDB on successful GET
    const url = response.config?.url || '';
    if (response.config?.method?.toLowerCase() === 'get' && response.data) {
      try {
        if (url.startsWith('/tasks')) {
          const list = response.data.data || response.data.tasks;
          if (Array.isArray(list)) {
            dbUpsertAndDeduplicate('tasks', list, taskNaturalKey).catch(() => {});
          }
        } else if (url.startsWith('/schedule')) {
          const list = response.data.schedules || response.data.data;
          if (Array.isArray(list)) {
            dbUpsertAndDeduplicate('schedules', list, schedNaturalKey).catch(() => {});
          }
        } else if (url.startsWith('/subjects')) {
          const list = response.data.data || response.data.subjects;
          if (Array.isArray(list)) {
            dbUpsertAndDeduplicate('subjects', list, subNaturalKey).catch(() => {});
          }
        } else if (url.startsWith('/reviewer/materials')) {
          const mats = response.data.data || response.data.materials;
          if (Array.isArray(mats)) {
            dbUpsertAndDeduplicate('reviewers', mats, revNaturalKey).catch(() => {});
          }
        }
      } catch (e) {}
    }
    return response;
  },
  async (error) => {
    const config = error.config;

    // Handle 401 Unauthorized safely
    if (error.response && error.response.status === 401) {
      const reqUrl = config?.url || '';
      const activeToken = localStorage.getItem('student_token') || sessionStorage.getItem('student_token');
      const sentAuthHeader = config?.headers?.Authorization || '';
      const sentToken = sentAuthHeader.startsWith('Bearer ') ? sentAuthHeader.slice(7) : '';

      // 1. Do not clear session if the 401 came from login/register endpoints
      // 2. Do not log out if user is currently using an offline IndexedDB session
      // 3. Do not let a stale/outdated request wipe out a newly logged-in session token
      const isAuthAction = reqUrl.startsWith('/auth/login') || reqUrl.startsWith('/auth/register');
      const isStaleRequest = activeToken && sentToken && activeToken !== sentToken;

      if (!isAuthAction && !isOfflineToken(activeToken) && !isStaleRequest) {
        localStorage.removeItem('student_token');
        localStorage.removeItem('student_user');
        sessionStorage.removeItem('student_token');
        sessionStorage.removeItem('student_user');
        if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
          window.location.href = '/login';
        }
      }
      return Promise.reject(error);
    }

    // Check if network error, timeout, server 502/503/504, or offline
    const isNetworkOrServerError =
      !error.response ||
      error.code === 'ERR_NETWORK' ||
      error.code === 'ECONNABORTED' ||
      [502, 503, 504].includes(error.response?.status) ||
      !navigator.onLine;

    if (isNetworkOrServerError && config) {
      const currentUser = getCurrentUser();
      const method = (config.method || 'get').toUpperCase();
      const url = config.url || '';

      try {
        if (method === 'GET') {
          const offlineRes = await handleOfflineGet(url, currentUser);
          if (offlineRes) {
            console.warn(`[IndexedDB Offline Fallback] Served ${url} from local storage`);
            return Promise.resolve({
              ...offlineRes,
              status: 200,
              statusText: 'OK (Offline IndexedDB)',
              headers: {},
              config,
            });
          }
        } else if (['POST', 'PUT', 'DELETE'].includes(method)) {
          let payload = config.data;
          if (typeof payload === 'string') {
            try {
              payload = JSON.parse(payload);
            } catch (e) {}
          }
          const offlineRes = await handleOfflineMutation(method, url, payload, currentUser);
          if (offlineRes) {
            console.warn(`[IndexedDB Offline Fallback] Mutated ${url} into local storage`);
            return Promise.resolve({
              ...offlineRes,
              status: 200,
              statusText: 'OK (Offline IndexedDB)',
              headers: {},
              config,
            });
          }
        }
      } catch (fallbackErr) {
        console.error('Offline fallback execution error:', fallbackErr);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
