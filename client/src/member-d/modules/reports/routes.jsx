import Reports from './pages/Reports';
export default [{ path: '/reports', element: <Reports />, roles: ['Admin', 'Officer', 'Supervisor', 'Worker'], nav: { label: 'Reports' } }];
