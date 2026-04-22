import { Injectable } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

@Injectable()
export class JwtInterceptor implements HttpInterceptor {
    constructor(private authService: AuthService, private router: Router) { }

    private readCookie(name: string): string | null {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
        return match ? decodeURIComponent(match[1]) : null;
    }

    intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
        const isApiRequest = req.url.startsWith(environment.apiUrl);
        if (isApiRequest) {
            const csrfToken = this.readCookie(environment.csrfCookieName);
            const bearerToken = this.authService.getToken();
            const isLoginRequest = /\/auth\/login(?:\?|$)/.test(req.url);
            const requiresCsrf = !['GET', 'HEAD', 'OPTIONS', 'TRACE'].includes(req.method.toUpperCase());
            const headers: Record<string, string> = {};
            if (!isLoginRequest && bearerToken && !req.headers.has('Authorization')) {
                headers.Authorization = `Bearer ${bearerToken}`;
            }
            if (requiresCsrf && csrfToken) {
                headers[environment.csrfHeaderName] = csrfToken;
            }
            req = req.clone({ withCredentials: true, setHeaders: headers });
        }

        return next.handle(req).pipe(
            catchError((error: HttpErrorResponse) => {
                if (error.status === 401) {
                    this.authService.clearSession();
                    if (!this.router.url.startsWith('/auth')) {
                        this.router.navigate(['/auth/login']);
                    }
                }
                return throwError(() => error);
            })
        );
    }
}
