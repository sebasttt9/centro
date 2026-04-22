import { Injectable } from '@angular/core';
import { CanActivate, CanMatch, Route, Router, UrlSegment, UrlTree } from '@angular/router';
import { Observable, map } from 'rxjs';
import { AuthService } from '../services/auth.service';

@Injectable({ providedIn: 'root' })
export class GuestGuard implements CanActivate, CanMatch {
    constructor(private router: Router, private authService: AuthService) { }

    canActivate(): Observable<boolean | UrlTree> {
        return this.authService.validateSession().pipe(
            map((isAuthenticated) => {
                if (!isAuthenticated) {
                    return true;
                }
                return this.router.createUrlTree(['/dashboard']);
            }),
        );
    }

    canMatch(_: Route, __: UrlSegment[]): Observable<boolean | UrlTree> {
        return this.authService.validateSession().pipe(
            map((isAuthenticated) => {
                if (!isAuthenticated) {
                    return true;
                }
                return this.router.createUrlTree(['/dashboard']);
            }),
        );
    }
}
