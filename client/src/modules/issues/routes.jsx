import IssueCenter from './pages/IssueCenter';

const roles = ['Admin', 'Officer', 'Supervisor', 'Worker'];
const routes = [
  { path: '/issues', element: <IssueCenter />, roles, nav: { label: 'Issues & Grievances' } },
  // Compatibility paths now route to the same live, integrated issue console.
  { path: '/issues/validation', element: <IssueCenter />, roles },
  { path: '/issues/escalation', element: <IssueCenter />, roles },
  { path: '/issues/corrective-action', element: <IssueCenter />, roles },
  { path: '/issues/verification', element: <IssueCenter />, roles },
];
export default routes;
