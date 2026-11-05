import IssueValidation from './pages/IssueValidation';
import Escalation from './pages/Escalation';
import CorrectiveAction from './pages/CorrectiveAction';
import Verification from './pages/Verification';

const ROLES = ['Officer', 'Supervisor'];

/**
 * Phase I: static screens only. A single nav entry ("Issue Lifecycle (Phase II)")
 * keeps the member B menus uncluttered while every screen stays reachable from
 * the lifecycle stepper / links on the pages themselves.
 */
const routes = [
  {
    path: '/issues/validation',
    element: <IssueValidation />,
    roles: ROLES,
    nav: { label: 'Issue Lifecycle (Phase II)' },
  },
  {
    path: '/issues/escalation',
    element: <Escalation />,
    roles: ROLES,
  },
  {
    path: '/issues/corrective-action',
    element: <CorrectiveAction />,
    roles: ROLES,
  },
  {
    path: '/issues/verification',
    element: <Verification />,
    roles: ROLES,
  },
];

export default routes;
