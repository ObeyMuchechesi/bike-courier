import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { Loader } from './components/ui';
import { useAuth } from './context/AuthContext';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import PostDelivery from './pages/PostDelivery';
import RiderJobs from './pages/RiderJobs';
import DeliveryDetail from './pages/DeliveryDetail';
import Wallet from './pages/Wallet';
import Admin from './pages/Admin';

function Protected({ roles, children }) {
  const { user, loading } = useAuth();

  if (loading) return <Loader label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        <Route
          path="/dashboard"
          element={
            <Protected>
              <Dashboard />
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
          path="/deliveries/:id"
          element={
            <Protected>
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
            <Protected roles={['admin']}>
              <Admin />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
