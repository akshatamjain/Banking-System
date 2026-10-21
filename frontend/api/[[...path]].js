module.exports = async (req, res) => {
  const backendUrl = process.env.BACKEND_URL;
  if (!backendUrl) {
    return res.status(500).json({ error: { code: 'BACKEND_URL_MISSING', message: 'Backend URL not configured' } });
  }

  const path = req.url.replace(/^\/api/, '');
  const url = new URL(path, backendUrl);

  const headers = {};
  Object.entries(req.headers).forEach(([key, value]) => {
    if (key !== 'host') {
      headers[key] = value;
    }
  });

  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (typeof req.body === 'string') {
      body = req.body;
    } else if (req.body) {
      body = JSON.stringify(req.body);
    }
  }

  try {
    const response = await fetch(url.toString(), {
      method: req.method,
      headers,
      body,
    });

    const contentType = response.headers.get('content-type');
    let data;
    if (contentType && contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    res.status(response.status);
    if (typeof data === 'object') {
      res.json(data);
    } else {
      res.send(data);
    }
  } catch (error) {
    res.status(500).json({ error: { code: 'PROXY_ERROR', message: 'Failed to proxy request' } });
  }
};
