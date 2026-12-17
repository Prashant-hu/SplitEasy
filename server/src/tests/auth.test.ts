import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import request, { type Response } from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../app';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';

const api = request(app);
const accounts: string[] = [];
const password = randomUUID();

function cookieOf(response: Response) {
  const cookie = response.get('set-cookie')?.[0];
  if (!cookie) throw new Error('Missing refresh cookie');
  return cookie.split(';')[0];
}

async function register() {
  const email = randomUUID() + '@example.test';
  accounts.push(email);
  const res = await api.post('/api/auth/register').send({ name: 'Sam', email, password }).expect(201);
  return { res, email, cookie: cookieOf(res), bearer: 'Bearer ' + res.body.accessToken };
}

function refresh(cookie: string) {
  return api.post('/api/auth/refresh').set('Cookie', cookie);
}

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { in: accounts } } });
  await prisma.$disconnect();
});

describe('authentication and user settings', () => {
  it('hashes credentials and only returns safe user fields', async () => {
    const { email, res, cookie, bearer } = await register();
    const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { refreshTokens: true } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await argon2.verify(user.passwordHash, password)).toBe(true);
    expect(user.refreshTokens[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(user.refreshTokens[0].tokenHash).not.toEqual(cookie.split('=')[1]);
    const header = res.get('set-cookie')?.[0];
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api/auth', 'Max-Age=604800']) {
      expect(header).toContain(attribute);
    }
    expect(res.body.user).toEqual({ id: user.id, email, name: 'Sam', upiId: null });
    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'user']);
    const access = jwt.verify(res.body.accessToken, env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
    expect(access.sub).toBe(user.id);
    expect(Number(access.exp) - Number(access.iat)).toBe(900);
    await api.get('/api/me').set('Authorization', bearer).expect(200, res.body.user);
    await api.patch('/api/me').set('Authorization', bearer)
      .send({ name: 'Sam P', upiId: 'sam@bank' })
      .expect(200, { ...res.body.user, name: 'Sam P', upiId: 'sam@bank' });
    await api.patch('/api/me').set('Authorization', bearer).send({ passwordHash: 'no' }).expect(400);
  });

  it('validates credentials, normalizes email and protects sign-out', async () => {
    const { email } = await register();
    const invalid = await api.post('/api/auth/register').send({ name: 'J', email, password: 'short' }).expect(400);
    expect(invalid.text).not.toContain('short');
    await api.post('/api/auth/register').send({ name: 'J', email: email.toUpperCase(), password }).expect(409);
    const denied = await api.post('/api/auth/login').send({ email, password: 'guess-1234' }).expect(401);
    expect(denied.text).not.toContain('guess-1234');
    expect(denied.body.error.code).toBe('INVALID_CREDENTIALS');
    const login = await api.post('/api/auth/login').send({ email, password }).expect(200);
    const cookie = cookieOf(login);
    await api.post('/api/auth/logout').set('Cookie', cookie).expect(401);
    const logout = await api.post('/api/auth/logout').set('Cookie', cookie)
      .set('Authorization', 'Bearer ' + login.body.accessToken).expect(204);
    expect(logout.get('set-cookie')?.[0]).toContain('refreshToken=;');
    await refresh(cookie).expect(401);
  });

  it('rejects a replay and commits revocation of all other sessions', async () => {
    const { cookie, email, res } = await register();
    const login = await api.post('/api/auth/login').send({ email, password }).expect(200);
    const rotated = await refresh(cookie).expect(200);
    expect(cookieOf(rotated)).not.toBe(cookie);
    expect(rotated.body.accessToken).not.toBe(res.body.accessToken);
    expect(rotated.body.user).toEqual(res.body.user);
    await refresh(cookie).expect(401);
    await refresh(cookieOf(rotated)).expect(401);
    await refresh(cookieOf(login)).expect(401);
  });

  it('consumes a refresh token once when concurrent requests race', async () => {
    const { cookie, res } = await register();
    const results = await Promise.all([refresh(cookie), refresh(cookie)]);
    expect(results.map(result => result.status).sort()).toEqual([200, 401]);
    const count = await prisma.refreshToken.count({ where: { userId: res.body.user.id, revokedAt: null } });
    expect(count).toBe(0);
  });

  it('revokes a separate session even when a replay races its refresh', async () => {
    const { cookie, email, res } = await register();
    await refresh(cookie).expect(200);
    const login = await api.post('/api/auth/login').send({ email, password }).expect(200);
    const [replay, concurrent] = await Promise.all([refresh(cookie), refresh(cookieOf(login))]);
    expect(replay.status).toBe(401);
    expect([200, 401]).toContain(concurrent.status);
    const count = await prisma.refreshToken.count({ where: { userId: res.body.user.id, revokedAt: null } });
    expect(count).toBe(0);
  });

  it('rejects missing, invalid and expired tokens and untrusted origins', async () => {
    const { cookie, res } = await register();
    const expired = jwt.sign({ sub: res.body.user.id }, env.JWT_ACCESS_SECRET, { expiresIn: -1 });
    await api.get('/api/me').expect(401);
    await api.get('/api/me').set('Authorization', 'Bearer invalid').expect(401);
    await api.get('/api/me').set('Authorization', 'Bearer ' + expired).expect(401);
    await api.post('/api/auth/refresh').expect(401);
    await refresh(cookie).set('Origin', 'https://untrusted.example').expect(403);
    await prisma.refreshToken.updateMany({
      where: { userId: res.body.user.id }, data: { expiresAt: new Date(0) },
    });
    await refresh(cookie).expect(401);
  });
});
