import config from '../config';
import { invalidateApiCache } from '../cache/apiCache';
import { notifyApiRequestEnd, notifyApiRequestStart } from '../contexts/ApiLoaderContext';
import { formatApiErrorMessage, parseApiValidationErrors } from './apiError';

const readResponseBody = async (response) => {
  const text = await response.text();
  const t = text.trim();
  if (!t) return text;
  const first = t[0];
  if ((first === '{' && t.endsWith('}')) || (first === '[' && t.endsWith(']'))) {
    try {
      return JSON.parse(t);
    } catch {
      return text;
    }
  }
  return text;
};


const getAuthToken = () => {
  return localStorage.getItem('token') || sessionStorage.getItem('token');
};
const getSelectedShop = () => {
  var data = localStorage.getItem('selectedShop') || sessionStorage.getItem('selectedShop');
  return data ? JSON.parse(data) : null;
};

/**
 * Make an API request
 * @param {string} endpoint - API endpoint (e.g., '/api/products')
 * @param {object} options - Fetch options (method, body, headers, etc.)
 * @returns {Promise} - Fetch promise
 */
export const apiRequest = async (endpoint, options = {}) => {
  const { skipLoader = false, ...requestOptions } = options;
  // Ensure endpoint starts with /api
  const apiEndpoint = endpoint.startsWith('/api') ? endpoint : `/api${endpoint}`;
  const url = `${config.api.url}${apiEndpoint}`;
  
  // Get auth token
  const token = getAuthToken();
  const deviceId = localStorage.getItem('device-id') || sessionStorage.getItem('device-id');
  const selectedShop = getSelectedShop();
  // 1. Convert your string into a Uint8Array of bytes
const encoder = new TextEncoder();
const byteArray = encoder.encode(String(selectedShop?.id ?? 0));
const base64String = btoa(String.fromCharCode(...byteArray));

  const defaultOptions = {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-ID': deviceId || '',
      'X-Selected-Shop': base64String || '',
    },
    timeout: config.api.timeout,
  };

  // Add Authorization header if token exists
  if (token) {
    defaultOptions.headers['Authorization'] = `Bearer ${token}`;
  }

  const mergedOptions = {
    ...defaultOptions,
    ...requestOptions,
    headers: {
      ...defaultOptions.headers,
      ...requestOptions.headers,
    },
  };

  // Remove Content-Type header for FormData requests
  if (requestOptions.body instanceof FormData) {
    delete mergedOptions.headers['Content-Type'];
  }

  // Add timeout support
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.api.timeout);

  if (!skipLoader) notifyApiRequestStart();

  try {
    const response = await fetch(url, {
      ...mergedOptions,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const responseData = await readResponseBody(response);

    if (response.status === 401) {
      [localStorage, sessionStorage].forEach(storage => {
        ['token', 'user', 'selectedShop', 'refreshToken'].forEach(key => storage.removeItem(key));
      });
      if (window.location.pathname !== '/login') window.location.replace('/login');
    }

    if (!response.ok) {
      const errorMessage = formatApiErrorMessage(
        responseData,
        response.statusText,
        response.status
      );

      const error = new Error(errorMessage);
      error.status = response.status;
      error.response = responseData;
      const validationErrors = parseApiValidationErrors(responseData);
      if (validationErrors) {
        error.validationErrors = validationErrors;
      }
      throw error;
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes(String(mergedOptions.method || 'GET').toUpperCase())) {
      invalidateApiCache(apiEndpoint);
    }

    return responseData;
  } catch (error) {
    clearTimeout(timeoutId);

    if (error.name === 'AbortError') {
      throw new Error('Request timeout');
    }

    // If error already has a message, re-throw it
    if (error.message && error.message !== 'Failed to fetch') {
      throw error;
    }

    throw error;
  } finally {
    if (!skipLoader) notifyApiRequestEnd();
  }
};

/**
 * GET request helper
 */
export const get = (endpoint, options = {}) => {
  return apiRequest(endpoint, { ...options, method: 'GET' });
};

/**
 * POST request helper
 */
export const post = (endpoint, data, options = {}) => {
  return apiRequest(endpoint, {
    ...options,
    method: 'POST',
    body: JSON.stringify(data),
  });
};

/**
 * PUT request helper
 */
export const put = (endpoint, data, options = {}) => {
  return apiRequest(endpoint, {
    ...options,
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

/**
 * DELETE request helper
 */
export const del = (endpoint, options = {}) => {
  return apiRequest(endpoint, { ...options, method: 'DELETE' });
};

export const multipleGet = async (requests) => {
  return Promise.all(
    requests.map(request => request)
  );
};

export const apiBasePath = config.api.url;
