import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/session";
import { proxy } from "@/proxy";

const TEST_SECRET = "proxy-test-jwt-secret-at-least-32-chars";

describe("Next.js 16 proxy RBAC & auth redirects", () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalSecret;
    }
  });

  it("redirects unauthenticated visitors on /dashboard, /checkout, and /reservations to /login", async () => {
    for (const path of [
      "/dashboard",
      "/checkout/res_123",
      "/reservations",
    ]) {
      const req = new NextRequest(`http://localhost:3000${path}`);
      const res = await proxy(req);
      assert.equal(res.status, 307);
      const location = new URL(res.headers.get("location") ?? "");
      assert.equal(location.pathname, "/login");
      assert.equal(location.searchParams.get("next"), path);
    }
  });

  it("clears tampered session cookies on redirect", async () => {
    const req = new NextRequest("http://localhost:3000/reservations", {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=tampered.jwt.token`,
      },
    });
    const res = await proxy(req);
    assert.equal(res.status, 307);
    const setCookie = res.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /reservation_session=;/);
    assert.match(setCookie, /Max-Age=0/);
  });

  it("blocks USER role from /dashboard and redirects to /?error=unauthorized", async () => {
    const token = await signSessionToken({
      userId: "u1",
      email: "user1@demo.com",
      role: "USER",
    });

    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    const res = await proxy(req);
    assert.equal(res.status, 307);
    const location = new URL(res.headers.get("location") ?? "");
    assert.equal(location.pathname, "/");
    assert.equal(location.searchParams.get("error"), "unauthorized");
  });

  it("allows USER role to access /checkout and /reservations", async () => {
    const token = await signSessionToken({
      userId: "u1",
      email: "user1@demo.com",
      role: "USER",
    });

    for (const path of ["/checkout/res_1", "/reservations"]) {
      const req = new NextRequest(`http://localhost:3000${path}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      const res = await proxy(req);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("location"), null);
    }
  });

  it("allows ORGANIZER role to access /dashboard", async () => {
    const token = await signSessionToken({
      userId: "org1",
      email: "organizer@demo.com",
      role: "ORGANIZER",
    });

    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    const res = await proxy(req);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("location"), null);
  });

  it("passes through unprotected public routes", async () => {
    const req = new NextRequest("http://localhost:3000/");
    const res = await proxy(req);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("location"), null);
  });
});
