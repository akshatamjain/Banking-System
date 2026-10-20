import { useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status, code, retryAfter) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export function useApi() {
  const { getToken } = useAuth();

  return useCallback(async (path, options = {}) => {
    const token = await getToken();
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');

    const response = await fetch(`${API_URL}${path}`, { ...options, headers });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = payload.error || {};
      throw new ApiError(
        error.message || 'The request could not be completed.',
        response.status,
        error.code,
        response.headers.get('Retry-After'),
      );
    }
    return payload;
  }, [getToken]);
}

export const toPaise = (rupees) => {
  const value = String(rupees).trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new Error('Enter a valid amount in rupees with up to two decimal places.');
  const paise = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0') || '0');
  if (paise <= 0n || paise > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Amount must be greater than zero and within the supported limit.');
  }
  return Number(paise);
};

export const formatPaise = (paise) => {
  const amount = BigInt(paise);
  const rupees = amount / 100n;
  const fraction = String(amount % 100n).padStart(2, '0');
  return `₹${new Intl.NumberFormat('en-IN').format(rupees)}.${fraction}`;
};
