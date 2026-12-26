import AuditChain from './pages/AuditChain';
import Dashboard from './pages/Dashboard';

const routes = [
  {
    path: '/dashboard',
    element: <Dashboard />,
    roles: ['Admin', 'Officer', 'Supervisor', 'Worker'],
    nav: { label: 'Dashboard' },
  },
  {
    path: '/audit',
    element: <AuditChain />,
    roles: ['Admin'],
    nav: { label: 'Audit Trail' },
  },
];

export default routes;
