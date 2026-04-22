import { Injectable } from '@angular/core';
import { CanActivate, CanMatch, Route, Router, RouterStateSnapshot, UrlSegment, UrlTree } from '@angular/router';
import { Observable, map } from 'rxjs';
import { AuthService } from '../services/auth.service';

@Injectable({ providedIn: 'root' })
export class AuthGuard implements CanActivate, CanMatch {
    constructor(private router: Router, private authService: AuthService) { }

    canActivate(_: any, state: RouterStateSnapshot): Observable<boolean | UrlTree> {
        return this.authService.validateSession().pipe(
            map((isAuthenticated) => {
                if (isAuthenticated) {
                    return true;
                }
                return this.router.createUrlTree(['/auth/login'], {
                    queryParams: { returnUrl: state.url },
                });
            }),
        );
    }

    canMatch(_: Route, segments: UrlSegment[]): Observable<boolean | UrlTree> {
        return this.authService.validateSession().pipe(
            map((isAuthenticated) => {
                if (isAuthenticated) {
                    return true;
                }
                const attemptedUrl = `/${segments.map(segment => segment.path).join('/')}`;
                return this.router.createUrlTree(['/auth/login'], {
                    queryParams: { returnUrl: attemptedUrl !== '/' ? attemptedUrl : '/dashboard' },
                });
            }),
        );
    }
}