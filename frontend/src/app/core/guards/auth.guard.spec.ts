/// <reference types="jasmine" />

import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { AuthGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

describe('AuthGuard', () => {
    let guard: AuthGuard;
    let authServiceSpy: jasmine.SpyObj<AuthService>;
    let routerSpy: jasmine.SpyObj<Router>;

    beforeEach(() => {
        authServiceSpy = jasmine.createSpyObj('AuthService', ['validateSession', 'clearSession']);
        routerSpy = jasmine.createSpyObj('Router', ['createUrlTree'], { url: '/dashboard' });

        TestBed.configureTestingModule({
            providers: [
                AuthGuard,
                { provide: AuthService, useValue: authServiceSpy },
                { provide: Router, useValue: routerSpy },
            ],
        });

        guard = TestBed.inject(AuthGuard);
    });

    it('permite navegación si la sesión es válida', async () => {
        authServiceSpy.validateSession.and.returnValue(of(true));
        const result = await firstValueFrom(guard.canActivate({} as any, { url: '/dashboard' } as any));
        expect(result).toBeTrue();
    });

    it('redirecciona a login si la sesión no es válida', async () => {
        const tree = {} as UrlTree;
        authServiceSpy.validateSession.and.returnValue(of(false));
        routerSpy.createUrlTree.and.returnValue(tree);

        const result = await firstValueFrom(guard.canActivate({} as any, { url: '/dashboard' } as any));

        expect(routerSpy.createUrlTree).toHaveBeenCalledWith(['/auth/login'], {
            queryParams: { returnUrl: '/dashboard' },
        });
        expect(authServiceSpy.clearSession).not.toHaveBeenCalled();
        expect(result).toBe(tree);
    });
});
