import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineProvider } from './context/OfflineContext';
import { GlobalTaskProvider } from './context/GlobalTaskContext';
import AppLayout from './components/layout/AppLayout';
import Dashboard from './pages/Dashboard';
import TaskCenter from './pages/TaskCenter';
import Subjects from './pages/Subjects';
import Projects from './pages/Projects';
import ArchiveVault from './pages/ArchiveVault';
import Settings from './pages/Settings';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import ExamReviewer from './pages/ExamReviewer';
import AdminPanel from './pages/AdminPanel';
import StudyHub from './pages/StudyHub';
import Schedule from './pages/Schedule';
import ShareHub from './pages/ShareHub';

// Protected Route Guard
const ProtectedRoute = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

// Public Route (redirects to dashboard if already logged in)
const PublicRoute = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

function App() {
  return (
    <AuthProvider>
      <OfflineProvider>
        <BrowserRouter>
          <GlobalTaskProvider>
            <Routes>
            {/* Public Auth Routes */}
            <Route
              path="/login"
              element={
                <PublicRoute>
                  <Login />
                </PublicRoute>
              }
            />
            <Route
              path="/register"
              element={
                <PublicRoute>
                  <Register />
                </PublicRoute>
              }
            />
            <Route
              path="/forgot-password"
              element={
                <PublicRoute>
                  <ForgotPassword />
                </PublicRoute>
              }
            />
            <Route
              path="/reset-password/:token"
              element={
                <PublicRoute>
                  <ResetPassword />
                </PublicRoute>
              }
            />

            {/* Protected Application Routes */}
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/tasks" element={<TaskCenter />} />
              <Route path="/schedule" element={<Schedule />} />
              <Route path="/chats" element={<StudyHub />} />
              <Route path="/subjects" element={<Subjects />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/archive" element={<ArchiveVault />} />
              <Route path="/exam" element={<ExamReviewer />} />
              <Route path="/share" element={<ShareHub />} />
              <Route path="/admin" element={<AdminPanel />} />
              <Route path="/settings" element={<Settings />} />
            </Route>

            {/* Root Redirect */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          </GlobalTaskProvider>
        </BrowserRouter>
      </OfflineProvider>
    </AuthProvider>
  );
}

export default App;
