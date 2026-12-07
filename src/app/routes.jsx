import React, { lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './layout';
import Login from '../pages/auth/Login';
import { useAuthStore, canAccess } from '../store/authStore';

// Page keys in menu order (key = route path without the leading slash).
const PAGE_ORDER = [
  'dashboard',
  'service-installation',
  'video-call',
  'repair-status',
  'material-testing',
  'create-indent',
  'tada',
  'site-visit-otp-verification',
  'warehouse',
];

// Route guard: a page outside user.pages redirects to the first allowed page, or
// shows a notice when there is none. The target is always allowed, so no redirect loop.
function RequirePage({ pageKey, children }) {
  const user = useAuthStore((s) => s.user);
  if (canAccess(user, pageKey)) return children;
  const first = PAGE_ORDER.find((k) => canAccess(user, k));
  if (first) return <Navigate to={'/' + first} replace />;
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-slate-600">
      You do not have access to this page.
    </div>
  );
}

// Each page is its own chunk, loaded on first visit (Layout wraps <Outlet /> in Suspense).
const Dashboard = lazy(() => import('../pages/dashboard/Dashboard'));
const VideoCall = lazy(() => import('../pages/Video-Call/Video-Call'));
const MaterialTesting = lazy(() => import('../pages/Material-Testing/MaterialTesting'));
const RepairStatus = lazy(() => import('../pages/Repair-Status/repair-status'));
const ServiceInstallation = lazy(() => import('../pages/service-installation/service-installation'));
const TADA = lazy(() => import('../pages/TADA/TADA'));
const SiteVisitOTPVerification = lazy(() => import('../pages/OTP-Verification/SiteVisitOTPVerification'));
const Warehouse = lazy(() => import('../pages/Warehouse/Warehouse'));
const CreateIndent = lazy(() => import('../pages/Create-Indent/CreateIndent'));

export default function AppRoutes() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<RequirePage pageKey="dashboard"><Dashboard /></RequirePage>} />
          <Route path="/video-call" element={<RequirePage pageKey="video-call"><VideoCall /></RequirePage>} />
          <Route path="/material-testing" element={<RequirePage pageKey="material-testing"><MaterialTesting /></RequirePage>} />
          <Route path="/repair-status" element={<RequirePage pageKey="repair-status"><RepairStatus /></RequirePage>} />
          <Route path="/service-installation" element={<RequirePage pageKey="service-installation"><ServiceInstallation /></RequirePage>} />
          <Route path="/tada" element={<RequirePage pageKey="tada"><TADA /></RequirePage>} />
          <Route path="/site-visit-otp-verification" element={<RequirePage pageKey="site-visit-otp-verification"><SiteVisitOTPVerification /></RequirePage>} />
          <Route path="/warehouse" element={<RequirePage pageKey="warehouse"><Warehouse /></RequirePage>} />
          <Route path="/create-indent" element={<RequirePage pageKey="create-indent"><CreateIndent /></RequirePage>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>


    </>
  );
}
