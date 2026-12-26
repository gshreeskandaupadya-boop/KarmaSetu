import SupervisorDashboard from './pages/SupervisorDashboard';
import OfficerDashboard from './pages/OfficerDashboard';
import AdminAllTasks from './pages/AdminAllTasks';
import CreateTask from './pages/CreateTask';
import TaskDetail from './pages/TaskDetail';
import EvidenceUpload from './pages/EvidenceUpload';
import WorkerPortal from './pages/WorkerPortal';
import SupervisorReview from './pages/SupervisorReview';

const routes = [
  {
    path: '/worker',
    element: <WorkerPortal />,
    roles: ['Worker'],
    nav: { label: 'My Work' },
  },
  {
    path: '/worker/tasks/:id',
    element: <TaskDetail basePath="/worker/tasks" backTo="/worker" backLabel="My work" />,
    roles: ['Worker'],
  },
  {
    path: '/worker/tasks/:id/evidence',
    element: <EvidenceUpload />,
    roles: ['Worker'],
  },
  {
    path: '/supervisor',
    element: <SupervisorDashboard />,
    roles: ['Supervisor'],
    nav: { label: 'My Tasks' },
  },
  {
    path: '/supervisor/:id',
    element: <TaskDetail basePath="/supervisor" backTo="/supervisor" backLabel="My tasks" />,
    roles: ['Supervisor'],
  },
  {
    path: '/supervisor/:id/review',
    element: <SupervisorReview basePath="/supervisor" backTo="/supervisor" />,
    roles: ['Supervisor'],
  },
  {
    path: '/supervisor/:id/evidence',
    element: <EvidenceUpload />,
    roles: ['Supervisor'],
  },
  {
    path: '/officer',
    element: <OfficerDashboard />,
    roles: ['Officer'],
    nav: { label: 'My Jurisdiction' },
  },
  {
    path: '/officer/tasks/new',
    element: <CreateTask />,
    roles: ['Officer'],
  },
  {
    path: '/officer/tasks/:id',
    element: <TaskDetail basePath="/officer/tasks" backTo="/officer" backLabel="My jurisdiction" />,
    roles: ['Officer'],
  },
  {
    path: '/admin/tasks',
    element: <AdminAllTasks />,
    roles: ['Admin'],
    nav: { label: 'All Tasks' },
  },
  {
    path: '/admin/tasks/new',
    element: <CreateTask />,
    roles: ['Admin'],
  },
  {
    path: '/admin/tasks/:id',
    element: <TaskDetail basePath="/admin/tasks" backTo="/admin/tasks" backLabel="All tasks" />,
    roles: ['Admin'],
  },
];

export default routes;
