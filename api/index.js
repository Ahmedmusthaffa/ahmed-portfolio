const { handleHealthCheck } = require('../backend/routes/health.routes');
const { handleContactRoutes } = require('../backend/routes/contact.routes');
const { handleAnalyticsRoutes } = require('../backend/routes/analytics.routes');
const { applySecurityHeaders } = require('../backend/middleware/security');

module.exports = async (req, res) => {
  applySecurityHeaders(res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  // Security: Prioritize trusted edge proxy header 'x-real-ip' over user-controllable 'x-forwarded-for'
  const clientIp = req.headers['x-real-ip'] || 
                   (req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0].trim() : '') || 
                   req.socket.remoteAddress || 
                   '127.0.0.1';

  const parsedUrl = new URL(req.url, 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (pathname === '/linkedin' || pathname === '/linkedin/') {
    res.statusCode = 302;
    res.setHeader('Location', 'https://www.linkedin.com/in/ahmed-musthaffa-58956a371?trk=public_profile_browserview');
    return res.end();
  }

  if (pathname === '/github' || pathname === '/github/') {
    res.statusCode = 302;
    res.setHeader('Location', 'https://github.com/Ahmedmusthaffa');
    return res.end();
  }

  if (pathname === '/api/health') {
    return handleHealthCheck(req, res);
  }

  if (pathname.startsWith('/api/contact')) {
    return handleContactRoutes(req, res, clientIp);
  }

  if (pathname.startsWith('/api/analytics')) {
    return handleAnalyticsRoutes(req, res);
  }

  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: 'Endpoint Not Found' }));
};
