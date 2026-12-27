import React, { useEffect, useState } from 'react';
import { httpClient } from '../services/httpClient';

function directSource(src) {
  return !src || /^(data:|blob:|https?:\/\/)/i.test(src) || !src.startsWith('/api/');
}

/**
 * Render ordinary/data images directly, but fetch protected `/api` images via
 * Axios so Bearer tokens and HttpOnly cookies both work. GridFS profile photos
 * are private; putting their URL in an ordinary img tag is not sufficient for
 * token-only API clients.
 */
export function AuthenticatedImage({ src, alt = '', className = '', fallback = null }) {
  const [objectUrl, setObjectUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let nextUrl = '';
    setObjectUrl('');
    setFailed(false);
    if (!src || directSource(src)) return undefined;
    const apiPath = src.startsWith('/api/') ? src.slice(4) : src;
    httpClient.get(apiPath, { responseType: 'blob' })
      .then((response) => {
        if (cancelled) return;
        nextUrl = URL.createObjectURL(response.data);
        setObjectUrl(nextUrl);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (nextUrl) URL.revokeObjectURL(nextUrl);
    };
  }, [src]);

  if (!src || failed) return fallback;
  const resolved = directSource(src) ? src : objectUrl;
  if (!resolved) return fallback;
  return <img src={resolved} alt={alt} className={className} />;
}

export default AuthenticatedImage;
