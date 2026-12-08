import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { Loader } from './components/ui';
import { useAuth } from './context/AuthContext';
import { homeFor } from './lib/format';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import PostDelivery from './pages/PostDelivery';
import RiderJobs from './pages/RiderJobs';
import RiderOrderDetail from './pages/RiderOrderDetail';
import RiderEarnings from './pages/RiderEarnings';
import DeliveryDetail from './pages/DeliveryDetail';
import Wallet from './pages/Wallet';
import Admin from './pages/Admin';
import FleetDashboard from './pages/FleetDashboard';
import FleetInvitation from './pages/FleetInvitation';
import SuperAdmin from './pages/SuperAdmin';
import RiderVerification from './pages/RiderVerification';
import InstallPrompt from './pwa/InstallPrompt';

function Protected({ roles, children }) {
  const { user, loading } = useAuth();

  if (loading) return <Loader label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

function DashboardRedirect() {
  const { user } = useAuth();
  return <Navigate to={homeFor(user.role)} replace />;
}

function HomeRoute() {
  const { user, loading } = useAuth();

  if (loading) return <Loader label="Checking your session…" />;
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  return <Landing />;
}

export default function App() {
  return (
    <>
      <InstallPrompt />
      <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomeRoute />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/fleet/invitations/:token" element={<FleetInvitation />} />

        <Route
          path="/dashboard"
          element={
            <Protected>
              <DashboardRedirect />
            </Protected>
          }
        />
        <Route
          path="/rider"
          element={
            <Protected roles={['rider']}>
              <Dashboard />
            </Protected>
          }
        />
        <Route
          path="/rider/verification"
          element={
            <Protected roles={['rider']}>
              <RiderVerification />
            </Protected>
          }
        />
        <Route
          path="/client"
          element={
            <Protected roles={['client']}>
              <Dashboard />
            </Protected>
          }
        />
        <Route
          path="/earnings"
          element={
            <Protected roles={['rider']}>
              <RiderEarnings />
            </Protected>
          }
        />
        <Route
          path="/deliveries/new"
          element={
            <Protected roles={['client']}>
              <PostDelivery />
            </Protected>
          }
        />
        <Route
          path="/jobs"
          element={
            <Protected roles={['rider']}>
              <RiderJobs />
            </Protected>
          }
        />
        <Route
          path="/rider/jobs/:id"
          element={
            <Protected roles={['rider']}>
              <RiderOrderDetail />
            </Protected>
          }
        />
        <Route
          path="/deliveries/:id"
          element={
            <Protected>
              <DeliveryDetail />
            </Protected>
          }
        />
        <Route
          path="/bids/:id"
          element={
            <Protected roles={['client']}>
              <DeliveryDetail />
            </Protected>
          }
        />
        <Route
          path="/track/:id"
          element={
            <Protected roles={['client']}>
              <DeliveryDetail />
            </Protected>
          }
        />
        <Route
          path="/active/:id"
          element={
            <Protected roles={['rider']}>
              <DeliveryDetail />
            </Protected>
          }
        />
        <Route
          path="/wallet"
          element={
            <Protected roles={['rider']}>
              <Wallet />
            </Protected>
          }
        />
        <Route
          path="/admin"
          element={
            <Protected roles={['admin', 'superadmin']}>
              <Admin />
            </Protected>
          }
        />
        <Route
          path="/fleet"
          element={
            <Protected roles={['fleet_owner']}>
              <FleetDashboard />
            </Protected>
          }
        />
        <Route
          path="/superadmin"
          element={
            <Protected roles={['superadmin']}>
              <SuperAdmin />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
      </Routes>
    </>
  );
}
