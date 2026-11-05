import WorkflowView from './pages/WorkflowView';

const routes = [
  {
    path: '/admin/workflows',
    element: <WorkflowView />,
    roles: ['Admin'],
    nav: { label: 'Workflow Config' },
  },
];

export default routes;
