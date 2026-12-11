import NotificationCenter from './pages/NotificationCenter';
export default [{ path: '/notifications', element: <NotificationCenter />, roles: ['Admin', 'Officer', 'Supervisor', 'Worker'], nav: { label: 'Notifications' } }];
