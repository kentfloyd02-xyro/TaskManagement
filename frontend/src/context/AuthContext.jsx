import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../api/client';
import {
  openDB,
  dbSaveUser,
  dbGetUserByEmail,
  dbVerifyOfflineCredentials,
  dbAddToSyncQueue,
  syncExistingAccountsFromCloud,
  syncAllMongoDBDataToIndexedDB,
} from '../db/indexedDB';
import { runBackgroundAutoSync } from '../utils/offlineSync';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('student_user') || sessionStorage.getItem('student_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.email && parsed.email.toLowerCase() === 'kentfloyd02@gmail.com') {
          parsed.role = 'admin';
        }
        return parsed;
      } catch (e) {
        return null;
      }
    }
    return null;
  });

  const [token, setToken] = useState(() => localStorage.getItem('student_token') || sessionStorage.getItem('student_token'));
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem('student_theme') || 'dark');

  // Helper: silently upgrade an offline_token_ session to a real JWT when server is reachable
  const tryUpgradeOfflineToken = async (currentUserObj) => {
    try {
      const currentTok = localStorage.getItem('student_token') || sessionStorage.getItem('student_token');
      if (!currentTok || !currentTok.startsWith('offline_token_') || !navigator.onLine) return false;

      const email = currentUserObj?.email;
      if (!email) return false;

      const localRec = await dbGetUserByEmail(email);
      if (!localRec || !localRec.password) return false;

      const res = await api.post('/auth/login', {
        email: localRec.email,
        password: localRec.password,
      });

      if (res.data?.success && res.data?.token) {
        const userData = res.data.user;
        if (userData.email && userData.email.toLowerCase() === 'kentfloyd02@gmail.com') {
          userData.role = 'admin';
        }
        localStorage.setItem('student_token', res.data.token);
        localStorage.setItem('student_user', JSON.stringify(userData));
        sessionStorage.setItem('student_token', res.data.token);
        sessionStorage.setItem('student_user', JSON.stringify(userData));
        setToken(res.data.token);
        setUser(userData);
        syncAllMongoDBDataToIndexedDB(api, userData).catch(() => {});
        return true;
      }
    } catch (e) {
      // Server still unreachable or credentials mismatch — keep offline session intact
    }
    return false;
  };

  // Initialize IndexedDB and automatically sync all MongoDB data with zero duplicates
  useEffect(() => {
    // 1. Ensure IndexedDB is initialized and pre-seeded
    openDB().catch((err) => console.warn('IndexedDB initialization notice:', err));

    // 2. Fetch and sync ALL collections from MongoDB to IndexedDB (Tasks, Schedules, Subjects, Reviewers, Users)
    const syncAllData = async () => {
      if (!navigator.onLine || !token || !user) return;
      if (token.startsWith('offline_token_')) {
        await tryUpgradeOfflineToken(user);
        return;
      }
      syncAllMongoDBDataToIndexedDB(api, user).catch(() => {});
    };

    if (token && user) {
      syncAllData();
    }
    const handleTokenUpgraded = (e) => {
      if (e.detail?.token) setToken(e.detail.token);
      if (e.detail?.user) setUser(e.detail.user);
    };
    window.addEventListener('online', syncAllData);
    window.addEventListener('student-planner-token-upgraded', handleTokenUpgraded);
    return () => {
      window.removeEventListener('online', syncAllData);
      window.removeEventListener('student-planner-token-upgraded', handleTokenUpgraded);
    };
  }, [user?._id, token]);

  // Apply theme class to <html> element
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('student_theme', theme);
  }, [theme]);

  // Check current user session on mount ONLY
  useEffect(() => {
    const verifyUser = async () => {
      const activeToken = localStorage.getItem('student_token') || sessionStorage.getItem('student_token');
      if (activeToken) {
        // If offline OR using an offline IndexedDB session token, trust local saved session first
        if (!navigator.onLine || activeToken.startsWith('offline_token_')) {
          let parsedUser = null;
          const cachedUser =
            localStorage.getItem('student_user') || sessionStorage.getItem('student_user');
          if (cachedUser) {
            try {
              parsedUser = JSON.parse(cachedUser);
              setUser(parsedUser);
            } catch (e) {}
          }
          setLoading(false);
          // If online with an offline token, silently upgrade to real JWT in the background
          if (navigator.onLine && activeToken.startsWith('offline_token_') && parsedUser) {
            tryUpgradeOfflineToken(parsedUser).catch(() => {});
          }
          return;
        }

        try {
          const res = await api.get('/auth/me');
          if (res.data?.success) {
            const userData = res.data.user;
            if (userData.email && userData.email.toLowerCase() === 'kentfloyd02@gmail.com') {
              userData.role = 'admin';
            }
            setUser(userData);
            dbSaveUser(userData).catch(() => {});

            localStorage.setItem('student_user', JSON.stringify(userData));
            sessionStorage.setItem('student_user', JSON.stringify(userData));
            if (userData.themePreference) {
              setTheme(userData.themePreference);
            }
            // Auto-sync full MongoDB data to IndexedDB
            syncAllMongoDBDataToIndexedDB(api, userData).catch(() => {});
          }
        } catch (err) {
          // Only log out on genuine 401 if token hasn't been replaced by a newer login
          const currentStoredToken =
            localStorage.getItem('student_token') || sessionStorage.getItem('student_token');
          if (
            err.response &&
            err.response.status === 401 &&
            currentStoredToken === activeToken &&
            !activeToken.startsWith('offline_token_')
          ) {
            console.error('Session verify unauthorized, logging out');
            logout();
          } else {
            console.warn('Network issue during session verify, keeping offline session:', err);
            const cachedUser =
              localStorage.getItem('student_user') || sessionStorage.getItem('student_user');
            if (cachedUser) {
              try {
                setUser(JSON.parse(cachedUser));
              } catch (e) {}
            }
          }
        }
      }
      setLoading(false);
    };

    verifyUser();
  }, []); // Run strictly on mount to avoid race conditions with login()

  // LOGIN (With IndexedDB Offline Support)
  const login = async (email, password, rememberMe = false) => {
    const cleanEmail = email.trim().toLowerCase();

    // 1. STRICT ONLINE MODE: When internet is detected, ALWAYS authenticate against the online server.
    // Never silently trap an online user in Offline Mode.
    if (navigator.onLine) {
      try {
        const res = await api.post('/auth/login', { email: cleanEmail, password });
        if (res.data?.success) {
          const userData = res.data.user;
          const newToken = res.data.token;
          if (cleanEmail === 'kentfloyd02@gmail.com') {
            userData.role = 'admin';
          }

          // Clean old storage and write new session FIRST before updating React state
          localStorage.removeItem('student_token');
          localStorage.removeItem('student_user');
          sessionStorage.removeItem('student_token');
          sessionStorage.removeItem('student_user');

          localStorage.setItem('student_token', newToken);
          localStorage.setItem('student_user', JSON.stringify(userData));
          sessionStorage.setItem('student_token', newToken);
          sessionStorage.setItem('student_user', JSON.stringify(userData));

          // Set state immediately
          setToken(newToken);
          setUser(userData);
          setLoading(false);

          if (userData.themePreference) {
            setTheme(userData.themePreference);
          }

          // Background asynchronous IndexedDB caching without blocking navigation
          dbSaveUser(userData, password).catch((e) => console.warn('dbSaveUser notice:', e));
          syncAllMongoDBDataToIndexedDB(api, userData).catch((e) => console.warn('syncAllMongoDB notice:', e));

          return res.data;
        }
      } catch (err) {
        if (err.response && [400, 401, 404].includes(err.response.status)) {
          throw err;
        }
        throw {
          response: {
            data: {
              message:
                err.response?.data?.message ||
                'Hindi makakonekta sa server ngayon (maaaring nagwa-warm up ang server). Pakisubukan muli makalipas ang ilang segundo.',
            },
          },
        };
      }
    }

    // 2. STRICT OFFLINE MODE: Only activates when browser is actually offline (!navigator.onLine)
    const localUser = await dbVerifyOfflineCredentials(cleanEmail, password);
    if (localUser) {
      const dummyToken = `offline_token_${Date.now()}`;

      localStorage.removeItem('student_token');
      localStorage.removeItem('student_user');
      sessionStorage.removeItem('student_token');
      sessionStorage.removeItem('student_user');

      localStorage.setItem('student_token', dummyToken);
      localStorage.setItem('student_user', JSON.stringify(localUser));
      sessionStorage.setItem('student_token', dummyToken);
      sessionStorage.setItem('student_user', JSON.stringify(localUser));

      setToken(dummyToken);
      setUser(localUser);
      setLoading(false);

      return {
        success: true,
        user: localUser,
        token: dummyToken,
        isOffline: true,
        message: 'Naka-login sa Offline Mode gamit ang IndexedDB.',
      };
    }

    // If not found in IndexedDB
    throw {
      response: {
        data: {
          message:
            'Offline Mode: Walang account na tumutugma sa IndexedDB sa CP/device na ito. Mag-register o mag-login nang may internet muna.',
        },
      },
    };
  };

  // REGISTER (With IndexedDB Offline Support)
  const register = async (formData, rememberMe = false) => {
    const cleanEmail = formData.email.trim().toLowerCase();
    const defaultAvatar = formData.gender === 'female' ? 'female-wolf' : 'male-wolf';

    // 1. Try Online Register first if navigator is online
    if (navigator.onLine) {
      try {
        const res = await api.post('/auth/register', { ...formData, email: cleanEmail });
        if (res.data?.success) {
          const userData = res.data.user;
          setToken(res.data.token);
          setUser(userData);

          // Save into IndexedDB
          await dbSaveUser(userData, formData.password);

          localStorage.removeItem('student_token');
          localStorage.removeItem('student_user');
          sessionStorage.removeItem('student_token');
          sessionStorage.removeItem('student_user');

          const storage = rememberMe ? localStorage : sessionStorage;
          storage.setItem('student_token', res.data.token);
          storage.setItem('student_user', JSON.stringify(userData));
          return res.data;
        }
      } catch (err) {
        if (err.response && [400, 409].includes(err.response.status)) {
          throw err; // e.g. Email already registered
        }
        console.warn('Server unreachable during register, falling back to IndexedDB...', err);
      }
    }

    // 2. OFFLINE INDEXEDDB REGISTRATION FALLBACK
    // Check if user already exists locally
    const existing = await dbGetUserByEmail(cleanEmail);
    if (existing) {
      throw {
        response: {
          data: {
            message: 'Mayroon nang account sa IndexedDB gamit ang email na ito.',
          },
        },
      };
    }

    const localUser = {
      _id: `offline_user_${Date.now()}`,
      name: formData.name,
      email: cleanEmail,
      course: formData.course || 'College Student',
      yearLevel: formData.yearLevel || '1st Year',
      gender: formData.gender || 'male',
      avatar: formData.avatar || defaultAvatar,
      role: cleanEmail === 'kentfloyd02@gmail.com' ? 'admin' : 'student',
      themePreference: 'dark',
      createdAt: new Date().toISOString(),
      isLocalOnly: true,
    };

    // Save account in IndexedDB
    await dbSaveUser(localUser, formData.password);

    // Queue registration for background sync when reconnected
    await dbAddToSyncQueue({
      type: 'REGISTER_USER',
      entity: 'users',
      url: '/auth/register',
      method: 'POST',
      payload: { ...formData, email: cleanEmail },
      tempId: localUser._id,
    });

    const dummyToken = `offline_token_${Date.now()}`;
    setToken(dummyToken);
    setUser(localUser);

    const storage = rememberMe ? localStorage : sessionStorage;
    storage.setItem('student_token', dummyToken);
    storage.setItem('student_user', JSON.stringify(localUser));

    return {
      success: true,
      user: localUser,
      token: dummyToken,
      isOffline: true,
      message: 'Matagumpay na nag-register offline sa IndexedDB!',
    };
  };

  // UPDATE PROFILE (With IndexedDB Support)
  const updateProfile = async (data) => {
    // Update local state and IndexedDB immediately
    if (user) {
      const updatedLocalUser = { ...user, ...data };
      setUser(updatedLocalUser);
      await dbSaveUser(updatedLocalUser);

      if (localStorage.getItem('student_token')) {
        localStorage.setItem('student_user', JSON.stringify(updatedLocalUser));
      }
      if (sessionStorage.getItem('student_token')) {
        sessionStorage.setItem('student_user', JSON.stringify(updatedLocalUser));
      }
    }

    if (navigator.onLine) {
      try {
        const res = await api.put('/auth/profile', data);
        if (res.data?.success) {
          setUser(res.data.user);
          await dbSaveUser(res.data.user);
          if (data.themePreference) {
            setTheme(data.themePreference);
          }
          return res.data;
        }
      } catch (err) {
        console.warn('Profile update queued for online sync:', err);
      }
    }

    if (data.themePreference) {
      setTheme(data.themePreference);
    }

    return { success: true, user: { ...user, ...data }, isOffline: true };
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (user) {
      updateProfile({ themePreference: nextTheme }).catch(() => {});
    }
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('student_token');
    localStorage.removeItem('student_user');
    sessionStorage.removeItem('student_token');
    sessionStorage.removeItem('student_user');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        theme,
        toggleTheme,
        login,
        register,
        updateProfile,
        logout,
        isAuthenticated: !!token,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
