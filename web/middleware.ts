import { NextResponse, type NextRequest } from 'next/server';

/** 访问令牌 cookie 名（与 lib/auth 一致） */
const ACCESS_COOKIE = 'session';

const PROTECTED_PREFIXES = ['/kb', '/chat', '/settings', '/stats'];
const AUTH_PAGES = ['/login', '/register'];

/**
 * 路由守卫：未登录访问受保护页面直接跳登录页，避免"先渲染再跳转"的闪烁。
 * 只做 cookie 存在性检查——真正的鉴权在 API 侧（requireUser），
 * access token 过期时客户端会静默刷新，因此这里不校验过期时间。
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = !!req.cookies.get(ACCESS_COOKIE)?.value;

  const isProtected = PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (isProtected && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  const isAuthPage = AUTH_PAGES.some((p) => pathname === p);
  if (isAuthPage && hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/kb';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // 排除 API、静态资源与 Next 内部路径
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
