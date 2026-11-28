import request from 'supertest';
import { describe, it, expect, beforeAll } from 'vitest';
import app from '../app.js';
import { validatedEnv } from '../lib/env.js';
import jwt from 'jsonwebtoken';

describe('Security Integration Tests', () => {
  describe('CORS', () => {
    it('should allow allowed origins', async () => {
      const response = await request(app)
        .options('/api/health')
        .set('Origin', 'https://www.palkamtm.pl')
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBe('https://www.palkamtm.pl');
    });

    it('should block disallowed origins', async () => {
      const response = await request(app)
        .options('/api/health')
        .set('Origin', 'https://malicious-site.com')
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should allow wildcard origins in production', async () => {
      if (validatedEnv.NODE_ENV === 'production') {
        const response = await request(app)
          .options('/api/health')
          .set('Origin', 'https://random.vercel.app')
          .expect(200);

        expect(response.headers['access-control-allow-origin']).toBe('https://random.vercel.app');
      }
    });
  });

  describe('CSRF', () => {
    it('should allow safe methods without CSRF token', async () => {
      const response = await request(app)
        .get('/api/health')
        .expect(200);

      expect(response.body.status).toBe('OK');
    });

    it('should block cookie/session POST without CSRF token when CSRF enforcement is enabled', async () => {
      process.env.FORCE_CSRF_IN_TEST = 'true';
      try {
        const response = await request(app)
          .post('/api/test-csrf')
          .set('Origin', 'https://www.palkamtm.pl')
          .set('Content-Type', 'application/json')
          .send({ test: 'data' })
          .expect(403);

        expect(response.body.code).toBe('EBADCSRFTOKEN');
      } finally {
        delete process.env.FORCE_CSRF_IN_TEST;
      }
    });

    it('should allow session POST when valid CSRF token from /api/csrf-token is supplied', async () => {
      process.env.FORCE_CSRF_IN_TEST = 'true';
      try {
        const agent = request.agent(app);
        const tokenRes = await agent.get('/api/csrf-token').expect(200);
        const csrfToken = tokenRes.body.csrfToken;
        expect(csrfToken).toBeTruthy();

        const response = await agent
          .post('/api/test-csrf')
          .set('Origin', 'https://www.palkamtm.pl')
          .set('x-csrf-token', csrfToken)
          .set('Content-Type', 'application/json')
          .send({ test: 'data' })
          .expect(200);

        expect(response.body.message).toBe('CSRF test endpoint');
      } finally {
        delete process.env.FORCE_CSRF_IN_TEST;
      }
    });

    it('should skip CSRF token check when Bearer Authorization header is present', async () => {
      process.env.FORCE_CSRF_IN_TEST = 'true';
      try {
        const bearerToken = jwt.sign(
          { sub: 'csrf-bearer-user', role: 'USER' },
          validatedEnv.JWT_SECRET,
          { expiresIn: '5m' },
        );
        const response = await request(app)
          .post('/api/test-csrf')
          .set('Origin', 'https://www.palkamtm.pl')
          .set('Authorization', `Bearer ${bearerToken}`)
          .set('Content-Type', 'application/json')
          .send({ test: 'data' })
          .expect(200);

        expect(response.body.message).toBe('CSRF test endpoint');
      } finally {
        delete process.env.FORCE_CSRF_IN_TEST;
      }
    });
  });

  describe('Upload Security', () => {
    let token: string;

    beforeAll(() => {
        token = jwt.sign({ sub: 'test-user', role: 'USER' }, validatedEnv.JWT_SECRET, { expiresIn: '1h' });
    });

    it('should reject dangerous file extensions', async () => {
      const response = await request(app)
        .post('/api/upload/image')
        .attach('file', Buffer.from('<script>alert(1)</script>'), 'test.html')
        .field('auctionId', 'test')
        .set('Origin', 'https://www.palkamtm.pl')
        .set('Referer', 'https://www.palkamtm.pl')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Requested-With', 'XMLHttpRequest')
        .expect(400);

      expect(response.body.error).toMatch(/Dangerous file type not allowed/);
    });

    it('should reject files without magic numbers', async () => {
      const fakeJpeg = Buffer.from('not a real jpeg');
      const response = await request(app)
        .post('/api/upload/image')
        .attach('file', fakeJpeg, 'fake.jpg')
        .field('auctionId', 'test')
        .set('Origin', 'https://www.palkamtm.pl')
        .set('Referer', 'https://www.palkamtm.pl')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Requested-With', 'XMLHttpRequest')
        .expect(400);

      expect(response.body.error).toMatch(/Validation failed/);
    });

    it('should reject files with malicious content', async () => {
      const maliciousSvg = Buffer.from('<svg><script>alert(1)</script></svg>');
      const response = await request(app)
        .post('/api/upload/image')
        .attach('file', maliciousSvg, 'malicious.svg')
        .field('auctionId', 'test')
        .set('Origin', 'https://www.palkamtm.pl')
        .set('Referer', 'https://www.palkamtm.pl')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Requested-With', 'XMLHttpRequest')
        .expect(400);

      expect(response.body.error).toMatch(/Dangerous file type not allowed/);
    });

    it('should reject oversized files', async () => {
      const oversizedBuffer = Buffer.alloc(12 * 1024 * 1024); // 12MB > 10MB limit
      const response = await request(app)
        .post('/api/upload/image')
        .attach('file', oversizedBuffer, 'big.jpg')
        .field('auctionId', 'test')
        .set('Origin', 'https://www.palkamtm.pl')
        .set('Referer', 'https://www.palkamtm.pl')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Requested-With', 'XMLHttpRequest')
        .expect(400);

      expect(response.body.error).toMatch(/File size exceeds limit/);
    });
  });

  describe('Rate Limiting', () => {
    it('should apply global rate limiting', async () => {
      // This test would require multiple requests to test rate limiting
      // For now, just check that headers are present
      const response = await request(app)
        .get('/api/health')
        .expect(200);

      const rateLimitLimit = response.headers['x-ratelimit-limit'] ?? response.headers['ratelimit-limit'];
      const rateLimitRemaining = response.headers['x-ratelimit-remaining'] ?? response.headers['ratelimit-remaining'];

      expect(rateLimitLimit).toBeDefined();
      expect(rateLimitRemaining).toBeDefined();
    });
  });

  describe('Error Handling', () => {
    it('should handle malformed JSON gracefully', async () => {
      const response = await request(app)
        .post('/api/test-csrf')
        .set('Content-Type', 'application/json')
        .set('Origin', 'https://www.palkamtm.pl')
        .send('{invalid json}')
        .expect(400);

      expect(response.body.error).toBeDefined();
    });

    it('should prevent path traversal', async () => {
      const response = await request(app)
        .get('/api/breeder-meetings/../../../etc/passwd')
        .expect(404);

      expect(response.body.error).toBeDefined();
    });
  });
});
