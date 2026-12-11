import Login from './pages/Login';
import PasswordSettings from './pages/PasswordSettings';

const routes = [
  {
    path: '/login',
    element: <Login />,
    roles: [],
    public: true,
    nav: null,
  },
  {
    path: '/account/security',
    element: <PasswordSettings />,
    roles: ['Admin', 'Officer', 'Supervisor', 'Worker'],
    nav: { label: 'Account security' },
  },
];

export default routes;
