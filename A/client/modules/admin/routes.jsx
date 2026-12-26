import WorkflowAdmin from './pages/WorkflowAdmin';
import UserAdmin from './pages/UserAdmin';
import SchemeAdmin from './pages/SchemeAdmin';
import PermissionMatrixAdmin from './pages/PermissionMatrixAdmin';
import Dashboard from '../../../../D/client/modules/audit/pages/Dashboard';

const routes = [
  {
    path: '/admin/dashboard',
    element: <Dashboard />,
    roles: ['Admin'],
    nav: { label: 'Dashboard' },
  },
  {
    path: '/admin/schemes',
    element: <SchemeAdmin />,
    roles: ['Admin'],
    nav: { label: 'Scheme Catalogue' },
  },
  {
    path: '/admin/users',
    element: <UserAdmin />,
    roles: ['Admin'],
    nav: { label: 'Users & Access' },
  },
  {
    path: '/admin/permissions',
    element: <PermissionMatrixAdmin />,
    roles: ['Admin'],
    nav: { label: 'Permission Matrix' },
  },
  {
    path: '/admin/workflows',
    element: <WorkflowAdmin />,
    roles: ['Admin'],
    nav: { label: 'Workflow Config' },
  },
];

export default routes;
