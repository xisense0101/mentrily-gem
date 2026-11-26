import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

function isProtectedPath(pathname: string): boolean {
  return pathname === '/account' || pathname.startsWith('/account/') || pathname === '/w' || pathname.startsWith('/w/');
}

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let response = NextResponse.next({ request });

  if (!url || !key) {
    if (process.env.NODE_ENV === 'production' && isProtectedPath(request.nextUrl.pathname)) {
      const signInUrl = new URL('/sign-in', request.url);
      signInUrl.searchParams.set('error', 'auth_unconfigured');
      return NextResponse.redirect(signInUrl);
    }
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values) => {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  if (isProtectedPath(request.nextUrl.pathname) && !data?.claims?.sub) {
    const signInUrl = new URL('/sign-in', request.url);
    signInUrl.searchParams.set('next', request.nextUrl.pathname);
    return NextResponse.redirect(signInUrl);
  }

  return response;
}

export const config = {
  matcher: ['/account/:path*', '/w/:path*', '/sign-in', '/auth/confirm'],
};
