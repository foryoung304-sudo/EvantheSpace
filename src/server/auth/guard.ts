import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getServerConfig, getSessionCookieName } from "../config";
import { getDb } from "../db";
import { type AuthenticatedOwner, SESSION_ABSOLUTE_MS, validateSessionToken } from "./session";

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
} as const;

export function assertSameOrigin(request: Request): NextResponse | null {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) {
    return null;
  }
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    return NextResponse.json(
      { error: "缺少来源校验头" },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  const { allowedOrigins } = getServerConfig();
  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    return NextResponse.json(
      { error: "来源校验失败" },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (!allowedOrigins.includes(parsedOrigin)) {
    return NextResponse.json(
      { error: "跨站请求已被拒绝" },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return null;
}

export function getClientSourceKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

export async function getOwnerSession(): Promise<AuthenticatedOwner | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(getSessionCookieName())?.value;
  if (!token) return null;
  try {
    const db = await getDb();
    return await validateSessionToken(db, token);
  } catch {
    // Fail closed if DB is unavailable.
    return null;
  }
}

export async function requireOwnerSession(): Promise<
  { ok: true; owner: AuthenticatedOwner; token: string } | { ok: false; response: NextResponse }
> {
  const cookieStore = await cookies();
  const token = cookieStore.get(getSessionCookieName())?.value;
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "未登录" },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
      ),
    };
  }
  try {
    const db = await getDb();
    const owner = await validateSessionToken(db, token);
    if (!owner) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "会话无效或已过期" },
          { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
        ),
      };
    }
    return { ok: true, owner, token };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "认证服务暂不可用" },
        { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
      ),
    };
  }
}

export function attachSessionCookie(response: NextResponse, token: string): void {
  const { cookieSecure } = getServerConfig();
  response.cookies.set(getSessionCookieName(), token, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(SESSION_ABSOLUTE_MS / 1000),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  const { cookieSecure } = getServerConfig();
  response.cookies.set(getSessionCookieName(), "", {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}
