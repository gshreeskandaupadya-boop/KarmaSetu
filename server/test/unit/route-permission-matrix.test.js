const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROLES, defaultMatrix, permissionTarget, isPermissionAllowed } = require('../../config/permissionMatrix');

const routesDirectory = path.resolve(__dirname, '../../routes');
const routeModules = fs.readdirSync(routesDirectory)
  .filter((file) => file.endsWith('.routes.js'))
  .sort()
  .map((file) => ({ file, ...require(path.join(routesDirectory, file)) }));

function invokeRoleGate(gate, role) {
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json() { return this; },
  };
  let next = false;
  gate({ user: { role } }, response, () => { next = true; });
  return { statusCode: response.statusCode, next };
}

test('every mounted API method maps through default permission and declared four-role gates', () => {
  const matrix = defaultMatrix();
  let methodCount = 0;
  const findings = [];

  for (const mod of routeModules) {
    const router = mod.router || mod.default || mod;
    const basePath = mod.basePath || `/${mod.file.replace('.routes.js', '')}`;
    let inheritedRoleGates = [];

    for (const layer of router.stack) {
      if (!layer.route) {
        if (layer.handle?.allowedRoles) inheritedRoleGates.push(layer.handle);
        continue;
      }

      const localRoleGates = layer.route.stack.map((entry) => entry.handle).filter((handle) => handle?.allowedRoles);
      const allRoleGates = [...inheritedRoleGates, ...localRoleGates];
      const routePath = `${basePath}${layer.route.path === '/' ? '' : layer.route.path}`;
      const methods = Object.keys(layer.route.methods).map((method) => method.toUpperCase());
      for (const method of methods) {
        methodCount += 1;
        const target = permissionTarget(routePath, method);
        assert.notEqual(target.resource, 'admin', `${mod.file} ${method} ${routePath} must map to a declared permission resource`);
        assert.ok(matrix.Admin[target.resource], `${mod.file} ${method} ${routePath} maps to ${target.resource}`);

        // Every protected route must inherit authentication or carry it on its
        // route stack. Login is the only public mounted route by contract.
        const authPresent = inheritedRoleGates.length > 0
          || router.stack.some((item) => !item.route && item.handle?.name === 'authenticate')
          || layer.route.stack.some((entry) => entry.handle?.name === 'authenticate');
        const publicLogin = basePath === '/auth' && method === 'POST' && layer.route.path === '/login';
        assert.equal(authPresent || publicLogin, true, `${mod.file} ${method} ${routePath} authentication declaration`);

        for (const role of ROLES) {
          const routeAllows = allRoleGates.every((gate) => gate.allowedRoles.includes(role));
          const matrixAllows = isPermissionAllowed(matrix, role, target.resource, target.action);
          const expected = routeAllows && matrixAllows;
          for (const gate of allRoleGates) {
            const result = invokeRoleGate(gate, role);
            assert.equal(result.next, gate.allowedRoles.includes(role), `${role} role gate on ${method} ${routePath}`);
            if (!gate.allowedRoles.includes(role)) assert.equal(result.statusCode, 403);
          }
          findings.push({ method, routePath, role, resource: target.resource, action: target.action, expected });
        }
      }
    }
  }

  assert.ok(methodCount >= 50, `route inventory must cover the current mounted API, found ${methodCount} methods`);
  assert.ok(findings.some((row) => row.expected), 'at least one positive role/action is covered');
  assert.ok(findings.some((row) => !row.expected), 'denied role/actions are covered');
});
