import WorkflowAdmin from './pages/WorkflowAdmin';
import UserAdmin from './pages/UserAdmin';

const routes = [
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
