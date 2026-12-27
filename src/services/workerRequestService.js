import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { workerRequestMock } from './mock/workerRequestMock';
import { ApiError } from './errors';

function httpUnavailable() {
  return new ApiError({
    status: 501,
    code: 'NOT_IMPLEMENTED',
    message: 'Worker requests are available in demo (mock) mode only.',
  });
}

export const workerRequestService = {
  async list() {
    if (!IS_MOCK) throw httpUnavailable();
    await ensureMockReady();
    return workerRequestMock.list();
  },
  async requestAddition(payload) {
    if (!IS_MOCK) throw httpUnavailable();
    await ensureMockReady();
    return workerRequestMock.requestAddition(payload);
  },
  async accept(id, note) {
    if (!IS_MOCK) throw httpUnavailable();
    await ensureMockReady();
    return workerRequestMock.decide(id, { decision: 'accept', note });
  },
  async reject(id, note) {
    if (!IS_MOCK) throw httpUnavailable();
    await ensureMockReady();
    return workerRequestMock.decide(id, { decision: 'reject', note });
  },
  async provision(id) {
    if (!IS_MOCK) throw httpUnavailable();
    await ensureMockReady();
    return workerRequestMock.provision(id);
  },
};

export default workerRequestService;
