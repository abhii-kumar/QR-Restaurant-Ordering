/** Netlify serverless proxy. Set GAS_WEB_APP_URL in Netlify environment variables. */
exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { success: false, error: 'Method not allowed.' }, headers);
  const endpoint = process.env.GAS_WEB_APP_URL;
  if (!endpoint || !/^https:\/\/script\.google\.com\/macros\/s\//.test(endpoint)) {
    return reply(500, { success: false, error: 'Backend is not configured. Set GAS_WEB_APP_URL in Netlify environment variables.' }, headers);
  }
  try {
    const payload = JSON.parse(event.body || '{}');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid request body.');
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow'
    });
    const raw = await upstream.text();
    let data;
    try { data = JSON.parse(raw); } catch (_) { throw new Error('Google Apps Script returned an unreadable response. Check deployment access and backend URL.'); }
    return reply(upstream.ok ? 200 : upstream.status, data, headers);
  } catch (err) {
    return reply(502, { success: false, error: err.message || 'Unable to reach the backend.' }, headers);
  }
};
function reply(statusCode, data, headers) { return { statusCode, headers, body: JSON.stringify(data) }; }
