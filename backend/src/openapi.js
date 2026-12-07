const secured = ['bearer'];
const routes = {
  Public: { '/public/overview': ['GET'] },
  Authentication: {
    '/auth/login': ['POST'], '/auth/account': ['PATCH'], '/auth/password': ['POST'], '/auth/refresh': ['POST'], '/auth/logout': ['POST'],
    '/auth/me': ['GET'], '/auth/forgot-password': ['POST'], '/auth/reset-password': ['POST'],
  },
  Administration: {
    '/admin/dashboard': ['GET'], '/admin/settings': ['GET', 'PUT'], '/admin/profile': ['PATCH'],
    '/admin/students.csv': ['GET'], '/admin/student-catalog': ['GET'], '/admin/student-profiles/{id}': ['PUT'],
    '/admin/users': ['GET', 'POST'], '/admin/users/{id}': ['PATCH'], '/admin/users/{id}/password': ['POST'],
    '/admin/departments': ['GET', 'POST'], '/admin/departments/{id}': ['PUT'],
    '/admin/academic-batches': ['GET', 'POST'], '/admin/academic-batches/{id}': ['PUT'], '/admin/audit-logs': ['GET'],
  },
  Placement: {
    '/placement/companies': ['GET', 'POST'], '/placement/companies/{id}': ['PUT'], '/placement/companies/{id}/archive': ['PATCH'],
    '/placement/drives': ['GET', 'POST'], '/placement/drives/{id}': ['GET', 'PUT'], '/placement/drives/{id}/transition': ['POST'],
    '/officer/catalog': ['GET'], '/officer/dashboard': ['GET'], '/officer/students': ['GET', 'POST'],
    '/officer/students.csv': ['GET'], '/officer/student-accounts': ['GET'], '/officer/students/{id}': ['PUT'], '/officer/students/{id}/profile': ['GET'],
    '/officer/students/{id}/review': ['POST'], '/officer/drives/{id}/eligibility': ['GET'],
    '/officer/reports/applications': ['GET'], '/officer/reports/applications.csv': ['GET'], '/officer/announcements': ['GET', 'POST'], '/officer/announcements/{id}': ['PUT', 'DELETE'],
    '/officer/announcements/{id}/publish': ['POST'],
  },
  Student: {
    '/student/account': ['PATCH'], '/student/password': ['POST'],
    '/student/catalog': ['GET'], '/student/profile': ['GET', 'PUT'], '/student/photo': ['GET'],
    '/student/opportunities': ['GET'], '/student/applications': ['GET'],
    '/student/applications/{id}/withdraw': ['POST'], '/student/applications/{id}/offer': ['POST'],
    '/student/calendar': ['GET'], '/student/announcements': ['GET'], '/student/dashboard': ['GET'],
  },
  Recruitment: {
    '/recruitment/drives/{id}/apply': ['POST'], '/recruitment/applications': ['GET'],
    '/recruitment/applications/{id}/status': ['POST'], '/recruitment/applications/{id}/publish-offer': ['POST'], '/recruitment/applications/{id}/offer': ['PATCH'], '/recruitment/applications/{id}/interviews': ['POST'],
    '/recruitment/applications/{id}/interviews/{interviewId}/feedback': ['PATCH'], '/recruitment/interviews': ['GET'], '/recruitment/interviews/{id}': ['PATCH', 'DELETE'],
  },
  Files: {
    '/files/me/resume': ['GET', 'PUT', 'DELETE'], '/files/students/{id}/resume': ['GET'],
  },
  Notifications: { '/notifications': ['GET'], '/notifications/unread': ['GET'], '/notifications/read-all': ['PATCH'], '/notifications/{id}/read': ['PATCH'] },
};
const publicPaths = new Set(['/public/overview', '/auth/login', '/auth/forgot-password', '/auth/reset-password']);
const cookiePaths = new Set(['/auth/refresh', '/auth/logout']);
const bodyFields = {
  '/auth/login': ['email', 'password'], '/auth/account': ['name'], '/auth/password': ['currentPassword', 'newPassword'], '/auth/forgot-password': ['email'], '/auth/reset-password': ['token', 'password'],
  '/student/password': ['currentPassword', 'newPassword'],
  '/student/applications/{id}/offer': ['response'], '/placement/drives/{id}/transition': ['status'],
  '/recruitment/applications/{id}/status': ['status'],
  '/recruitment/applications/{id}/interviews': ['round', 'startsAt', 'location', 'instructions'],
  '/recruitment/applications/{id}/interviews/{interviewId}/feedback': ['feedback'],
};
const noBody = new Set(['/auth/refresh', '/auth/logout', '/notifications/read-all', '/notifications/{id}/read',
  '/student/applications/{id}/withdraw', '/recruitment/drives/{id}/apply', '/recruitment/applications/{id}/publish-offer']);
