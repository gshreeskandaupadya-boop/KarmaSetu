import Login from './pages/Login';
import PasswordSettings from './pages/PasswordSettings';
import ProfileSettings from './pages/ProfileSettings';

const routes = [
  {
    path: '/login',
    element: <Login />,
    roles: [],
    public: true,
    nav: null,
  },
  {
    path: '/account/profile',
    element: <ProfileSettings />,
    roles: ['Admin', 'Officer', 'Supervisor', 'Worker'],
    nav: { label: 'My profile' },
  },
  {
    path: '/account/security',
    element: <PasswordSettings />,
    roles: ['Admin', 'Officer', 'Supervisor', 'Worker'],
    nav: { label: 'Account security' },
  },
];

export default routes;
