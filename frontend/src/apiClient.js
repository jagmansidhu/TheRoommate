// Demo Mode client. Keeps the axios-style surface the pages already use
// (get/post/put/patch/delete returning { status, data }) but answers every
// call from the local demo store, so the app makes no network requests.
import { handleDemoRequest } from './demo/demoStore';

const request = (config = {}) => handleDemoRequest({
    method: config.method || 'GET',
    url: config.url,
    data: config.data,
    params: config.params,
    config,
});

const withoutBody = (method) => (url, config = {}) => request({ ...config, method, url });
const withBody = (method) => (url, data, config = {}) => request({ ...config, method, url, data });

const apiClient = {
    request,
    get: withoutBody('GET'),
    delete: withoutBody('DELETE'),
    post: withBody('POST'),
    put: withBody('PUT'),
    patch: withBody('PATCH'),
};

export default apiClient;
