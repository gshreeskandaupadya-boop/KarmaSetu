import WorkflowAdmin from './pages/WorkflowAdmin';
import UserAdmin from './pages/UserAdmin';
import SchemeAdmin from './pages/SchemeAdmin';

const routes = [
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
    path: '/admin/workflows',
    element: <WorkflowAdmin />,
    roles: ['Admin'],
    nav: { label: 'Workflow Config' },
  },
];

export default routes;
