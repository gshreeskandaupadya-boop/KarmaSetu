/**
 * Shared error type used by BOTH mock and http adapters so UI components
 * handle identical error shapes regardless of VITE_API_MODE.
 */
export class ApiError extends Error {
  constructor({
    status = 500,
    code = 'ERROR',
    message = 'Something went wrong. Please try again.',
    fieldErrors = {},
    details = {},
  } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.message = message;
    this.fieldErrors = fieldErrors || {};
    this.errors = Object.entries(this.fieldErrors).map(([field, msg]) => ({
      field,
      message: String(msg),
    }));
    this.details = details || {};
    this.retryable = status === 0 || status === 500 || Boolean(this.details?.retryable);
  }
}

export function validationError(message, fieldErrors = {}, code = 'VALIDATION_FAILED') {
  return new ApiError({ status: 422, code, message, fieldErrors });
}

export function forbiddenError(message = 'You do not have permission to perform this action.') {
  return new ApiError({ status: 403, code: 'FORBIDDEN', message });
}

export function unauthorizedError(message = 'Your session has expired. Please sign in again.') {
  return new ApiError({ status: 401, code: 'UNAUTHORIZED', message });
}

export function notFoundError(message = 'The requested record was not found.') {
  return new ApiError({ status: 404, code: 'NOT_FOUND', message });
}

export function conflictError(message = 'This action conflicts with the current record state.', code = 'CONFLICT', details = {}) {
  return new ApiError({ status: 409, code, message, details });
}

/** Convert a normalized fieldErrors/Axios server payload into ApiError (http adapter). */
export function fromHttpError(error) {
  if (error instanceof ApiError) return error;
  const status = error?.response?.status || 0;
  const body = error?.response?.data || {};
  let fieldErrors = {};
  if (body.fieldErrors && typeof body.fieldErrors === 'object' && !Array.isArray(body.fieldErrors)) {
    fieldErrors = body.fieldErrors;
  } else if (Array.isArray(body.errors)) {
    for (const item of body.errors) {
      const key = item.field || item.path || 'form';
      fieldErrors[key] = item.message || item.msg || 'Invalid value';
    }
  } else if (body.errors && typeof body.errors === 'object') {
    fieldErrors = body.errors;
  }

  let message =
    body.message ||
    (status === 0
      ? 'Cannot reach the server. Check your internet connection and try again.'
      : status === 403
        ? 'You do not have permission to perform this action.'
        : status === 409
          ? 'This record changed or conflicts with an existing entry.'
          : status === 422
            ? 'Please correct the highlighted fields.'
            : status === 500
              ? 'Server error. Please try again.'
              : error?.message || `Request failed (${status || 'network'}).`);

  if (status === 0) {
    message = error?.message?.includes('timeout') ? 'The server took too long to respond.' : message;
  }

  const codeMap = {
    0: 'NETWORK_ERROR',
    401: 'UNAUTHORIZED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    422: 'VALIDATION_FAILED',
    500: 'SERVER_ERROR',
  };

  return new ApiError({
    status,
    code: body.code || codeMap[status] || `HTTP_${status}`,
    message,
    fieldErrors,
    details: body.details || {},
  });
}
