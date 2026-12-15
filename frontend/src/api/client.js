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

// Request interceptor: STRICT Online vs Offline workflow
// Offline Mode ONLY activates when `!navigator.onLine` (browser actually offline).
api.interceptors.request.use(
  async (config) => {
    let token = localStorage.getItem('student_token') || sessionStorage.getItem('student_token');
    const url = config.url || '';

    // 1. ONLINE WORKFLOW: If user is online and still holds an old offline_token_,
    // automatically upgrade it to a real JWT token before sending the request.
    let reauthReason = 'ok';
    if (navigator.onLine && isOfflineToken(token) && !isPublicEndpoint(url)) {
      const upgraded = await trySilentReauth();
      if (upgraded.token) {
        token = upgraded.token;
      } else {
        reauthReason = upgraded.reason;
      }
    }

    // 2. STRICT OFFLINE WORKFLOW: Only activate Offline IndexedDB adapter when `!navigator.onLine`
    // (or if an un-upgradable offline_token_ would otherwise trigger a 401 loop).
    if ((!navigator.onLine || isOfflineToken(token)) && !isPublicEndpoint(url)) {
      config.adapter = async () => {
        const currentUser = getCurrentUser();
        const method = (config.method || 'get').toUpperCase();

        // If actually offline, serve cached data & queue mutations cleanly
        if (!navigator.onLine) {
          if (method === 'GET') {
            const offlineRes = await handleOfflineGet(url, currentUser);
            if (offlineRes) {
              return {
                ...offlineRes,
                status: 200,
                statusText: 'OK (Offline Mode)',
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
                statusText: 'OK (Offline Queued)',
                headers: {},
                config,
              };
            }
          }

          return {
            data: {
              success: false,
              message: 'Walang internet connection. Kailangan ng internet para sa AI feature na ito.',
              isOffline: true,
            },
            status: 200,
            statusText: 'OK (Offline Notice)',
            headers: {},
            config,
          };
        }

        // Online, but stuck on an old offline_token_ that couldn't auto-upgrade:
        // Allow local reads, but give a clear online server/re-login message for AI/online mutations.
        if (method === 'GET') {
          const offlineRes = await handleOfflineGet(url, currentUser);
          if (offlineRes) {
            return { ...offlineRes, status: 200, statusText: 'OK (Cached)', headers: {}, config };
          }
          return { data: { success: true, data: [] }, status: 200, statusText: 'OK', headers: {}, config };
        }

        const msg =
          reauthReason === 'server_unreachable'
            ? 'Hindi makakonekta sa backend server (maaaring nagwa-warm up pa). Pakisubukan muli makalipas ang ilang segundo.'
            : 'Kailangang i-refresh ang iyong online session. Mag-logout muna at mag-login ulit habang online.';

        return {
          data: { success: false, message: msg },
          status: 200,
          statusText: 'OK (Session Notice)',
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

    // STRICT OFFLINE FALLBACK: Only fall back to IndexedDB when actually offline (!navigator.onLine)
    const isActuallyOffline = !navigator.onLine;

    if (isActuallyOffline && config) {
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