const envelope = { $ref: '#/components/schemas/Success' };
const error = { $ref: '#/components/schemas/Error' };
const content = (format, schema) => ({ [format]: { schema } });

function operation(tag, path, method) {
  const pdf = method === 'GET' && path.endsWith('/resume');
  const csv = path.endsWith('.csv');
  const parameters = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name, in: 'path', required: true, schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
  }));
  if (cookiePaths.has(path)) parameters.push({
    name: 'X-Placement-Request', in: 'header', required: true, schema: { type: 'string', enum: ['browser'] },
  });
  const statuses = { '400': 'Invalid input', '401': 'Authentication required', '403': 'Forbidden',
    '404': 'Resource not found', '409': 'Duplicate record or invalid state', '429': 'Rate limit exceeded' };
  const responses = Object.fromEntries(Object.entries(statuses).map(([status, description]) =>
    [status, { description, content: content('application/json', error) }]));
  responses['200'] = { description: 'Successful operation', content: content(pdf ? 'application/pdf' : csv ? 'text/csv' : 'application/json',
    pdf ? { type: 'string', format: 'binary' } : csv ? { type: 'string' } : envelope) };
  if (method === 'POST' || method === 'PUT') responses['201'] = {
    description: 'Resource created', content: content('application/json', envelope),
  };
  const result = { tags: [tag], summary: method + ' ' + path, parameters, responses,
    security: publicPaths.has(path) ? [] : cookiePaths.has(path) ? [{ refreshCookie: [] }] : secured.map(name => ({ [name]: [] })) };
  if (method === 'PUT' && path === '/files/me/resume') {
    result.requestBody = { required: true, content: content('multipart/form-data', {
      type: 'object', required: ['resume'], properties: { resume: { type: 'string', format: 'binary' } },
    }) };
  } else if (['POST', 'PUT', 'PATCH'].includes(method) && !noBody.has(path)) {
    const keys = bodyFields[path];
    result.requestBody = { required: true, content: content('application/json', keys ? {
      type: 'object', required: keys, properties: Object.fromEntries(keys.map(key => [key, { type: 'string' }])),
    } : { type: 'object' }) };
  }
  return result;
}

export const openApi = {
  openapi: '3.0.3',
  info: { title: 'College Placement Management System', version: '1.0.0', description: 'Placement administration and recruiting REST API. Backend permissions restrict records to the appropriate role and owner.' },
  servers: [{ url: '/api/v1' }],
  paths: Object.fromEntries(Object.entries(routes).flatMap(([tag, paths]) =>
    Object.entries(paths).map(([path, methods]) => [path, Object.fromEntries(methods.map(method =>
      [method.toLowerCase(), operation(tag, path, method)]))]))),
  components: {
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'placement_refresh' },
    },
    schemas: {
      Success: { type: 'object', required: ['success', 'message', 'data'], properties: {
        success: { type: 'boolean', enum: [true] }, message: { type: 'string' }, data: {},
      } },
      Error: { type: 'object', required: ['success', 'message', 'code'], properties: {
        success: { type: 'boolean', enum: [false] }, message: { type: 'string' }, code: { type: 'string' },
      } },
    },
  },
};
