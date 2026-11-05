import AuditChain from './pages/AuditChain';
import Dashboard from './pages/Dashboard';

const routes = [
  {
    path: '/dashboard',
    element: <Dashboard />,
    roles: ['Admin', 'Officer', 'Supervisor'],
    nav: { label: 'Dashboard' },
  },
  {
    path: '/audit',
    element: <AuditChain />,
    roles: ['Admin', 'Officer', 'Supervisor'],
    nav: { label: 'Audit Trail' },
  },
];

export default routes;
